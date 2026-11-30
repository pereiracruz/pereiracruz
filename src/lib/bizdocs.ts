import { supabase } from './supabase'
import { lerGuardadoComIA } from './ia'
import { slug } from './format'
import { NIF_EMPRESA, type FaturaLida } from './faturasRecebidas'
import { NOME_EMPRESA_TOC } from './toconline'

/**
 * Bizdocs: por mês, cruza a lista «Verificar Faturas» do e-Fatura (PDF exportado do Portal das Finanças) com as faturas
 * guardadas numa pasta do Google Drive, para saber quais estão nos dois lados e quais faltam.
 * Guardado na tabela «documentos», coleção «bizdocs», um registo por mês (id «2026-10»).
 */

export interface LinhaEfatura {
  nif: string; emitente: string; numero: string; atcud: string | null; tipo: string; data: string
  total: number; iva: number | null; base: number | null; situacao: string | null
}
export interface ListaEfatura {
  adquirente: { nome: string | null; nif: string | null }
  dataInicio: string | null; dataFim: string | null; totalIndicado: number | null
  linhas: LinhaEfatura[]; confianca: 'alta' | 'media' | 'baixa'
}
export interface DocDrive {
  id: string; nome: string; modificado: string; tipo: string; link: string | null
  caminho?: string                  // cópia no Storage (para a IA ler)
  leitura?: Pick<FaturaLida, 'tipoDocumento' | 'numero' | 'data' | 'fornecedor' | 'total' | 'confianca'>
  lidoEm?: string                   // «modificado» do Drive quando foi lido (se mudar, volta a ler)
  erro?: string
}
export interface MesBizdocs {
  id: string; ano: number; mes: number
  pasta: string                     // link ou id da pasta do Drive
  efatura?: { ficheiro: { nome: string; caminho: string }; lista: ListaEfatura; lidoEm: string }
  drive: DocDrive[]
  atualizadoEm: string
}

export const MESES_PT = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
/** Pasta do Drive de outubro de 2026 (indicada pela utilizadora). */
export const PASTA_INICIAL: Record<string, string> = { '2026-10': '14JXtnMITHIr6q1NCanACWej9I64bB2o4' }

/** Meses do Bizdocs: de outubro de 2026 até ao mês de hoje (o mais recente primeiro). */
export function mesesBizdocs(hoje = new Date()): { id: string; ano: number; mes: number; nome: string }[] {
  const out: { id: string; ano: number; mes: number; nome: string }[] = []
  let ano = 2026, mes = 10
  const fimAno = hoje.getFullYear(), fimMes = hoje.getMonth() + 1
  while (ano < fimAno || (ano === fimAno && mes <= fimMes)) {
    out.push({ id: `${ano}-${String(mes).padStart(2, '0')}`, ano, mes, nome: `${MESES_PT[mes - 1]} ${ano}` })
    mes++; if (mes > 12) { mes = 1; ano++ }
  }
  if (!out.length) out.push({ id: '2026-10', ano: 2026, mes: 10, nome: 'Outubro 2026' })
  return out.reverse()
}

/** Id da pasta a partir do link do Drive («…/folders/<id>?usp=…») ou do próprio id. */
export function idPasta(link: string): string | null {
  const t = link.trim()
  const m = t.match(/\/folders\/([A-Za-z0-9_-]{10,})/) ?? t.match(/[?&]id=([A-Za-z0-9_-]{10,})/)
  if (m) return m[1]
  return /^[A-Za-z0-9_-]{10,}$/.test(t) ? t : null
}

// ---------- cruzamento (lógica pura) ----------
const digitos = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '')
/** Número normalizado: maiúsculas, sem espaços nem o ATCUD. */
export const numeroNormal = (s: string) => s.split(' / ')[0].toUpperCase().replace(/\s+/g, '')
/** Último grupo de dígitos do número («FT FA.26RB/13768» → «13768»). */
const sequencial = (s: string) => (numeroNormal(s).match(/(\d+)(?!.*\d)/)?.[1] ?? '').replace(/^0+/, '')
const mesmoValor = (a: number, b: number) => Math.abs(Math.abs(a) - Math.abs(b)) < 0.015
const palavras = (s: string) => new Set(s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/)
  .filter((p) => p.length >= 4 && !['lda', 'limitada', 'unipessoal', 'sociedade', 'portugal', 'comercio', 'industria'].includes(p)))
