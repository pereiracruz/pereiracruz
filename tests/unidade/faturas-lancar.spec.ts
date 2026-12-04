import { expect, test } from '@playwright/test'
import {
  conferir, dadosParaLancar, faturasJaVerificadas, faturasPorVerificar, filaParaLancar, podeLancar, situacaoConferencia, tituloConfirmacao,
  type FaturaLida, type FaturaRecebida, type RegistoEfatura,
} from '../../src/lib/faturasRecebidas'

// dados fictícios
const lida = (x: Partial<FaturaLida> = {}): FaturaLida => ({
  tipoDocumento: 'fatura', numero: 'FT 2026/123', data: '2026-11-05', vencimento: null,
  fornecedor: { nome: 'Fornecedor Teste', nif: '500000000' }, cliente: { nome: "Pereira's Project", nif: '516204475' },
  linhasIva: [{ taxa: 23, base: 100, iva: 23, motivoIsencao: null }], totalSemIva: 100, totalIva: 23, total: 123,
  retencao: null, taxaRetencao: null, aPagar: null, descricao: null, observacoes: [], confianca: 'alta', ...x,
})
const registo = (x: Partial<RegistoEfatura> = {}): RegistoEfatura => ({
  id: '1', empresa: 'PP', nif: '500000000', fornecedor: 'Fornecedor Teste', tipo: 'FT', numero: 'FT 2026/123', data: '2026-11-05',
  total: 123, iva: 23, estado: 'pending', documentoLocal: null, ...x,
})
const fatura = (id: string, x: Partial<FaturaRecebida> = {}): FaturaRecebida => ({
  id, origem: 'email', ficheiro: { nome: `${id}.pdf`, caminho: `x/${id}.pdf` }, recebidaEm: '2026-11-20T10:00:00Z', estado: 'nova', ...x,
})

test.describe('Faturas recebidas: ler e verificar todas', () => {
  test('só as por lançar ainda sem verificação, das mais antigas para as mais recentes', () => {
    const todas = [
      fatura('nova-recente', { recebidaEm: '2026-11-27T08:00:00Z' }),
      fatura('nova-antiga', { recebidaEm: '2026-11-13T08:00:00Z' }),
      fatura('lida-sem-conferir', { estado: 'lida', leitura: lida(), recebidaEm: '2026-11-20T08:00:00Z' }),
      fatura('ja-verificada', { estado: 'conferida', verificacoes: [] }),
      fatura('lancada', { estado: 'lancada' }),
      fatura('ignorada', { estado: 'ignorada' }),
    ]
    expect(faturasPorVerificar(todas).map((f) => f.id)).toEqual(['nova-antiga', 'lida-sem-conferir', 'nova-recente'])
  })

  test('verificar de novo todas: só as por lançar já verificadas, das mais antigas para as mais recentes', () => {
    const todas = [
      fatura('nova', {}),
      fatura('verificada-recente', { estado: 'conferida', leitura: lida(), verificacoes: [], recebidaEm: '2026-11-27T08:00:00Z' }),
      fatura('verificada-antiga', { estado: 'conferida', leitura: lida(), verificacoes: [], recebidaEm: '2026-11-13T08:00:00Z' }),
      fatura('lancada', { estado: 'lancada', verificacoes: [] }),
      fatura('ignorada', { estado: 'ignorada', verificacoes: [] }),
    ]
    expect(faturasJaVerificadas(todas).map((f) => f.id)).toEqual(['verificada-antiga', 'verificada-recente'])
  })
})

test.describe('Faturas recebidas: situação antes de lançar', () => {
  const com = (l: FaturaLida, r: RegistoEfatura | null) => fatura('f', { estado: 'conferida', leitura: l, registo: r, verificacoes: conferir(l, r) })

  test('tudo bate e o registo está por associar: pronta', () => {
    expect(situacaoConferencia(com(lida(), registo()))).toBe('pronta')
  })
  test('sem verificação: nada a lançar', () => {
    expect(situacaoConferencia(fatura('f'))).toBeNull()
  })
  test('total diferente do e-Fatura: diferenças', () => {
    expect(situacaoConferencia(com(lida(), registo({ total: 150 })))).toBe('diferencas')
  })
  test('não encontrada no e-Fatura: diferenças (não se pode lançar)', () => {
    expect(situacaoConferencia(com(lida(), null))).toBe('diferencas')
  })
  test('recibo verde sem vencimento: a confirmar', () => {
    const l = lida({ tipoDocumento: 'recibo verde', retencao: 25, taxaRetencao: 25, aPagar: 98, linhasIva: [{ taxa: 23, base: 100, iva: 23, motivoIsencao: null }] })
    expect(situacaoConferencia(com(l, registo()))).toBe('confirmar')
  })
  test('já associada no TOConline: lançada', () => {
    expect(situacaoConferencia(com(lida(), registo({ estado: 'Registado' })))).toBe('lancada')
  })
})

