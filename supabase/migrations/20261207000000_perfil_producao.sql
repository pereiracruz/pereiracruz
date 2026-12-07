-- =====================================================================
-- Perfil «producao»: só a Produção diária.
--
-- Quem tem este perfil:
--   - lê apenas a configuração da Produção diária (documentos/configuracao/producao: id da folha Google);
--   - não lê nem altera encomendas, pedidos, dados mestre, emails, faturas, faltas, conciliação, cópias…;
--   - carrega as fotografias da folha só para a sua própria pasta no armazenamento e só as lê de lá;
--   - pode escrever no registo de atividade (fica registado o que fez), mas não o lê.
-- Os restantes perfis (administrador, equipa, validador, consulta) ficam exatamente como estavam.
--
-- Como aplicar: Supabase → SQL Editor → New query → colar este ficheiro → Run. Pode repetir-se.
-- Como voltar atrás: correr de novo 20261125000000_inicial.sql e 20261128000000_copias_automaticas.sql
-- (repõem as regras antigas) depois de mudar para outro papel quem tiver «producao».
-- =====================================================================

-- ---------- Papel novo ----------
alter table public.perfis drop constraint if exists perfis_papel_check;
alter table public.perfis add constraint perfis_papel_check
  check (papel in ('administrador', 'equipa', 'validador', 'consulta', 'producao'));

-- Utilizador ativo com acesso a toda a aplicação (todos menos «producao»)
create or replace function public.acesso_total()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and ativo and papel <> 'producao')
$$;
grant execute on function public.acesso_total() to authenticated;

-- ---------- Perfis: quem só tem a produção vê apenas o seu ----------
drop policy if exists "perfis: ler" on public.perfis;
create policy "perfis: ler" on public.perfis
  for select to authenticated using (public.acesso_total() or (id = auth.uid() and public.utilizador_ativo()));

-- ---------- Documentos ----------
drop policy if exists "documentos: ler" on public.documentos;
create policy "documentos: ler" on public.documentos
  for select to authenticated using (
    public.acesso_total()
    or (public.utilizador_ativo() and colecao = 'configuracao' and id = 'producao')
  );

drop policy if exists "documentos: criar" on public.documentos;
create policy "documentos: criar" on public.documentos
  for insert to authenticated with check (public.acesso_total());

drop policy if exists "documentos: alterar" on public.documentos;
create policy "documentos: alterar" on public.documentos
  for update to authenticated using (public.acesso_total()) with check (public.acesso_total());

drop policy if exists "documentos: apagar" on public.documentos;
create policy "documentos: apagar" on public.documentos
  for delete to authenticated using (public.acesso_total());

-- ---------- Registo de atividade: todos registam, só o acesso total consulta ----------
drop policy if exists "atividade: ler" on public.atividade;
create policy "atividade: ler" on public.atividade
  for select to authenticated using (public.acesso_total());

-- ---------- Cópias de segurança automáticas ----------
do $$ begin
  if to_regclass('public.copias_automaticas') is not null then
    execute 'drop policy if exists "copias: ler" on public.copias_automaticas';
    execute 'create policy "copias: ler" on public.copias_automaticas for select to authenticated using (public.acesso_total())';
  end if;
end $$;

-- ---------- Ficheiros: a produção só mexe na sua pasta (<id do utilizador>/…) ----------
drop policy if exists "ficheiros: ler" on storage.objects;
create policy "ficheiros: ler" on storage.objects
  for select to authenticated using (
    bucket_id = 'documentos' and (
      public.acesso_total()
      or (public.utilizador_ativo() and (storage.foldername(name))[1] = auth.uid()::text)
    )
  );

drop policy if exists "ficheiros: carregar" on storage.objects;
create policy "ficheiros: carregar" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'documentos' and (
      public.acesso_total()
      or (public.utilizador_ativo() and (storage.foldername(name))[1] = auth.uid()::text)
    )
  );

drop policy if exists "ficheiros: apagar" on storage.objects;
create policy "ficheiros: apagar" on storage.objects
  for delete to authenticated using (bucket_id = 'documentos' and public.acesso_total());

-- =====================================================================
-- Criar a conta (depois de correr o que está acima):
--   1. Supabase → Authentication → Users → Add user → Create new user, marcar «Auto Confirm User».
--      Para entrar só com nome de utilizador (ex.: «producao»), o email da conta é producao@app.pereiraecruz.pt
--      (a aplicação junta @app.pereiraecruz.pt a qualquer nome sem «@»; ver docs/perfis.md).
--   2. Aqui no SQL Editor, trocar o email e o nome e correr:
--
--   update public.perfis set papel = 'producao', nome = 'Produção'
--   where id = (select id from auth.users where email = 'producao@app.pereiraecruz.pt');
--
-- Para tirar o acesso: update public.perfis set ativo = false where id = (…);
-- =====================================================================