/** Mesmo fornecedor: mesmo NIF; se o documento não tiver NIF legível (talões), uma palavra do nome em comum. */
export function mesmoFornecedor(l: LinhaEfatura, d: DocDrive): boolean {
  const nif = digitos(d.leitura!.fornecedor.nif)
  if (nif.length >= 9) return nif.slice(-9) === digitos(l.nif)
  const a = palavras(l.emitente)
  return [...palavras(d.leitura!.fornecedor.nome)].some((p) => a.has(p))
}

export type Correspondencia = 'numero' | 'sequencial' | 'valor'
export interface ResultadoCruzamento {
  nosDois: { efatura: LinhaEfatura; doc: DocDrive; por: Correspondencia }[]
  faltamNaDrive: LinhaEfatura[]
  soNaDrive: DocDrive[]
  porLer: DocDrive[]
}

/**
 * Cruza as linhas do e-Fatura com os documentos lidos da Drive, por esta ordem de confiança:
 * Mesmo fornecedor = mesmo NIF (ou, sem NIF legível no documento, uma palavra do nome em comum).
 * 1) mesmo fornecedor e mesmo número (normalizado, ou um a terminar no outro); 2) mesmo fornecedor, mesmo nº sequencial e mesmo total;
 * 3) mesmo fornecedor, mesmo total e mesma data. Cada documento só serve uma linha.
 */
export function cruzar(linhas: LinhaEfatura[], docs: DocDrive[]): ResultadoCruzamento {
  const lidos = docs.filter((d) => d.leitura)
  const livres = new Set(lidos.map((d) => d.id))
  const nosDois: ResultadoCruzamento['nosDois'] = []
  const porCasar: LinhaEfatura[] = []
  const passos: [Correspondencia, (l: LinhaEfatura, d: DocDrive) => boolean][] = [
    ['numero', (l, d) => {
      const a = numeroNormal(l.numero), b = numeroNormal(d.leitura!.numero)
      return !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 5 && (a.endsWith(b) || b.endsWith(a))))
    }],
    ['sequencial', (l, d) => !!sequencial(l.numero) && sequencial(l.numero) === sequencial(d.leitura!.numero) && mesmoValor(l.total, d.leitura!.total)],
    ['valor', (l, d) => mesmoValor(l.total, d.leitura!.total) && l.data === d.leitura!.data],
  ]
  let restantes = [...linhas]
  for (const [por, igual] of passos) {
    const seguintes: LinhaEfatura[] = []
    for (const l of restantes) {
      const d = lidos.find((x) => livres.has(x.id) && mesmoFornecedor(l, x) && igual(l, x))
      if (d) { livres.delete(d.id); nosDois.push({ efatura: l, doc: d, por }) } else seguintes.push(l)
    }
    restantes = seguintes
  }
  porCasar.push(...restantes)
  return {
    nosDois: nosDois.sort((a, b) => a.efatura.data.localeCompare(b.efatura.data)),
    faltamNaDrive: porCasar.sort((a, b) => a.data.localeCompare(b.data)),
    soNaDrive: lidos.filter((d) => livres.has(d.id)),
    porLer: docs.filter((d) => !d.leitura),
  }
}

// ---------- servidor ----------
export async function lerMesBizdocs(id: string): Promise<MesBizdocs | null> {
  if (!supabase) return null
  const { data, error } = await supabase.from('documentos').select('dados').eq('colecao', 'bizdocs').eq('id', id).maybeSingle()
  if (error) throw new Error(`Não foi possível ler o Bizdocs: ${error.message}`)
  return (data?.dados as MesBizdocs) ?? null
}
export async function guardarMesBizdocs(m: MesBizdocs): Promise<MesBizdocs> {
  if (!supabase) throw new Error('Sem servidor.')
  const g = { ...m, atualizadoEm: new Date().toISOString() }
  const { error } = await supabase.from('documentos').upsert({ colecao: 'bizdocs', id: m.id, dados: g })
  if (error) throw new Error(`Não foi possível guardar o Bizdocs: ${error.message}`)
  return g
}

async function guardarNoStorage(conteudo: Blob, nome: string, mesId: string, tipo?: string): Promise<string> {
  if (!supabase) throw new Error('Sem servidor.')
  const ponto = nome.lastIndexOf('.')
  const limpo = ponto > 0 ? `${slug(nome.slice(0, ponto))}${nome.slice(ponto).toLowerCase()}` : slug(nome)
  const caminho = `bizdocs/${mesId}/${Date.now().toString(36)}-${limpo}`
  const { error } = await supabase.storage.from('documentos').upload(caminho, conteudo, { contentType: tipo || conteudo.type || undefined })
  if (error) throw new Error(`Não foi possível guardar o ficheiro: ${error.message}`)
  return caminho
}

