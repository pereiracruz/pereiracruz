import * as XLSX from 'xlsx'
import type { Encomenda, Modelo, Variante } from '../types'
import { slug } from './format'

/**
 * Leitor de encomendas em Excel (sem IA): encontra a linha de cabeçalho, as colunas de tamanhos,
 * referência, descrição, cor, quantidade e preço. Confere cada linha com a coluna de quantidade do ficheiro.
 *
 * - Uma linha sem referência com tamanhos (ex.: 25…32 depois de XS…XL) muda os tamanhos das linhas seguintes:
 *   cada modelo fica com a sua escala.
 * - Lê todas as folhas com a tabela. Pelo nome: «STOCK» = stock, «TOTAL»/«FINAL» = quantidade final
 *   (pré-encomenda + stock), as outras = pré-encomenda. Se houver as três, confere pré + stock = total.
 * - Numa folha só, as linhas com cor «stock» somam ao stock da mesma referência.
 */

const RE_TAM = /^(\d{2}|XXS|XS|S|M|L|XL|XXL|[2-5]XL|\d{1,2}M|\d{1,2}Y|\d{1,2}A|L\d{2}|T\d{1,2}|\d{2}\/\d{2})$/i
const RE_REF = /^(style|ref|refer[eê]ncia|r[ée]f[ée]rence|article|art\.?|code|modelo|item)/i
const RE_DESC = /^(desc|designa|libell|nome|name)/i
const RE_COR = /^(colou?r|cor|couleur|coloris)/i
const RE_QTD = /^(qty|qt[eé]|quant|total|pcs|pe[çc]as)/i
const RE_PRECO = /(^unit|^pvp|price|prix|pre[çc]o)/i
const RE_VALOR = /(value|valor|montant|amount)/i
const RE_STOCK = /^stock$/i
const RE_FOLHA_STOCK = /stock/i
const RE_FOLHA_TOTAL = /total|final/i

export interface PerguntaCliente { ref: string; texto: string }
export interface LeituraExcel {
  ok: boolean
  erro?: string
  folha: string
  linhaCabecalho: number
  tamanhos: string[]
  colunasExtra: string[]
  modelos: Modelo[]
  preEncomenda: number
  stock: number
  temPrecos: boolean
  linhasLidas: number
  linhasComDiferenca: { linha: number; ref: string; lida: number; ficheiro: number; folha?: string; tamanho?: string }[]
  perguntas: PerguntaCliente[]
  notasPorRef: Record<string, string[]>
  // leitura de PDF com IA
  origem?: 'excel' | 'ia'
  documento?: { cliente: string | null; numero: string | null; data: string | null; entrega: string | null }
  notasDocumento?: string[]
  totaisDoc?: { pecas: number; valor: number; porTamanho?: number[] }
  linhasDuvidosas?: { ref: string; cor: string; pagina: number }[]
}

const titulo = (s: string) => s.toLowerCase().replace(/(^|\s|-)\S/g, (c) => c.toUpperCase())
const prefixoComum = (frases: string[]) => {
  const ps = frases.map((f) => f.trim().split(/\s+/))
  const out: string[] = []
  for (let i = 0; i < ps[0].length; i++) { if (ps.every((p) => p[i] === ps[0][i])) out.push(ps[0][i]); else break }
  return out.join(' ')
}
const numero = (c: unknown) => Number(String(c ?? '').replace(/\s/g, '').replace(',', '.')) || 0
/** Junta escalas mantendo a ordem em que os tamanhos aparecem. */
const juntarEscalas = (escalas: string[][]) => escalas.flat().filter((t, i, a) => a.indexOf(t) === i)

/** Uma linha de referência de uma folha: quantidades por tamanho (na escala ativa nessa linha). */
interface LinhaFolha { ref: string; desc: string; cor: string; escala: string[]; q: Record<string, number>; preco: number; extra: string[]; linha: number }
interface Folha {
  nome: string; linhaCabecalho: number; linhas: LinhaFolha[]; tamanhos: string[]; colunasExtra: string[]
  difs: LeituraExcel['linhasComDiferenca']; total?: { pecas: number; valor: number }
}

