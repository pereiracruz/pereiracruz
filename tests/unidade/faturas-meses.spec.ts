import { expect, test } from '@playwright/test'
import { mesDaFatura, mesesDasFaturas } from '../../src/lib/mesesFaturas'

// dados fictícios
const f = (recebidaEm: string, data?: string) => ({ recebidaEm, ...(data ? { leitura: { data } as never } : {}) })

test.describe('Faturas recebidas por mês', () => {
  test('mês pela data da fatura; sem leitura, pelo dia em que chegou', () => {
    expect(mesDaFatura(f('2026-11-03T10:00:00Z', '2026-10-28'))).toBe('2026-10')
    expect(mesDaFatura(f('2026-11-03T10:00:00Z'))).toBe('2026-11')
  })

  test('separadores: mês atual e os que têm faturas, o mais recente primeiro, com contagem', () => {
    const r = mesesDasFaturas([f('2026-11-03T10:00:00Z', '2026-10-28'), f('2026-11-05T10:00:00Z'), f('2026-10-01T10:00:00Z')], new Date(2026, 11, 1))
    expect(r.map((x) => [x.id, x.nome, x.n])).toEqual([['2026-12', 'Dezembro 2026', 0], ['2026-11', 'Novembro 2026', 1], ['2026-10', 'Outubro 2026', 2]])
  })
})
