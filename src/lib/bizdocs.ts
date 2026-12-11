import { supabase } from './supabase'
import { lerGuardadoComIA } from './ia'
import { slug } from './format'
import { NIF_EMPRESA, NIF_PC, type FaturaLida, type FaturaRecebida } from './faturasRecebidas'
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
  /** nome que o ficheiro tinha antes de a aplicação o mudar para «Fornecedor - Nº» (para repor) */
  nomeAnterior?: string
  /** md5 do conteúdo, dado pelo Drive (dois ficheiros com o mesmo md5 são o mesmo ficheiro) */
  md5?: string
}
export interface MesBizdocs {
  id: string; ano: number; mes: number
  pasta: string                     // link ou id da pasta do Drive
  efatura?: { ficheiro: { nome: string; caminho: string }; lista: ListaEfatura; lidoEm: string }
  drive: DocDrive[]
  /** faturas dos emails já copiadas para a pasta (para não copiar duas vezes) */
  copiados?: { faturaId: string; driveId: string; nome: string; em: string }[]
  /** ficheiros da pasta já enviados para o Bizdocs (arquivodigital.bizdocs.mobi), para não enviar duas vezes */
  enviadosBizdocs?: { driveId: string; nome: string; conta: string; em: string }[]
  atualizadoEm: string
}

