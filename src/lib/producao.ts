import { supabase } from './supabase'
import { AMBITO_FOLHAS, google, obterToken } from './sheets'
import type { Celula } from './rentabilidade'

/**
 * Produção diária (peças por hora): lida da folha escrita à mão e escrita na folha Google da produção
 * («É ESTE!!! Produção2026» no Drive), uma folha por mês com uma linha por dia.
 * O fim de um modelo marca-se a laranja na hora em que acabou (como na folha da fábrica).
 */

export const INTERVALOS = ['8h-9h', '9h-10h', '10h-11h', '11h-12h', '13h-14h', '14h-15h', '15h-16h', '16h-17h', '17h-18h']
export interface DiaProducao {
  data: string
  horas: { intervalo: string; pecas: number | null; fimModelo: boolean }[]
  modelos: string
  totalEscrito: number | null
  observacoes: string[]
  confianca: 'alta' | 'media' | 'baixa'
}
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const FOLHA_INICIAL = '1NEw040dsMajgU88KeP_Y8rpehL409t1eFR1o1mZgxX4'
const LARANJA = { red: 252 / 255, green: 229 / 255, blue: 205 / 255 }
const AMBITO = `https://www.googleapis.com/auth/drive.file ${AMBITO_FOLHAS}`

export const totalDia = (d: DiaProducao) => d.horas.reduce((s, h) => s + (h.pecas ?? 0), 0)
const normalIntervalo = (s: string) => s.toLowerCase().replace(/\s/g, '').replace(/h$/, '').replace(/(\d+)h?-(\d+)h?/, '$1-$2')

/** Data de hoje (AAAA-MM-DD) na hora do aparelho, não em UTC (no verão, entre as 0h e a 1h, o UTC ainda é ontem). */
export function hojeLocal(agora = new Date()): string {
  const d2 = (n: number) => String(n).padStart(2, '0')
  return `${agora.getFullYear()}-${d2(agora.getMonth() + 1)}-${d2(agora.getDate())}`
}
/** Linha de um dia ainda por preencher (a página abre com a de hoje). */
export const diaEmBranco = (data: string): DiaProducao => normalizarDia({ data, horas: [], modelos: '', totalEscrito: null, observacoes: [], confianca: 'alta' })
/** Sem peças, sem fim de modelo e sem modelo: não se escreve na folha (apagaria o que lá está). */
export const diaVazio = (d: DiaProducao) => !d.modelos.trim() && d.horas.every((h) => h.pecas == null && !h.fimModelo)
/** Junta os dias lidos aos que estão no ecrã: o lido substitui o mesmo dia e as linhas vazias saem. */
export function juntarDias(atuais: DiaProducao[], novos: DiaProducao[]): DiaProducao[] {
  const datas = new Set(novos.map((n) => n.data))
  return [...atuais.filter((x) => !datas.has(x.data) && (!novos.length || !diaVazio(x))), ...novos].sort((a, b) => a.data.localeCompare(b.data))
}

/** Completa as horas que faltam na leitura (para a grelha ter sempre as mesmas colunas). */
export function normalizarDia(d: DiaProducao): DiaProducao {
  const por = new Map(d.horas.map((h) => [normalIntervalo(h.intervalo), h]))
  return { ...d, horas: INTERVALOS.map((i) => por.get(normalIntervalo(i)) ?? { intervalo: i, pecas: null, fimModelo: false }) }
}

export async function folhaProducao(): Promise<string> {
  if (supabase) {
    const { data } = await supabase.from('documentos').select('dados').eq('colecao', 'configuracao').eq('id', 'producao').maybeSingle()
    const id = (data?.dados as { folhaGoogle?: string } | undefined)?.folhaGoogle
    if (id) return id
  }
  return FOLHA_INICIAL
}
export async function guardarFolhaProducao(id: string) {
  if (!supabase) return
  await supabase.from('documentos').upsert({ colecao: 'configuracao', id: 'producao', dados: { folhaGoogle: id } })
}

