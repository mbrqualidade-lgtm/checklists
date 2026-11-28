/* Cópia de segurança (pedido do Marcelo em 27/11/2026). Só administrador (Cadastros > Cópia de segurança).
 * Os dados oficiais ficam na planilha "Checklists - dados" e as fotos no Drive; esta cópia é um arquivo
 * a mais, guardado onde o Marcelo quiser:
 *  - cópia completa (.json): cadastros, checklists e todas as avaliações (sem senhas, sem fotos);
 *  - planilhas (.csv, abrem no Excel): uma linha por avaliação e uma linha por não conformidade.
 * Recuperar a partir da cópia não é feito pelo app (é trabalho à parte, para não sobrescrever a planilha por engano). */
(function (raiz) {
  'use strict';
  const { h } = U;
  const CHAVE = 'ultima-copia';
  const DIAS_LEMBRETE = 30;

  async function atualizarAntes() {
    const s = Dados.sessao();
    if (Servidor.ativo() && navigator.onLine && s && s.token) {
      U.aviso('Buscando o que há de mais novo no servidor…');
      await Promise.race([Sinc.agora(), new Promise((ok) => setTimeout(ok, 15000))]);
    }
  }

  function nomeArquivo(base, ext) {
    const d = U.hoje();
    return `${base} ${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(2, 4)}.${ext}`;
  }

  async function marcarFeita() { await DB.gravar('config', { id: CHAVE, valor: U.hoje() }); }

  async function completa() {
    await atualizarAntes();
    const dados = { app: 'Checklists', gerado_em: new Date().toISOString(), gerado_por: (Dados.sessao() || {}).login || '' };
    for (const t of ['estabelecimentos', 'unidades', 'modelos', 'visitas']) dados[t] = await DB.listar(t);
    // Usuários sem nada de senha (nem o verificador).
    dados.usuarios = (await DB.listar('usuarios')).map(({ sal, verificador, hash, ...resto }) => resto);
    Pdf.baixar(new Blob([JSON.stringify(dados)], { type: 'application/json' }), nomeArquivo('Checklists - cópia de segurança', 'json'));
    await marcarFeita();
    return dados;
  }

  /* CSV para o Excel em português: separador ";", vírgula decimal e marca UTF-8 (acentos certos). */
  function csv(linhas) {
    const cel = (x) => {
      if (x === null || x === undefined) return '';
      if (typeof x === 'number') return String(Math.round(x * 10) / 10).replace('.', ',');
      const s = String(x);
      return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return new Blob(['﻿' + linhas.map((l) => l.map(cel).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  }

  const ativas = (lista) => lista.filter((v) => v.ativo !== false)
    .sort((a, b) => String(a.data).localeCompare(String(b.data)) || String(a.unidade_nome).localeCompare(String(b.unidade_nome)));

  async function planilhaAvaliacoes() {
    await atualizarAntes();
    const linhas = [['Data', 'Estabelecimento', 'Unidade', 'Checklist', 'Avaliador', 'Situação', 'Nota com peso (%)', 'Classificação com peso',
      'Nota sem peso (%)', 'Classificação sem peso', 'Limitada por item grave', 'Conformes', 'Não conformes', 'Não aplicáveis', 'Não avaliados', 'Observações gerais', 'Reincidentes']];
    for (const v of ativas(await DB.listar('visitas'))) {
      const a = Nota.ambas(v.modelo, v.respostas || {});
      const t = a.com.total;
      const reinc = Object.values(v.respostas || {}).filter((x) => x && x.r === 'NC' && x.reincidente).length + (v.observacoes || []).filter((o) => o.reincidente).length;
      linhas.push([U.data(v.data), v.estabelecimento_nome, v.unidade_nome, v.modelo.nome, v.usuario_nome || v.usuario, v.status === 'FECHADA' ? 'Fechada' : 'Em andamento',
        t.nota, t.classificacao, a.sem.total.nota, a.sem.total.classificacao, t.travada ? 'sim' : '', t.c, t.nc, t.na, t.nav, (v.observacoes || []).length, reinc]);
    }
    Pdf.baixar(csv(linhas), nomeArquivo('Checklists - avaliações', 'csv'));
    await marcarFeita();
  }

  async function planilhaNC() {
    await atualizarAntes();
    const NOME_PESO = { 1: 'Leve', 2: 'Moderado', 4: 'Grave', 8: 'Gravíssimo' };
    const linhas = [['Data', 'Estabelecimento', 'Unidade', 'Checklist', 'Situação da avaliação', 'Tipo', 'Pergunta', 'Seção', 'Texto da pergunta', 'Gravidade',
      'Área', 'Descrição', 'Ação corretiva / recomendação', 'Responsável', 'Prazo', 'Reincidente desde', 'Fotos']];
    for (const v of ativas(await DB.listar('visitas'))) {
      const base = [U.data(v.data), v.estabelecimento_nome, v.unidade_nome, v.modelo.nome, v.status === 'FECHADA' ? 'Fechada' : 'Em andamento'];
      for (const sec of v.modelo.secoes) for (const it of sec.itens) {
        const x = (v.respostas || {})[it.n];
        if (!x || x.r !== 'NC') continue;
        linhas.push([...base, 'Não conformidade', it.n, sec.nome, it.texto, NOME_PESO[it.peso] || it.peso || '', x.area || '', x.descricao || '', x.acao || '',
          (x.plano && x.plano.responsavel) || '', x.plano && x.plano.prazo ? U.data(x.plano.prazo) : '', x.reincidente ? U.data(x.reincidente.desde) : '', (x.fotos || []).length]);
      }
      for (const o of v.observacoes || []) {
        linhas.push([...base, 'Observação geral', '', '', '', '', o.area || '', o.descricao || '', o.acao || '',
          (o.plano && o.plano.responsavel) || '', o.plano && o.plano.prazo ? U.data(o.plano.prazo) : '', o.reincidente ? U.data(o.reincidente.desde) : '', (o.fotos || []).length]);
      }
    }
    Pdf.baixar(csv(linhas), nomeArquivo('Checklists - não conformidades', 'csv'));
    await marcarFeita();
  }

  function botao(texto, classe, fn) {
    const b = h('button', { class: 'btn ' + classe, onclick: async () => {
      b.disabled = true;
      try { await fn(); U.aviso('Arquivo salvo (pasta Downloads).'); App.mostrar(); }
      catch (e) { U.aviso('Não foi possível gerar o arquivo: ' + e.message, 'erro'); b.disabled = false; }
    } }, texto);
    return b;
  }

  async function tela() {
    const ult = await DB.obter('config', CHAVE);
    const visitas = (await DB.listar('visitas')).filter((v) => v.ativo !== false);
    return h('div', null,
      h('div', { class: 'cartao' },
        h('p', null, 'Os dados ficam guardados na planilha "Checklists - dados" e as fotos no Google Drive, na pasta "Checklists - fotos". A cópia de segurança é um arquivo a mais, para guardar onde você quiser (computador, pen drive, e-mail), caso aconteça algum problema com a planilha.'),
        h('p', { class: 'dica' }, ult ? `Última cópia baixada neste aparelho: ${U.data(ult.valor)}.` : 'Nenhuma cópia baixada neste aparelho ainda.',
          ` ${visitas.length} ${visitas.length === 1 ? 'avaliação' : 'avaliações'} neste aparelho.`)),
      h('section', { class: 'cartao' },
        h('h2', null, 'Cópia completa'),
        h('p', null, 'Um arquivo (.json) com os cadastros, os checklists e todas as avaliações, com respostas, observações, assinaturas e marcações. Não leva senhas nem as fotos (elas já ficam no Drive).'),
        botao('Baixar cópia completa', 'primario', completa)),
      h('section', { class: 'cartao' },
        h('h2', null, 'Planilhas para o Excel'),
        h('p', null, 'Arquivos .csv que abrem no Excel. Servem para consultar, filtrar e montar gráficos, e também como cópia legível.'),
        h('div', { class: 'botoes' },
          botao('Avaliações (uma linha por avaliação)', 'secundario', planilhaAvaliacoes),
          botao('Não conformidades e observações (uma linha por ponto)', 'secundario', planilhaNC))),
      h('p', { class: 'dica' }, `Recomendado: baixar a cópia completa uma vez por mês. O Início avisa quando passar de ${DIAS_LEMBRETE} dias. Recuperar dados a partir da cópia não é feito pelo app: é um trabalho à parte, para não apagar nada da planilha por engano.`));
  }

  /* Aviso no Início (administrador) quando a última cópia tem mais de 30 dias. */
  async function lembrete(visitas) {
    if (!visitas.some((v) => v.ativo !== false && v.status === 'FECHADA')) return null;
    const ult = await DB.obter('config', CHAVE);
    if (ult && (Date.parse(U.hoje()) - Date.parse(ult.valor)) / 86400000 < DIAS_LEMBRETE) return null;
    return h('div', { class: 'cartao destaque' },
      h('p', null, ult ? `A última cópia de segurança foi em ${U.data(ult.valor)}.` : 'Ainda não foi feita nenhuma cópia de segurança neste aparelho.',
        ' ', h('button', { class: 'link', onclick: () => App.ir('#/cadastros/copia') }, 'Fazer agora')));
  }

  raiz.Copia = { tela, lembrete, completa };
})(this);
