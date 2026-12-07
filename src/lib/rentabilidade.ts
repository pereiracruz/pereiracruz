import type { Encomenda, Modelo, Pedido } from '../types'
import { idInterno, pecasModelo, totaisPorEmpresa } from './calc'
import { feriadosPT } from './producao'

/**
 * Rentabilidade da linha de costura e avanço das encomendas, a partir da folha Google da produção
 * (« É ESTE!!! Produção2026»: uma folha por mês, uma linha por dia, peças por hora, modelo(s) e o fim de cada
 * modelo pintado a laranja na hora em que acabou).
 *
 * - Cada nome de modelo escrito na folha («JN40075», «BORABORI»…) associa-se uma vez a um modelo de uma encomenda e,
 *   opcionalmente, a uma ficha de custo; o valor de corte e confeção por peça vem dessa ficha (linhas da P&C) ou é
 *   escrito à mão. A associação fica guardada e serve para todos os dias.
 * - Dias com vários modelos («BLIZZARD/ BORABORI»): as horas até ao laranja são do 1.º modelo, as seguintes do 2.º…
 *   Sem laranjas suficientes reparte-se por igual e fica «a confirmar».
 * - Custo da fábrica: valor mensal a dividir pelos dias úteis do mês (sem fins de semana nem feriados).
 */

export interface HoraFolha { intervalo: string; pecas: number; fim: boolean }
export interface DiaFolha { data: string; horas: HoraFolha[]; modelos: string }
export interface Parcela { nome: string; chave: string; pecas: number; confirmar: boolean }

export interface Associacao {
  nomeFolha: string
  encId?: string
  modId?: string
  pedidoId?: string
  /** € por peça de corte e confeção escrito à mão (sobrepõe-se ao da ficha de custo) */
  valorPeca?: number
}
export interface ConfigRentabilidade {
  /** custo da fábrica por mês (salários, energia, renda…), em € */
  custoMensal: number | null
  /** pessoas na linha (para os minutos por peça) */
  pessoas: number
  /** minutos de trabalho por pessoa e por dia (8h–12h e 13h–17h10 = 490) */
  minutosDia: number
  /** associações por nome da folha (chaveModelo) */
  modelos: Record<string, Associacao>
}
export const CONFIG_INICIAL: ConfigRentabilidade = { custoMensal: null, pessoas: 20, minutosDia: 490, modelos: {} }

export function lerConfig(v: unknown): ConfigRentabilidade {
  const c = (v ?? {}) as Partial<ConfigRentabilidade>
  return {
    custoMensal: typeof c.custoMensal === 'number' && c.custoMensal > 0 ? c.custoMensal : null,
    pessoas: typeof c.pessoas === 'number' && c.pessoas > 0 ? c.pessoas : CONFIG_INICIAL.pessoas,
    minutosDia: typeof c.minutosDia === 'number' && c.minutosDia > 0 ? c.minutosDia : CONFIG_INICIAL.minutosDia,
    modelos: c.modelos && typeof c.modelos === 'object' ? c.modelos : {},
  }
}

// ---------- Ler a folha ----------

/** Célula lida da API (valor e cor de fundo). */
export interface Celula { v?: string | number | boolean | null; cor?: { red?: number; green?: number; blue?: number } }

const texto = (c?: Celula) => (c?.v == null ? '' : String(c.v).trim())
const intervalo = (s: string) => s.toLowerCase().replace(/\s/g, '').replace(/h/g, '')
const isoDeSerial = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5).toISOString().slice(0, 10)

/** Laranja do fim de modelo (#FCE5CD da aplicação ou outros laranjas pintados à mão); não apanha branco nem amarelo. */
export function eLaranja(cor?: Celula['cor']): boolean {
  if (!cor) return false
  const r = cor.red ?? 0, g = cor.green ?? 0, b = cor.blue ?? 0
  return r >= 0.9 && g >= 0.4 && g <= 0.93 && b <= 0.85 && r - b >= 0.15
}

