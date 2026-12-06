# Ligar o app à planilha do Google (passo a passo)

Tempo: uns 15 minutos. Tudo na sua conta Google, sem custo. Você faz uma vez só.

O que vai existir no fim: uma planilha **Checklists - dados** no seu Google Drive, com um "script" (programa) dentro dela. O app conversa com esse script para guardar usuários, cadastros e avaliações. As pessoas não usam conta Google: entram com usuário e senha do próprio app.

---

## 1. Criar a planilha

1. Entre no Google Drive (drive.google.com) com a sua conta.
2. Clique em **Novo** > **Planilhas Google** > **Planilha em branco**.
3. No alto à esquerda, troque "Planilha sem título" por **Checklists - dados**.

## 2. Colar o programa

1. Na planilha, menu **Extensões** > **Apps Script**. Abre uma aba nova com um arquivo `Código.gs` que já tem umas linhas (`function myFunction() ...`).
2. Apague tudo o que está lá (clique dentro, **Ctrl+A**, **Delete**).
3. No seu computador, abra o arquivo `C:\Users\Marcelo\Documents\app-checklists\servidor\Codigo.gs` com o **Bloco de Notas** (botão direito > Abrir com > Bloco de Notas). **Ctrl+A**, **Ctrl+C**.
4. Volte ao Apps Script e cole (**Ctrl+V**).
5. Clique no ícone de disquete (**Salvar projeto**).
6. No alto, onde está "Projeto sem título", troque para **Checklists servidor**.

## 3. Instalar e pegar o código de instalação

1. Volte para a aba da planilha e **recarregue a página** (F5). Depois de alguns segundos aparece um menu novo: **Checklists**.
2. Clique em **Checklists** > **Instalar / mostrar código de instalação**.
3. O Google pede autorização (é normal na primeira vez):
   - **Autorização necessária** > **Continuar** > escolha a sua conta.
   - Aparece "O Google não verificou este app". Clique em **Avançado** > **Acessar Checklists servidor (não seguro)**. (Ele diz "não seguro" só porque o programa é seu e não passou pela revisão do Google.)
   - **Permitir**.
4. Clique de novo em **Checklists** > **Instalar / mostrar código de instalação**.
5. Aparece uma janela com o **CÓDIGO DE INSTALAÇÃO** (8 letras e números). **Anote**. Ele será pedido no primeiro acesso ao app. Se perder, é só clicar de novo no mesmo menu.

As abas Usuarios, Estabelecimentos, Unidades, Modelos, Visitas e Sessoes foram criadas. **Não mude nada nelas à mão.**

## 4. Publicar o script (implantar)

1. Volte para a aba do Apps Script.
2. No alto à direita: **Implantar** > **Nova implantação**.
3. Ao lado de "Selecione o tipo", clique na engrenagem > **App da Web**.
4. Preencha:
   - Descrição: `versão 1`
   - Executar como: **Eu** (seu e-mail)
   - Quem pode acessar: **Qualquer pessoa**
     (é o que permite o app falar com o script sem pedir conta Google às pessoas; quem não tem usuário e senha do app não consegue ler nem gravar nada)
5. **Implantar**. Se pedir autorização de novo, repita o item 3.3.
6. Copie o endereço que aparece em **App da Web** (começa com `https://script.google.com/macros/s/` e termina com `/exec`).

## 5. Me mandar o endereço

Cole aqui na conversa **o endereço do item 4.6**. (O código de instalação NÃO precisa me mandar: ele é seu, para digitar no app.)

Eu coloco o endereço no app, testo e publico a nova versão.

## 6. Primeiro acesso (depois que eu publicar)

