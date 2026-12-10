import { supabase } from './supabase'
import { lerGuardadoComIA } from './ia'
import { consultarTOC, NOME_EMPRESA_TOC, type EmpresaTOC } from './toconline'
import { slug } from './format'
import { create } from 'zustand'

/**
 * Faturas e recibos verdes de fornecedores (por email ou carregados): leitura com IA, procura do registo
 * correspondente no e-Fatura do TOConline (Pereira's Project ou Pereira & Cruz) e conferência dos valores.
 * O «Criar e associar» faz-se no TOConline (não existe na API): a aplicação mostra o que verificar.
 */

export interface FaturaLida {
  tipoDocumento: 'fatura' | 'fatura-recibo' | 'fatura simplificada' | 'nota de crédito' | 'nota de débito' | 'recibo verde' | 'recibo' | 'outro'
  numero: string; data: string; vencimento: string | null
  fornecedor: { nome: string; nif: string }; cliente: { nome: string | null; nif: string | null }
  linhasIva: { taxa: number; base: number; iva: number; motivoIsencao: string | null }[]
  totalSemIva: number; totalIva: number; total: number
  retencao: number | null; taxaRetencao: number | null; aPagar: number | null
  descricao: string | null; observacoes: string[]; confianca: 'alta' | 'media' | 'baixa'
}
export interface RegistoEfatura {
  id: string; empresa: EmpresaTOC; nif: string; fornecedor: string; tipo: string; numero: string; data: string
  total: number; iva: number; estado: string; documentoLocal: string | null
}
export interface Verificacao { campo: string; lido: string; efatura: string; ok: boolean | null; nota?: string }
export interface FaturaRecebida {
  id: string; origem: 'email' | 'upload'; emailId?: string
  ficheiro: { nome: string; caminho: string }
  recebidaEm: string
  leitura?: FaturaLida
  registo?: RegistoEfatura | null
  verificacoes?: Verificacao[]
  estado: 'nova' | 'lida' | 'conferida' | 'lancada' | 'ignorada'
  obs?: string
}

// NIF das empresas (para confirmar que o documento é para a empresa certa)
export const NIF_EMPRESA: Partial<Record<EmpresaTOC, string>> = { PP: '516204475' }
/** NIF da Pereira & Cruz (comprador nas faturas da produção). */
export const NIF_PC = '501311637'

export const idFatura = (caminho: string) => slug(caminho).slice(-80)

export async function listarFaturasRecebidas(): Promise<FaturaRecebida[]> {
  if (!supabase) return []
  const { data, error } = await supabase.from('documentos').select('dados').eq('colecao', 'faturasRecebidas')
  if (error) throw new Error(error.message)
  return (data ?? []).map((l) => l.dados as FaturaRecebida)
}
export async function guardarFaturaRecebida(f: FaturaRecebida) {
  if (!supabase) throw new Error('Sem servidor.')
  const { error } = await supabase.from('documentos').upsert({ colecao: 'faturasRecebidas', id: f.id, dados: f })
  if (error) throw new Error(error.message)
  return f
}

/** Faturas guardadas no servidor, partilhadas entre a página e os contadores (menu e Painel); null = ainda não carregadas. */
export const useFaturasGuardadas = create<{ guardadas: FaturaRecebida[] | null }>(() => ({ guardadas: null }))
export async function carregarFaturasGuardadas() {
  const guardadas = await listarFaturasRecebidas()
  useFaturasGuardadas.setState({ guardadas })
  return guardadas
}
/** Junta (ou substitui) uma fatura na lista partilhada. */
export const atualizarFaturaGuardada = (f: FaturaRecebida) =>
  useFaturasGuardadas.setState((s) => ({ guardadas: [...(s.guardadas ?? []).filter((x) => x.id !== f.id), f] }))

