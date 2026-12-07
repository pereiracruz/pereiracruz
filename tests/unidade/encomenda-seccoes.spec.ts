import { expect, test } from '@playwright/test'
import { leituraDaIA, type EncomendaLida } from '../../src/lib/ia'

const linha = (modelo: string | null, referencia: string, cor: string, total: number, descricao = 'Short') =>
  ({ linhaEncomenda: null, modelo, referencia, descricao, cor, quantidades: [], total, preco: null, pagina: 1, confianca: 'alta' as const })
const doc = (linhas: EncomendaLida['linhas']): EncomendaLida => ({
  cliente: 'Mermaid Cotton', numeroDocumento: null, dataDocumento: null, dataEntrega: null, tamanhos: [], linhas,
  totaisDocumento: { pecas: null, valor: null, porTamanho: null }, notas: [], perguntas: [],
})

test('encomenda em PDF com secções a azul: cada secção é um modelo, cada linha uma cor', () => {
  const l = leituraDaIA(doc([
    linha('BOMBAZINE - 98%COTTON/2%ELASTHANE - RETRODYE', 'DENING SHORT BEACH ROYBEIGE', '', 307),
    linha('BOMBAZINE - 98%COTTON/2%ELASTHANE - RETRODYE', 'DENING SHORT BEACH ROYGREEN', '', 214),
    linha('BOMBAZINE - 98%COTTON/2%ELASTHANE - RETRODYE', 'DENING SHORT BEACH ROYELM', '', 290),
    linha('0591 STRETCH LINEN - LAVAGEM NORMAL', 'DENING SHORT BEACH LIN NATURAL', '030', 642),
    linha('0591 STRETCH LINEN - LAVAGEM NORMAL', 'DENING SHORT BEACH LIN KAKI', '213', 623),
    linha('DENIM STRIPES ALABAMA - FADE OUT', 'DNGSH-BEACHSTRBROWN', 'brown', 435),
    linha('DENIM STRIPES ALABAMA - FADE OUT', 'DNGSH-BEACHSTRGREY', 'grey', 624),
    linha('DENIM STRIPES ALABAMA - FADE OUT', 'DNGSH-BEACHSTRGREEN', 'green', 750),
  ]), 'encomenda.pdf')
  expect(l.modelos).toHaveLength(3)
  const tot = (i: number) => l.modelos[i].variantes.reduce((n, v) => n + v.qtdEncomenda[0], 0)
  expect(l.modelos.map((m) => m.variantes.length)).toEqual([3, 2, 3])
  expect([tot(0), tot(1), tot(2)]).toEqual([811, 1265, 1809])
  expect(l.modelos[0].nome).toContain('Bombazine')
  expect(l.modelos[0].tipoPeca).toBe('Calções')
  expect(l.preEncomenda).toBe(3885)
})

test('encomenda sem secções: continua uma referência = um modelo', () => {
  const l = leituraDaIA(doc([linha(null, 'JN40075', '313 - LIGHT BLUE', 100, 'Jean'), linha(null, 'JN40075', '400 - NAVY', 50, 'Jean'), linha(null, 'JN40063', '313 - LIGHT BLUE', 30, 'Jean')]), 'x.pdf')
  expect(l.modelos.map((m) => m.refCliente)).toEqual(['JN40075', 'JN40063'])
  expect(l.modelos[0].variantes).toHaveLength(2)
})
