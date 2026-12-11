import { expect, test } from '@playwright/test'
import * as XLSX from 'xlsx'
import { encomendaDaLeitura, lerEncomendaExcel } from '../../src/lib/lerEncomendaExcel'

// Ficheiro fictício com a forma das encomendas de pré-encomenda + stock: três folhas iguais,
// camisas em XS…XL e calças em 25…32 (sub-cabeçalho sem referência a meio da tabela), linha de totais no fim.
const CAB = ['Style', 'Description', 'Color', 'Purchase price (€)', 'XS', 'S', 'M', 'L', 'XL', '', '', '', 'Qty', 'Purchasing value (€)']
const SUB = ['', '', '', '', 25, 26, 27, 28, 29, 30, 31, 32, '', '']
type Linha = [string, string, number, number[]]
const folha = (linhas: Linha[], totais = false) => {
  const l = (r: Linha) => { const q = r[3]; const s = q.reduce((a, b) => a + b, 0); return [r[0], r[1], 'BLUE', r[2], ...q, ...Array(8 - q.length).fill(''), s, s * r[2]] }
  const rows: unknown[][] = [CAB, l(linhas[0]), SUB, ...linhas.slice(1).map(l)]
  if (totais) {
    const pecas = linhas.reduce((n, r) => n + r[3].reduce((a, b) => a + b, 0), 0)
    rows.push(['', '', '', '', '', '', '', '', '', '', '', '', pecas, linhas.reduce((n, r) => n + r[3].reduce((a, b) => a + b, 0) * r[2], 0)])
  }
  return XLSX.utils.aoa_to_sheet(rows)
}
const PRE: Linha[] = [
  ['9X99CAMISAAW', 'CAMISA TESTE ACID WASH', 30, [1, 2, 3, 2, 1]],
  ['9X99CALCAMB', 'DENIM TESTE MEDIUM BLUE', 20, [1, 2, 3, 4, 5, 6, 7, 8]],
  ['9X99CALCAWH', 'DENIM TESTE WHITE', 20, [0, 1, 0, 1, 0, 1, 0, 1]],
]
const STOCK: Linha[] = [
  ['9X99CAMISAAW', 'CAMISA TESTE ACID WASH', 30, [0, 0, 0, 0, 0]],
  ['9X99CALCAMB', 'DENIM TESTE MEDIUM BLUE', 20, [2, 2, 2, 2, 2, 2, 2, 2]],
  ['9X99CALCAWH', 'DENIM TESTE WHITE', 20, [0, 0, 0, 0, 0, 0, 0, 0]],
]
const somarLinhas = (a: Linha[], b: Linha[]): Linha[] => a.map((r, i) => [r[0], r[1], r[2], r[3].map((x, k) => x + b[i][3][k])])
const livro = (folhas: Record<string, XLSX.WorkSheet>) => {
  const wb = XLSX.utils.book_new()
  for (const [n, f] of Object.entries(folhas)) XLSX.utils.book_append_sheet(wb, f, n)
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}

test.describe('Encomenda em Excel', () => {
  test('lê pré-encomenda, stock e total em folhas separadas, com uma escala por modelo', () => {
    const l = lerEncomendaExcel(livro({ PRE_ORDER: folha(PRE), STOCK: folha(STOCK), TOTAL: folha(somarLinhas(PRE, STOCK), true) }))
    expect(l.ok).toBe(true)
    expect(l.folha).toBe('PRE_ORDER + STOCK + TOTAL')
    expect(l.preEncomenda).toBe(9 + 36 + 4)
    expect(l.stock).toBe(16)
    expect(l.totaisDoc).toEqual({ pecas: 65, valor: 9 * 30 + 52 * 20 + 4 * 20 })
    expect(l.linhasComDiferenca).toEqual([])
    expect(l.temPrecos).toBe(true)
    expect(Object.keys(l.notasPorRef)).toHaveLength(0) // preço e valor não passam para as notas
    const camisa = l.modelos.find((m) => m.variantes.some((v) => v.ref === '9X99CAMISAAW'))!
    const calca = l.modelos.find((m) => m.variantes.some((v) => v.ref === '9X99CALCAMB'))!
    expect(camisa.escala).toEqual(['XS', 'S', 'M', 'L', 'XL'])
    expect(calca.escala).toEqual(['25', '26', '27', '28', '29', '30', '31', '32'])
    const mb = calca.variantes.find((v) => v.ref === '9X99CALCAMB')!
    expect(mb.qtdEncomenda).toEqual([3, 4, 5, 6, 7, 8, 9, 10])
    expect(mb.qtdStock).toEqual([2, 2, 2, 2, 2, 2, 2, 2])
    expect(mb.preco).toBe(20)
    const enc = encomendaDaLeitura(l, 'Teste', 'SS27', 'Produto acabado', ['teste.xlsx'])
    expect(enc.totaisDocumento?.pecas).toBe(65)
    expect(enc.notas).not.toContain('A encomenda não traz preços.')
  })

  test('assinala quando pré-encomenda + stock não bate com a folha do total', () => {
    const total = somarLinhas(PRE, STOCK)
    total[1] = [total[1][0], total[1][1], total[1][2], total[1][3].map((x, k) => (k === 0 ? x + 1 : x))]
    const l = lerEncomendaExcel(livro({ PRE_ORDER: folha(PRE), STOCK: folha(STOCK), TOTAL: folha(total, true) }))
    expect(l.linhasComDiferenca).toEqual([expect.objectContaining({ ref: '9X99CALCAMB', folha: 'TOTAL', tamanho: '25', lida: 3, ficheiro: 4 })])
    expect(l.preEncomenda + l.stock).toBe(65)
    expect(l.totaisDoc?.pecas).toBe(66) // o ecrã mostra a diferença para o total do documento
  })

  test('só stock e total: a pré-encomenda é o total menos o stock', () => {
    const l = lerEncomendaExcel(livro({ STOCK: folha(STOCK), TOTAL: folha(somarLinhas(PRE, STOCK), true) }))
    expect(l.preEncomenda).toBe(49)
    expect(l.stock).toBe(16)
  })

  test('folha única com linhas «stock» continua a funcionar', () => {
    const wb = XLSX.utils.aoa_to_sheet([
      ['Ref', 'Description', 'Colour', '36', '38', '40', 'Qty'],
      ['8H1JU1', 'JUPE TESTE', 'NAVY', 1, 2, 3, 6],
      ['8H1JU1', 'JUPE TESTE', 'STOCK', 1, 1, 1, 3],
    ])
    const l = lerEncomendaExcel(livro({ Encomenda: wb }))
    expect(l.preEncomenda).toBe(6)
    expect(l.stock).toBe(3)
    expect(l.modelos[0].variantes[0].qtdEncomenda).toEqual([2, 3, 4])
  })
})
