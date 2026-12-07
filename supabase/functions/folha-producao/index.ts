// Supabase Edge Function «folha-producao» — lê e escreve a folha Google da produção («É ESTE!!! Produção2026»)
// com a conta de serviço da empresa, para quem entra na aplicação sem conta Google (perfil «producao»).
// O browser nunca recebe o token do Google: a função faz o pedido e devolve só a resposta.
// Só passam pedidos à folha configurada (documentos/configuracao/producao) e só os da Produção diária:
// ler o nome/folhas, ler valores, escrever valores e mudar a cor de células (nada de apagar ou criar folhas).
//
// Segredos (Supabase → Edge Functions → Secrets):
//   GOOGLE_SERVICE_ACCOUNT_JSON  conteúdo do ficheiro JSON da conta de serviço (o mesmo da «ler-documento»)
// No Google: partilhar a folha da produção com o email da conta de serviço (Editor) e ter a Google Sheets API ativa
// no projeto da conta de serviço. Ver docs/perfis.md.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { GoogleAuth } from 'npm:google-auth-library@10.9.1'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const FOLHA_INICIAL = '1NEw040dsMajgU88KeP_Y8rpehL409t1eFR1o1mZgxX4'

// igual a src/lib/folhaServidor.ts (testado em tests/unidade/folha-servidor.spec.ts)
function pedidoPermitido(folha: string, metodo: string, caminho: string, corpo?: unknown): boolean {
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

let conta: { auth: GoogleAuth; email: string } | null = null
function contaServico() {
  if (conta) return conta
  const json = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON')
  if (!json) throw new Error('Falta o segredo GOOGLE_SERVICE_ACCOUNT_JSON no Supabase (Edge Functions → Secrets).')
  const credenciais = JSON.parse(json)
  conta = { auth: new GoogleAuth({ credentials: credenciais, scopes: ['https://www.googleapis.com/auth/spreadsheets'] }), email: credenciais.client_email ?? '' }
  return conta
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return resposta({ erro: 'Método não permitido' }, 405)
  try {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
    if (!jwt) return resposta({ erro: 'Sessão necessária.' }, 401)
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: quem, error: eSessao } = await supabase.auth.getUser(jwt)
    if (eSessao || !quem.user) return resposta({ erro: 'Sessão inválida ou expirada. Volte a entrar na aplicação.' }, 401)
    const { data: perfil } = await supabase.from('perfis').select('ativo').eq('id', quem.user.id).maybeSingle()
    if (!perfil?.ativo) return resposta({ erro: 'Utilizador sem acesso.' }, 403)

    // id da folha: lido com a sessão de quem pede (a regra do perfil «producao» deixa-o ler só esta configuração)
    const { data: cfg } = await supabase.from('documentos').select('dados').eq('colecao', 'configuracao').eq('id', 'producao').maybeSingle()
    const folha = (cfg?.dados as { folhaGoogle?: string } | undefined)?.folhaGoogle || FOLHA_INICIAL

    const { metodo, caminho, corpo } = await req.json() as { metodo: string; caminho: string; corpo?: unknown }
    if (!pedidoPermitido(folha, metodo, caminho, corpo)) return resposta({ erro: 'Pedido à folha Google não permitido.' }, 400)

    const c = contaServico()
    const { token } = await (await c.auth.getClient()).getAccessToken()
    if (!token) throw new Error('A conta de serviço não conseguiu autorização do Google.')
    const url = new URL(caminho, 'https://sheets.googleapis.com')
    const r = await fetch(url, {
      method: metodo,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: metodo === 'POST' ? JSON.stringify(corpo) : undefined,
    })
    const dados = await r.json().catch(() => ({}))
    return resposta({ ok: r.ok, status: r.status, dados, conta: r.ok ? undefined : c.email })
  } catch (e) {
    console.error(e)
    return resposta({ erro: e instanceof Error ? e.message : String(e) }, 500)
  }
})
