# Leitura de documentos com IA

- **Leitor:** **OpenRouter** com o Claude Opus 5.5 (`anthropic/claude-opus-5.5`), o mesmo da leitura de emails
  (`docs/email-ia.md`). Só fornecedores Anthropic, AWS e Azure (`OPENROUTER_FORNECEDORES`), com `data_collection: deny`.
- **Função:** `supabase/functions/ler-documento/index.ts` (Supabase Edge Function, ficheiro único). Usada por:
  Faturas recebidas («Ler e verificar»), encomendas e tech packs/OF carregados, extratos da conciliação, folhas de
  produção e relatórios de picagens.
- **Fluxo:** a aplicação guarda o ficheiro no bucket privado `documentos` → chama a função com a sessão do utilizador →
  a função envia o PDF/imagem (ou o texto de Word/Excel/CSV) ao OpenRouter com o esquema JSON do tipo nas instruções →
  a resposta é acertada ao esquema (`ajustarAoEsquema`, cópia de `src/lib/esquemaJson.ts`) → a aplicação confere e mostra a revisão.
- **Tipos:** encomenda, techpack, extrato, fatura, producao, picagens e efatura (lista «Verificar Faturas» do e-Fatura, para o Bizdocs).
- **Tipo do ficheiro:** detetado pelos primeiros bytes (`src/lib/tipoFicheiro.ts`, copiado para a função): anexos de
  email chegam muitas vezes como `application/octet-stream`.
- **PDF:** lido pelo próprio modelo (`OPENROUTER_PDF=native`). OCR Mistral só com `OPENROUTER_OCR=1` e nunca em extratos,
  faturas e picagens (o OCR sai dos fornecedores da lista e esses documentos têm IBAN, NIF e nomes de trabalhadores).
- **Campos em falta:** sem modo estrito, um campo obrigatório que não venha é preenchido para manter a forma, mas o registo
  (linha, movimento, fatura) desce para confiança **baixa** e a resposta traz `nota` a dizê-lo.
- **Tempo:** cada pedido usa só o tempo que resta dos ~150 s da função; sem tempo, devolve «A leitura demorou demasiado».
- **Limite de pedidos (429):** a função espera 8 s e repete uma vez; se voltar a falhar, avisa «tente daqui a um minuto».
- **Privacidade:** pelo `openrouter.ai` o processamento pode ser fora da UE (fornecedores sem recolha de dados).
  Para ficar na UE: plano Business com `OPENROUTER_URL=https://eu.openrouter.ai/api/v1`, ou `LEITOR_IA=vertex`.
- **Encomendas em Excel** continuam a ser lidas sem IA (`src/lib/lerEncomendaExcel.ts`).
- **Tech packs em PowerPoint:** exportar para PDF antes de carregar.

## Configuração (OpenRouter)

1. Supabase → **Edge Functions → Secrets**: `OPENROUTER_API_KEY` (já existe se a leitura de emails funciona).
   Opcionais: `OPENROUTER_MODELO`, `OPENROUTER_PDF`, `OPENROUTER_URL`, `OPENROUTER_ZDR`, `OPENROUTER_FORNECEDORES`
   (iguais aos da `ler-email`) e `OPENROUTER_OCR=1` (OCR de reserva, só encomendas, tech packs e produção).
2. **Edge Functions → `ler-documento`** → colar o conteúdo de `supabase/functions/ler-documento/index.ts` → **Deploy**.

## Alternativa: Google Vertex AI (UE)

Com o segredo `LEITOR_IA=vertex`, a função volta a usar o Claude na Vertex AI, endpoint multi-região **`eu`**
(processamento só na UE; a quota da Google por minuto pode dar erro 429). Configuração abaixo.

## Configuração da Vertex AI (só com `LEITOR_IA=vertex`)

### 1. Google Cloud (conta Google da empresa)

1. Entrar em **console.cloud.google.com** com a conta Google da empresa.
2. **Criar projeto** (ex.: `pereiracruz-fichas`) e associar uma **conta de faturação** (Billing).
3. **APIs e serviços → Ativar APIs** → procurar **Vertex AI API** (pode aparecer como *Agent Platform*) → **Ativar**.
4. **Model Garden** → procurar **Claude Opus 5.5** → **Ativar** (aceitar os termos da Anthropic).
   Confirmar que está disponível na localização **eu** (multi-região).