/** Dias de uma folha do mês (grelha de células a partir de A1). */
export function diasDaGrelha(grelha: Celula[][]): DiaFolha[] {
  const iCab = grelha.findIndex((r) => texto(r[0]).toLowerCase() === 'data')
  if (iCab < 0) return []
  const cab = grelha[iCab].map(texto)
  const horas = cab.map((c, i) => ({ c, i })).filter((x) => /\d+h?\s*-\s*\d+h?/i.test(x.c))
  const iModelo = cab.findIndex((c) => /^modelo/i.test(c))
  const out: DiaFolha[] = []
  for (const r of grelha.slice(iCab + 1)) {
    if (typeof r[0]?.v !== 'number' || r[0].v < 36526) continue // datas anteriores a 2000 = vazio
    out.push({
      data: isoDeSerial(r[0].v),
      horas: horas.map(({ c, i }) => ({ intervalo: intervalo(c), pecas: typeof r[i]?.v === 'number' ? Math.max(0, r[i].v as number) : 0, fim: eLaranja(r[i]?.cor) })),
      modelos: iModelo >= 0 ? texto(r[iModelo]) : '',
    })
  }
  return out
}

// ---------- Modelos de cada dia ----------

/** Chave para comparar nomes: sem acentos, maiúsculas, só letras e números. */
export const chaveModelo = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()

/** «BLIZZARD/ BORABORI» → ['BLIZZARD', 'BORABORI'] */
export const separarModelos = (s: string) => s.split(/[/+;,|]/).map((x) => x.trim()).filter((x) => chaveModelo(x))

export const pecasDia = (d: DiaFolha) => d.horas.reduce((s, h) => s + h.pecas, 0)

/** Reparte as peças do dia pelos modelos escritos, pelas horas até cada laranja. */
export function repartirDia(d: DiaFolha): Parcela[] {
  const total = pecasDia(d)
  const nomes = separarModelos(d.modelos)
  if (!nomes.length) return total > 0 ? [{ nome: '(sem modelo)', chave: '', pecas: total, confirmar: true }] : []
  const out = nomes.map((nome) => ({ nome, chave: chaveModelo(nome), pecas: 0, confirmar: false }))
  if (out.length === 1) { out[0].pecas = total; return out }
  let i = 0
  for (const h of d.horas) {
    out[i].pecas += h.pecas
    if (h.fim && i < out.length - 1) i++
  }
  if (i < out.length - 1) {
    // laranjas a menos para os modelos escritos: reparte por igual e pede confirmação
    const base = Math.floor(total / out.length)
    out.forEach((p, k) => { p.pecas = k === out.length - 1 ? total - base * (out.length - 1) : base; p.confirmar = true })
  }
  return out
}

// ---------- Associações ----------

export interface Sugestao { encId: string; modId: string; rotulo: string; pontos: number }
const digitos = (s: string) => (s.match(/\d{3,}/g) ?? [])

function pontos(nome: string, alvos: (string | undefined)[]): number {
  const k = chaveModelo(nome)
  if (!k) return 0
  let melhor = 0
  for (const a of alvos) {
    const ka = chaveModelo(a ?? '')
    if (!ka) continue
    if (ka === k) melhor = Math.max(melhor, 3)
    else if (ka.includes(k) || k.includes(ka)) melhor = Math.max(melhor, 2)
    if (digitos(k).some((d) => ka.replace(/ /g, '').includes(d))) melhor = Math.max(melhor, 2.5)
    const pal = k.split(' ').filter((p) => p.length >= 4)
    if (pal.some((p) => ka.split(' ').some((q) => q.length >= 4 && (q.startsWith(p.slice(0, 5)) || p.startsWith(q.slice(0, 5)))))) melhor = Math.max(melhor, 1)
  }
  return melhor
}

export const rotuloModelo = (e: Encomenda, m: Modelo) => `${idInterno(e, m)} · ${m.nome}${m.refCliente ? ` (${m.refCliente})` : ''} · ${e.cliente}`

/** Modelos de encomendas que se parecem com o nome escrito na folha (melhores primeiro). */
export function sugerirModelos(nome: string, encomendas: Encomenda[], max = 5): Sugestao[] {
  const out: Sugestao[] = []
  for (const e of encomendas) for (const m of e.modelos) {
    const p = pontos(nome, [m.nome, m.alias, m.refCliente, ...m.variantes.map((v) => v.ref)])
    if (p > 0) out.push({ encId: e.id, modId: m.id, rotulo: rotuloModelo(e, m), pontos: p + (e.estado !== 'Concluída' ? 0.1 : 0) })
  }
  return out.sort((a, b) => b.pontos - a.pontos).slice(0, max)
}

