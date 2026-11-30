import type { Encomenda, Pedido } from '../types'

/** Encomenda com trabalho feito (fichas aprovadas/enviadas, guias finalizadas ou concluída): para apagar é preciso escrever APAGAR. */
export function encomendaComTrabalho(e: Encomenda): boolean {
  return e.estado === 'Concluída' || e.modelos.some((m) => m.estado === 'aprovada' || m.estado === 'enviada') || (e.guias ?? []).some((g) => g.estado === 'finalizada')
}

/** Pedido que já saiu de rascunho (por validar, validado, enviado, fechado): para apagar é preciso escrever APAGAR. */
export const pedidoComTrabalho = (p: Pedido): boolean => p.estado !== 'Rascunho'

/** Apagar vários de uma vez pede sempre a palavra; um só, apenas se tiver trabalho feito. */
export const pedePalavra = <T>(itens: T[], comTrabalho: (x: T) => boolean): boolean => itens.length > 1 || itens.some(comTrabalho)