function lerFolha(nome: string, linhas: unknown[][], semTamanhos: boolean): Folha | null {
  const txt = (c: unknown) => String(c ?? '').trim()
  const temRef = (l: unknown[]) => l.some((c) => RE_REF.test(txt(c)))
  const iCab = semTamanhos
    ? linhas.findIndex((l) => temRef(l) && l.some((c) => RE_QTD.test(txt(c))))
    : linhas.findIndex((l) => l.filter((c) => RE_TAM.test(txt(c))).length >= 3 && temRef(l))
  if (iCab < 0) return null
  const cab = linhas[iCab].map(txt)
  const col = (re: RegExp) => cab.findIndex((c) => re.test(c))
  const cRef = col(RE_REF), cDesc = col(RE_DESC), cCor = col(RE_COR), cPreco = col(RE_PRECO), cQtd = col(RE_QTD)
  const cValor = cab.findIndex((c, i) => i !== cPreco && RE_VALOR.test(c))
  // mapa coluna → tamanho; uma linha sem referência com ≥3 tamanhos troca o mapa (outra escala)
  const mapaDe = (l: unknown[]) => new Map(l.map((c, i) => [i, txt(c)] as const).filter(([i, c]) => i !== cRef && RE_TAM.test(c)))
  let mapa = semTamanhos ? new Map([[cQtd, 'Total']]) : mapaDe(linhas[iCab])
  const colunasTam = new Set(mapa.keys())
  const lidas: LinhaFolha[] = []
  const difs: Folha['difs'] = []
  let total: Folha['total']
  linhas.slice(iCab + 1).forEach((l, k) => {
    const ref = txt(l[cRef])
    if (!ref || /^total/i.test(ref)) {
      // sub-cabeçalho de tamanhos: sem quantidade (uma linha de totais por tamanho tem a quantidade preenchida)
      const novo = semTamanhos || (cQtd >= 0 && txt(l[cQtd]) !== '') ? null : mapaDe(l)
      if (novo && novo.size >= 3) { mapa = novo; for (const c of novo.keys()) colunasTam.add(c); return }
      // linha de totais do documento (sem referência, com quantidade)
      if (cQtd >= 0 && numero(l[cQtd]) > 0) total = { pecas: numero(l[cQtd]), valor: cValor >= 0 ? Math.round(numero(l[cValor]) * 100) / 100 : 0 }
      return
    }
    const escala = [...mapa.values()]
    const q: Record<string, number> = {}
    for (const [c, t] of mapa) q[t] = Math.round(numero(l[c]))
    const s = Object.values(q).reduce((a, b) => a + b, 0)
    if (s === 0) return
    if (!semTamanhos && cQtd >= 0 && txt(l[cQtd]) !== '' && numero(l[cQtd]) !== s) difs.push({ linha: iCab + k + 2, ref, lida: s, ficheiro: numero(l[cQtd]), folha: nome })
    lidas.push({ ref, desc: cDesc >= 0 ? txt(l[cDesc]) : ref, cor: cCor >= 0 ? txt(l[cCor]) : '', escala, q, preco: cPreco >= 0 ? numero(l[cPreco]) : 0, extra: [], linha: iCab + k + 2 })
  })
  const usadas = new Set([cRef, cDesc, cCor, cQtd, cPreco, cValor, ...colunasTam])
  const cExtra = cab.map((c, i) => (c && !usadas.has(i) ? i : -1)).filter((i) => i >= 0)
  // colunas extra (observações, perguntas do cliente)
  for (const ll of lidas) { const l = linhas[ll.linha - 1]; ll.extra = cExtra.map((i) => txt(l[i])).filter(Boolean) }
  return { nome, linhaCabecalho: iCab + 1, linhas: lidas, tamanhos: juntarEscalas(lidas.map((l) => l.escala)), colunasExtra: cExtra.map((i) => cab[i]), difs, total }
}

type PorTamanho = Record<string, number>
const somar = (a: PorTamanho, b: PorTamanho) => { const r = { ...a }; for (const [t, n] of Object.entries(b)) r[t] = (r[t] ?? 0) + n; return r }
const subtrair = (a: PorTamanho, b: PorTamanho) => { const r = { ...a }; for (const [t, n] of Object.entries(b)) r[t] = (r[t] ?? 0) - n; return r }

