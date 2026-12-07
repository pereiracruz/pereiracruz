/**
 * Pedidos à folha Google da produção feitos pelo servidor (função «folha-producao»), para quem não tem conta Google
 * (perfil «producao»). A função usa a conta de serviço da empresa e só deixa passar estes pedidos, à folha configurada:
 *   GET  /v4/spreadsheets/<id>                  (nome e folhas)
 *   GET  /v4/spreadsheets/<id>/values/<zona>    (ler valores)
 *   POST /v4/spreadsheets/<id>/values:batchUpdate (escrever valores)
 *   POST /v4/spreadsheets/<id>:batchUpdate      (só formatos: repeatCell — nada de apagar ou criar folhas)
 * A mesma regra está copiada em supabase/functions/folha-producao/index.ts (a função publica-se como ficheiro único).
 */
export function pedidoPermitido(folha: string, metodo: string, caminho: string, corpo?: unknown): boolean {
  if (!/^[\w-]{20,80}$/.test(folha)) return false
  let url: URL
  try { url = new URL(caminho, 'https://sheets.googleapis.com') } catch { return false }
  if (url.origin !== 'https://sheets.googleapis.com') return false
  const p = url.pathname, base = `/v4/spreadsheets/${folha}`
  if (metodo === 'GET') return p === base || (p.startsWith(`${base}/values/`) && p.length > base.length + 8)
  if (metodo !== 'POST') return false
  if (p === `${base}/values:batchUpdate`) return !!corpo && Array.isArray((corpo as { data?: unknown }).data)
  if (p === `${base}:batchUpdate`) {
    const reqs = (corpo as { requests?: unknown } | undefined)?.requests
    return Array.isArray(reqs) && reqs.length > 0 && reqs.every((r) => !!r && typeof r === 'object' && Object.keys(r).length === 1 && 'repeatCell' in r)
  }
  return false
}
