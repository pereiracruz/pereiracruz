# Bizdocs (Financeiro)

Página `/bizdocs` (`src/pages/Bizdocs.tsx`, lógica em `src/lib/bizdocs.ts`). Um separador por mês, de **outubro de 2026**
até ao mês atual. Cada mês fica na tabela `documentos`, coleção `bizdocs`, id `AAAA-MM`.

1. **Lista do e-Fatura:** no Portal das Finanças, e-Fatura › Verificar faturas, com as datas do mês, guardar/imprimir em
   PDF e carregar aqui. A função `ler-documento` lê-a com o tipo `efatura` (todas as linhas: NIF e nome do emitente, nº,
   ATCUD, tipo, data, total, IVA, base, situação). Se o «Total: N» do documento não bater com as linhas lidas, avisa.
2. **Pasta do Google Drive:** colar o link da pasta do mês (outubro já vem preenchido). «Ler faturas da Drive» pede ao
   Google autorização de **leitura** do Drive (`drive.readonly`), lista os PDF e imagens da pasta (sem subpastas), guarda
   uma cópia no Storage (`bizdocs/AAAA-MM/…`) e lê cada um com IA como fatura de compra (`tipo: 'fatura'`). Ficheiros que
   não mudaram no Drive não são lidos outra vez; «Ler todas de novo» força.
3. **Cruzamento** (`cruzar`), sempre com o mesmo fornecedor (mesmo NIF; em talões sem NIF legível, uma palavra do nome em comum — `mesmoFornecedor`): nº igual (sem espaços/ATCUD, ou um a terminar no
   outro) → nº sequencial e total → total e data (estes dois assinalados a amarelo). Cada ficheiro só serve uma linha.
   Resultado: **Faltam na Drive** (no e-Fatura, sem ficheiro), **No e-Fatura e na Drive**, **Só na Drive** (e por ler/erros).

Google Cloud: o âmbito `https://www.googleapis.com/auth/drive.readonly` tem de estar no ecrã de consentimento OAuth
(ou a conta tem de ser utilizador de teste); a Google Drive API tem de estar ativa.

## Faturas que chegaram por email → Drive
Botão «Copiar faturas dos emails para a Drive» (cartão 3): junta as faturas de «Faturas recebidas» (guardadas + anexos
dos emails de faturas de todas as contas ligadas, incluindo o Gmail), lê com IA as que faltam, e copia para a pasta do mês **da data da fatura** só as da
Pereira & Cruz (NIF do comprador 501311637, ou o nome se não houver NIF) — `destinoCopia`. Não copia de novo o que já foi
copiado (`copiados` do mês), um ficheiro com o mesmo nome, nem um documento já lido na pasta com o mesmo fornecedor e nº.
Se a pasta do mês não existir, cria-a dentro de `PASTA_MAE` com o nome do mês em minúsculas («novembro»). O ficheiro
copiado entra logo na lista da pasta já lido (não gasta outra leitura) e fica com o nome **«Fornecedor - Nº fatura»**
(`nomeNaDrive`; sem fornecedor ou nº lidos, fica o nome original; se o nome já existir na pasta, « (2)»). Âmbito Google: `…/auth/drive` (ler e gravar).
Os emails vêm dos últimos N dias configurados em Emails de encomendas (máx. 90).
**Gmail só para faturas:** as contas `…@gmail.com` (ou com o segredo `EMAIL_n_SO_FATURAS=sim`) só trazem faturas e
recibos para aqui; nunca entram em Emails de encomendas nem de pedidos. Os que lá tinham entrado antes (por tratar,
sem encomenda criada) passam a «Ignorados» na verificação seguinte. `EMAIL_n_SO_FATURAS=nao` volta ao normal.
«Atualizar e ler as novas» (cartão 2) faz primeiro esta cópia dos emails e só depois lista e lê a pasta do mês
(«Ler todas de novo» não vai aos emails).

## Nomes dos ficheiros: «Fornecedor - Nº fatura»
Botão «Mudar nomes para fornecedor e nº» (cartão 2). Mostra uma prévia (`previaNomes`) com o nome atual e o novo de cada
ficheiro lido da pasta; as leituras de confiança baixa vêm desmarcadas («a confirmar»). Fornecedor = parte do nome antes
de « - », sem «Lda», «S A», «Unipessoal»… (`fornecedorCurto`); nº sem o ATCUD e com «/» trocado por «-» (`nomeFatura`).
Nunca repete um nome da pasta. Muda o nome na Drive (`mudarNomeNaDrive`, âmbito `…/auth/drive`), guarda o nome anterior
em `nomeAnterior` e acerta `lidoEm` para o ficheiro não ser lido outra vez.

**Voltar atrás:** «Repor nomes anteriores» devolve a cada ficheiro o nome que tinha.

**O que não faz:** a cópia dos emails para a Drive corre quando se carrega no botão do cartão 3 (a autorização do Google
é dada no browser, num clique); ainda não corre sozinha no servidor quando chega um email.

## Carregar Bizdocs (arquivo digital)
Cartão 4, um por mês. «Carregar Bizdocs» abre a lista das faturas da pasta da Drive do mês (`faturasDoMesBizdocs`: PDF e
imagens, por data; as já enviadas vêm desmarcadas) e envia as escolhidas para o **Bizdocs** (arquivodigital.bizdocs.mobi).
O Bizdocs não tem API: a forma oficial de carregar por outra via são as **mailboxes** — emails enviados por uma conta
registada em Configurações › Minha Empresa › Emails › «Adicionar mailbox» para `inbox.arquivodigital@bizdocs.mobi` entram
no Inbox do Bizdocs. A função `email-encomendas`, ação `bizdocs`, envia por SMTP a partir da conta escolhida (por omissão
contabilidade@; fica lembrada no browser), 5 ficheiros por email (`lotes`), com cópia em Enviados. O destino é fixo no
servidor e só aceita ficheiros do Storage em `bizdocs/`, `faturas/` ou `email/` (máx. 10 MB cada). Ficheiros sem cópia
no Storage (ex.: leitura falhou) são descarregados da Drive antes (`garantirNoStorage`). Fica registado em
`enviadosBizdocs` do mês (driveId, nome, conta, data) para não enviar duas vezes.