/** Fichas de custo que se parecem com o nome da folha ou com o modelo associado. */
export function sugerirPedidos(nome: string, pedidos: Pedido[], modelo?: Modelo, max = 5): Pedido[] {
  return pedidos
    .map((p) => ({ p, s: Math.max(pontos(nome, [p.peca, p.referencia, p.variante]), modelo ? pontos(modelo.refCliente || modelo.nome, [p.peca, p.referencia]) : 0) }))
    .filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, max).map((x) => x.p)
}

/** € de corte e confeção por peça numa ficha de custo (linhas da Pereira & Cruz). */
export const valorCorteConfecao = (p: Pedido) => Math.round(totaisPorEmpresa(p.linhas).PC * 100) / 100

export function valorPeca(a: Associacao | undefined, pedidos: Pedido[]): number | null {
  if (!a) return null
  if (typeof a.valorPeca === 'number' && a.valorPeca > 0) return a.valorPeca
  const p = a.pedidoId ? pedidos.find((x) => x.id === a.pedidoId) : undefined
  const v = p ? valorCorteConfecao(p) : 0
  return v > 0 ? v : null
}

// ---------- Custos ----------

const fimDeSemana = (iso: string) => [0, 6].includes(new Date(`${iso}T12:00:00Z`).getUTCDay())
export const diaUtil = (iso: string) => !fimDeSemana(iso) && !feriadosPT(+iso.slice(0, 4)).has(iso)

export function diasUteisMes(ano: number, mes: number): number {
  let n = 0
  for (let d = 1; d <= 31; d++) {
    const dt = new Date(Date.UTC(ano, mes - 1, d))
    if (dt.getUTCMonth() !== mes - 1) break
    if (diaUtil(dt.toISOString().slice(0, 10))) n++
  }
  return n
}

export function custoDia(cfg: ConfigRentabilidade, iso: string): number | null {
  if (!cfg.custoMensal) return null
  const n = diasUteisMes(+iso.slice(0, 4), +iso.slice(5, 7))
  return n ? cfg.custoMensal / n : null
}

// ---------- Resumos ----------

export interface ParcelaValor extends Parcela { valorPeca: number | null; associado: boolean }
export interface LinhaDia { data: string; pecas: number; valor: number; pecasSemValor: number; custo: number | null; resultado: number | null; parcelas: ParcelaValor[] }

export function resumirDias(dias: DiaFolha[], cfg: ConfigRentabilidade, pedidos: Pedido[]): LinhaDia[] {
  return dias.filter((d) => pecasDia(d) > 0).map((d) => {
    const parcelas = repartirDia(d).map((p) => {
      const a = cfg.modelos[p.chave]
      return { ...p, valorPeca: valorPeca(a, pedidos), associado: !!a?.modId }
    })
    const valor = parcelas.reduce((s, p) => s + (p.valorPeca ?? 0) * p.pecas, 0)
    const custo = custoDia(cfg, d.data)
    return {
      data: d.data, pecas: pecasDia(d), valor, pecasSemValor: parcelas.filter((p) => p.valorPeca == null).reduce((s, p) => s + p.pecas, 0),
      custo, resultado: custo == null ? null : valor - custo, parcelas,
    }
  })
}

export interface LinhaModelo {
  chave: string; nome: string; dias: number; pecas: number; minutos: number
  minPeca: number | null; valorPeca: number | null; valor: number | null; euroMinuto: number | null; confirmar: boolean; associacao?: Associacao
}

/** Por nome da folha: peças, minutos da linha (parte do dia proporcional às peças) e € por minuto. */
export function resumirModelos(linhas: LinhaDia[], cfg: ConfigRentabilidade): LinhaModelo[] {
  const m = new Map<string, LinhaModelo>()
  for (const l of linhas) for (const p of l.parcelas) {
    const k = p.chave || '(sem modelo)'
    const x = m.get(k) ?? { chave: p.chave, nome: p.nome, dias: 0, pecas: 0, minutos: 0, minPeca: null, valorPeca: p.valorPeca, valor: null, euroMinuto: null, confirmar: false, associacao: cfg.modelos[p.chave] }
    x.dias++
    x.pecas += p.pecas
    x.minutos += l.pecas ? (p.pecas / l.pecas) * cfg.pessoas * cfg.minutosDia : 0
    x.confirmar ||= p.confirmar
    m.set(k, x)
  }
  return [...m.values()].map((x) => {
    const valor = x.valorPeca == null ? null : x.valorPeca * x.pecas
    return { ...x, valor, minPeca: x.pecas ? x.minutos / x.pecas : null, euroMinuto: valor != null && x.minutos ? valor / x.minutos : null }
  }).sort((a, b) => b.pecas - a.pecas)
}

