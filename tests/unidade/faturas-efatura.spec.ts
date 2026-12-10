import { expect, test } from '@playwright/test'
import {
  chaveNumero, conferir, escolherRegisto, filtrarFaturas, numerosIguais,
  type FaturaLida, type FaturaRecebida, type RegistoEfatura,
} from '../../src/lib/faturasRecebidas'

// dados fictícios
const lida = (x: Partial<FaturaLida> = {}): FaturaLida => ({
  tipoDocumento: 'fatura', numero: 'FT 2026/123', data: '2026-11-05', vencimento: null,
  fornecedor: { nome: 'Fornecedor Teste', nif: '500000000' }, cliente: { nome: 'Pereira & Cruz', nif: '501311637' },
  linhasIva: [{ taxa: 23, base: 100, iva: 23, motivoIsencao: null }], totalSemIva: 100, totalIva: 23, total: 123,
  retencao: null, taxaRetencao: null, aPagar: null, descricao: null, observacoes: [], confianca: 'alta', ...x,
})
const registo = (x: Partial<RegistoEfatura> = {}): RegistoEfatura => ({
  id: '1', empresa: 'PC', nif: '500000000', fornecedor: 'Fornecedor Teste', tipo: 'FT', numero: 'FT 2026/123', data: '2026-11-05',
  total: 123, iva: 23, estado: 'pending', documentoLocal: null, ...x,
})
const fatura = (id: string, x: Partial<FaturaRecebida> = {}): FaturaRecebida => ({
  id, origem: 'email', ficheiro: { nome: `${id}.pdf`, caminho: `x/${id}.pdf` }, recebidaEm: '2026-11-20T10:00:00Z', estado: 'conferida', ...x,
})

test.describe('Faturas recebidas: número do documento × e-Fatura', () => {
  test('a parte final do número ignora a série e os zeros à esquerda', () => {
    expect(chaveNumero('FT2026 K2126/210000467032')).toBe('210000467032')
    expect(chaveNumero('FT 2026/0181')).toBe('181')
  })

  test('a mesma fatura com a série escrita de outra forma é o mesmo número', () => {
    expect(numerosIguais('FT210000467032', 'FT2026 K2126/210000467032')).toBe(true)
    expect(numerosIguais('FT 2026/181', 'FT2026/181')).toBe(true)
    expect(numerosIguais('FT 2026/181', 'FT 2026/182')).toBe(false)
  })

  test('números curtos só coincidem pela parte final quando a data também coincide', () => {
    expect(numerosIguais('FT A/181', 'FR B/181')).toBe(false)
    expect(numerosIguais('FT A/181', 'FR B/181', true)).toBe(true)
  })

  test('encontra o registo pela parte final do número e confere-o sem diferença', () => {
    const l = lida({ numero: 'FT210000467032', total: 0.26, totalSemIva: 0.26, totalIva: 0, linhasIva: [{ taxa: 0, base: 0.26, iva: 0, motivoIsencao: 'Não sujeito' }] })
    const r = registo({ numero: 'FT2026 K2126/210000467032', total: 0.26, iva: 0 })
    expect(escolherRegisto(l, [registo({ id: 'outro', numero: 'FT2026 K2126/210000467000' }), r])?.numero).toBe(r.numero)
    const numero = conferir(l, r).find((v) => v.campo === 'Número')
    expect(numero?.ok).toBe(true)
    expect(numero?.nota).toContain('série')
  })

  test('sem número que coincida, usa a data e o total quando há só um registo assim', () => {
    expect(escolherRegisto(lida({ numero: 'ilegível' }), [registo({ numero: 'FT X/9' })])?.numero).toBe('FT X/9')
    expect(escolherRegisto(lida({ numero: 'ilegível' }), [registo({ id: 'a', numero: 'FT X/9' }), registo({ id: 'b', numero: 'FT X/10' })])).toBeNull()
  })
})

test.describe('Faturas recebidas: isenção do RITI num fornecedor português', () => {
  test('fica «a confirmar» em vez de «ok»', () => {
    const l = lida({ linhasIva: [{ taxa: 0, base: 100, iva: 0, motivoIsencao: 'Isento artigo 14.º do RITI' }], totalIva: 0, total: 100 })
    const v = conferir(l, null).find((x) => x.campo === 'Isenção de IVA')
    expect(v?.ok).toBeNull()
    expect(v?.nota).toContain('intracomunitária')
  })
  test('outros motivos de isenção continuam ok', () => {
    const l = lida({ linhasIva: [{ taxa: 0, base: 100, iva: 0, motivoIsencao: 'Artigo 9.º do CIVA' }], totalIva: 0, total: 100 })
    expect(conferir(l, null).find((x) => x.campo === 'Isenção de IVA')?.ok).toBe(true)
  })
})

test.describe('Faturas recebidas: filtros da página', () => {
  const pronta = fatura('pronta', { leitura: lida(), registo: registo(), verificacoes: [{ campo: 'Total', lido: '', efatura: '', ok: true }] })
  const confirmar = fatura('confirmar', { leitura: lida(), registo: registo({ empresa: 'PP' }), verificacoes: [{ campo: 'Isenção', lido: '', efatura: '', ok: null }] })
  const diferente = fatura('diferente', { leitura: lida(), registo: registo(), verificacoes: [{ campo: 'Data', lido: '', efatura: '', ok: false }] })
  const naoEncontrada = fatura('nao-encontrada', { leitura: lida({ cliente: { nome: null, nif: '516204475' } }), registo: null, verificacoes: [{ campo: 'e-Fatura', lido: '', efatura: '', ok: false }] })
  const porVerificar = fatura('por-verificar', { estado: 'nova' })
  const todas = [pronta, confirmar, diferente, naoEncontrada, porVerificar]
  const ids = (l: FaturaRecebida[]) => l.map((f) => f.id)

  test('por situação', () => {
    expect(ids(filtrarFaturas(todas, 'todas', 'pronta'))).toEqual(['pronta'])
    expect(ids(filtrarFaturas(todas, 'todas', 'confirmar'))).toEqual(['confirmar'])
    expect(ids(filtrarFaturas(todas, 'todas', 'diferencas'))).toEqual(['diferente'])
    expect(ids(filtrarFaturas(todas, 'todas', 'nao-encontrada'))).toEqual(['nao-encontrada'])
    expect(ids(filtrarFaturas(todas, 'todas', 'por-verificar'))).toEqual(['por-verificar'])
    expect(filtrarFaturas(todas, 'todas', 'todas')).toHaveLength(5)
  })

  test('por empresa (registo do e-Fatura ou, sem ele, NIF do cliente)', () => {
    expect(ids(filtrarFaturas(todas, 'PC', 'todas'))).toEqual(['pronta', 'diferente'])
    expect(ids(filtrarFaturas(todas, 'PP', 'todas'))).toEqual(['confirmar', 'nao-encontrada'])
    expect(ids(filtrarFaturas(todas, 'sem', 'todas'))).toEqual(['nao-encontrada'])
  })
})
