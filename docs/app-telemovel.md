# App no telemóvel

O site é também uma **app instalável (PWA)**: ícone da Pereira & Cruz no ecrã principal, abre em ecrã inteiro,
com o mesmo login e os mesmos dados. Atualiza-se sozinha (é o próprio site). Não passa pelas lojas.

## Instalar
- **iPhone (Safari):** abrir https://pereiracruz.netlify.app → Partilhar → Adicionar ao ecrã principal.
- **Android (Chrome):** abrir o site → menu ⋮ → Instalar app (ou Adicionar ao ecrã principal).
- Também explicado em **A minha conta → App no telemóvel** (no Android aparece o botão «Instalar a app»).

## No telemóvel
- Menu no botão ☰ (canto superior esquerdo); pendentes no sino.
- Cartões uns por baixo dos outros; tabelas largas deslizam para o lado.
- **Compras** (página e separador da encomenda) e **Prazos** (página e separador da encomenda) mostram, no telemóvel,
  um cartão por material / encomenda / etapa, com o botão do próximo passo à vista («Encomendado», «Recebido», «Feita»).
  A página Compras abre em «Por receber» (filtros por estado). No computador continuam as tabelas.
- Confirmações e erros aparecem em janelas da aplicação (`src/components/Dialogos.tsx`: `pedirConfirmacao`,
  `pedirTexto`, `avisoErro`), nunca nas do browser. Apagar pede para escrever APAGAR; finalizar uma guia no
  TOConline (ou criá-la já finalizada) mostra o resumo e pede FINALIZAR. Esc fecha só a janela de cima.
- Pensado para consultar e marcar: compras (encomendado/recebido), etapas dos prazos, quantidades embaladas,
  margens, pedidos e fichas. Criar encomendas, editar fichas e exportar continua mais confortável no computador.

## Técnico
- `public/manifest.webmanifest`, ícones `public/icon-*.png` e `apple-touch-icon.png` (gerados do logótipo).
- `public/sw.js`: páginas sempre da rede (sem rede abre a última versão); ficheiros `/assets/` em cache (só os 80 mais recentes, para não crescer a cada publicação).
  Os dados (Supabase, Google) nunca ficam em cache. Registado só na versão publicada (`src/lib/app.ts`).
