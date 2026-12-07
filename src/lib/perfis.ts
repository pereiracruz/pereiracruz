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