const colLetra = (n: number) => { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26) } return s }
const isoDeSerial = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5).toISOString().slice(0, 10)
const serial = (iso: string) => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5
const aspas = (nome: string) => `'${nome.replace(/'/g, "''")}'`

/** token = VIA_SERVIDOR: os pedidos vão pela função «folha-producao» (conta de serviço; perfil sem conta Google). */
export interface Livro { id: string; token: string; titulo: string; folhas: { nome: string; sheetId: number }[] }
export const VIA_SERVIDOR = 'servidor'

/** Pedido à API do Google Sheets: com o token do utilizador ou pelo servidor. */
async function pedir(l: Pick<Livro, 'token'>, url: string, init: RequestInit = {}) {
  if (l.token !== VIA_SERVIDOR) return google(url, l.token, init)
  if (!supabase) throw new Error('A folha Google pelo servidor precisa do Supabase.')
  const { data, error } = await supabase.functions.invoke('folha-producao', {
    body: { metodo: init.method ?? 'GET', caminho: url, corpo: typeof init.body === 'string' ? JSON.parse(init.body) : undefined },
  })
  if (error) {
    let motivo = error.message
    try { const corpo = await (error as { context?: Response }).context?.json(); if (corpo?.erro) motivo = corpo.erro } catch { /* sem corpo */ }
    throw new Error(/not found|404/i.test(motivo) ? 'Falta publicar a função «folha-producao» no Supabase.' : motivo)
  }
  if (!data?.ok) {
    const msg: string = data?.dados?.error?.message ?? `HTTP ${data?.status ?? '?'}`
    if (data?.status === 403 || data?.status === 404) throw new Error(`A folha da produção não está partilhada com a conta de serviço da aplicação${data?.conta ? ` (${data.conta})` : ''}: peça ao administrador para a partilhar como Editor.`)
    if (/has not been used|disabled/i.test(msg)) throw new Error('Ative a Google Sheets API no projeto Google Cloud da conta de serviço.')
    throw new Error(msg)
  }
  return data.dados
}

/** Com o token do utilizador tem de ser chamado no clique (a primeira vez abre a janela do Google). */
export async function abrirProducao(id: string, viaServidor = false): Promise<Livro> {
  const t = viaServidor ? VIA_SERVIDOR : await obterToken(AMBITO)
  const r = await pedir({ token: t }, `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=properties.title,sheets.properties(sheetId,title)`)
  return { id, token: t, titulo: r.properties?.title ?? '', folhas: (r.sheets ?? []).map((s: { properties: { sheetId: number; title: string } }) => ({ nome: s.properties.title, sheetId: s.properties.sheetId })) }
}

export interface Mapa { folha: { nome: string; sheetId: number }; linhaPorData: Map<number, number>; colHora: Map<string, number>; colProducao: number | null; colModelo: number | null; valores: unknown[][] }
async function mapear(l: Livro, mes: number): Promise<Mapa> {
  const folha = l.folhas.find((f) => f.nome.trim().toLowerCase() === MESES[mes - 1].toLowerCase())
  if (!folha) throw new Error(`Não encontrei a folha «${MESES[mes - 1]}» em ${l.titulo}.`)
  const v = await pedir(l, `https://sheets.googleapis.com/v4/spreadsheets/${l.id}/values/${encodeURIComponent(`${aspas(folha.nome)}!A1:Z60`)}?valueRenderOption=UNFORMATTED_VALUE`)
  const valores: unknown[][] = v.values ?? []
  const iCab = valores.findIndex((r) => String(r[0] ?? '').trim().toLowerCase() === 'data')
  if (iCab < 0) throw new Error(`Na folha «${folha.nome}» não encontrei o cabeçalho «Data».`)
  const cab = valores[iCab].map((x) => String(x ?? '').trim())
  const colHora = new Map<string, number>()
  cab.forEach((c, i) => { if (/\d+h?\s*-\s*\d+h?/i.test(c)) colHora.set(normalIntervalo(c), i + 1) })
  const colProducao = cab.findIndex((c) => /^produ/i.test(c)) + 1 || null
  const colModelo = cab.findIndex((c) => /^modelo/i.test(c)) + 1 || null
  const linhaPorData = new Map<number, number>()
  valores.forEach((r, i) => { if (i > iCab && typeof r[0] === 'number') linhaPorData.set(Math.round(r[0] as number), i + 1) })
  return { folha, linhaPorData, colHora, colProducao, colModelo, valores }
}