/** Carrega um PDF/imagem para o servidor e cria a fatura recebida. */
export async function carregarFatura(ficheiro: File): Promise<FaturaRecebida> {
  if (!supabase) throw new Error('Sem servidor.')
  const ponto = ficheiro.name.lastIndexOf('.')
  const nome = ponto > 0 ? `${slug(ficheiro.name.slice(0, ponto))}${ficheiro.name.slice(ponto).toLowerCase()}` : slug(ficheiro.name)
  const caminho = `faturas/${new Date().toISOString().slice(0, 10)}/${Date.now().toString(36)}-${nome}`
  const { error } = await supabase.storage.from('documentos').upload(caminho, ficheiro, { contentType: ficheiro.type || undefined })
  if (error) throw new Error(`Não foi possível guardar o ficheiro: ${error.message}`)
  return guardarFaturaRecebida({ id: idFatura(caminho), origem: 'upload', ficheiro: { nome: ficheiro.name, caminho }, recebidaEm: new Date().toISOString(), estado: 'nova' })
}

export async function lerFatura(f: FaturaRecebida): Promise<FaturaRecebida> {
  const r = await lerGuardadoComIA<FaturaLida>(f.ficheiro.caminho, 'fatura', `Empresas compradoras possíveis: ${NOME_EMPRESA_TOC.PP} (NIF ${NIF_EMPRESA.PP}) e ${NOME_EMPRESA_TOC.PC}.`)
  return guardarFaturaRecebida({ ...f, leitura: r.dados, estado: f.estado === 'nova' ? 'lida' : f.estado })
}

// ---------- e-Fatura ----------
const soDigitos = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '')
/** Número sem espaços, pontos nem traços, em maiúsculas (ex.: «FT 2026/181» → «FT2026/181»). */
const normalNum = (s: string) => String(s ?? '').toUpperCase().replace(/[\s.\-_]+/g, '')
/** Parte final do número (o último grupo de algarismos, sem zeros à esquerda): «FT2026 K2126/210000467032» → «210000467032». */
export const chaveNumero = (s: string) => (normalNum(s).match(/(\d+)\D*$/)?.[1] ?? '').replace(/^0+(?=\d)/, '')
/**
 * O número lido e o do e-Fatura são o mesmo documento? Iguais depois de normalizar, ou com a mesma parte final quando esta é
 * longa (6+ algarismos, como os da EDP) ou quando a data também coincide. A série («FT2026 K2126/») muitas vezes vem
 * escrita de outra forma no e-Fatura do que no PDF.
 */
export function numerosIguais(lido: string, efatura: string, mesmaData = false): boolean {
  const a = normalNum(lido), b = normalNum(efatura)
  if (!a || !b) return false
  if (a === b) return true
  const ka = chaveNumero(a), kb = chaveNumero(b)
  return !!ka && ka === kb && (ka.length >= 6 || mesmaData)
}
const filtro = (expr: string) => encodeURIComponent(`"${expr}"`).replace(/'/g, '%27')

const POR_PAGINA = 100, MAX_PAGINAS = 10
/** Registos já consultados (só durante «Ler/Verificar todas», para não repetir a mesma consulta por cada fatura do mesmo fornecedor). */
const cacheRegistos = new Map<string, Promise<RegistoEfatura[]>>()
export const limparCacheEfatura = () => cacheRegistos.clear()

async function consultarRegistos(empresa: EmpresaTOC, nif: string): Promise<RegistoEfatura[]> {
  // todas as páginas: um fornecedor com muitos documentos (ex.: a Pereira's Project para a P&C) passa das 100 da primeira
  const todos: RegistoEfatura[] = []
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const r = await consultarTOC(empresa, `document_associations?page[number]=${pagina}&page[size]=${POR_PAGINA}&filter=${filtro(`tax_registration_number = '${nif}'`)}`) as { data?: { id: string; attributes: Record<string, unknown> }[] }
    const dados = r?.data ?? []
    todos.push(...dados.map((d): RegistoEfatura => {
      const a = d.attributes
      return {
        id: d.id, empresa, nif: String(a.tax_registration_number ?? ''), fornecedor: String(a.business_name ?? ''), tipo: String(a.document_type ?? ''),
        numero: String(a.document_identifier ?? ''), data: String(a.date ?? '').slice(0, 10), total: Number(a.gross_total ?? 0), iva: Number(a.vat_total ?? 0),
        estado: String(a.status ?? ''), documentoLocal: (a.local_document_no as string) || null,
      }
    }))
    if (dados.length < POR_PAGINA) break
  }
  return todos
}
function registosDoFornecedor(empresa: EmpresaTOC, nif: string, usarCache: boolean): Promise<RegistoEfatura[]> {
  if (!usarCache) return consultarRegistos(empresa, nif)
  const chave = `${empresa}|${nif}`
  let p = cacheRegistos.get(chave)
  if (!p) {
    p = consultarRegistos(empresa, nif)
    cacheRegistos.set(chave, p)
    p.catch(() => cacheRegistos.delete(chave))
  }
  return p
}

