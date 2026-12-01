import { MESES_PT } from './bizdocs'
import type { FaturaRecebida } from './faturasRecebidas'

/** Mês de uma fatura recebida («AAAA-MM»): a data da fatura, se já foi lida; senão, o dia em que chegou. */
export function mesDaFatura(f: Pick<FaturaRecebida, 'leitura' | 'recebidaEm'>): string {
  const d = f.leitura?.data && /^\d{4}-\d{2}/.test(f.leitura.data) ? f.leitura.data : f.recebidaEm
  return (d ?? '').slice(0, 7)
}

export const nomeMes = (id: string) => {
  const [a, m] = id.split('-').map(Number)
  return a && m ? `${MESES_PT[m - 1]} ${a}` : 'Sem data'
}

/** Separadores por mês, como no Bizdocs: o mês atual e todos os que têm faturas, o mais recente primeiro. */
export function mesesDasFaturas(faturas: Pick<FaturaRecebida, 'leitura' | 'recebidaEm'>[], hoje = new Date()): { id: string; nome: string; n: number }[] {
  const atual = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`
  const conta = new Map<string, number>([[atual, 0]])
  for (const f of faturas) { const id = mesDaFatura(f); conta.set(id, (conta.get(id) ?? 0) + 1) }
  return [...conta.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([id, n]) => ({ id, nome: nomeMes(id), n }))
}
