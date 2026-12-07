/**
 * Perfis de acesso (coluna `papel` da tabela `perfis` no Supabase).
 * A segurança verdadeira está no servidor (Row Level Security e funções: supabase/migrations/20261207000000_perfil_producao.sql);
 * aqui decide-se só o que a aplicação mostra a cada perfil.
 */
export type Papel = 'administrador' | 'equipa' | 'validador' | 'consulta' | 'producao'

export const NOME_PAPEL: Record<Papel, string> = {
  administrador: 'Administrador',
  equipa: 'Equipa',
  validador: 'Validador',
  consulta: 'Consulta',
  producao: 'Produção diária',
}

/** Converte o valor vindo do servidor; um valor desconhecido nunca dá mais acesso do que «producao». */
export function lerPapel(v: unknown): Papel {
  if (v == null || v === '') return 'administrador' // perfil antigo sem papel (só existia o administrador)
  return typeof v === 'string' && v in NOME_PAPEL ? (v as Papel) : 'producao'
}

/** Perfil que só tem acesso à Produção diária. */
export const soProducao = (p: Papel) => p === 'producao'

/** Páginas que o perfil «producao» pode abrir. */
export const PAGINAS_PRODUCAO = ['/producao-diaria', '/producao-diaria/em-falta', '/conta'] as const

export function podeAbrir(papel: Papel, caminho: string): boolean {
  if (!soProducao(papel)) return true
  const c = caminho.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  return (PAGINAS_PRODUCAO as readonly string[]).includes(c)
}

/** Página de entrada de cada perfil. */
export const paginaInicial = (papel: Papel) => (soProducao(papel) ? '/producao-diaria' : '/')

/**
 * Entrar com nome de utilizador (sem email): o Supabase só aceita contas com email, por isso um nome sem «@»
 * corresponde à conta «<nome>@app.pereiraecruz.pt» (subdomínio da empresa, sem caixa de correio; a conta é criada
 * com «Auto Confirm User», nunca se envia email para lá). Quem entra com email continua a entrar com o email.
 */
export const DOMINIO_UTILIZADORES = 'app.pereiraecruz.pt'

export function emailDeEntrada(utilizador: string): string {
  const u = utilizador.trim().toLowerCase()
  return !u || u.includes('@') ? u : `${u}@${DOMINIO_UTILIZADORES}`
}

/** Como mostrar a sessão: o nome de utilizador para as contas sem email, o email nas outras. */
export function nomeDeSessao(sessao: string | null): string {
  if (!sessao) return ''
  const fim = `@${DOMINIO_UTILIZADORES}`
  return sessao.toLowerCase().endsWith(fim) ? sessao.slice(0, -fim.length) : sessao
}