/** Entre os registos do e-Fatura de um fornecedor, o que corresponde ao documento lido (pelo número; senão, data e total únicos). */
export function escolherRegisto(l: FaturaLida, regs: RegistoEfatura[]): RegistoEfatura | null {
  const exato = regs.find((r) => normalNum(r.numero) === normalNum(l.numero))
  if (exato) return exato
  const porNumero = regs.filter((r) => numerosIguais(l.numero, r.numero, r.data === l.data))
  if (porNumero.length === 1) return porNumero[0]
  if (porNumero.length > 1) return porNumero.find((r) => r.data === l.data && Math.abs(r.total - l.total) < 0.01) ?? null
  const porValor = regs.filter((r) => r.data === l.data && Math.abs(r.total - l.total) < 0.01)
  return porValor.length === 1 ? porValor[0] : null
}

/**
 * Procura o registo do e-Fatura (nas duas empresas) que corresponde ao documento lido.
 * `usarCache`: só nas verificações em lote; a confirmação depois de «Criar e associar» consulta sempre de novo.
 */
export async function procurarNoEfatura(l: FaturaLida, { usarCache = false } = {}): Promise<RegistoEfatura | null> {
  const nif = soDigitos(l.fornecedor.nif)
  if (!nif) throw new Error('A leitura não tem o NIF do fornecedor.')
  // empresa pelo NIF do cliente, quando o documento o indica; senão procura nas duas
  const cliente = soDigitos(l.cliente.nif)
  const ordem: EmpresaTOC[] = cliente && cliente === NIF_EMPRESA.PP ? ['PP', 'PC'] : cliente ? ['PC', 'PP'] : ['PP', 'PC']
  for (const empresa of ordem) {
    const r = escolherRegisto(l, await registosDoFornecedor(empresa, nif, usarCache))
    if (r) return r
  }
  return null
}

const eur = (n: number | null | undefined) => (n == null ? '—' : `${n.toFixed(2).replace('.', ',')} €`)
const dt = (s: string | null | undefined) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '—')

