import { expect, test } from '@playwright/test'
import { mudarQtd, mudarTotalModelo } from '../../src/lib/editarQuantidades'
import { pecasModelo } from '../../src/lib/calc'
import type { Encomenda, Variante } from '../../src/types'

const v = (id: string, q: number[]): Variante => ({ id, ref: id, nome: id, refCor: '', codigoLavagem: '', qtdEncomenda: q, qtd: [...q], preco: 0, fichaGerada: false })
const enc = (): Encomenda => ({
  id: 'e', cliente: 'C', colecao: 'X', modoServico: 'Produto acabado', entrega: '', criadaEm: '2026-12-07', estado: 'Em revisão', preEncomenda: 70, stock: 10, ficheiros: [],
  modelos: [
    { id: 'm1', nome: 'Short', tipoPeca: 'Calção', descricao: '', escala: ['S', 'M'], techPack: false, estado: 'sem-ficha', variantes: [v('a', [10, 20]), v('b', [30, 0])],
      materiais: [], operacoes: [], observacoes: [], novasObservacoes: [], medidas: [], versoes: [], caixaMax: 20 },
    { id: 'm2', nome: 'Calça', tipoPeca: 'Calça', descricao: '', escala: ['U'], techPack: false, estado: 'sem-ficha', variantes: [v('c', [20])],
      materiais: [], operacoes: [], observacoes: [], novasObservacoes: [], medidas: [], versoes: [], caixaMax: 20 },
  ],
})

test('quantidades: mudar um tamanho de uma referência', () => {
  const e = mudarQtd(enc(), 'm1', 'a', 1, 25)
  expect(e.modelos[0].variantes[0].qtdEncomenda).toEqual([10, 25])
  expect(e.modelos[0].variantes[0].qtd).toEqual([10, 25])
  expect(e.preEncomenda).toBe(85 - 10) // total 85, stock 10
  expect(mudarQtd(enc(), 'm1', 'a', 0, -5).modelos[0].variantes[0].qtdEncomenda[0]).toBe(0)
})

test('quantidades: mudar o total do modelo reparte na proporção do lido', () => {
  const e = mudarTotalModelo(enc(), 'm1', 120) // lido 10/20/30/0 = 60
  expect(e.modelos[0].variantes.map((x) => x.qtdEncomenda)).toEqual([[20, 40], [60, 0]])
  expect(pecasModelo(e.modelos[0])).toBe(120)
  expect(e.modelos[1]).toEqual(enc().modelos[1])
  expect(e.preEncomenda).toBe(140 - 10)
  const arred = mudarTotalModelo(enc(), 'm1', 61)
  expect(pecasModelo(arred.modelos[0])).toBe(61)
  // tudo a zero: por igual
  const zero = mudarTotalModelo(mudarTotalModelo(enc(), 'm1', 0), 'm1', 9)
  expect(zero.modelos[0].variantes.flatMap((x) => x.qtdEncomenda).reduce((a, b) => a + b, 0)).toBe(9)
})
