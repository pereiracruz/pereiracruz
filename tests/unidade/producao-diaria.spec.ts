import { expect, test } from '@playwright/test'
import { diaEmBranco, diaVazio, diasVaziosNaFolha, feriadosPT, hojeLocal, juntarDias, normalizarDia, type DiaProducao } from '../../src/lib/producao'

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

test('dias não criados: feriados nacionais (fixos e móveis)', () => {
  const f = feriadosPT(2026)
  // Páscoa 2026 = 5 de abril → Sexta-feira Santa 3/4, Corpo de Deus 4/6
  for (const d of ['2026-01-01', '2026-04-03', '2026-04-05', '2026-04-25', '2026-05-01', '2026-06-04', '2026-06-10', '2026-08-15', '2026-10-05', '2026-11-01', '2026-12-01', '2026-12-08', '2026-12-25']) expect(f.has(d), d).toBe(true)
  expect(f.has('2026-11-30')).toBe(false)
  expect(feriadosPT(2027).has('2027-03-26')).toBe(true) // Sexta-feira Santa 2027
})

test('dias não criados: dias úteis sem nenhuma hora preenchida, antes de hoje', () => {
  const serial = (iso: string) => (Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 864e5
  // cabeçalho na linha 1; colunas B e C são horas
  const datas = ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']
  const valores: unknown[][] = [['Data', '8h-9h', '9h-10h'],
    [serial('2026-11-26'), 40, 42], // preenchido
    [serial('2026-11-27'), '', null], // vazio → em falta
    [serial('2026-11-28')], // sábado
    [serial('2026-11-30'), undefined, 0], // zero conta como preenchido
    [serial('2026-12-01')], // feriado
    [serial('2026-12-02')], // vazio → em falta
    [serial('2026-12-03')], // hoje → ainda não conta
  ]
  const linhaPorData = new Map(datas.map((d, i) => [serial(d), i + 2]))
  const colHora = new Map([['8-9', 2], ['9-10', 3]])
  expect(diasVaziosNaFolha({ linhaPorData, colHora, valores }, '2026-12-03')).toEqual(['2026-11-27', '2026-12-02'])
})