// ---------- Dias não criados (dias úteis sem peças na folha) ----------
/** Feriados nacionais de Portugal (fixos e móveis: Sexta-feira Santa, Páscoa, Corpo de Deus). */
export function feriadosPT(ano: number): Set<string> {
  // Páscoa (algoritmo de Meeus/Jones/Butcher)
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1
  const pascoa = Date.UTC(ano, mes - 1, dia)
  const movel = (dias: number) => new Date(pascoa + dias * 864e5).toISOString().slice(0, 10)
  const fixos = ['01-01', '04-25', '05-01', '06-10', '08-15', '10-05', '11-01', '12-01', '12-08', '12-25'].map((x) => `${ano}-${x}`)
  return new Set([...fixos, movel(-2), movel(0), movel(60)])
}
const fimDeSemana = (iso: string) => [0, 6].includes(new Date(`${iso}T12:00:00Z`).getUTCDay())

/** Dias da folha de um mês (antes de «ate», exclusive) sem nenhuma hora preenchida; tira fins de semana e feriados. */
export function diasVaziosNaFolha(m: Pick<Mapa, 'linhaPorData' | 'colHora' | 'valores'>, ate: string): string[] {
  const out: string[] = []
  for (const [n, linha] of m.linhaPorData) {
    const iso = isoDeSerial(n)
    if (iso >= ate || fimDeSemana(iso) || feriadosPT(+iso.slice(0, 4)).has(iso)) continue
    const temValor = [...m.colHora.values()].some((c) => { const v = m.valores[linha - 1]?.[c - 1]; return v !== undefined && v !== null && String(v).trim() !== '' })
    if (!temValor) out.push(iso)
  }
  return out.sort()
}

/** Percorre as folhas de janeiro até ao mês de «hoje» e devolve os dias úteis ainda sem produção. */
export async function diasEmFalta(l: Livro, hoje: string): Promise<{ dias: string[]; semFolha: string[] }> {
  const dias: string[] = [], semFolha: string[] = []
  for (let mes = 1; mes <= +hoje.slice(5, 7); mes++) {
    if (!l.folhas.some((f) => f.nome.trim().toLowerCase() === MESES[mes - 1].toLowerCase())) { semFolha.push(MESES[mes - 1]); continue }
    dias.push(...diasVaziosNaFolha(await mapear(l, mes), hoje))
  }
  return { dias: dias.sort(), semFolha }
}

