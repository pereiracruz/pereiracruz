import { expect, test } from '@playwright/test'
import { custoMoldes, moldeSugerido, orcamentoMoldes } from '../../src/lib/moldes'
import { precosModelista } from '../../src/data/seed'

const por = (d: string) => precosModelista.find((x) => x.descricao === d)!

test.describe('Moldes pela tabela da modelista', () => {
  test('molde sugerido pelo tipo de peça e tecido', () => {
    expect(moldeSugerido(precosModelista, 'Calças', 'Ganga')?.descricao).toBe('Calça denim / chino')
    expect(moldeSugerido(precosModelista, 'Calças', 'Malha')?.descricao).toBe('Calça básica')
    expect(moldeSugerido(precosModelista, 'Camisa', '')?.descricao).toBe('Camisa')
    expect(moldeSugerido(precosModelista, 'Casaco', '')?.descricao).toBe('Blusão')
    expect(moldeSugerido(precosModelista, 'Hoodie', '')?.descricao).toBe('Hoodie')
  })

  test('custo = base + tamanhos × escala + tabela de medidas; a faturar começa igual ao custo', () => {
    const e = { molde: por('Calça denim / chino'), base: 35, tamanhos: 6, escala: 5, tabela: por('Tabela de medidas básica') }
    expect(custoMoldes(e)).toBe(75)
    const o = orcamentoMoldes(e)
    expect(o).toMatchObject({ molde: 'Calça denim / chino', custo: 75, faturar: 75, tamanhos: 6, tabela: 'Tabela de medidas básica' })
    expect(o.detalhe).toBe('base 35 € + escala 6 × 5 € + tabela de medidas básica 10 €')
    expect(orcamentoMoldes({ ...e, tabela: undefined, tamanhos: 0 }, 50)).toMatchObject({ custo: 35, faturar: 50, detalhe: 'base 35 €' })
    expect(orcamentoMoldes({ molde: por('Sweatshirt básica'), base: 16, tamanhos: 4, escala: 3.5 }).detalhe).toBe('base 16 € + escala 4 × 3,5 €')
  })

  test('tabela da modelista completa', () => {
    expect(precosModelista.filter((x) => x.seccao === 'Moldes')).toHaveLength(10)
    expect(por('Blazer')).toMatchObject({ valor: 60, valorMax: 80, escala: 12 })
    expect(por('Plano de corte ao metro')).toMatchObject({ valor: 2.85, unidade: '€/m' })
  })
})
