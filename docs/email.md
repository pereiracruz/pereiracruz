# Emails de encomendas (IMAP)

A função do servidor **email-encomendas** vai à caixa de correio (a mesma que o Thunderbird lê) e recolhe os emails de
encomendas com anexo Excel, PDF ou imagem. **Só lê**: abre a pasta em modo de leitura, não marca como lido, não move e
não apaga. No Thunderbird fica tudo como estava.

## Como funciona
- Página **Emails de encomendas** (menu Fichas de produção). Com a aplicação aberta, verifica sozinha ao entrar e de
  10 em 10 minutos. O botão **Ver emails novos** verifica na hora.
- Cada email novo que passa nos filtros fica em **Por tratar**, com os anexos guardados no servidor (bucket
  `documentos`, pasta `email/`). Aparece também no sino e no menu.
- **Criar encomenda** abre a Nova encomenda com os anexos já carregados (Excel lido diretamente; PDF lido com IA).
  Ao criar, o email passa a **Tratado** e fica ligado à encomenda. **Ignorar** tira-o da lista.
- Cada chamada trata no máximo 4 emails novos (limites do Supabase); a aplicação repete sozinha até não haver mais.

## Anexos
- Guardam-se todos os anexos do cliente, um a um (o email pode ter mais de 15 MB): **PDF, Excel e imagens** (a IA lê),
  os restantes (ex.: **moldes DXF**) só para descarregar — aparecem a cinzento, com a indicação de que a IA não os lê.
- **Zips** abrem-se no servidor: cada ficheiro lá dentro passa a ser um anexo, com a origem (ex.: «Projeto.zip › Moldes»).
  O lixo do Mac (`__MACOSX`, `._…`, `.DS_Store`) e os ficheiros dos programas de email (`ATT00001.htm`, `smime.p7s`,
  `winmail.dat`) ficam de fora. Zips dentro de zips ficam inteiros. Nomes com acentos de zips feitos no Mac são corrigidos.
- **Aos poucos**: o Supabase só dá ~2 s de processador por chamada, por isso os anexos não se descarregam na verificação.
  O email entra logo (com «Anexos por recolher») e a aplicação chama a ação `rebuscar` várias vezes até terminar: cada
  chamada trata um ficheiro pesado ou vários pequenos (até 6 MB); um zip é guardado inteiro numa pasta temporária e
  depois cada ficheiro lá dentro é tirado com a descompressão nativa (sem bibliotecas). Um ficheiro que falhe 2 vezes
  passa a «não guardado», para a recolha nunca ficar presa. Cada recolha grava numa pasta própria (`email/<id>/<pasta>/`)
  e nunca regrava ficheiros (o bucket só deixa criar). O estado fica no próprio email (campo `recolha`).
- Limites: 30 MB por ficheiro; por zip, até 300 ficheiros e 150 MB descomprimidos. O que passa disso aparece em
  **«Não guardados (abrir no Thunderbird)»**, com o nome, o tamanho e o motivo — nunca desaparece sem aviso.
- **Buscar anexos outra vez** (em cada email): volta à caixa de correio (só leitura) e recolhe de novo os anexos com estas
  regras — para emails recolhidos antes de a aplicação abrir zips, ou se algum falhou. Substitui a lista e apaga do
  servidor os ficheiros antigos desse email. Depois, «Ler outra vez» para a IA ler os anexos novos. Se o email já foi
  movido ou apagado no Thunderbird, avisa que não o encontrou.
- As regras estão em `src/lib/anexosEmail.ts`, copiadas para a função (o teste `anexos-email.spec.ts` garante que são iguais).

