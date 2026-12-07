# Perfis de acesso

O perfil de cada pessoa está na coluna `papel` da tabela `perfis` (Supabase). A segurança está no servidor
(Row Level Security e verificação nas funções); a aplicação só esconde o que o perfil não pode usar
(`src/lib/perfis.ts`, rotas em `src/main.tsx`, menu em `src/components/Layout.tsx`).

| Papel | Acesso |
|---|---|
| `administrador` | Tudo (é o perfil de quem já existia) |
| `equipa`, `validador`, `consulta` | Previstos na Descrição Funcional; por agora têm o mesmo acesso que o administrador |
| `producao` | **Só a Produção diária** (carregar a folha, rever, passar para o Google Sheets, dias não criados) e «A minha conta» |

## Perfil «producao» (`supabase/migrations/20261207000000_perfil_producao.sql`)

- **Lê** apenas `documentos/configuracao/producao` (id da folha Google). Encomendas, pedidos, dados mestre, emails,
  faturas, faltas, conciliação, cópias e registo de atividade ficam fechados no servidor, mesmo que se tente pela API.
- **Ficheiros:** carrega as fotografias da folha só para a sua pasta (`<id do utilizador>/…`) e só lê dessa pasta; não apaga.
- **Funções:** `ler-documento` só aceita o tipo `producao`; `email-encomendas`, `ler-email` e `toconline` recusam este perfil.
- **Registo de atividade:** o que faz fica registado (folha lida, passagem para o Google Sheets); não consulta o registo.
- **Google Sheets sem conta Google:** a folha « É ESTE!!! Produção2026» é lida e escrita pelo servidor (função
  `folha-producao`, `src/lib/folhaServidor.ts`) com a conta de serviço da empresa (segredo `GOOGLE_SERVICE_ACCOUNT_JSON`,
  o mesmo da `ler-documento`). O browser nunca recebe o token do Google. Só passam pedidos à folha configurada e só os
  da Produção diária: ler o nome/folhas, ler valores, escrever valores e mudar a cor de células (nada de apagar ou
  criar folhas). A folha tem de estar partilhada com o email da conta de serviço como **Editor** e a Google Sheets API
  ativa no projeto `pereiracruz-fichas`. O administrador continua a usar a sua conta Google como antes.
- A aplicação não carrega dados ao entrar com este perfil e nunca semeia a base de dados.

## Criar uma conta com este perfil

1. Correr `supabase/migrations/20261207000000_perfil_producao.sql` no SQL Editor (uma vez).
2. Publicar de novo as funções `ler-documento`, `email-encomendas`, `ler-email` e `toconline` (verificam o perfil).
   Publicar a função `folha-producao` (nova; «Verify JWT» pode ficar ligado).
3. **Authentication → Users → Add user → Create new user**, com «Auto Confirm User» e a palavra-passe da pessoa.
   - **Com nome de utilizador (sem email):** no campo do email escrever `<utilizador>@app.pereiraecruz.pt`
     (ex.: `producao@app.pereiraecruz.pt`). A pessoa entra só com `producao` e a palavra-passe: a aplicação junta
     `@app.pereiraecruz.pt` a qualquer nome sem «@» (`emailDeEntrada` em `src/lib/perfis.ts`). O Supabase exige um email
     em cada conta; este subdomínio é da empresa e não tem caixa de correio — nada é enviado para lá. Sem email real,
     a pessoa não pode recuperar a palavra-passe sozinha: muda-se em Authentication → Users → (conta) → «Reset password» / editar.
   - Com email: o email da pessoa (entra com o email).
4. No SQL Editor (trocar o email da conta e o nome):
   ```sql
   update public.perfis set papel = 'producao', nome = 'Produção'
   where id = (select id from auth.users where email = 'producao@app.pereiraecruz.pt');
   ```
5. Partilhar a folha Google da produção com o email da conta de serviço (Editor, sem notificar). A pessoa não precisa de conta Google.

## Voltar atrás

- Dar acesso total a uma conta: `update public.perfis set papel = 'administrador' where id = (…)`.
- Tirar o acesso: `update public.perfis set ativo = false where id = (…)` (ou apagar o utilizador em Authentication).
- Regras antigas: mudar de papel quem tiver `producao` e correr de novo `20261125000000_inicial.sql` e
  `20261128000000_copias_automaticas.sql`.
