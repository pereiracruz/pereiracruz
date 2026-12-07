import type { Encomenda } from '../types'
import { distribuir, soma } from './calc'

/**
 * Correção à mão das quantidades lidas (Excel ou PDF lido pela IA) antes de criar a encomenda.
 * A ficha usa `qtd` e a encomenda `qtdEncomenda`: nesta fase são iguais, por isso mudam as duas.
 * Os totais da encomenda (pré-encomenda) acompanham; o stock lido fica como está.
 */
const comTotais = (e: Encomenda): Encomenda => {
  const total = soma(e.modelos.flatMap((m) => m.variantes.map((v) => soma(v.qtdEncomenda))))
  return { ...e, preEncomenda: Math.max(0, total - e.stock) }
}

const inteiro = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0)

/** Muda a quantidade de um tamanho de uma referência (cor). */
export function mudarQtd(e: Encomenda, modId: string, varId: string, tamanho: number, valor: number): Encomenda {
  const q = inteiro(valor)
  return comTotais({ ...e, modelos: e.modelos.map((m) => (m.id !== modId ? m : { ...m, variantes: m.variantes.map((v) => {
    if (v.id !== varId) return v
    const qtdEncomenda = v.qtdEncomenda.map((x, i) => (i === tamanho ? q : x))
    return { ...v, qtdEncomenda, qtd: [...qtdEncomenda] }
  }) })) })
}

/** Muda o total de peças de um modelo: reparte pelas referências e tamanhos na proporção do que foi lido (por igual se estava tudo a zero). */
export function mudarTotalModelo(e: Encomenda, modId: string, total: number): Encomenda {
  const t = inteiro(total)
  return comTotais({ ...e, modelos: e.modelos.map((m) => {
    if (m.id !== modId) return m
    const celulas = m.variantes.flatMap((v) => v.qtdEncomenda)
    if (!celulas.length) return m
    const pesos = soma(celulas) > 0 ? celulas : celulas.map(() => 1)
    const novas = distribuir(t, pesos)
    let k = 0
    return { ...m, variantes: m.variantes.map((v) => {
      const qtdEncomenda = v.qtdEncomenda.map(() => novas[k++])
      return { ...v, qtdEncomenda, qtd: [...qtdEncomenda] }
    }) }
  }) })
}