5. **IAM e administração → Contas de serviço → Criar conta de serviço**: nome `fichas-ia`, papel **Vertex AI User**
   (`roles/aiplatform.user`).
6. Na conta de serviço criada: **Chaves → Adicionar chave → Criar nova chave → JSON**. Descarrega um ficheiro `.json`.
   **Este ficheiro é secreto:** não se envia por email nem por chat e não vai para o GitHub.

### 2. Supabase

1. **Edge Functions → Secrets → Add new secret**:
   - Nome `GOOGLE_SERVICE_ACCOUNT_JSON`, valor = **todo o conteúdo** do ficheiro `.json` do passo 1.6.
2. **Edge Functions → Deploy a new function → Via Editor**:
   - Nome: `ler-documento`
   - Apagar o código de exemplo e colar o conteúdo de `supabase/functions/ler-documento/index.ts`.
   - **Deploy**. Deixar ligado «Verify JWT» (só utilizadores com sessão podem chamar a função).
3. Segredo `LEITOR_IA` = `vertex`. Opcional: segredos `VERTEX_REGION` (por omissão `eu`) e `CLAUDE_MODEL` (por omissão `claude-opus-5-5`).

## Na aplicação

- **Nova encomenda:** carregar o PDF da encomenda e/ou o Excel e os tech packs; cada PDF marca-se como
  «Encomenda» ou «Tech pack». «Ler encomenda» → a IA lê (30–90 s por documento) → ligação encomenda ↔ tech pack
  (automática pelo número da referência) → revisão com as verificações → **Criar encomenda**.
- **Encomenda → Gerar ficha** nos modelos com tech pack lido: gera a ficha por aprovar com as regras
  (tecido da tabela ou decisão registada, acessórios do cliente, bordados, notas fixas, valores duvidosos assinalados).

## Problemas comuns

| Mensagem | Causa |
|---|---|
| «Falta o segredo OPENROUTER_API_KEY» | Configuração (OpenRouter), passo 1 |
| «OpenRouter: … Sem crédito na conta OpenRouter» | Carregar crédito em openrouter.ai |
| «OpenRouter: … Limite de pedidos» | Muitos pedidos seguidos: esperar um minuto |
| Erro 429 «Quota exceeded … aiplatform.googleapis.com» | Só com `LEITOR_IA=vertex`: quota da Google (pedir aumento ou tirar o segredo) |
| «Falta o segredo GOOGLE_SERVICE_ACCOUNT_JSON» | Passo 2.1 |
| «Failed to send a request to the Edge Function» / 404 | Função não publicada com o nome `ler-documento` (passo 2.2) |
| Erro 403 / permission denied do Google | Conta de serviço sem o papel Vertex AI User, ou API não ativada (passos 1.3 e 1.5) |
| Erro 404 do modelo | Claude Opus 5.5 não ativado no Model Garden ou não disponível em `eu` (passo 1.4) |
| «Não consegui abrir o ficheiro guardado» | Falta o script de permissões do Supabase (`20261125000100_permissoes.sql`) |

## Corrigir as quantidades lidas (Nova encomenda)

No passo «Ligação» o total de peças de cada modelo é editável (reparte-se pelas cores e tamanhos na proporção lida;
por igual se estava a zero) e no passo «Rever» cada quantidade por tamanho também (`src/lib/editarQuantidades.ts`).
A pré-encomenda acompanha; o stock lido fica. «Repor o que foi lido» desfaz. O registo de atividade guarda que houve
correção e as peças lidas.

## Encomendas com secções (faixas coloridas)

Quando a encomenda agrupa as linhas debaixo de cabeçalhos (ex.: faixas a azul com o tecido e o total, como a da Mermaid
Cotton), a IA devolve o cabeçalho em `modelo` de cada linha e a aplicação faz **um modelo por secção** e uma cor por linha
(`leituraDaIA`). Sem cabeçalhos, continua uma referência = um modelo.