/** Conferência: o que foi lido no documento contra o registo do e-Fatura, e as regras dos recibos verdes. */
export function conferir(l: FaturaLida, r: RegistoEfatura | null): Verificacao[] {
  const v: Verificacao[] = []
  const somaIva = l.linhasIva.reduce((s, x) => s + x.iva, 0)
  const somaBase = l.linhasIva.reduce((s, x) => s + x.base, 0)
  v.push({ campo: 'Contas do documento', lido: `${eur(somaBase)} + IVA ${eur(somaIva)}`, efatura: eur(l.total), ok: Math.abs(somaBase + somaIva - l.total) < 0.02, nota: 'base + IVA = total' })
  for (const x of l.linhasIva) {
    const esperado = Math.round(x.base * x.taxa) / 100
    if (Math.abs(esperado - x.iva) > 0.02) v.push({ campo: `IVA a ${x.taxa} %`, lido: eur(x.iva), efatura: eur(esperado), ok: false, nota: 'o IVA não corresponde à taxa × base' })
    if (x.taxa === 0) {
      // art. 14.º do RITI = venda isenta para outro país da UE: num fornecedor português (NIF de 9 algarismos) não é o habitual
      const ritiNacional = !!x.motivoIsencao && /RITI/i.test(x.motivoIsencao) && /^\d{9}$/.test(soDigitos(l.fornecedor.nif)) && !/^[A-Z]{2}/i.test(l.fornecedor.nif.trim())
      v.push({ campo: 'Isenção de IVA', lido: x.motivoIsencao ?? 'sem motivo indicado', efatura: '', ok: x.motivoIsencao && !ritiNacional ? true : null,
        nota: !x.motivoIsencao ? 'confirmar o motivo de isenção' : ritiNacional ? 'isenção de venda intracomunitária (RITI) num fornecedor português: confirmar no documento' : undefined })
    }
  }
  if (r) {
    v.push({ campo: 'Número', lido: l.numero, efatura: r.numero, ok: numerosIguais(l.numero, r.numero, l.data === r.data), nota: normalNum(l.numero) !== normalNum(r.numero) && numerosIguais(l.numero, r.numero, l.data === r.data) ? 'mesmo documento (a série está escrita de outra forma)' : undefined })
    v.push({ campo: 'Data', lido: dt(l.data), efatura: dt(r.data), ok: l.data === r.data })
    v.push({ campo: 'Total', lido: eur(l.total), efatura: eur(r.total), ok: Math.abs(l.total - r.total) < 0.01 })
    v.push({ campo: 'IVA', lido: eur(l.totalIva), efatura: eur(r.iva), ok: Math.abs(l.totalIva - r.iva) < 0.01 })
    v.push({ campo: 'Empresa', lido: l.cliente.nif ?? '—', efatura: NOME_EMPRESA_TOC[r.empresa], ok: !l.cliente.nif || r.empresa !== 'PP' || soDigitos(l.cliente.nif) === NIF_EMPRESA.PP })
  } else v.push({ campo: 'e-Fatura', lido: l.numero, efatura: 'não encontrado', ok: false, nota: 'o fornecedor pode ainda não ter comunicado à AT (ou o NIF/número foram mal lidos)' })
  if (l.tipoDocumento === 'recibo verde' || l.retencao != null) {
    const base = somaBase || l.totalSemIva
    const taxa = l.taxaRetencao ?? (base ? Math.round((l.retencao ?? 0) / base * 1000) / 10 : null)
    const esperado = l.taxaRetencao != null ? Math.round(base * l.taxaRetencao) / 100 : null
    v.push({ campo: 'Retenção na fonte', lido: `${eur(l.retencao)}${taxa != null ? ` (${String(taxa).replace('.', ',')} %)` : ''}`, efatura: esperado != null ? eur(esperado) : '—',
      ok: l.retencao == null ? null : esperado != null ? Math.abs(esperado - l.retencao) < 0.02 : [25, 23, 20, 16.5, 11.5].includes(taxa ?? -1) ? true : null,
      nota: 'no TOConline: preencher «Total Ret.» com este valor' })
    v.push({ campo: 'Data de vencimento', lido: dt(l.vencimento), efatura: '', ok: l.vencimento ? true : null, nota: l.vencimento ? 'no TOConline: «Vence a»' : 'o recibo não indica vencimento: confirmar' })
    if (l.aPagar != null && l.retencao != null) v.push({ campo: 'Valor a pagar', lido: eur(l.aPagar), efatura: eur(Math.round((l.total - l.retencao) * 100) / 100), ok: Math.abs(l.total - l.retencao - l.aPagar) < 0.02, nota: 'total − retenção' })
  }
  return v
}

// ---------- Ler e verificar todas · confirmar antes de lançar ----------
export const porLancar = (f: FaturaRecebida) => f.estado !== 'lancada' && f.estado !== 'ignorada'

/** Faturas por lançar que ainda não foram lidas e verificadas (para «Ler e verificar todas»), das mais antigas para as mais recentes. */
export function faturasPorVerificar(todas: FaturaRecebida[]): FaturaRecebida[] {
  return todas.filter((f) => porLancar(f) && !f.verificacoes).sort((a, b) => a.recebidaEm.localeCompare(b.recebidaEm))
}

