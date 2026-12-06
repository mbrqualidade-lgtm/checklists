/* Telas: login, início e nova avaliação. */
(function () {
  'use strict';
  const { h } = U;

  /* ---------------- login ---------------- */
  App.registrar('login', async () => {
    if (Dados.sessao()) { setTimeout(() => App.ir('#/inicio')); return h('div'); }
    // Com servidor, "primeiro acesso" é quando o servidor ainda não tem administrador.
    let primeiro;
    if (Servidor.ativo()) {
      try { primeiro = !(await Servidor.chamar('estado')).instalado; }
      catch (e) {
        if (!(await Dados.temUsuarios())) {
          return h('div', { class: 'centro' }, h('div', { class: 'cartao login' },
            h('h1', null, 'Sem conexão'),
            h('p', null, 'Para entrar pela primeira vez neste aparelho é preciso internet. Depois disso o app funciona também sem rede.'),
            h('p', { class: 'dica' }, e.message),
            h('button', { class: 'btn primario grande', onclick: () => App.mostrar() }, 'Tentar de novo')));
        }
        primeiro = false;
      }
    } else primeiro = !(await Dados.temUsuarios());
    const comCodigo = primeiro && Servidor.ativo();
    const erro = h('p', { class: 'msg-erro', role: 'alert' });
    const campos = {
      codigo: h('input', { id: 'f-codigo', autocomplete: 'off', autocapitalize: 'characters', required: true }),
      nome: h('input', { id: 'f-nome', autocomplete: 'name', required: true }),
      login: h('input', { id: 'f-login', autocomplete: 'username', autocapitalize: 'none', required: true }),
      senha: h('input', { id: 'f-senha', type: 'password', autocomplete: primeiro ? 'new-password' : 'current-password', required: true }),
      senha2: h('input', { id: 'f-senha2', type: 'password', autocomplete: 'new-password', required: true }),
    };
    const botao = h('button', { class: 'btn primario grande', type: 'submit' }, primeiro ? 'Criar administrador' : 'Entrar');
    const form = h('form', { class: 'cartao login', onsubmit: async (e) => {
      e.preventDefault();
      erro.textContent = '';
      botao.disabled = true;
      try {
        if (primeiro) {
          if (campos.senha.value !== campos.senha2.value) throw new Error('As duas senhas não são iguais.');
          await Dados.primeiroAdmin({ nome: campos.nome.value, login: campos.login.value, senha: campos.senha.value }, campos.codigo.value);
        }
        if (!Dados.sessao()) await Dados.entrar(campos.login.value, campos.senha.value);
        // Veio de um link (ex.: QR code da unidade) antes de entrar: segue para lá.
        const destino = sessionStorage.getItem('destino');
        sessionStorage.removeItem('destino');
        App.ir(destino || '#/inicio');
      } catch (ex) { erro.textContent = ex.message; botao.disabled = false; }
    } },
      h('h1', null, primeiro ? 'Primeiro acesso' : 'Entrar'),
      primeiro ? h('p', { class: 'dica' }, 'Crie o usuário administrador. Ele cadastra as unidades, os checklists e os demais usuários.') : null,
      comCodigo ? campo('Código de instalação', campos.codigo, 'Aparece na planilha do Google, no menu Checklists > Instalar.') : null,
      primeiro ? campo('Seu nome', campos.nome) : null,
      campo('Usuário', campos.login),
      campo('Senha', campos.senha, primeiro ? `Mínimo de ${Dados.SENHA_MIN} caracteres.` : null),
      primeiro ? campo('Repita a senha', campos.senha2) : null,
      erro, botao);
    setTimeout(() => (comCodigo ? campos.codigo : primeiro ? campos.nome : campos.login).focus());
    return h('div', { class: 'centro' }, form, h('p', { class: 'dica', style: { textAlign: 'center' } }, h('a', { href: '#/ajuda' }, 'Ajuda: como usar o app')));
  }, { publica: true });

  function campo(rotulo, input, dica) {
    return h('label', { class: 'campo' }, h('span', null, rotulo), input, dica ? h('small', null, dica) : null);
  }

  /* ---------------- início ---------------- */
  App.registrar('inicio', async () => {
    const s = Dados.sessao();
    const [visitas, unidades, modelos] = await Promise.all([Dados.listar('visitas'), Dados.listar('unidades'), Dados.listar('modelos')]);
    const meuAparelho = Dados.aparelho();
    // Em andamento: as minhas, deste aparelho e (com servidor) as abertas em outro aparelho.
    const abertas = visitas.filter((v) => v.ativo !== false && v.status === 'ABERTA' && v.usuario === s.login && (v.aparelho === meuAparelho || Servidor.ativo()))
      .sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const fechadas = visitas.filter((v) => v.ativo !== false && v.status === 'FECHADA')
      .sort((a, b) => String(b.data).localeCompare(String(a.data)) || String(b.alterado).localeCompare(String(a.alterado)))
      .slice(0, 30);
    const pronto = unidades.some((u) => u.ativo !== false) && modelos.some((m) => m.ativo !== false);

    return h('div', { class: 'pagina' },
      h('div', { class: 'boas-vindas' },
        h('h1', null, `Olá, ${s.nome.split(' ')[0]}`),
        pronto
          ? h('button', { class: 'btn primario grande', onclick: () => App.ir('#/nova') }, '＋ Nova avaliação')
          : semCadastro()),
      abertas.length ? h('section', null, h('h2', null, 'Em andamento'),
        h('div', { class: 'lista' }, abertas.map((v) => cartaoVisita(v, true)))) : null,
      semEmpresa(s),
      Sinc.avisoGeral(),
      Dados.veTudo() ? await Copia.lembrete(visitas) : null,
      h('section', null, h('h2', null, 'Avaliações fechadas'),
        fechadas.length ? h('div', { class: 'lista' }, fechadas.map((v) => cartaoVisita(v, false)))
          : h('p', { class: 'vazio' }, 'Nenhuma avaliação fechada ainda.')));
  });

  /* Separação ligada e o usuário ainda sem empresa: não recebe nada do servidor. */
  function semEmpresa(s) {
    if (!Dados.limitado(s) || s.empresa_id) return null;
    return h('div', { class: 'cartao alerta' }, h('p', null, 'Seu usuário ainda não está ligado a uma empresa. Peça ao responsável pelo app. O que você já fez neste aparelho continua guardado.'));
  }

  function semCadastro() {
    if (Dados.limitado() && !Dados.sessao().empresa_id) return null; // o aviso de "sem empresa" já explica
    if (!Dados.veTudo()) return h('p', { class: 'dica' }, 'Ainda não há unidades ou checklists liberados para você. Peça ao responsável pelo app.');
    return h('div', { class: 'cartao destaque' },
      h('p', null, 'Para começar, cadastre o estabelecimento, as unidades com suas áreas e o modelo de checklist.'),
      h('div', { class: 'botoes' },
        h('button', { class: 'btn primario', onclick: () => App.ir('#/cadastros') }, 'Ir para Cadastros'),
        h('button', { class: 'btn secundario', onclick: carregarExemplo }, 'Carregar exemplo do O Pão')));
  }

  /* Só funciona no computador do Marcelo (os arquivos do cliente não vão para o endereço público). */
  async function carregarExemplo() {
    try {
      const [modelo, cad] = await Promise.all(['../modelos/bpf_opao.json', '../modelos/opao_unidades.json'].map(async (u) => {
        const r = await fetch(u, { cache: 'no-store' });
        if (!r.ok) throw new Error('arquivo não encontrado');
        return r.json();
      }));
      await Cadastros.importarModelo(modelo);
      const est = await Dados.salvar('estabelecimentos', { nome: cad.estabelecimento, ativo: true });
      for (const u of cad.unidades) await Dados.salvar('unidades', { ...u, estabelecimento_id: est.id, email: '', ativo: true });
      U.aviso('Exemplo do O Pão carregado.');
      App.mostrar();
    } catch (e) {
      U.aviso('O exemplo só pode ser carregado no computador onde está a pasta do projeto.', 'erro');
    }
  }

  function cartaoVisita(v, aberta) {
    const prog = Nota.progresso(v.modelo, v.respostas);
    const res = Nota.ambas(v.modelo, v.respostas);
    return h('a', { class: 'cartao visita' + (aberta ? ' aberta' : ''), href: aberta ? `#/visita/${v.id}` : `#/resultado/${v.id}` },
      h('div', { class: 'visita-topo' },
        h('strong', null, `${v.estabelecimento_nome} · ${v.unidade_nome}`),
        h('span', { class: 'data' }, U.data(v.data))),
      h('div', { class: 'visita-modelo' }, v.modelo.nome),
      aberta
        ? [v.aparelho !== Dados.aparelho() ? h('span', { class: 'etiqueta' }, 'aberta em outro aparelho') : null,
          barra(prog.pct, `${prog.feitos} de ${prog.total} respondidas`)]
        : h('div', { class: 'visita-nota' },
          notaCurta(res.com.total, res.temPeso ? 'com peso' : ''),
          res.temPeso ? notaCurta(res.sem.total, 'sem peso') : null,
          h('span', { class: 'autor' }, v.usuario)));
  }

  function notaCurta(t, rotulo) {
    return h('span', { class: 'nota-curta' },
      rotulo ? h('small', null, rotulo) : null,
      h('span', { class: 'nota ' + U.corClassificacao(t.classificacao) }, U.pct(t.nota)),
      h('span', null, t.classificacao || ''));
  }

  function barra(pct, texto) {
    return h('div', { class: 'progresso' + (pct >= 100 ? ' completo' : '') },
      h('div', { class: 'progresso-trilho' }, h('div', { class: 'progresso-barra', style: { width: Math.min(100, pct) + '%' } })),
      h('small', null, `${Math.floor(pct)}% · ${texto}`));
  }
  window.Telas = { barra, campo };

  /* ---------------- nova avaliação ---------------- */
  /* unidadeId vem do QR code da unidade (#/nova/<id>): estabelecimento e unidade já escolhidos. */
  App.registrar('nova', async (unidadeId) => {
    let [ests, unis, mods] = await Promise.all([Dados.listar('estabelecimentos'), Dados.listar('unidades'), Dados.listar('modelos')]);
    if (unidadeId && !unis.some((u) => u.id === unidadeId) && Servidor.ativo() && navigator.onLine) {
      // Primeiro uso neste aparelho: os cadastros podem ainda não ter chegado do servidor.
      try { await Sinc.agora(); } catch (e) { /* segue com o que tem */ }
      [ests, unis, mods] = await Promise.all([Dados.listar('estabelecimentos'), Dados.listar('unidades'), Dados.listar('modelos')]);
    }
    const estabelecimentos = U.ordenar(ests.filter((e) => e.ativo !== false), 'nome');
    const unidades = U.ordenar(unis.filter((u) => u.ativo !== false), 'nome');
    const modelos = U.ordenar(mods.filter((m) => m.ativo !== false), 'nome');

    const selEst = h('select', { id: 'n-est' }, estabelecimentos.map((e) => h('option', { value: e.id }, e.nome)));
    const selUni = h('select', { id: 'n-uni' });
    const selMod = h('select', { id: 'n-mod' }, modelos.map((m) => h('option', { value: m.id }, m.nome)));
    const inData = h('input', { id: 'n-data', type: 'date', value: U.hoje(), max: U.hoje() });
    const erro = h('p', { class: 'msg-erro', role: 'alert' });

    const encherUnidades = () => {
      selUni.replaceChildren(...unidades.filter((u) => u.estabelecimento_id === selEst.value).map((u) => h('option', { value: u.id }, u.nome)));
    };
    selEst.addEventListener('change', encherUnidades);
    let avisoQr = null;
    if (unidadeId) {
      const u = unidades.find((x) => x.id === unidadeId);
      if (u && estabelecimentos.some((e) => e.id === u.estabelecimento_id)) {
        selEst.value = u.estabelecimento_id;
        encherUnidades();
        selUni.value = u.id;
        avisoQr = h('div', { class: 'aviso-qr' }, `Aberta pelo QR code: ${(estabelecimentos.find((e) => e.id === u.estabelecimento_id) || {}).nome} · ${u.nome}. Confira o checklist e a data e toque em Começar.`);
      } else {
        avisoQr = h('div', { class: 'aviso-qr' }, unis.some((x) => x.id === unidadeId)
          ? 'A unidade deste QR code está inativa no cadastro. Escolha a unidade abaixo.'
          : 'A unidade deste QR code não foi encontrada neste aparelho' + (Servidor.ativo() ? ' (confira a internet e tente de novo)' : '') + '. Escolha a unidade abaixo.');
        encherUnidades();
      }
    } else encherUnidades();

    const iniciar = async () => {
      erro.textContent = '';
      const est = estabelecimentos.find((e) => e.id === selEst.value);
      const uni = unidades.find((u) => u.id === selUni.value);
      const mod = modelos.find((m) => m.id === selMod.value);
      if (!est || !uni || !mod) { erro.textContent = 'Escolha o estabelecimento, a unidade e o checklist.'; return; }
      if (!inData.value || inData.value > U.hoje()) { erro.textContent = 'Informe a data da visita (não pode ser futura).'; return; }
      const s = Dados.sessao();
      const v = await Dados.salvar('visitas', {
        status: 'ABERTA',
        data: inData.value,
        estabelecimento_id: est.id, estabelecimento_nome: est.nome,
        unidade_id: uni.id, unidade_nome: uni.nome,
        areas: [...(uni.areas || [])],
        modelo_id: mod.id,
        modelo: { nome: mod.nome, secoes: mod.secoes, classificacao: mod.classificacao, pesos: mod.pesos, trava: mod.trava || null, orientacao: mod.orientacao || '' },
        usa_peso: true, // a nota sai sempre com e sem peso; o campo fica só por compatibilidade
        usuario: s.login, usuario_nome: s.nome || s.login, aparelho: Dados.aparelho(),
        respostas: {}, observacoes: [], resultado: null,
      });
      App.ir(`#/visita/${v.id}`);
    };

    return h('div', { class: 'pagina estreita' },
      h('h1', null, 'Nova avaliação'),
      avisoQr,
      h('div', { class: 'cartao' },
        Telas.campo('Estabelecimento', selEst),
        Telas.campo('Unidade (loja)', selUni),
        Telas.campo('Checklist', selMod),
        Telas.campo('Data da visita', inData),
        erro,
        h('div', { class: 'botoes' },
          h('button', { class: 'btn secundario', onclick: () => App.ir('#/inicio') }, 'Cancelar'),
          h('button', { class: 'btn primario', onclick: iniciar }, 'Começar'))));
  });
})();