/** Guarda e lê com IA a lista do e-Fatura (PDF) de um mês. */
export async function lerListaEfatura(ficheiro: File, mesId: string): Promise<NonNullable<MesBizdocs['efatura']>> {
  const caminho = await guardarNoStorage(ficheiro, ficheiro.name, mesId)
  const r = await lerGuardadoComIA<ListaEfatura>(caminho, 'efatura')
  return { ficheiro: { nome: ficheiro.name, caminho }, lista: r.dados, lidoEm: new Date().toISOString() }
}

// ---------- Google Drive (só leitura) ----------
async function drive(url: string, token: string) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (r.status === 401) throw new Error('A autorização do Google expirou. Carregue outra vez no botão.')
  if (!r.ok) {
    const corpo = await r.json().catch(() => ({})) as { error?: { message?: string } }
    const msg = corpo.error?.message ?? `HTTP ${r.status}`
    if (r.status === 404) throw new Error('Não encontrei a pasta no Google Drive: confirme o link e que a conta Google escolhida tem acesso.')
    if (r.status === 403 && /has not been used|disabled/i.test(msg)) throw new Error('Ative a Google Drive API no projeto Google Cloud.')
    if (r.status === 403) throw new Error(`O Google recusou o acesso à pasta (${msg}). Autorize a leitura do Drive quando o Google pedir.`)
    throw new Error(msg)
  }
  return r
}

/** Ficheiros PDF e imagens da pasta (só a própria pasta, não as subpastas). */
export async function listarPasta(pasta: string, token: string): Promise<Pick<DocDrive, 'id' | 'nome' | 'modificado' | 'tipo' | 'link'>[]> {
  const out: Pick<DocDrive, 'id' | 'nome' | 'modificado' | 'tipo' | 'link'>[] = []
  let pagina: string | undefined
  do {
    const q = encodeURIComponent(`'${pasta}' in parents and trashed = false and (mimeType = 'application/pdf' or mimeType contains 'image/')`)
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=200&fields=nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink)&supportsAllDrives=true&includeItemsFromAllDrives=true${pagina ? `&pageToken=${pagina}` : ''}`
    const corpo = await (await drive(url, token)).json() as { nextPageToken?: string; files?: { id: string; name: string; mimeType: string; modifiedTime: string; webViewLink?: string }[] }
    for (const f of corpo.files ?? []) out.push({ id: f.id, nome: f.name, modificado: f.modifiedTime, tipo: f.mimeType, link: f.webViewLink ?? null })
    pagina = corpo.nextPageToken
  } while (pagina)
  return out.sort((a, b) => a.nome.localeCompare(b.nome, 'pt'))
}

/** Junta a lista nova da pasta com o que já estava lido (mantém leituras de ficheiros que não mudaram). */
export function juntarPasta(antes: DocDrive[], agora: Pick<DocDrive, 'id' | 'nome' | 'modificado' | 'tipo' | 'link'>[]): DocDrive[] {
  return agora.map((f) => {
    const a = antes.find((x) => x.id === f.id)
    return a && a.lidoEm === f.modificado ? { ...a, ...f } : { ...f }
  })
}

/** Descarrega um ficheiro da Drive, guarda-o no Storage e lê-o com IA (como uma fatura de compra). */
export async function lerDocDrive(d: DocDrive, mesId: string, token: string): Promise<DocDrive> {
  try {
    const blob = await (await drive(`https://www.googleapis.com/drive/v3/files/${d.id}?alt=media&supportsAllDrives=true`, token)).blob()
    const caminho = d.caminho && d.lidoEm === d.modificado ? d.caminho : await guardarNoStorage(blob, d.nome, mesId, d.tipo)
    const r = await lerGuardadoComIA<FaturaLida>(caminho, 'fatura', `Empresas compradoras possíveis: ${NOME_EMPRESA_TOC.PP} (NIF ${NIF_EMPRESA.PP}) e ${NOME_EMPRESA_TOC.PC}.`)
    const l = r.dados
    return { ...d, caminho, erro: undefined, lidoEm: d.modificado,
      leitura: { tipoDocumento: l.tipoDocumento, numero: l.numero, data: l.data, fornecedor: l.fornecedor, total: l.total, confianca: l.confianca } }
  } catch (e) {
    return { ...d, erro: e instanceof Error ? e.message : String(e) }
  }
}