export function lerEncomendaExcel(buf: ArrayBuffer, nomesConhecidos: string[] = []): LeituraExcel {
  const wb = XLSX.read(buf)
  const vazio = (erro: string): LeituraExcel => ({ ok: false, erro, folha: '', linhaCabecalho: 0, tamanhos: [], colunasExtra: [], modelos: [], preEncomenda: 0, stock: 0, temPrecos: false, linhasLidas: 0, linhasComDiferenca: [], perguntas: [], notasPorRef: {} })

  // 1.º procura tabelas com colunas de tamanhos; se nenhuma folha as tiver, aceita uma tabela
  // só com referência e quantidade total por modelo (fica um único "tamanho": Total)
  let folhas: Folha[] = []
  for (const semTamanhos of [false, true]) {
    folhas = wb.SheetNames.map((n) => lerFolha(n, XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n], { header: 1, defval: '', raw: true }), semTamanhos)).filter((f): f is Folha => !!f)
    if (folhas.length) break
  }
  if (!folhas.length) return vazio('Não encontrei uma tabela com referência e colunas de tamanhos ou de quantidade.')
  folhas = folhas.filter((f) => f.linhas.length)
  if (!folhas.length) return vazio('Encontrei o cabeçalho mas nenhuma linha com quantidades.')

  const fStock = folhas.find((f) => RE_FOLHA_STOCK.test(f.nome) && !RE_FOLHA_TOTAL.test(f.nome))
  const fTotal = folhas.find((f) => RE_FOLHA_TOTAL.test(f.nome) && f !== fStock)
  const fPre = folhas.find((f) => f !== fStock && f !== fTotal)
  const usadas = [fPre, fStock, fTotal].filter((f): f is Folha => !!f)
  const principal = fPre ?? fTotal ?? fStock!

  // por referência: pré-encomenda e stock por tamanho, escala, descrição, preço…
  type Ref = { desc: string; cor: string; escala: string[]; pre: PorTamanho; stock: PorTamanho; total?: PorTamanho; linhaTotal?: number; preco: number; linhas: number; extra: string[] }
  const porRef = new Map<string, Ref>()
  const obter = (l: LinhaFolha) => {
    const e = porRef.get(l.ref) ?? { desc: l.desc, cor: '', escala: [], pre: {}, stock: {}, preco: 0, linhas: 0, extra: [] }
    e.escala = juntarEscalas([e.escala, l.escala])
    if (l.preco && !e.preco) e.preco = l.preco
    for (const x of l.extra) if (!e.extra.includes(x)) e.extra.push(x)
    porRef.set(l.ref, e)
    return e
  }
  for (const l of fPre?.linhas ?? []) {
    const e = obter(l)
    if (!fStock && RE_STOCK.test(l.cor)) e.stock = somar(e.stock, l.q) // folha única: linhas «stock»
    else { e.pre = somar(e.pre, l.q); e.cor = e.cor || l.cor; e.linhas++ }
  }
  for (const l of fStock?.linhas ?? []) { const e = obter(l); e.stock = somar(e.stock, l.q); e.cor = e.cor || l.cor }
  for (const l of fTotal?.linhas ?? []) { const e = obter(l); e.total = somar(e.total ?? {}, l.q); e.linhaTotal ??= l.linha; e.cor = e.cor || l.cor }

  const difs = usadas.flatMap((f) => f.difs)
  for (const [ref, e] of porRef) {
    if (!e.total) continue
    // sem folha de pré-encomenda, a pré-encomenda é o total menos o stock
    if (!fPre) { e.pre = subtrair(e.total, e.stock); e.linhas = 1; continue }
    for (const t of e.escala) {
      const lida = (e.pre[t] ?? 0) + (e.stock[t] ?? 0), ficheiro = e.total[t] ?? 0
      if (lida !== ficheiro) difs.push({ linha: e.linhaTotal!, ref, lida, ficheiro, folha: fTotal!.nome, tamanho: t })
    }
  }
  // a quantidade usada é sempre pré-encomenda + stock; as diferenças para a folha do total ficam assinaladas

  // agrupar referências em modelos: mesmo código sem o último carácter (ex.: 8H260801JU1/JU2 → JU)
  const grupos = new Map<string, string[]>()
  for (const ref of porRef.keys()) {
    const k = ref.replace(/[0-9A-Z]$/i, '')
    grupos.set(k, [...(grupos.get(k) ?? []), ref])
  }
  const perguntas: PerguntaCliente[] = []
  const notasPorRef: Record<string, string[]> = {}
  const modelos: Modelo[] = []
  for (const refs of grupos.values()) {
    const descs = refs.map((r) => porRef.get(r)!.desc)
    const conhecido = nomesConhecidos.find((n) => descs[0].toUpperCase().startsWith(n.toUpperCase()))
    let nome = conhecido ?? (refs.length > 1 ? prefixoComum(descs) : '')
    if (!nome) nome = descs[0].split(/\s+/).slice(0, 2).join(' ')
    const escala = juntarEscalas(refs.map((r) => porRef.get(r)!.escala))
    const variantes: Variante[] = refs.map((r) => {
      const e = porRef.get(r)!
      const resto = e.desc.slice(nome.length).trim() || e.cor || r
      const stock = escala.map((t) => e.stock[t] ?? 0)
      const total = escala.map((t, i) => (e.pre[t] ?? 0) + stock[i])
      for (const x of e.extra) {
        if (/\?\s*$/.test(x)) perguntas.push({ ref: r, texto: x })
        else (notasPorRef[r] ??= []).push(x)
      }
      return {
        id: slug(r), ref: r, nome: titulo(resto), refCor: (e.cor || resto).toUpperCase(), codigoLavagem: 'A definir',
        qtdEncomenda: total, qtd: [...total], preco: e.preco, fichaGerada: false, linhasOrigem: e.linhas > 1 ? e.linhas : undefined,
        qtdStock: stock.some(Boolean) ? stock : undefined,
      }
    })
    modelos.push({
      id: slug(nome), nome: titulo(nome), tipoPeca: /denim|jean|calç|pant/i.test(nome) ? 'Calças' : 'A definir', descricao: titulo(nome).toUpperCase(),
      escala, techPack: false, variantes, estado: 'sem-ficha', materiais: [], operacoes: [],
      // média de 20 calças por caixa; modelos de criança (tamanhos em meses/anos) ≈ 40
      observacoes: [], novasObservacoes: [], medidas: [], versoes: [], caixaMax: escala.some((t) => /^\d{1,2}[MYA]$/i.test(t)) ? 40 : 20,
    })
  }
  const soma = (f: (v: Variante) => number[]) => modelos.flatMap((m) => m.variantes.flatMap(f)).reduce((a, b) => a + b, 0)
  const stock = soma((v) => v.qtdStock ?? [])
  // total do documento: linha de totais da folha da quantidade final (ou da única folha)
  const fFinal = fTotal ?? (fStock ? undefined : principal)
  const totaisDoc = fFinal?.total
  return {
    ok: true, folha: usadas.map((f) => f.nome).join(' + '), linhaCabecalho: principal.linhaCabecalho,
    tamanhos: juntarEscalas(modelos.map((m) => m.escala)), colunasExtra: juntarEscalas(usadas.map((f) => f.colunasExtra)), modelos,
    stock, preEncomenda: soma((v) => v.qtdEncomenda) - stock, temPrecos: modelos.some((m) => m.variantes.some((v) => v.preco > 0)),
    linhasLidas: principal.linhas.length, linhasComDiferenca: difs, perguntas, notasPorRef,
    ...(totaisDoc ? { totaisDoc } : {}),
  }
}