/** O que já está na folha para estes dias (para avisar antes de substituir). */
export async function jaPreenchidos(l: Livro, dias: DiaProducao[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  const meses = [...new Set(dias.map((d) => +d.data.slice(5, 7)))]
  for (const mes of meses) {
    const m = await mapear(l, mes)
    for (const d of dias.filter((x) => +x.data.slice(5, 7) === mes)) {
      const linha = m.linhaPorData.get(serial(d.data))
      if (!linha) continue
      const soma = [...m.colHora.values()].reduce((s, c) => s + (typeof m.valores[linha - 1]?.[c - 1] === 'number' ? (m.valores[linha - 1][c - 1] as number) : 0), 0)
      if (soma > 0) out[d.data] = soma
    }
  }
  return out
}

/** Escreve os dias na folha do mês: peças por hora, modelo(s), total (fórmula) e o laranja no fim de cada modelo. */
export async function escreverProducao(l: Livro, dias: DiaProducao[]): Promise<{ escritos: string[]; semLinha: string[]; link: string }> {
  const escritos: string[] = [], semLinha: string[] = []
  let gid = 0
  const meses = [...new Set(dias.map((d) => +d.data.slice(5, 7)))]
  for (const mes of meses) {
    const m = await mapear(l, mes)
    gid = m.folha.sheetId
    const dados: { range: string; values: unknown[][] }[] = []
    const formatos: unknown[] = []
    for (const d of dias.filter((x) => +x.data.slice(5, 7) === mes)) {
      const linha = m.linhaPorData.get(serial(d.data))
      if (!linha) { semLinha.push(d.data); continue }
      const cols: number[] = []
      for (const h of d.horas) {
        const c = m.colHora.get(normalIntervalo(h.intervalo))
        if (!c) continue
        cols.push(c)
        dados.push({ range: `${aspas(m.folha.nome)}!${colLetra(c)}${linha}`, values: [[h.pecas ?? '']] })
        // laranja no fim do modelo; sem laranja nas outras horas deste dia
        formatos.push({ repeatCell: { range: { sheetId: m.folha.sheetId, startRowIndex: linha - 1, endRowIndex: linha, startColumnIndex: c - 1, endColumnIndex: c },
          cell: { userEnteredFormat: { backgroundColor: h.fimModelo ? LARANJA : { red: 1, green: 1, blue: 1 } } }, fields: 'userEnteredFormat.backgroundColor' } })
      }
      if (m.colProducao && cols.length) {
        const atual = String(m.valores[linha - 1]?.[m.colProducao - 1] ?? '')
        if (!atual || typeof m.valores[linha - 1]?.[m.colProducao - 1] === 'number') {
          dados.push({ range: `${aspas(m.folha.nome)}!${colLetra(m.colProducao)}${linha}`, values: [[`=SUM(${colLetra(Math.min(...cols))}${linha}:${colLetra(Math.max(...cols))}${linha})`]] })
        }
      }
      if (m.colModelo) dados.push({ range: `${aspas(m.folha.nome)}!${colLetra(m.colModelo)}${linha}`, values: [[d.modelos]] })
      escritos.push(d.data)
    }
    if (dados.length) await pedir(l, `https://sheets.googleapis.com/v4/spreadsheets/${l.id}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: dados }) })
    if (formatos.length) await pedir(l, `https://sheets.googleapis.com/v4/spreadsheets/${l.id}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: formatos }) })
  }
  return { escritos, semLinha, link: `https://docs.google.com/spreadsheets/d/${l.id}/edit#gid=${gid}` }
}

// ---------- Ler o ano todo com as cores (rentabilidade e avanço das encomendas) ----------
type CelulaApi = { effectiveValue?: { numberValue?: number; stringValue?: string; boolValue?: boolean }; effectiveFormat?: { backgroundColor?: { red?: number; green?: number; blue?: number } } }

/** Lê as folhas de janeiro até ao mês de «hoje» com valores e cores de fundo (o laranja marca o fim de cada modelo). */
export async function lerAnoComCores(l: Livro, hoje: string): Promise<{ meses: { mes: number; grelha: Celula[][] }[]; semFolha: string[] }> {
  const meses: { mes: number; grelha: Celula[][] }[] = [], semFolha: string[] = []
  for (let mes = 1; mes <= +hoje.slice(5, 7); mes++) {
    const folha = l.folhas.find((f) => f.nome.trim().toLowerCase() === MESES[mes - 1].toLowerCase())
    if (!folha) { semFolha.push(MESES[mes - 1]); continue }
    const r = await pedir(l, `https://sheets.googleapis.com/v4/spreadsheets/${l.id}?ranges=${encodeURIComponent(`${aspas(folha.nome)}!A1:Z60`)}&fields=${encodeURIComponent('sheets(data(rowData(values(effectiveValue,effectiveFormat(backgroundColor)))))')}`)
    const linhas: { values?: CelulaApi[] }[] = r.sheets?.[0]?.data?.[0]?.rowData ?? []
    meses.push({ mes, grelha: linhas.map((x) => (x.values ?? []).map((c) => ({
      v: c.effectiveValue?.numberValue ?? c.effectiveValue?.stringValue ?? c.effectiveValue?.boolValue ?? null,
      cor: c.effectiveFormat?.backgroundColor,
    }))) })
  }
  return { meses, semFolha }
}
