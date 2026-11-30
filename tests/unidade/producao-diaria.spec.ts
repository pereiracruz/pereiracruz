import { expect, test } from '@playwright/test'
import { diaEmBranco, diaVazio, hojeLocal, juntarDias, normalizarDia, type DiaProducao } from '../../src/lib/producao'

const lido = (data: string, pecas: number): DiaProducao =>
  normalizarDia({ data, horas: [{ intervalo: '8h-9h', pecas, fimModelo: false }], modelos: 'E26-082-1', totalEscrito: null, observacoes: [], confianca: 'alta' })

test('produção diária: hoje vem da hora do aparelho, não do UTC', () => {
  expect(hojeLocal(new Date(2026, 6, 15, 0, 30))).toBe('2026-07-15')
  expect(hojeLocal(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
})

test('produção diária: o dia de hoje abre em branco e um dia vazio não conta para escrever', () => {
  const d = diaEmBranco('2026-11-30')
  expect(d.horas).toHaveLength(9)
  expect(diaVazio(d)).toBe(true)
  expect(diaVazio({ ...d, modelos: 'E26-082-1' })).toBe(false)
  expect(diaVazio({ ...d, horas: d.horas.map((h, i) => (i === 0 ? { ...h, pecas: 0 } : h)) })).toBe(false)
  expect(diaVazio({ ...d, horas: d.horas.map((h, i) => (i === 2 ? { ...h, fimModelo: true } : h)) })).toBe(false)
})

test('produção diária: a leitura da folha substitui o dia vazio e o mesmo dia, mantém os preenchidos', () => {
  const vazioHoje = diaEmBranco('2026-11-30')
  const preenchido = lido('2026-11-26', 40)
  const r = juntarDias([vazioHoje, preenchido], [lido('2026-11-27', 50), lido('2026-11-26', 45)])
  expect(r.map((d) => d.data)).toEqual(['2026-11-26', '2026-11-27'])
  expect(r[0].horas[0].pecas).toBe(45)
  // a leitura falhou (nada lido): fica tudo como estava, incluindo o dia de hoje
  expect(juntarDias([vazioHoje], [])).toEqual([vazioHoje])
})
