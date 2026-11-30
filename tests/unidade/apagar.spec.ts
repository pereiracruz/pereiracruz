import { expect, test } from '@playwright/test'
import { encomendaComTrabalho, pedePalavra, pedidoComTrabalho } from '../../src/lib/apagar'
import type { Encomenda, Pedido } from '../../src/types'

const enc = (x: Partial<Encomenda> = {}) => ({ estado: 'Em revisão', modelos: [], guias: [], ...x }) as unknown as Encomenda
const ped = (estado: Pedido['estado']) => ({ estado }) as Pedido

test.describe('Apagar: quando pedir a palavra APAGAR', () => {
  test('encomenda com trabalho feito', () => {
    expect(encomendaComTrabalho(enc())).toBe(false)
    expect(encomendaComTrabalho(enc({ modelos: [{ estado: 'rascunho' }] as Encomenda['modelos'] }))).toBe(false)
    expect(encomendaComTrabalho(enc({ modelos: [{ estado: 'aprovada' }] as Encomenda['modelos'] }))).toBe(true)
    expect(encomendaComTrabalho(enc({ guias: [{ estado: 'finalizada' }] as Encomenda['guias'] }))).toBe(true)
    expect(encomendaComTrabalho(enc({ guias: [{ estado: 'rascunho' }] as Encomenda['guias'] }))).toBe(false)
    expect(encomendaComTrabalho(enc({ estado: 'Concluída' }))).toBe(true)
  })
  test('pedido fora de rascunho', () => {
    expect(pedidoComTrabalho(ped('Rascunho'))).toBe(false)
    expect(pedidoComTrabalho(ped('Por validar'))).toBe(true)
  })
  test('vários de uma vez pedem sempre; um só, apenas com trabalho', () => {
    expect(pedePalavra([ped('Rascunho')], pedidoComTrabalho)).toBe(false)
    expect(pedePalavra([ped('Fechado')], pedidoComTrabalho)).toBe(true)
    expect(pedePalavra([ped('Rascunho'), ped('Rascunho')], pedidoComTrabalho)).toBe(true)
  })
})