/** Custo de um minuto da linha (custo do dia ÷ pessoas ÷ minutos), para comparar com o € por minuto de cada modelo. */
export function custoMinuto(cfg: ConfigRentabilidade, iso: string): number | null {
  const c = custoDia(cfg, iso)
  return c == null ? null : c / (cfg.pessoas * cfg.minutosDia)
}

// ---------- Avanço das encomendas ----------

export interface Progresso {
  encId: string; modId: string; rotulo: string
  encomendadas: number; confecionadas: number; faltam: number
  ultimoDia: string | null; ritmo: number | null
  fimPrevisto: string | null; limite: string | null; atrasoDias: number | null
}

/** Soma n dias úteis a uma data (o próprio dia não conta). */
export function somarDiasUteis(iso: string, n: number): string {
  let d = new Date(`${iso}T12:00:00Z`)
  let k = 0
  while (k < n) { d = new Date(d.getTime() + 864e5); if (diaUtil(d.toISOString().slice(0, 10))) k++ }
  return d.toISOString().slice(0, 10)
}
function diasUteisEntre(a: string, b: string): number {
  if (b <= a) return 0
  let n = 0, d = new Date(`${a}T12:00:00Z`)
  while (d.toISOString().slice(0, 10) < b) { d = new Date(d.getTime() + 864e5); if (diaUtil(d.toISOString().slice(0, 10))) n++ }
  return n
}

/**
 * Peças confecionadas de cada modelo de encomenda (somadas de todos os nomes da folha associados a ele), ritmo
 * (média por dia nos últimos 5 dias com peças desse modelo) e data prevista para acabar, comparada com o prazo da
 * confeção (ou a entrega, se não houver prazo de confeção).
 */
export function progressoEncomendas(linhas: LinhaDia[], cfg: ConfigRentabilidade, encomendas: Encomenda[], hoje: string): Progresso[] {
  const porModelo = new Map<string, { data: string; pecas: number }[]>()
  for (const l of linhas) for (const p of l.parcelas) {
    const a = cfg.modelos[p.chave]
    if (!a?.encId || !a.modId) continue
    const k = `${a.encId}|${a.modId}`
    const lista = porModelo.get(k) ?? []
    const dia = lista.find((x) => x.data === l.data)
    if (dia) dia.pecas += p.pecas
    else lista.push({ data: l.data, pecas: p.pecas })
    porModelo.set(k, lista)
  }
  const out: Progresso[] = []
  for (const [k, dias] of porModelo) {
    const [encId, modId] = k.split('|')
    const e = encomendas.find((x) => x.id === encId)
    const m = e?.modelos.find((x) => x.id === modId)
    if (!e || !m) continue
    dias.sort((a, b) => a.data.localeCompare(b.data))
    const encomendadas = pecasModelo(m)
    const confecionadas = dias.reduce((s, d) => s + d.pecas, 0)
    const faltam = Math.max(0, encomendadas - confecionadas)
    const ult = dias.slice(-5)
    const ritmo = ult.length ? ult.reduce((s, d) => s + d.pecas, 0) / ult.length : null
    const ultimoDia = dias.length ? dias[dias.length - 1].data : null
    const fimPrevisto = faltam === 0 ? ultimoDia : ritmo ? somarDiasUteis(hoje > (ultimoDia ?? '') ? hoje : ultimoDia!, Math.ceil(faltam / ritmo)) : null
    const limite = e.prazos?.find((p) => p.etapa === 'Confeção')?.data || e.entrega || null
    const atrasoDias = fimPrevisto && limite && fimPrevisto > limite && faltam > 0 ? diasUteisEntre(limite, fimPrevisto) : null
    out.push({ encId, modId, rotulo: rotuloModelo(e, m), encomendadas, confecionadas, faltam, ultimoDia, ritmo, fimPrevisto, limite, atrasoDias })
  }
  return out.sort((a, b) => (b.atrasoDias ?? -1) - (a.atrasoDias ?? -1) || (b.faltam > 0 ? 1 : 0) - (a.faltam > 0 ? 1 : 0) || a.rotulo.localeCompare(b.rotulo))
}
