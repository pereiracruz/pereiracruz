# Produção diária (folha escrita à mão → Google Sheets)

Página **Fichas de produção → Produção diária** (`src/pages/Producao.tsx`, `src/lib/producao.ts`).

- **Abre com o dia de hoje** (data do aparelho), em branco, para preencher à mão. Ao carregar uma folha, os dias lidos
  substituem as linhas vazias e o mesmo dia. Dias sem nada preenchido nunca são escritos na folha Google (apagariam o que lá está).
- **Dias não criados** (`/producao-diaria/em-falta`, `src/pages/ProducaoEmFalta.tsx`): lê as folhas de janeiro até ao mês
  atual e lista os dias úteis sem nenhuma hora preenchida (sem fins de semana, feriados nacionais — fixos, Sexta-feira Santa,
  Páscoa, Corpo de Deus — nem o dia de hoje). «Introduzir» abre a Produção diária com esses dias (`?dia=AAAA-MM-DD`).
  Precisa da autorização do Google (no clique; se já houver, lê logo ao abrir). Férias e pontes aparecem como em falta.
- **Carregar folha:** fotografia(s) da folha escrita à mão; a função `ler-documento` (tipo `producao`) lê, por dia, as
  peças em cada hora (8h-9h … 17h-18h), o(s) modelo(s), o total escrito (para conferir) e o fim de modelo.
- **Rever:** grelha editável; a bandeira marca o fim de um modelo nessa hora; linhas a amarelo = leitura com dúvidas;
  aviso se o total escrito não bater com a soma.
- **Passar para o Google Sheets:** escreve na folha « É ESTE!!! Produção2026» (Drive), na folha do mês (Janeiro …
  Dezembro), na linha da data (coluna A): horas pelo cabeçalho (8h-9h…), «Produção» com `=SUM(…)` da linha e «Modelo».
  O fim de modelo fica a laranja (#FCE5CD) nessa hora. Avisa se o dia já tinha valores. Id da folha em
  `documentos/configuracao/producao` (`folhaGoogle`).
- **Perfil «producao» (sem conta Google):** lê e escreve a folha pelo servidor (função `folha-producao`, conta de serviço);
  não abre a janela do Google. Ver `docs/perfis.md`.
- **Rentabilidade e avanço das encomendas** a partir desta folha: `docs/rentabilidade.md`.