test.describe('Faturas recebidas: dados da caixa de confirmação', () => {
  test('fatura normal: empresa, fornecedor, documento, IVA e totais', () => {
    const d = Object.fromEntries(dadosParaLancar(lida(), registo()).map((x) => [x.campo, x.valor]))
    expect(d['Fornecedor']).toBe('Fornecedor Teste · NIF 500000000')
    expect(d['Documento']).toBe('fatura FT 2026/123')
    expect(d['Data']).toBe('05/11/2026')
    expect(d['IVA 23 %']).toBe('base 100,00 € · IVA 23,00 €')
    expect(d['Total']).toBe('123,00 €')
    expect(d['Retenção («Total Ret.»)']).toBeUndefined()
    expect(d['Vencimento («Vence a»)']).toBeUndefined()
  })
  test('recibo verde: retenção, a pagar e vencimento', () => {
    const l = lida({ tipoDocumento: 'recibo verde', retencao: 25, taxaRetencao: 25, aPagar: 98, vencimento: '2026-12-05' })
    const d = Object.fromEntries(dadosParaLancar(l, registo()).map((x) => [x.campo, x.valor]))
    expect(d['Retenção («Total Ret.»)']).toBe('25,00 € (25 %)')
    expect(d['A pagar']).toBe('98,00 €')
    expect(d['Vencimento («Vence a»)']).toBe('05/12/2026')
  })
})

test.describe('Faturas recebidas: confirmar uma a uma, mesmo com diferenças', () => {
  const com = (id: string, l: FaturaLida, r: RegistoEfatura | null, recebidaEm = '2026-11-20T10:00:00Z') =>
    fatura(id, { estado: 'conferida', leitura: l, registo: r, verificacoes: conferir(l, r), recebidaEm })

  test('só a data errada: pode associar e a caixa diz que a data está diferente', () => {
    const f = com('data', lida({ data: '2026-11-06' }), registo())
    expect(situacaoConferencia(f)).toBe('diferencas')
    expect(podeLancar(f)).toBe(true)
    expect(tituloConfirmacao(f)).toBe('A data está diferente do e-Fatura. Quer associar na mesma?')
  })
  test('várias diferenças e tudo certo', () => {
    expect(tituloConfirmacao(com('v', lida({ data: '2026-11-06', numero: 'FT 2026/999' }), registo()))).toBe('2 dados estão diferentes do e-Fatura. Quer associar na mesma?')
    expect(tituloConfirmacao(com('ok', lida(), registo()))).toBe('Confirma os dados desta fatura?')
  })
  test('sem registo no e-Fatura, já associada, lançada ou por verificar: não entra', () => {
    expect(podeLancar(com('sem', lida(), null))).toBe(false)
    expect(podeLancar(com('assoc', lida(), registo({ estado: 'Registado' })))).toBe(false)
    expect(podeLancar({ ...com('lanc', lida(), registo()), estado: 'lancada' })).toBe(false)
    expect(podeLancar(fatura('nova'))).toBe(false)
  })
  test('fila: primeiro as que batem certo, depois a confirmar, por fim com diferenças', () => {
    const verde = lida({ tipoDocumento: 'recibo verde', retencao: 25, taxaRetencao: 25, aPagar: 98 })
    const todas = [
      com('diferenca', lida({ data: '2026-11-06' }), registo(), '2026-11-10T10:00:00Z'),
      com('confirmar', verde, registo(), '2026-11-11T10:00:00Z'),
      com('pronta-recente', lida(), registo(), '2026-11-25T10:00:00Z'),
      com('pronta-antiga', lida(), registo(), '2026-11-12T10:00:00Z'),
      com('nao-encontrada', lida(), null),
    ]
    expect(filaParaLancar(todas)).toEqual(['pronta-antiga', 'pronta-recente', 'confirmar', 'diferenca'])
  })
})

test.describe('Faturas recebidas: «Lançar» numa fatura que não está no e-Fatura', () => {
  test('a caixa pergunta se quer marcar como lançada na mesma e mostra a empresa lida', () => {
    const f = fatura('x', { estado: 'conferida', leitura: lida(), registo: null, verificacoes: conferir(lida(), null) })
    expect(tituloConfirmacao(f)).toBe('Não está no e-Fatura. Quer marcar como lançada na mesma?')
    const d = Object.fromEntries(dadosParaLancar(lida(), null).map((x) => [x.campo, x.valor]))
    expect(d['Empresa']).toBe("Pereira's Project · NIF 516204475 (não encontrada no e-Fatura)")
    expect(d['Total']).toBe('123,00 €')
  })
})