## Filtros (na própria página, «Filtros e ligação»)
- **Remetentes**: partes do endereço ou do nome (ex.: `whitecotton`, `@cliente.pt`).
- **Palavras no assunto**: ex.: `encomenda`, `order`, `pedido`.
- **Palavras no texto da mensagem** (pesquisa feita pelo servidor de email): só as inequívocas, ex.: `encomenda`, `tech pack`. Palavras comuns («pedido», «project» — está no nome Pereira's Project) trazem emails a mais.
- **Dias**: só procura nos últimos N dias (1 a 90; por omissão 14).
- Um email entra se tiver anexo útil (Excel, PDF ou zip) **e** coincidir com um remetente **ou** uma palavra. Sem filtros, entram todos
  os emails com anexo útil.

## Instalar (uma vez)
1. **Dados do servidor**: no Thunderbird, **Definições da conta → Definições do servidor**: nome do servidor (IMAP),
   porta (normalmente 993, SSL/TLS) e nome de utilizador.
2. **Palavra-passe**: se o fornecedor permitir, criar uma **palavra-passe de aplicação** só para isto
   (Gmail e Microsoft 365 exigem-na quando há verificação em dois passos).
3. Supabase → **Edge Functions → Secrets**, uma série por conta (até 9 contas):

   | | 1.ª conta | 2.ª conta | 3.ª conta |
   |---|---|---|---|
   | Servidor | `EMAIL_IMAP_HOST` | `EMAIL_2_IMAP_HOST` | `EMAIL_3_IMAP_HOST` |
   | Utilizador | `EMAIL_USER` | `EMAIL_2_USER` | `EMAIL_3_USER` |
   | Palavra-passe | `EMAIL_PASSWORD` | `EMAIL_2_PASSWORD` | `EMAIL_3_PASSWORD` |
   | Porta (só se não for 993) | `EMAIL_IMAP_PORT` | `EMAIL_2_IMAP_PORT` | `EMAIL_3_IMAP_PORT` |
   | Pasta (só se não for INBOX) | `EMAIL_PASTA` | `EMAIL_2_PASTA` | `EMAIL_3_PASTA` |

   Se uma conta falhar, as outras são lidas na mesma e o erro aparece na página.

   **Gmail** (ex.: 4.ª conta, `pereiracruz.lda@gmail.com`): `EMAIL_4_IMAP_HOST` = `imap.gmail.com`, `EMAIL_4_USER` = o
   endereço Gmail, `EMAIL_4_PASSWORD` = palavra-passe de aplicação (Conta Google → Segurança → Verificação em dois passos →
   Palavras-passe de aplicações; 16 letras, sem espaços), `EMAIL_4_SMTP_HOST` = `smtp.gmail.com` (para responder).
   No Gmail: Definições → Encaminhamento e POP/IMAP → IMAP ativo. A pasta por omissão é a Caixa de entrada (INBOX).
4. Supabase → **Edge Functions → Deploy a new function → Via Editor**, nome **email-encomendas**, colar
   `supabase/functions/email-encomendas/index.ts` → **Deploy**.
5. No site: **Emails de encomendas → Filtros e ligação → Testar ligação ao email**, preencher os filtros e
   **Guardar filtros**; depois **Ver emails novos**.

## Dados
- Tabela `documentos`, coleção `emails` (um registo por email: remetente, assunto, data, texto, anexos, estado) e
  `configuracao/email` (filtros). Não entram nas cópias de segurança; os anexos ficam no bucket.

## Responder a partir da aplicação
- Botão **Responder** em cada email: a resposta sai da conta onde o email chegou, só para o remetente (ou o
  «Responder para» do email), com o assunto «RE: …», ligada à conversa (In-Reply-To / References), com a assinatura
  dessa conta e o email original citado. Fica uma cópia na pasta **Enviados** da conta (aparece no Thunderbird) e o
  registo da resposta no próprio email.
- **Assinaturas** (Filtros e ligação → Assinaturas das respostas): nome do remetente, texto e imagem por conta. A imagem
  fica no bucket (`assinaturas/`) e vai embutida no email.
- **Nome da conta** (no mesmo cartão): como a conta aparece na aplicação (ex.: «Contabilidade»); guarda-se com a assinatura.
- **Remover conta** (no mesmo cartão, confirmar escrevendo REMOVER): para contas que deixaram de ser lidas (os segredos
  `EMAIL_N_…` já foram trocados ou apagados no Supabase). Apaga o nome e a assinatura guardados e tira o cartão da página
  (`contasRemovidas` em `configuracao/email`); os emails já recebidos ficam como estão e a imagem fica no bucket. Fica no
  registo de atividade. Voltar atrás: se chegar de novo um email por tratar por essa conta, o cartão reaparece; dar-lhe
  nome e guardar tira-a da lista das removidas. Remover o cartão **não** deixa de ler a caixa: isso faz-se nos segredos.
- **Servidor de envio**: por omissão o mesmo do IMAP, porta 465 (SSL/TLS), mesmo utilizador e palavra-passe. Se for
  diferente: `EMAIL_SMTP_HOST` / `EMAIL_SMTP_PORT` (e `EMAIL_2_SMTP_HOST`, …). O Supabase bloqueia a porta 587.

## Emails de pedidos (Pré-orçamentação → Emails de pedidos)
- A mesma verificação das caixas também apanha **pedidos de preço / cotação** de produção ou amostra (tipo `pedido`), com ou sem anexo.
- Palavras no assunto (por omissão): pedido, cotação, orçamento, preço, price, quotation, quote, RFQ, costing, amostra, sample, devis, presupuesto…;
  no texto: pedido de cotação/orçamento/preço/amostra, preço, qual o preço, quanto custa, best price, target price, please quote, request for quotation…
  Editáveis em «Filtros e ligação» da página (guardadas em `palavrasPedidos` / `palavrasPedidosTexto`).
- **Excluir:** assuntos com fatura, invoice, liquidação, pagamento, recibo, documentação, apoios, newsletter, promoção, status update… nunca são pedidos (`palavrasPedidosExcluir`); os que já estavam por tratar passam a ignorados na verificação seguinte desta página.
- Se o assunto tiver uma palavra de encomenda «forte» (as de encomenda que não são de pedido, ex.: encomenda, order) e um Excel/PDF, fica como encomenda.
- Ao verificar a partir desta página, os emails antigos guardados como encomenda (sem encomenda criada e não tratados) que tenham estas palavras passam para pedidos (por tratar).
- **Ligação IMAP fechada pelo servidor sem aviso** (`UnexpectedEof … TLS close_notify` nos registos): a função ouve o erro
  do ImapFlow e as rejeições soltas, em vez de rebentar a meio do pedido (antes aparecia «s.json is not a function»).
- **Encomendas sem anexo:** entram também os emails sem Excel/PDF cujo assunto tenha uma palavra de encomenda que não seja
  de pedido de preço (ex.: «encomenda», «order») e nenhuma palavra de fatura. Sem ficheiros, a encomenda cria-se com
  «Ler com IA» → «Criar encomenda» (a IA lê o texto do email). Respostas «Re: encomenda…» sem anexo também entram: «Ignorar».
- **Recolha de anexos e limite de processador (erro 546, «CPU Time exceeded»):** cada ficheiro marca uma tentativa antes de ser
  tratado (também os pequenos) e à 2.ª falha passa a «não guardado»; cada chamada trata até 3 MB. A aplicação repete o passo
  (também o primeiro) até 4 falhas seguidas, com 1,5 s de intervalo.
