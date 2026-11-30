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
dos emails de faturas das 3 contas), lê com IA as que faltam, e copia para a pasta do mês **da data da fatura** só as da
Pereira & Cruz (NIF do comprador 501311637, ou o nome se não houver NIF) — `destinoCopia`. Não copia de novo o que já foi
copiado (`copiados` do mês), um ficheiro com o mesmo nome, nem um documento já lido na pasta com o mesmo fornecedor e nº.
Se a pasta do mês não existir, cria-a dentro de `PASTA_MAE` com o nome do mês em minúsculas («novembro»). O ficheiro
copiado entra logo na lista da pasta já lido (não gasta outra leitura). Âmbito Google: `…/auth/drive` (ler e gravar).
Os emails vêm dos últimos N dias configurados em Emails de encomendas (máx. 90).
