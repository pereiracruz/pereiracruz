import type { OrcamentoMoldes, PrecoModelista } from '../types'

/**
 * Moldes para clientes novos ou projetos novos: ou o cliente dá os moldes, ou somos nós a desenvolvê-los com a modelista
 * subcontratada. Nesse caso cota-se pela tabela dela: base do molde + escala por tamanho (graduação) + tabela de medidas.
 * Os moldes são faturados ao cliente à parte: não entram no custo por peça.
 */

const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Molde da tabela que corresponde ao tipo de peça (o utilizador pode mudar). */
export function moldeSugerido(tabela: PrecoModelista[], tipoPeca: string, tecido = ''): PrecoModelista | undefined {
  const moldes = tabela.filter((x) => x.seccao === 'Moldes')
  const t = norm(`${tipoPeca} ${tecido}`)
  const por = (re: RegExp) => moldes.find((x) => re.test(norm(x.descricao)))
  if (/hoodie|capuz/.test(t)) return por(/hoodie/)
  if (/sweat/.test(t)) return por(/sweat/)
  if (/blazer|blaser/.test(t)) return por(/blazer/)
  if (/casaco|blus|parka|jaqueta|jacket/.test(t)) return por(/blusao/)
  if (/camisa|shirt/.test(t)) return por(/camisa/)
  if (/vestido/.test(t)) return por(/vestido/)
  if (/saia/.test(t)) return por(/saia/)
  if (/calc/.test(t) && /ganga|denim|sarja|chino/.test(t)) return por(/denim/)
  if (/calc/.test(t)) return por(/calca basica/)
  return moldes[0]
}

export interface EscolhaMoldes {
  molde: PrecoModelista
  base: number // valor do molde (pode ser dentro do intervalo da tabela)
  tamanhos: number // nº de tamanhos a graduar (escala)
  escala: number // € por tamanho
  tabela?: PrecoModelista // tabela de medidas, se a modelista a fizer
}

const fmt = (v: number) => String(Math.round(v * 10000) / 10000)

/** Custo dos moldes de um modelo (uma vez). */
export function custoMoldes(e: EscolhaMoldes): number {
  return Math.round((e.base + Math.max(0, e.tamanhos) * e.escala + (e.tabela?.valor ?? 0)) * 10000) / 10000
}

/** Orçamento dos moldes (faturado ao cliente à parte, fora do custo por peça). `faturar` começa igual ao custo. */
export function orcamentoMoldes(e: EscolhaMoldes, faturar?: number): OrcamentoMoldes {
  const custo = custoMoldes(e)
  const partes = [`base ${fmt(e.base)} €`, ...(e.tamanhos > 0 ? [`escala ${e.tamanhos} × ${fmt(e.escala)} €`] : []), ...(e.tabela ? [`${e.tabela.descricao.toLowerCase()} ${fmt(e.tabela.valor)} €`] : [])]
  return {
    molde: e.molde.descricao, base: e.base, tamanhos: Math.max(0, e.tamanhos), escala: e.escala, tabela: e.tabela?.descricao,
    detalhe: partes.join(' + ').replace(/\./g, ','), custo, faturar: faturar ?? custo,
  }
}