export const MESES_PT = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
/** Pasta do Drive de outubro de 2026 (indicada pela utilizadora). */
export const PASTA_INICIAL: Record<string, string> = { '2026-10': '14JXtnMITHIr6q1NCanACWej9I64bB2o4', '2026-11': '1iI9Bsy_w42LAoF8MxPrDy_O8d6q499pp' }
/** Pasta-mãe do Drive onde ficam as pastas dos meses («outubro», «novembro»…). */
export const PASTA_MAE = '1ORjPWtcjIY8x2GC1l37-8DHZCqBYrIRq'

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
export type FicheiroPasta = Pick<DocDrive, 'id' | 'nome' | 'modificado' | 'tipo' | 'link' | 'md5'>
export async function listarPasta(pasta: string, token: string): Promise<FicheiroPasta[]> {
  const out: FicheiroPasta[] = []
  let pagina: string | undefined
  do {
    const q = encodeURIComponent(`'${pasta}' in parents and trashed = false and (mimeType = 'application/pdf' or mimeType contains 'image/')`)
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=200&fields=nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink,md5Checksum)&supportsAllDrives=true&includeItemsFromAllDrives=true${pagina ? `&pageToken=${pagina}` : ''}`
    const corpo = await (await drive(url, token)).json() as { nextPageToken?: string; files?: { id: string; name: string; mimeType: string; modifiedTime: string; webViewLink?: string; md5Checksum?: string }[] }
    for (const f of corpo.files ?? []) out.push({ id: f.id, nome: f.name, modificado: f.modifiedTime, tipo: f.mimeType, link: f.webViewLink ?? null, ...(f.md5Checksum ? { md5: f.md5Checksum } : {}) })
    pagina = corpo.nextPageToken
  } while (pagina)
  return out.sort((a, b) => a.nome.localeCompare(b.nome, 'pt'))
}

/** Junta a lista nova da pasta com o que já estava lido (mantém leituras de ficheiros que não mudaram). */
export function juntarPasta(antes: DocDrive[], agora: FicheiroPasta[]): DocDrive[] {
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

// ---------- duplicados ----------
/** Nome sem extensão, sem « (2)»/«(2)» no fim, sem acentos e em minúsculas («EDP - FT 1 (2).pdf» → «edp - ft 1»). */
export function nomeBase(nome: string): string {
  return (nome ?? '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/\s*\(\d{1,3}\)\s*$/, '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
}
/** Chave da fatura pela leitura: NIF do fornecedor (9 dígitos) + nº normalizado com algum dígito. Sem isso, null. */
export function chaveFatura(l: { fornecedor: { nif: string | null }; numero: string } | undefined): string | null {
  const nif = digitos(l?.fornecedor.nif ?? '').slice(-9)
  const num = numeroNormal(l?.numero ?? '')
  return nif.length === 9 && /\d/.test(num) ? `${nif}|${num}` : null
}
/**
 * Dois ficheiros da pasta são a mesma fatura? Mesmo conteúdo (md5); ou a mesma leitura (NIF + nº);
 * ou, quando não se sabe o conteúdo dos dois, o mesmo nome tirando o « (2)».
 * Ficheiros com o mesmo nome mas conteúdo diferente (ex.: vários «Revolut Business.pdf») não são duplicados.
 */
export function mesmaFatura(a: DocDrive, b: DocDrive): boolean {
  if (a.md5 && b.md5 && a.md5 === b.md5) return true
  const ka = chaveFatura(a.leitura), kb = chaveFatura(b.leitura)
  if (ka && kb) return ka === kb
  if (a.md5 && b.md5) return false
  return nomeBase(a.nome) === nomeBase(b.nome)
}

// ---------- faturas dos emails → pasta do mês ----------
export type DestinoCopia =
  | { acao: 'copiar'; mesId: string }
  | { acao: 'ja-esta'; mesId: string; motivo: string }
  | { acao: 'ignorar'; motivo: 'por ler' | 'outra empresa' | 'sem data' | 'fora dos meses' }

/**
 * Para onde vai uma fatura dos emails: só as da Pereira & Cruz (NIF do comprador), para o mês da data da fatura;
 * não copia se já foi copiada, se há na pasta um ficheiro com o mesmo nome (original ou «Fornecedor - Nº», com ou sem « (2)»),
 * ou um documento lido com o mesmo NIF do fornecedor e nº. Assim nunca cria um «… (2)» de uma fatura que já lá está.
 */
export function destinoCopia(f: FaturaRecebida, meses: Pick<MesBizdocs, 'id' | 'drive' | 'copiados'>[]): DestinoCopia {
  const l = f.leitura
  if (!l) return { acao: 'ignorar', motivo: 'por ler' }
  const nifCliente = digitos(l.cliente.nif)
  const daPC = nifCliente ? nifCliente.slice(-9) === NIF_PC : /pereira\s*(&|e)\s*cruz/i.test(l.cliente.nome ?? '')
  if (!daPC) return { acao: 'ignorar', motivo: 'outra empresa' }
  if (!/^\d{4}-\d{2}/.test(l.data ?? '')) return { acao: 'ignorar', motivo: 'sem data' }
  const mesId = l.data.slice(0, 7)
  const m = meses.find((x) => x.id === mesId)
  if (!m) return { acao: 'ignorar', motivo: 'fora dos meses' }
  if ((m.copiados ?? []).some((c) => c.faturaId === f.id)) return { acao: 'ja-esta', mesId, motivo: 'já copiada' }
  // o nome que teria na pasta («Fornecedor - Nº») ou o original já lá está (também como «… (2)»)? É a mesma fatura.
  // (se o ficheiro da pasta já foi lido e é outra fatura — outro NIF ou nº —, o nome igual não conta: ex. «fatura.pdf»)
  const chave = chaveFatura(l)
  const nomes = new Set([nomeBase(f.ficheiro.nome), nomeBase(nomeFatura(l, f.ficheiro.nome) ?? '')].filter(Boolean))
  const mesmoNome = m.drive.find((d) => nomes.has(nomeBase(d.nome)) && !(chave && chaveFatura(d.leitura) && chaveFatura(d.leitura) !== chave))
  if (mesmoNome) return { acao: 'ja-esta', mesId, motivo: `ficheiro com o mesmo nome (${mesmoNome.nome})` }
  const igual = chave && m.drive.find((d) => chaveFatura(d.leitura) === chave)
  if (igual) return { acao: 'ja-esta', mesId, motivo: `já está na pasta (${igual.nome})` }
  return { acao: 'copiar', mesId }
}

// ---------- nomes dos ficheiros: «Fornecedor - Nº fatura» ----------
const FORMAS = /[\s,.]+(lda|limitada|s\.?\s?a|unipessoal|sociedade|sgps|crl|e\.?i\.?r\.?l)\.?$/i
/** Nome curto do fornecedor: a parte antes de « - » e sem «Lda», «S A», «Unipessoal»… no fim. */
export function fornecedorCurto(nome: string): string {
  let n = (nome ?? '').split(/\s+-\s+/)[0].replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 4 && FORMAS.test(n); i++) n = n.replace(FORMAS, '').trim()
  return n || (nome ?? '').trim()
}
const limparNome = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim()
const extensao = (nome: string, tipo?: string) => {
  const m = nome.match(/\.[a-z0-9]{2,5}$/i)
  if (m) return m[0].toLowerCase()
  return tipo === 'application/pdf' ? '.pdf' : tipo?.startsWith('image/') ? `.${tipo.slice(6).replace('jpeg', 'jpg')}` : ''
}
/**
 * Nome «Fornecedor - Nº fatura.pdf» (ex.: «Blackspider - FT FA.2026-1196.pdf»). As barras do nº passam a «-».
 * Devolve null se a leitura não tiver fornecedor ou nº (fica com o nome que tem).
 */
export function nomeFatura(leitura: { fornecedor: { nome: string }; numero: string } | undefined, nomeAtual: string, tipo?: string): string | null {
  const forn = limparNome(fornecedorCurto(leitura?.fornecedor.nome ?? '')).slice(0, 50).trim()
  const num = limparNome((leitura?.numero ?? '').split(' / ')[0])
  if (!forn || !num) return null
  return `${forn} - ${num}${extensao(nomeAtual, tipo)}`
}
/** Se o nome já existir na pasta, acrescenta « (2)», « (3)»… */
export function nomeLivre(nome: string, existentes: string[]): string {
  const usados = new Set(existentes.map((n) => n.toLowerCase()))
  if (!usados.has(nome.toLowerCase())) return nome
  const ponto = nome.lastIndexOf('.')
  const [base, ext] = ponto > 0 ? [nome.slice(0, ponto), nome.slice(ponto)] : [nome, '']
  for (let i = 2; ; i++) { const c = `${base} (${i})${ext}`; if (!usados.has(c.toLowerCase())) return c }
}

/** Nome do ficheiro na Drive: «Fornecedor - Nº fatura»; sem leitura suficiente, o original. Nunca repete um nome da pasta. */
export function nomeNaDrive(f: FaturaRecebida, existentes: string[]): string {
  return nomeLivre(nomeFatura(f.leitura, f.ficheiro.nome) ?? f.ficheiro.nome, existentes)
}

export interface MudancaNome { id: string; de: string; para: string; duvida: boolean }
/**
 * Prévia dos nomes a mudar numa pasta: só ficheiros lidos com fornecedor e nº, cujo nome ainda não é o certo.
 * «duvida» = leitura de confiança baixa (vem desmarcado na prévia). Os nomes novos não repetem nenhum da pasta.
 */
export function previaNomes(docs: DocDrive[]): MudancaNome[] {
  const out: MudancaNome[] = []
  const finais = docs.map((d) => d.nome)
  for (const [i, d] of docs.entries()) {
    if (!d.leitura) continue
    const certo = nomeFatura(d.leitura, d.nome, d.tipo)
    if (!certo || certo.toLowerCase() === d.nome.toLowerCase()) continue
    // já é «certo (2)» de um duplicado: não mexer
    const ponto = certo.lastIndexOf('.'), base = ponto > 0 ? certo.slice(0, ponto) : certo
    if (d.nome.toLowerCase().startsWith(`${base.toLowerCase()} (`)) continue
    const para = nomeLivre(certo, finais.filter((_, k) => k !== i))
    finais[i] = para
    out.push({ id: d.id, de: d.nome, para, duvida: d.leitura.confianca === 'baixa' })
  }
  return out
}

/** Muda o nome de um ficheiro na Drive. Devolve o novo «modifiedTime» (para não voltar a ler o ficheiro por causa disto). */
export async function mudarNomeNaDrive(id: string, nome: string, token: string): Promise<string> {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?fields=id,name,modifiedTime&supportsAllDrives=true`, {
    method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nome }),
  })
  if (r.status === 401) throw new Error('A autorização do Google expirou. Carregue outra vez no botão.')
  if (!r.ok) {
    const msg = ((await r.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? `HTTP ${r.status}`
    throw new Error(r.status === 403 ? `O Google recusou mudar o nome (${msg}).` : msg)
  }
  return ((await r.json()) as { modifiedTime: string }).modifiedTime
}

/** Procura (ou cria) a pasta do mês dentro da pasta-mãe (ex.: «novembro»). */
export async function pastaDoMes(mes: number, token: string): Promise<string> {
  const nome = MESES_PT[mes - 1].toLowerCase()
  const q = encodeURIComponent(`'${PASTA_MAE}' in parents and trashed = false and mimeType = 'application/vnd.google-apps.folder' and name = '${nome}'`)
  const r = await (await drive(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&supportsAllDrives=true&includeItemsFromAllDrives=true`, token)).json() as { files?: { id: string }[] }
  if (r.files?.[0]) return r.files[0].id
  const c = await fetch('https://www.googleapis.com/drive/v3/files?fields=id&supportsAllDrives=true', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: nome, mimeType: 'application/vnd.google-apps.folder', parents: [PASTA_MAE] }),
  })
  if (!c.ok) throw new Error(`Não foi possível criar a pasta «${nome}» no Drive (HTTP ${c.status}).`)
  return ((await c.json()) as { id: string }).id
}

/** Copia o ficheiro da fatura (Storage) para a pasta do Drive. Devolve o documento como fica na lista da pasta (já lido). */
export async function copiarParaDrive(f: FaturaRecebida, pasta: string, nome: string, token: string): Promise<DocDrive> {
  if (!supabase) throw new Error('Sem servidor.')
  const { data, error } = await supabase.storage.from('documentos').download(f.ficheiro.caminho)
  if (error || !data) throw new Error(`Não foi possível abrir ${f.ficheiro.nome}: ${error?.message ?? 'sem dados'}`)
  const tipo = data.type && data.type !== 'application/octet-stream' ? data.type : /\.pdf$/i.test(nome) ? 'application/pdf' : /\.png$/i.test(nome) ? 'image/png' : /\.webp$/i.test(nome) ? 'image/webp' : 'image/jpeg'
  const corpo = new FormData()
  corpo.append('metadata', new Blob([JSON.stringify({ name: nome, parents: [pasta] })], { type: 'application/json' }))
  corpo.append('file', new Blob([data], { type: tipo }))
  const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink&supportsAllDrives=true', {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: corpo,
  })
  if (r.status === 401) throw new Error('A autorização do Google expirou. Carregue outra vez no botão.')
  if (!r.ok) {
    const msg = ((await r.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? `HTTP ${r.status}`
    throw new Error(r.status === 403 ? `O Google recusou gravar na pasta (${msg}). Autorize a aplicação a gerir o Drive quando o Google pedir.` : msg)
  }
  const g = await r.json() as { id: string; name: string; mimeType: string; modifiedTime: string; webViewLink?: string }
  const l = f.leitura!
  return { id: g.id, nome: g.name, modificado: g.modifiedTime, tipo: g.mimeType, link: g.webViewLink ?? null, caminho: f.ficheiro.caminho, lidoEm: g.modifiedTime,
    leitura: { tipoDocumento: l.tipoDocumento, numero: l.numero, data: l.data, fornecedor: l.fornecedor, total: l.total, confianca: l.confianca } }
}

// ---------- Carregar Bizdocs (arquivo digital) ----------
/** Endereço oficial do Bizdocs para receber documentos por email (só aceita contas registadas em
 * Configurações › Minha Empresa › Emails, «Adicionar mailbox»). O servidor usa o mesmo, fixo. */
export const BIZDOCS_INBOX = 'inbox.arquivodigital@bizdocs.mobi'
/** ficheiros por email enviado ao Bizdocs (o Bizdocs aceita até 10 MB por ficheiro) */
export const POR_EMAIL_BIZDOCS = 5

/** Já foi enviado para o Bizdocs? */
export const enviadoBizdocs = (m: Pick<MesBizdocs, 'enviadosBizdocs'>, driveId: string) => (m.enviadosBizdocs ?? []).some((x) => x.driveId === driveId)

export interface FaturaParaBizdocs { doc: DocDrive; enviado: boolean; /** nome do ficheiro de que este é cópia (não se envia) */ duplicadoDe?: string }
/**
 * Os ficheiros da pasta do mês que se podem enviar (PDF e imagens), com os já enviados assinalados.
 * Quando há várias cópias da mesma fatura (ver mesmaFatura), fica a que já foi enviada; se nenhuma foi,
 * a que não tem « (2)» no nome e foi modificada primeiro. As outras ficam com «duplicadoDe» e não se enviam.
 */
export function faturasDoMesBizdocs(m: Pick<MesBizdocs, 'drive' | 'enviadosBizdocs'>): FaturaParaBizdocs[] {
  const lista: FaturaParaBizdocs[] = m.drive
    .filter((d) => /pdf|image\//i.test(d.tipo) || /\.(pdf|png|jpe?g)$/i.test(d.nome))
    .map((doc) => ({ doc, enviado: enviadoBizdocs(m, doc.id) }))
  const comNumero = (n: string) => /\(\d{1,3}\)\s*(\.[a-z0-9]{2,5})?$/i.test(n)
  const prioridade = [...lista].sort((a, b) => Number(b.enviado) - Number(a.enviado)
    || Number(comNumero(a.doc.nome)) - Number(comNumero(b.doc.nome)) || a.doc.modificado.localeCompare(b.doc.modificado) || a.doc.nome.localeCompare(b.doc.nome))
  const ficam: DocDrive[] = []
  for (const x of prioridade) {
    const original = ficam.find((d) => mesmaFatura(d, x.doc))
    if (original && !x.enviado) x.duplicadoDe = original.nome
    else ficam.push(x.doc)
  }
  return lista.sort((a, b) => (a.doc.leitura?.data ?? '9').localeCompare(b.doc.leitura?.data ?? '9') || a.doc.nome.localeCompare(b.doc.nome))
}
/** Os que se podem escolher para enviar: nem já enviados nem cópias de outro. */
export const porEnviarBizdocs = (l: FaturaParaBizdocs[]) => l.filter((x) => !x.enviado && !x.duplicadoDe)

/** Divide em grupos de «por» (um email por grupo). */
export function lotes<T>(lista: T[], por = POR_EMAIL_BIZDOCS): T[][] {
  const r: T[][] = []
  for (let i = 0; i < lista.length; i += por) r.push(lista.slice(i, i + por))
  return r
}

/** Garante que o ficheiro da Drive tem cópia no Storage (os que deram erro na leitura podem não ter). */
export async function garantirNoStorage(d: DocDrive, mesId: string, token: string): Promise<DocDrive> {
  if (d.caminho) return d
  const blob = await (await drive(`https://www.googleapis.com/drive/v3/files/${d.id}?alt=media&supportsAllDrives=true`, token)).blob()
  return { ...d, caminho: await guardarNoStorage(blob, d.nome, mesId, d.tipo) }
}
