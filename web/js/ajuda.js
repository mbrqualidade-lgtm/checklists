/* Ajuda de uso do app (link "Ajuda" no topo e na tela de entrada).
 * ATUALIZAR este texto sempre que o app mudar. */
(function () {
  'use strict';
  const { h } = U;

  // [título, [parágrafos ou listas]]; lista = array de textos. Seções com "admin: true" só para administrador;
  // "geral: true" só para quem vê tudo (usuário Geral, ou administrador enquanto não há separação).
  const SECOES = [
    { titulo: 'Entrar no app', blocos: [
      'Cada pessoa entra com o usuário e a senha que o administrador cadastrou. Não é preciso conta Google.',
      'Vale em qualquer aparelho: celular, tablet ou computador. Para instalar no celular, abra o endereço no navegador e use "Adicionar à tela inicial" (ou "Instalar app").',
      'Sem internet, entra quem já entrou antes naquele aparelho. Para enviar o que fez, é preciso entrar de novo com internet (Sair e Entrar).',
      'Esqueceu a senha? Peça ao administrador: ele cria uma senha nova em Cadastros > Usuários.',
      'Senha errada 5 vezes seguidas bloqueia o usuário por 15 minutos.',
    ] },
    { titulo: 'Fazer uma avaliação', blocos: [
      'Em Início, toque em "+ Nova avaliação", escolha o estabelecimento, a unidade, o checklist e a data, e toque em Começar.',
      'O checklist é dividido em seções. Use "Próxima" e "Anterior" embaixo, ou escolha a seção na lista do meio.',
      'Cada pergunta tem 4 respostas:',
      ['Conforme (C): está certo.', 'Não conforme (NC): há um problema. A descrição é obrigatória.', 'Não aplicável (N/A): não existe naquela loja. Não entra na nota.', 'Não avaliado (N/Av): não deu para ver. Não entra na nota e não sai no relatório (só aparece na tela de resultado).'],
      'Tocar de novo na mesma resposta desmarca.',
      'No alto aparece a nota até agora (com e sem peso), que muda a cada resposta.',
      'No alto ficam os botões "Restantes: Conforme" e "Restantes: Não aplicável": marcam de uma vez as perguntas ainda sem resposta da seção. As já respondidas não mudam.',
      '"✎ Comentário" guarda uma anotação na pergunta. "? Ajuda" (quando aparece) explica a pergunta.',
      'Cada problema entra em uma pergunta só: a do local onde foi visto.',
      'QR code da unidade: se a loja tiver o QR do app colado, aponte a câmera do celular para ele. O app abre a "Nova avaliação" já com o estabelecimento e a unidade escolhidos; confira o checklist e a data e toque em Começar. Se você não tiver entrado no app, ele pede o usuário e a senha antes e depois segue para a avaliação.',
    ] },
    { titulo: 'Não conformidade', blocos: [
      'Ao marcar NC, aparecem: descrição (obrigatória), área/local onde foi visto, fotos, ação corretiva e plano de ação (estes últimos opcionais).',
      'A área serve para o relatório agrupar os problemas por local da loja.',
      'Frases prontas: embaixo da descrição aparecem as descrições já usadas nesta mesma pergunta em outras avaliações (as mais usadas primeiro, até 5). Toque numa para usar e depois ajuste o texto ao que viu hoje. Se a descrição já tiver texto, a frase entra numa linha nova. Elas aparecem a partir da segunda vez que a pergunta for não conforme.',
      'Plano de ação: marque "Abrir plano de ação" e informe o prazo e o responsável. Na próxima visita, o ponto volta com o prazo; se ele já passou, aparece "prazo vencido" (na página Visita anterior e no relatório). Em Evolução dá para ver os prazos da última visita a qualquer momento.',
    ] },
    { titulo: 'Pontos da visita anterior (reincidência)', blocos: [
      'Ao começar uma avaliação, as não conformidades e as observações gerais da última avaliação fechada da mesma unidade (mesmo checklist) aparecem numa página "Visita anterior", antes da seção 1. A NC da visita anterior aparece também dentro da própria pergunta.',
      'Para cada ponto, marque:',
      ['Persiste: o problema continua. A pergunta já vira Não conforme nesta avaliação, com a descrição e a área da visita anterior (mude o texto se algo mudou); a observação é copiada para as observações gerais. Sai no relatório marcado como REINCIDENTE.', 'Resolvida: o problema foi corrigido.', 'Não verificada: não deu para conferir. O ponto volta de novo na próxima visita.'],
      'Tocar de novo na mesma situação desmarca. O que ficar sem marcação vira "Não verificada" ao fechar.',
      'Se a pergunta for respondida como Conforme depois de marcar "Persiste", o ponto passa sozinho para "Resolvida".',
      'No relatório entra a parte "Acompanhamento da visita anterior", com a situação de cada ponto; o que persiste e é não conformidade aponta para o número da pergunta no relatório descritivo.',
      'Observações positivas (ex.: "equipe atenciosa") também voltam: marque Resolvida ou Não verificada.',
      'Se o ponto tinha plano de ação, aparece o prazo e o responsável. Prazo que já tinha passado na data desta visita aparece em vermelho como "prazo vencido", e um aviso no alto da página diz quantos são.',
    ] },
    { titulo: 'Fotos', blocos: [
      'Na não conformidade e na observação geral: "📷 Câmera" abre a câmera dentro do app para tirar a foto na hora; "🖼 Galeria" escolhe fotos já tiradas (várias de uma vez). Pode pôr quantas fotos quiser.',
      'Na câmera, toque em "Tirar foto" quantas vezes precisar (cada foto é guardada na hora) e depois em "Concluir". Na primeira vez o celular pede permissão para usar a câmera: toque em permitir.',
      'Se precisar de zoom ou flash: toque em "Usar a câmera do celular". Se aparecer aviso de falta de memória, tire a foto pelo celular e anexe pela "Galeria".',
      'O app reduz a foto antes de guardar, para não pesar no celular nem demorar para enviar.',
      'Toque na miniatura para ver grande; o "×" tira a foto da avaliação.',
      'Marcar na foto: toque no lápis (✎) no canto da miniatura, ou abra a foto e toque em "✎ Marcar na foto". Escolha Círculo, Retângulo ou Seta e arraste o dedo sobre o problema. "Desfazer" tira a última marca; "Limpar" tira todas. Toque em "Aplicar".',
      'A foto marcada é a que sai no relatório. O lápis fica vermelho nas fotos marcadas. Dá para abrir de novo e corrigir as marcas; se aplicar sem nenhuma marca, volta a foto original. A original também fica guardada no Drive.',
      'Sem internet, a foto fica guardada no aparelho e é enviada depois, junto com as respostas. As fotos vão para a pasta "Checklists - fotos" no Google Drive do administrador, uma pasta por avaliação.',
    ] },
    { titulo: 'Observações gerais', blocos: [
      'É a última página da avaliação. Serve para pontos que não estão no checklist.',
      'Cada observação tem área, descrição (obrigatória), fotos e recomendação. Não entra na nota; sai no relatório separada por área.',
    ] },
    { titulo: 'Assinaturas', blocos: [
      'No fim da página de observações gerais há dois quadros para assinar com o dedo:',
      ['Quem avaliou: a sua assinatura. Sai no fim do relatório, em cima do seu nome. O botão "Usar a da minha última avaliação" copia a assinatura que você fez na avaliação anterior, para não precisar assinar toda vez.', 'Responsável pelo estabelecimento (opcional): a pessoa da loja assina e informa nome e cargo. Sai ao lado da sua.'],
      '"Limpar assinatura" apaga para assinar de novo. Faça antes de fechar a avaliação: depois de fechada, não dá mais para mudar. Ao fechar, o app avisa se falta alguma assinatura (não impede de fechar).',
    ] },
    { titulo: 'Ver a nota antes de fechar', blocos: [
      'A nota aparece no alto durante toda a avaliação.',
      'Para ver o relatório sem fechar: vá à última página (Observações gerais) e toque em "Prévia do relatório", no fim dela. A capa avisa que é prévia. "◀ Voltar" retorna à avaliação.',
      'Avaliação aberta em outro aparelho: toque nela em Início e em "Só ver"; aparecem a nota por seção e a prévia do relatório.',
    ] },
    { titulo: 'Salvar, sair e fechar', blocos: [
      'Tudo é salvo sozinho a cada toque. "Salvar e sair" volta ao Início; a avaliação fica em "Em andamento".',
      'Para terminar, vá à última página e toque em "Fechar avaliação". O app mostra o que falta (por exemplo, NC sem descrição) e leva até lá.',
      'Depois de fechada, a avaliação não pode mais ser alterada.',
      'Excluir: avaliação começada por engano ou repetida pode ser excluída enquanto está em andamento. Abra a avaliação e toque em "Excluir" (no alto, embaixo de "Salvar e sair"); o app pede confirmação. Ela some do app em todos os aparelhos. Avaliação fechada não pode ser excluída.',
    ] },
    { titulo: 'A nota', blocos: [
      'O app mostra sempre duas notas:',
      ['Com peso: soma dos pesos dos itens conformes ÷ soma dos pesos dos itens avaliados. Pesos: Leve 1, Moderado 2, Grave 4, Gravíssimo 8.', 'Sem peso: itens conformes ÷ itens avaliados.'],
      'Não aplicável e não avaliado ficam fora da conta.',
      'Classificação: até 49,99% Crítico; até 69,99% Baixo; até 89,99% Médio; 90% ou mais Alto.',
      'Se houver item grave ou gravíssimo não conforme, a classificação fica no máximo em Médio (a nota em % não muda).',
    ] },
    { titulo: 'Relatório em PDF', blocos: [
      'Ao fechar a avaliação, a tela de resultado mostra o botão "Salvar e enviar relatório". Ele também aparece ao abrir uma avaliação fechada em Início. Com a avaliação ainda aberta, o botão se chama "Prévia do relatório" e a capa avisa que é prévia.',
      'O relatório tem: capa com o logo do estabelecimento e as duas notas (com e sem peso), a nota por seção, o acompanhamento dos pontos da visita anterior, o "Relatório descritivo" (as não conformidades e as observações gerais juntas, com cada área como título; cada linha traz o número da pergunta, ou um marcador na observação geral, a sua descrição, o selo "REINCIDENTE · desde DD/MM/AAAA" quando for o caso, a ação corretiva, o plano de ação e o comentário se preenchidos, e as fotos logo abaixo), e no fim o nome de quem avaliou e a assinatura do responsável. Os itens não avaliados não saem no relatório.',
      'O app monta o PDF sozinho (leva alguns segundos; o andamento aparece no alto). Quando aparece "PDF pronto", os botões liberam.',
      '"Salvar PDF": o arquivo vai para a pasta Downloads. O nome já vem pronto (ex.: Relatório 27.11.26 O Pão Loja 01.pdf).',
      '"Enviar por WhatsApp ou e-mail" (celular): abre a lista do aparelho já com o PDF anexado. Escolha WhatsApp, e-mail, Google Drive etc. e a conversa ou o destinatário.',
      'No computador que não tem essa lista, aparecem "Enviar por e-mail" e "Enviar por WhatsApp": o app salva o PDF em Downloads e abre o e-mail (já com o e-mail do cliente, se estiver no cadastro da unidade) ou o WhatsApp; aí é só anexar o arquivo.',
      'Foto tirada em outro aparelho e ainda não enviada aparece como "não disponível".',
      'No PDF, as páginas são imagens: o texto não pode ser selecionado nem copiado.',
    ] },
    { titulo: 'Evolução da unidade', blocos: [
      'O link "Evolução", no topo, mostra como cada unidade está indo de uma visita para outra. Só entram avaliações fechadas.',
      'A lista mostra cada unidade com a nota da última visita e a diferença para a anterior (▲ subiu, ▼ caiu, em pontos).',
      'Tocando numa unidade aparecem:',
      ['Nota de cada visita, com barra colorida pela classificação (toque numa visita para abrir).', 'Nota por seção nas últimas 5 visitas, para ver onde melhorou ou piorou.', 'Problemas que mais se repetem: perguntas que foram não conformes em mais de uma visita, e em quantas.', 'Planos de ação da última visita, com o prazo: vencido há X dias, vence hoje, faltam X dias ou sem prazo.'],
      'Serve também para mostrar ao cliente a evolução da loja.',
      'Relatório de evolução (PDF para o cliente): na tela da unidade, toque em "Relatório de evolução (PDF para o cliente)". O PDF tem capa com o logo, a nota da última visita e quanto subiu ou caiu, a nota de cada visita com barra, a nota por seção nas últimas 5 visitas, os problemas que mais se repetem e os planos de ação da última visita com a situação dos prazos no dia em que o PDF foi feito. "Salvar PDF" e "Enviar" funcionam como no relatório da avaliação.',
    ] },
    { titulo: 'Internet e sincronização', blocos: [
      'O app funciona sem internet. Tudo fica guardado no aparelho e é enviado quando a internet volta.',
      'No topo aparece a situação:',
      ['Sincronizado: está tudo no servidor.', '"3 a enviar": há coisas esperando para subir.', 'Sem conexão: sem internet; continua salvando no aparelho.', 'Entre de novo para enviar: você entrou sem internet; saia e entre de novo com internet.', '"1 não enviado": o servidor recusou algo. Toque para ver o motivo.'],
      'Ao sair do app, o que não foi enviado continua guardado e sobe na próxima entrada com internet.',
      'No alto de cada avaliação aparece "✓ Tudo enviado ao servidor" ou "↑ Falta enviar" (as respostas e/ou as fotos). O mesmo aviso aparece na tela de resultado.',
      '"Salvar e sair" tenta enviar na hora. Se ainda faltar algo, o app avisa antes de sair. No Início também aparece um aviso enquanto houver coisas deste aparelho sem enviar, com o botão "Enviar agora".',
      'Enquanto aparecer "Falta enviar", não apague os dados do navegador nem desinstale o app: o que não subiu existe só naquele aparelho.',
    ] },
    { titulo: 'Começar num aparelho e terminar em outro', blocos: [
      'A avaliação aberta aparece em "Em andamento" nos outros aparelhos do mesmo usuário, com a etiqueta "aberta em outro aparelho".',
      'Antes, se puder, confira no aparelho anterior se a avaliação mostra "✓ Tudo enviado ao servidor".',
      'Abra e toque em "Continuar neste aparelho" (precisa de internet). O outro aparelho passa a só visualizar.',
      'Se o aparelho anterior tinha respostas ainda não enviadas, elas entram quando ele se conectar. Numa pergunta respondida nos dois, vale a do aparelho atual.',
    ] },
    { titulo: 'Perfis e empresas', admin: true, blocos: [
      'Quando a separação por empresa está ligada, cada pessoa vê só o que é da própria empresa (o estabelecimento): unidades, checklists liberados e avaliações. O servidor bloqueia o resto.',
      ['Avaliador: preenche as avaliações da empresa e vê a Evolução dela.', 'Administrador da empresa: além disso, cria e desativa usuários da própria empresa, troca senhas e cuida das unidades e áreas (inclusive o QR code) e cria checklists só da empresa.', 'Geral (o responsável pelo app): vê tudo; é o único que altera estabelecimentos e os checklists dele, escolhe quais checklists cada empresa usa e liga cada usuário a uma empresa.'],
      'Usuário sem empresa não recebe dados.',
    ] },
    { titulo: 'Estabelecimentos, checklists e cópia (responsável pelo app)', geral: true, blocos: [
      'Ligar um usuário a uma empresa: Cadastros > Usuários > "Editar". Liberar checklists para uma empresa: Cadastros > Unidades e áreas > "Editar" ao lado do estabelecimento e marcar os checklists que ela usa. As duas opções aparecem com a separação ligada. O aparelho da pessoa se ajusta na próxima sincronização.',
      'Logo: em Editar estabelecimento, "Escolher logo". O app corta as sobras em volta, reduz a imagem e guarda junto com o cadastro; o logo sai na capa e no alto de cada página do relatório.',
      'Checklists: em Cadastros > Checklists, "Editar" abre o checklist para mudar o nome, a orientação do início, a trava em Médio, as seções e as perguntas (texto, peso, ajuda, obrigatória). Use ▲ ▼ para mudar a ordem, "Seção" para passar a pergunta para outra seção, "＋ Pergunta nesta seção" e "＋ Seção" para acrescentar, e "Remover" para tirar. Toque em "Salvar checklist" no fim.',
      'Os números das perguntas são refeitos pela ordem ao salvar. A reincidência e a Evolução continuam reconhecendo a mesma pergunta, mesmo que o número mude. Se um texto de ajuda cita o número de outra pergunta (ex.: "vai no 4.03"), confira depois de mudar a ordem.',
      'Se sair do editor sem salvar, as mudanças ficam guardadas naquele aparelho: ao abrir de novo, você continua de onde parou (ou toca em "Descartar e voltar ao que está salvo").',
      'Avaliações já começadas guardam a versão com que foram abertas; as novas usam a versão salva.',
      '"＋ Novo checklist" cria um do zero. "Duplicar" cria uma cópia para servir de base a outro (precisa de outro nome; a reincidência não passa de um checklist para outro). "Baixar" salva o checklist num arquivo; "Importar arquivo" traz um checklist de um arquivo.',
      'Cópia de segurança: em Cadastros > Cópia de segurança. "Baixar cópia completa" salva um arquivo com os cadastros, os checklists e todas as avaliações (sem senhas e sem fotos, que já ficam no Drive). As duas planilhas (.csv) abrem no Excel: uma linha por avaliação e uma linha por não conformidade ou observação. Faça uma vez por mês; o Início avisa quando passar de 30 dias. Guarde o arquivo fora do celular (computador, pen drive ou e-mail).',
      'Recuperar dados a partir da cópia não é feito pelo app: é um trabalho à parte, para não apagar nada da planilha por engano.',
    ] },
    { titulo: 'Checklists da empresa (administrador)', admin: true, blocos: [
      'Em Cadastros > Checklists, "＋ Novo checklist" cria um checklist só da sua empresa. "Duplicar" num checklist do consultor faz uma cópia da empresa, que você pode mudar; o original não muda.',
      'Só os checklists da própria empresa podem ser editados ou desativados. Use ▲ ▼ para mudar a ordem, "＋ Pergunta nesta seção" e "＋ Seção" para acrescentar, e toque em "Salvar checklist" no fim. O novo já aparece na "Nova avaliação".',
    ] },
    { titulo: 'Unidades e usuários (administrador)', admin: true, blocos: [
      'Unidades e áreas: em Cadastros > Unidades e áreas ficam o estabelecimento e suas unidades. Em cada unidade, as áreas (uma por linha) são os locais da loja que aparecem na NC e organizam o relatório.',
      'Área nova (ex.: mais um depósito): Editar a unidade > acrescente uma linha em Áreas e salve. Ela aparece também nas avaliações que já estão abertas.',
      'QR code da unidade: em Cadastros > Unidades e áreas, toque em "QR code" ao lado da unidade e em "Baixar imagem para imprimir". A imagem (nome do estabelecimento, unidade e o QR) vai para Downloads; imprima e cole na loja. O QR não muda com o tempo: só precisa de um novo se a unidade for apagada e cadastrada outra vez. Quem ler o QR continua precisando de usuário e senha do app.',
      'Usuários: crie avaliadores (preenchem checklists) e administradores. "Trocar senha" cria uma senha nova. "Desativar" corta o acesso em todos os aparelhos; nada do que a pessoa fez é apagado.',
      'Tudo o que é cadastrado aqui desce sozinho para os outros aparelhos.',
    ] },
    { titulo: 'Problemas comuns', blocos: [
      ['O app não mostra a novidade: abra com internet, feche e abra de novo.', 'Errei numa avaliação fechada: não dá para mudar; anote numa observação na próxima visita ou fale com o administrador.', 'Foto aparece como "sem foto aqui": ela ainda não foi enviada pelo aparelho que a tirou.'],
    ] },
  ];

  App.registrar('ajuda', () => {
    const admin = Dados.ehAdmin();
    const secoes = SECOES.filter((s) => (!s.admin || admin) && (!s.geral || Dados.veTudo()));
    return h('div', { class: 'pagina estreita ajuda-app' },
      h('h1', null, 'Ajuda'),
      h('nav', { class: 'cartao indice-ajuda' }, h('ol', null, secoes.map((s, i) =>
        h('li', null, h('a', { href: '#', onclick: (e) => { e.preventDefault(); document.getElementById('ajuda-' + i).scrollIntoView({ behavior: 'smooth' }); } }, s.titulo))))),
      secoes.map((s, i) => h('section', { class: 'cartao', id: 'ajuda-' + i },
        h('h2', null, s.titulo),
        s.blocos.map((b) => (Array.isArray(b) ? h('ul', null, b.map((x) => h('li', null, x))) : h('p', null, b))))),
      h('div', { class: 'botoes' }, h('button', { class: 'btn secundario', onclick: () => history.length > 1 ? history.back() : App.ir('#/inicio') }, 'Voltar')));
  }, { publica: true });
})();
