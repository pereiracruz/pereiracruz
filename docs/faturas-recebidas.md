# Faturas recebidas (compras) e e-Fatura

Página **Financeiro → Faturas recebidas** (`src/pages/FaturasRecebidas.tsx`, `src/lib/faturasRecebidas.ts`).

- **Entrada:** emails das contas ligadas classificados como fatura pela função `email-encomendas` (palavras no assunto:
  fatura, factura, invoice, recibo, nota de crédito…; no texto: recibo verde, fatura-recibo, segue a fatura…; com anexo
  PDF/Excel) e ficheiros carregados na página (PDF/imagem, bucket `faturas/`).
- **Ler e verificar:** a função `ler-documento` (tipo `fatura`) lê tipo de documento, nº, datas, NIF do fornecedor e do
  cliente, IVA por taxa, totais, retenção e valor a pagar. A aplicação procura o registo no e-Fatura do TOConline
  (`document_associations`, função `toconline`, só leitura) das duas empresas, pelo NIF do fornecedor e pelo nº (ou data
  e total), e confere: contas do documento, IVA × taxa, isenção, nº, data, total, IVA, empresa; nos recibos verdes,
  retenção (valor e taxa) e data de vencimento.
- **Criar e associar:** não existe na API do TOConline (é um pedido interno da sessão do browser,
  `/rus/purchases/efatura/<id>/create`). Faz-se no TOConline (Compras → e-Fatura → registo → Ações → Criar e associar),
  conferindo «Vence a» e «Total Ret.», e carregando o PDF em «Anexos». Depois marca-se «Lançada» na aplicação (se o
  registo já estiver associado, a verificação marca-a sozinha).
- **Ler e verificar todas** (ao lado de «Ver emails»): lê e confere, uma de cada vez, todas as faturas por lançar que ainda
  não foram verificadas (das mais antigas para as mais recentes; `faturasPorVerificar`). Um erro não pára as outras;
  no fim mostra quantas ficaram verificadas, quantas prontas a lançar e o primeiro erro. O botão passa a «Parar» enquanto corre.
- **Lançar (caixa de confirmação):** aparece nas faturas sem diferenças com o registo do e-Fatura por associar
  (`situacaoConferencia` = «pronta» ou «confirmar»). Passo 1: caixa «Confirma os dados desta fatura?» com empresa,
  fornecedor, documento, data, IVA por taxa, totais e, se houver, retenção, valor a pagar e vencimento (`dadosParaLancar`),
  mais os pontos a confirmar → «Confirmo — abrir o e-Fatura» (fica no registo de atividade). Passo 2: fazer «Criar e
  associar» no TOConline e carregar em «Já associei»: a aplicação volta a consultar o e-Fatura e marca «Lançada» se o
  registo já estiver associado; se não, avisa e deixa «Marcar como lançada mesmo assim». A aplicação nunca cria a
  compra pela API (ficaria finalizada e sem ligação ao e-Fatura, com risco de duplicar).
- **Confirmar uma a uma depois de «Ler e verificar todas»:** no fim, abre-se a caixa de confirmação para cada fatura que
  pode ser associada (`filaParaLancar`: registo do e-Fatura encontrado e por associar), primeiro as que batem certo,
  depois as com pontos a confirmar e por fim as com diferenças («Fatura 2 de 5»; «Não associar — seguinte»; «Parar»).
- **Com diferenças** (ex.: só a data): o botão «Lançar» também aparece; a caixa diz o que está errado
  (`tituloConfirmacao`: «A data está diferente do e-Fatura. Quer associar na mesma?»), mostra documento × e-Fatura e o
  botão passa a «Associar na mesma — abrir o e-Fatura» (fica no registo de atividade com os campos diferentes).
  Sem registo no e-Fatura, «Lançar» pergunta «Não está no e-Fatura. Quer marcar como lançada na mesma?» (abrir o
  e-Fatura ou marcar). Depois de lida, o botão «Lançada» da linha dá lugar a «Lançar» (que abre sempre a caixa).
- Estados guardados em `documentos/faturasRecebidas`.

## Por mês
Separadores por mês no topo, como no Bizdocs (`src/lib/mesesFaturas.ts`): o mês atual e todos os meses com faturas, o
mais recente primeiro, mais «Todos». O mês é a **data da fatura** (lida com IA); as ainda não lidas contam pelo dia em
que chegaram. Abre no mês mais recente com faturas. Os separadores «Por lançar / Lançadas / Ignoradas» contam só o mês
escolhido; «Ler e verificar todas» continua a tratar todas as por verificar, de todos os meses.
