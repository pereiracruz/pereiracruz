import { expect, test } from '@playwright/test'
import { lavagemDoCodigo, lerProcesso, precoProcessos, procurarCodigo, textoProcesso } from '../../src/lib/lavandaria'
import { lavagens as lavagensSeed, precosLavagem } from '../../src/data/seed'
import type { Lavagem } from '../../src/types'

test.describe('Lavandaria Clothius por código', () => {
  test('preço dos processos no grupo da peça, com quantidades à unidade', () => {
    const r = precoProcessos(precosLavagem, [{ descricao: 'stone wash', qtd: 1 }, { descricao: 'Trapo / fade out', qtd: 1 }, { descricao: 'Pinos (cada)', qtd: 4 }], 'grupoB')
    expect(r.total).toBeCloseTo(0.85 + 1.8 + 0.15 * 4, 6)
    expect(r.emFalta).toEqual([])
    // no grupo criança não há trapo
    expect(precoProcessos(precosLavagem, [{ descricao: 'Trapo / fade out', qtd: 1 }], 'crianca').emFalta).toEqual(['Trapo / fade out'])
  })

  test('texto do processo com quantidade só nos que se contam à unidade', () => {
    expect(textoProcesso({ descricao: 'Pinos (cada)', qtd: 4 })).toBe('Pinos (cada) ×4')
    expect(lerProcesso('Pinos (cada) ×4')).toEqual({ descricao: 'Pinos (cada)', qtd: 4 })
    expect(lerProcesso('Stone wash')).toEqual({ descricao: 'Stone wash', qtd: 1 })
  })

  test('guardar e reencontrar o código (o do mesmo cliente primeiro), sem mexer nas outras lavagens', () => {
    const procs = [{ descricao: 'Stone bleach', qtd: 1 }, { descricao: 'Trapo / fade out', qtd: 1 }]
    const nova = lavagemDoCodigo(lavagensSeed, ' 910 ', 'Ind-pendent', procs, 'lavX')
    expect(nova).toEqual({ id: 'lavX', sufixo: '—', nome: 'Clothius 910', cliente: 'Ind-pendent', codigo: '910', processos: ['Stone bleach', 'Trapo / fade out'] })
    const outro: Lavagem = { ...nova, id: 'lavY', cliente: 'Imprevu', processos: ['Desencolado'] }
    const lista = [...lavagensSeed, outro, nova]
    expect(procurarCodigo(lista, '910', 'Ind-pendent')?.id).toBe('lavX')
    expect(procurarCodigo(lista, '910', 'Outro')?.id).toBe('lavY')
    expect(procurarCodigo(lista, '999', 'Ind-pendent')).toBeUndefined()
    // atualizar o mesmo código e cliente mantém o id
    expect(lavagemDoCodigo(lista, '910', 'Ind-pendent', [{ descricao: 'Stone wash', qtd: 1 }], 'novo')).toMatchObject({ id: 'lavX', processos: ['Stone wash'] })
  })
})