/** Faturas por lançar já verificadas (para «Verificar de novo todas»): voltam a procurar no e-Fatura e a conferir, sem nova leitura com IA. */
export function faturasJaVerificadas(todas: FaturaRecebida[]): FaturaRecebida[] {
  return todas.filter((f) => porLancar(f) && !!f.verificacoes).sort((a, b) => a.recebidaEm.localeCompare(b.recebidaEm))
}

/**
 * Situação da conferência: «pronta» = tudo bate com o e-Fatura e o registo está por associar; «confirmar» = sem diferenças
 * mas com pontos a confirmar; «diferencas» = há valores diferentes; «lancada» = já associada no TOConline; null = por verificar.
 */
export function situacaoConferencia(f: FaturaRecebida): 'pronta' | 'confirmar' | 'diferencas' | 'lancada' | null {
  if (!f.verificacoes) return null
  if (f.registo && f.registo.estado !== 'pending') return 'lancada'
  if (!f.registo || f.verificacoes.some((v) => v.ok === false)) return 'diferencas'
  return f.verificacoes.some((v) => v.ok === null) ? 'confirmar' : 'pronta'
}

/** Dados a confirmar antes de fazer «Criar e associar» no TOConline (o que fica registado na compra). */
export function dadosParaLancar(l: FaturaLida, r: RegistoEfatura | null): { campo: string; valor: string }[] {
  const linhas: { campo: string; valor: string }[] = [
    { campo: 'Empresa', valor: r ? NOME_EMPRESA_TOC[r.empresa] : `${l.cliente.nome ?? '—'}${l.cliente.nif ? ` · NIF ${l.cliente.nif}` : ''} (não encontrada no e-Fatura)` },
    { campo: 'Fornecedor', valor: `${l.fornecedor.nome} · NIF ${l.fornecedor.nif}` },
    { campo: 'Documento', valor: `${l.tipoDocumento} ${l.numero}` },
    { campo: 'Data', valor: dt(l.data) },
    ...l.linhasIva.map((x) => ({ campo: x.taxa ? `IVA ${String(x.taxa).replace('.', ',')} %` : 'Isento', valor: `base ${eur(x.base)} · IVA ${eur(x.iva)}${x.taxa === 0 && x.motivoIsencao ? ` · ${x.motivoIsencao}` : ''}` })),
    { campo: 'Total sem IVA', valor: eur(l.totalSemIva) },
    { campo: 'IVA', valor: eur(l.totalIva) },
    { campo: 'Total', valor: eur(l.total) },
  ]
  if (l.retencao != null) linhas.push({ campo: 'Retenção («Total Ret.»)', valor: `${eur(l.retencao)}${l.taxaRetencao != null ? ` (${String(l.taxaRetencao).replace('.', ',')} %)` : ''}` })
  if (l.aPagar != null) linhas.push({ campo: 'A pagar', valor: eur(l.aPagar) })
  if (l.vencimento || l.tipoDocumento === 'recibo verde' || l.retencao != null) linhas.push({ campo: 'Vencimento («Vence a»)', valor: dt(l.vencimento) })
  return linhas
}

/** Pode ir para «Criar e associar»: verificada, por lançar e com o registo do e-Fatura encontrado e por associar (mesmo com diferenças, que a pessoa confirma). */
export function podeLancar(f: FaturaRecebida): boolean {
  return porLancar(f) && !!f.verificacoes && !!f.leitura && !!f.registo && f.registo.estado === 'pending'
}

/** Fila para confirmar uma a uma depois de «Ler e verificar todas»: primeiro as que batem certo, depois as com pontos a confirmar e por fim as com diferenças. */
export function filaParaLancar(todas: FaturaRecebida[]): string[] {
  const ordem = { pronta: 0, confirmar: 1, diferencas: 2 } as Record<string, number>
  return todas.filter(podeLancar)
    .sort((a, b) => (ordem[situacaoConferencia(a) ?? ''] ?? 3) - (ordem[situacaoConferencia(b) ?? ''] ?? 3) || a.recebidaEm.localeCompare(b.recebidaEm))
    .map((f) => f.id)
}

