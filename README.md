# App de checklists

Plataforma leve de checklists de boas práticas: preenchimento por toques no celular, funciona sem internet, nota com peso por item, não conformidades por área e observações gerais.

## Como está organizado

| Caminho | Para que serve |
|---|---|
| `web/` | O app (HTML, CSS e JavaScript puros, sem instalação). É o que vai para o endereço público. |
| `web/js/nota.js` | Conta da nota, progresso e o que impede fechar (funções puras) |
| `web/js/db.js` | Banco do aparelho (IndexedDB): tudo fica salvo no celular, com ou sem internet |
| `web/js/dados.js` | Login (senha com PBKDF2 + sal; servidor guarda só o verificador), sessão, gravação com autoria |
| `web/js/config.js` | Endereço do servidor (Apps Script). Vazio = app só no aparelho |
| `web/js/servidor.js`, `web/js/sinc.js` | Conversa com o servidor e fila offline (envia o que mudou, recebe o que mudou) |
| `servidor/Codigo.gs` | Servidor: Google Apps Script dentro da planilha "Checklists - dados" |
| `servidor/PASSO_A_PASSO.md` | Como criar a planilha e publicar o script |
| `web/js/telas.js`, `visita.js`, `cadastros.js` | Telas |
| `web/js/editor-modelo.js` | Editor de checklist (seções, perguntas, pesos, ordem); identidade fixa de cada pergunta |
| `web/js/evolucao.js` | Evolução da unidade (notas por visita, por seção, problemas repetidos, planos de ação) e o relatório de evolução em PDF |
| `web/js/qrcode.js` | Gerador de QR code (QR da unidade, em Cadastros) |
| `web/js/copia.js` | Cópia de segurança (.json completo e planilhas .csv) |
| `web/js/historico.js` | Pontos da visita anterior (persiste / resolvida / não verificada) e reincidência |
| `web/js/relatorio.js`, `web/css/relatorio.css`, `web/js/pdf.js` | Relatório em páginas A4; o próprio app monta o PDF (cada página vira imagem) |
| `web/sw.js` | Modo offline (trocar `VERSAO` a cada publicação) |
| `modelos/` | Modelos de checklist e cadastros de exemplo (ficam só no computador) |
| `ferramentas/modelo_para_excel.py` | Gera a planilha de revisão a partir de um modelo |
| `testes/` | Como testar localmente; `app-teste.html` roda o app com o `Codigo.gs` numa planilha falsa |

## Testar no computador

Na pasta do projeto:

```
python -I -m http.server 8090 --bind 127.0.0.1
```

Abrir `http://localhost:8090/web/`. No primeiro acesso, criar o administrador; em Início, "Carregar exemplo do O Pão" (só funciona no computador). No localhost o modo offline fica desligado para as mudanças aparecerem na hora (`?offline=1` liga).

## Ideias não feitas (só se o Marcelo pedir)

- Painel por loja.
- Dispensado em 28/11/2026: anexos (PDF ou documento junto da avaliação).
- Dispensados em 27/11/2026: ajuda por pergunta, envio automático por e-mail pelo servidor, logo/assinatura do Marcelo no relatório.