/** Coleção a partir dos nomes dos ficheiros (ex.: DENIMFW26 → FW26). */
export const colecaoDosFicheiros = (nomes: string[]) => nomes.join(' ').match(/(SS|FW|AW|PE|AH)\s?(\d{2})/i)?.slice(1).join('').toUpperCase() ?? ''

export function encomendaDaLeitura(l: LeituraExcel, cliente: string, colecao: string, modo: Encomenda['modoServico'], ficheiros: string[]): Encomenda {
  let id = slug(`${cliente}-${colecao || 'encomenda'}`)
  id = `${id}-${Date.now().toString(36).slice(-4)}`
  return {
    id, cliente, colecao: colecao || l.documento?.numero || '—', modoServico: modo, entrega: l.documento?.entrega ?? '', criadaEm: new Date().toISOString().slice(0, 10), estado: 'Em revisão',
    preEncomenda: l.preEncomenda, stock: l.stock, ficheiros, modelos: l.modelos,
    numeroDocumento: l.documento?.numero ?? undefined, dataDocumento: l.documento?.data ?? undefined,
    notas: [
      ...(l.notasDocumento ?? []),
      ...l.perguntas.map((p) => `Pergunta do cliente (${p.ref}): ${p.texto}`),
      ...Object.entries(l.notasPorRef).map(([ref, ns]) => `${ref}: ${ns.join(' · ')}`),
      ...(!l.temPrecos ? ['A encomenda não traz preços.'] : []),
      ...(l.documento?.entrega ? [] : ['Data de entrega: confirmar no email do cliente.']),
    ],
    totaisDocumento: l.totaisDoc ?? { pecas: l.preEncomenda + l.stock, valor: 0 },
  }
}