/** Título da caixa de confirmação: diz o que está errado quando há diferenças (ex.: «A data está diferente do e-Fatura»). */
export function tituloConfirmacao(f: FaturaRecebida): string {
  if (!f.registo || f.registo.estado !== 'pending') return 'Não está no e-Fatura. Quer marcar como lançada na mesma?'
  const dif = (f.verificacoes ?? []).filter((v) => v.ok === false)
  if (!dif.length) return 'Confirma os dados desta fatura?'
  if (dif.length === 1) {
    const c = dif[0].campo
    const nome = c === 'Data' ? 'A data' : c === 'Número' ? 'O número' : c === 'Total' ? 'O total' : c === 'IVA' ? 'O IVA' : c === 'Empresa' ? 'A empresa' : `«${c}»`
    return `${nome} está diferente do e-Fatura. Quer associar na mesma?`
  }
  return `${dif.length} dados estão diferentes do e-Fatura. Quer associar na mesma?`
}

/** Faturas guardadas + anexos (PDF/imagem) dos emails de faturas que ainda não estão na lista, das mais recentes para as mais antigas. */
export function juntarFaturasDosEmails(guardadas: FaturaRecebida[], emails: { id: string; tipo?: string; estado: string; data: string; de: string; deNome: string; assunto: string; anexos: { nome: string; caminho: string }[] }[]): FaturaRecebida[] {
  const porId = new Map<string, FaturaRecebida>(guardadas.map((f) => [f.id, f] as const))
  for (const e of emails.filter((x) => x.tipo === 'fatura' && x.estado !== 'ignorada')) {
    for (const a of e.anexos.filter((x) => /\.(pdf|png|jpe?g|webp)$/i.test(x.nome))) {
      const id = idFatura(a.caminho)
      if (!porId.has(id)) porId.set(id, { id, origem: 'email', emailId: e.id, ficheiro: { nome: a.nome, caminho: a.caminho }, recebidaEm: e.data, estado: 'nova', obs: `${e.deNome || e.de} · ${e.assunto}` })
    }
  }
  return [...porId.values()].sort((a, b) => b.recebidaEm.localeCompare(a.recebidaEm))
}

// ---------- filtros da página ----------
export type FiltroEmpresa = 'todas' | 'PC' | 'PP' | 'sem'
export type FiltroSituacao = 'todas' | 'pronta' | 'confirmar' | 'diferencas' | 'nao-encontrada' | 'por-verificar'

/**
 * Filtra pela empresa do registo do e-Fatura (ou, sem registo, pelo NIF do cliente no documento) e pela situação da conferência.
 * «Com diferenças» não inclui as não encontradas no e-Fatura, que têm filtro próprio.
 */
export function filtrarFaturas(lista: FaturaRecebida[], empresa: FiltroEmpresa, situacao: FiltroSituacao): FaturaRecebida[] {
  const empresaDe = (f: FaturaRecebida): EmpresaTOC | null => {
    if (f.registo) return f.registo.empresa
    const nif = soDigitos(f.leitura?.cliente.nif)
    return nif === NIF_EMPRESA.PP ? 'PP' : nif === NIF_PC ? 'PC' : null
  }
  return lista.filter((f) => {
    if (empresa === 'sem' ? !!f.registo || !f.verificacoes : empresa !== 'todas' && empresaDe(f) !== empresa) return false
    if (situacao === 'todas') return true
    if (situacao === 'por-verificar') return !f.verificacoes
    if (situacao === 'nao-encontrada') return !!f.verificacoes && !f.registo
    if (situacao === 'diferencas') return !!f.registo && situacaoConferencia(f) === 'diferencas'
    return situacaoConferencia(f) === situacao
  })
}