1. Abra o app no **computador** (onde você já tem o O Pão cadastrado). Pode precisar fechar e abrir de novo para pegar a versão nova.
2. Aparece **Primeiro acesso**: digite o **código de instalação**, seu nome, usuário e senha. Esse passa a ser o administrador de verdade, que vale em todos os aparelhos.
3. Os cadastros que já estavam nesse computador (O Pão, unidades, checklist) sobem sozinhos para a planilha.
4. Em **Cadastros > Usuários**, crie os avaliadores. Eles entram com o usuário e senha em qualquer aparelho, e os cadastros descem sozinhos.
5. No celular: abra o app, entre com o mesmo usuário e senha do administrador.

O usuário antigo, criado só no aparelho antes do servidor, deixa de valer.

---

## Como funciona no dia a dia

- No topo do app aparece a situação: **Sincronizado**, **2 a enviar**, **Sem conexão**.
- Sem internet tudo continua sendo salvo no aparelho; quando a internet volta, envia sozinho.
- Quem entrou sem internet vê **Entre de novo para enviar**: é só sair e entrar com internet (nada se perde).
- Se o servidor recusar algo (por exemplo, avaliador tentando mudar cadastro), aparece **1 não enviado**; tocando, mostra o motivo.
- Senha errada 5 vezes seguidas: aquele usuário fica bloqueado por 15 minutos.
- Desativar um usuário em Cadastros corta o acesso dele em todos os aparelhos na próxima sincronização.
- Começou no celular e quer terminar no computador (ou o contrário)? Abra a avaliação em "Em andamento" e toque em **Continuar neste aparelho** (precisa de internet). O outro aparelho passa a só visualizar.

## Atualização das fotos (27/11/2026)

1. Abra o arquivo `servidor\Codigo.gs` no Bloco de Notas, **Ctrl+A**, **Ctrl+C**.
2. Na planilha: **Extensões > Apps Script**. Clique no código, **Ctrl+A**, **Delete**, **Ctrl+V** e salve (disquete).
3. Volte à planilha, **F5**, e clique em **Checklists > Instalar / mostrar código de instalação**. O Google pede autorização de novo (agora para o Drive): Avançado > Acessar > Permitir. Clique no menu de novo: deve aparecer "Tudo certo: abas e pasta de fotos conferidas".
4. No Apps Script: **Implantar > Gerenciar implantações** > lápis (editar) > Versão: **Nova versão** > **Implantar**. O endereço continua o mesmo.

## Se um dia eu mudar o script

Eu aviso e mando o arquivo novo. Você cola de novo (passo 2) e depois:
**Implantar** > **Gerenciar implantações** > lápis (editar) > Versão: **Nova versão** > **Implantar**.
O endereço continua o mesmo.

## Cópia de segurança

A planilha é a cópia de segurança: o Google guarda o histórico de versões (Arquivo > Histórico de versões). Não apague a planilha nem as abas.

## Ligar a separação por empresa

Fazer **nesta ordem**, e só depois que o app novo estiver publicado (versão checklists-2026-12-05-4 ou mais nova).

1. Em todos os aparelhos: abrir o app com internet, para ele se atualizar e enviar o que falta (no alto deve aparecer **Sincronizado**).
2. Colar o `servidor\Codigo.gs` novo (passo 2 acima), salvar e **Implantar > Gerenciar implantações** > lápis > Versão: **Nova versão** > **Implantar**.
3. Voltar à planilha, **F5**, menu **Checklists > Definir o usuário Geral**, digitar o SEU usuário do app e confirmar. Se o Google pedir autorização, permitir e clicar no menu de novo. **A partir daqui a separação está ligada**: os outros usuários param de ver os dados até o passo 5.
4. No app (seu usuário), **Cadastros > Unidades e áreas > Editar** em cada estabelecimento: marcar os checklists que ele usa.
5. **Cadastros > Usuários > Editar** em cada pessoa: escolher a empresa e o perfil. Quem aparece com a etiqueta **sem empresa** não vê nada.

Atenção: estabelecimento cadastrado duas vezes conta como duas empresas diferentes. Confira antes qual dos dois tem as unidades e as avaliações, ligue as pessoas a esse e não use o outro.
