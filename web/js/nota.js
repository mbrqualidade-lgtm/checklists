/* Cálculo da nota e do progresso. Funções puras: não acessam tela nem banco.
 *
 * Respostas de uma visita: { "2.6": { r: "C" | "NC" | "NA" | "NAV", ... } }
 * Item sem resposta (r ausente) conta como "não avaliado" e NÃO conta no progresso.
 *
 * Conta (decidida com o Marcelo): soma dos pesos dos conformes ÷ soma dos pesos
 * dos itens avaliados (conformes + não conformes). N/A e não avaliado ficam fora.
 * Sem nocaute: nenhum item zera a seção ou o total (ver a trava, que só limita o rótulo).
 * Modelo sem peso: a mesma conta com todos os pesos = 1.
 */
(function (raiz) {
  'use strict';

  const RESPOSTAS = {
    C: 'Conforme',
    NC: 'Não conforme',
    NA: 'Não aplicável',
    NAV: 'Não avaliado',
  };

  function resposta(respostas, n) {
    const x = respostas && respostas[n];
    return (x && x.r) || 'NAV';
  }

  function pesoDo(item, usaPeso) {
    if (!usaPeso) return 1;
    const p = Number(item.peso);
    return p > 0 ? p : 1;
  }

  function contar(itens, respostas, usaPeso) {
    const s = { c: 0, nc: 0, na: 0, nav: 0, total: itens.length, pontos: 0, possiveis: 0, nota: null };
    for (const it of itens) {
      const r = resposta(respostas, it.n);
      const p = pesoDo(it, usaPeso);
      if (r === 'C') { s.c++; s.pontos += p; s.possiveis += p; }
      else if (r === 'NC') { s.nc++; s.possiveis += p; }
      else if (r === 'NA') s.na++;
      else s.nav++;
    }
    if (s.possiveis > 0) s.nota = (s.pontos / s.possiveis) * 100;
    return s;
  }

  function classificar(modelo, nota) {
    if (nota === null || nota === undefined) return '';
    const faixas = (modelo && modelo.classificacao) || [];
    const v = Math.round(nota * 100) / 100; // 2 casas, como "49,99"
    for (const f of faixas) if (v <= f.ate + 1e-9) return f.nome;
    return faixas.length ? faixas[faixas.length - 1].nome : '';
  }

  /* Trava (decidida com o Marcelo em 27/11/2026): se houver item grave (peso do modelo
   * >= trava.peso_minimo) não conforme, a classificação fica no máximo em
   * trava.classificacao_maxima. A nota em % NÃO muda. Vale também no modelo sem peso,
   * porque a gravidade é do item, não da variante. */
  function aplicarTrava(modelo, itens, respostas, s) {
    const t = modelo.trava;
    s.graves = 0;
    s.travada = false;
    if (!t) return;
    for (const it of itens)
      if (Number(it.peso) >= t.peso_minimo && resposta(respostas, it.n) === 'NC') s.graves++;
    const faixas = (modelo.classificacao || []).map((f) => f.nome);
    const atual = faixas.indexOf(s.classificacao), maxima = faixas.indexOf(t.classificacao_maxima);
    if (s.graves > 0 && maxima >= 0 && atual > maxima) {
      s.classificacao = t.classificacao_maxima;
      s.travada = true;
    }
  }

  function calcular(modelo, usaPeso, respostas) {
    const secoes = modelo.secoes.map((sec) => {
      const s = contar(sec.itens, respostas, usaPeso);
      s.n = sec.n;
      s.nome = sec.nome;
      s.classificacao = classificar(modelo, s.nota);
      aplicarTrava(modelo, sec.itens, respostas, s);
      return s;
    });
    const todos = [].concat(...modelo.secoes.map((s) => s.itens));
    const total = contar(todos, respostas, usaPeso);
    total.classificacao = classificar(modelo, total.nota);
    aplicarTrava(modelo, todos, respostas, total);
    return { secoes, total };
  }

  /* Progresso: itens com resposta escolhida (inclusive "não avaliado" marcado de propósito). */
  function progresso(modelo, respostas) {
    let feitos = 0, total = 0;
    for (const sec of modelo.secoes) for (const it of sec.itens) {
      total++;
      if (respostas && respostas[it.n] && respostas[it.n].r) feitos++;
    }
    return { feitos, total, pct: total ? (feitos / total) * 100 : 0 };
  }

  /* O que impede fechar a avaliação. Só a DESCRIÇÃO da não conformidade é obrigatória
   * (foto, ação corretiva e plano de ação são opcionais), mais as perguntas marcadas
   * como obrigatórias no modelo, que não podem ficar sem resposta. */
  function pendenciasParaFechar(modelo, respostas, observacoes) {
    const lista = [];
    modelo.secoes.forEach((sec, i) => {
      for (const it of sec.itens) {
        const x = (respostas && respostas[it.n]) || {};
        if (x.r === 'NC' && !String(x.descricao || '').trim())
          lista.push({ secao: i, item: it.n, motivo: 'Não conformidade sem descrição' });
        if (it.obrigatoria && !x.r)
          lista.push({ secao: i, item: it.n, motivo: 'Pergunta obrigatória sem resposta' });
      }
    });
    (observacoes || []).forEach((o, k) => {
      if (!String(o.descricao || '').trim())
        lista.push({ secao: modelo.secoes.length, obs: k, motivo: 'Observação geral sem descrição' });
    });
    return lista;
  }

  /* O modelo tem pesos diferentes de 1? Se não tiver, a nota com e sem peso é a mesma. */
  function temPeso(modelo) {
    return modelo.secoes.some((s) => s.itens.some((it) => Number(it.peso || 1) !== 1));
  }

  /* As duas notas da mesma avaliação (decidido em 27/11/2026: sempre mostrar as duas). */
  function ambas(modelo, respostas) {
    const com = calcular(modelo, true, respostas);
    const peso = temPeso(modelo);
    return { com, sem: peso ? calcular(modelo, false, respostas) : com, temPeso: peso };
  }

  /* Identidade fixa da pergunta (não muda quando o checklist é reordenado e renumerado no editor).
   * Pergunta antiga, sem id: "q" + número original (o editor grava exatamente esse id na 1ª edição),
   * assim avaliações antigas continuam ligadas à mesma pergunta no histórico e na evolução. */
  function chaveItem(it) {
    return (it && it.id) || 'q' + (it && it.n);
  }

  const Nota = { RESPOSTAS, resposta, calcular, classificar, progresso, pendenciasParaFechar, temPeso, ambas, chaveItem };
  if (typeof module !== 'undefined' && module.exports) module.exports = Nota;
  else raiz.Nota = Nota;
})(this);
