import type { Encomenda, Pedido } from '../types'
import { fichasPorAprovar } from './calc'
import { resumoCompras } from './compras'
import { situacaoPrazos } from './prazos'

/** «Para fazer» do Painel: o que precisa de atenção hoje, com ligação para a página certa. */
export type NivelTarefa = 'urgente' | 'atencao' | 'normal'
export interface Tarefa { id: string; texto: string; detalhe?: string; n: number; para: string; nivel: NivelTarefa }

/** Cópia de segurança em atraso: a automática é semanal, dá-se um dia de folga antes de avisar. */
export const copiaEmAtraso = (datas: (string | null | undefined)[], agora = Date.now()) =>
  !datas.some((d) => d && agora - new Date(d).getTime() <= 8 * 864e5)

const ORDEM: Record<NivelTarefa, number> = { urgente: 0, atencao: 1, normal: 2 }
const pl = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

export function tarefasDoDia(x: {
  encomendas: Encomenda[]
  pedidos: Pedido[]
  emails?: { encomendas: number; pedidos: number; faturas: number }
  copiaEmFalta?: boolean
  /** dias úteis sem produção na folha Google (null/undefined = não se sabe) */
  diasProducaoEmFalta?: number | null
  hoje?: string
}): Tarefa[] {
  const emCurso = x.encomendas.filter((e) => e.estado !== 'Concluída')
  const prazos = emCurso.map((e) => ({ e, s: situacaoPrazos(e, x.hoje) }))
  const atrasadas = prazos.filter((p) => p.s.nivel === 'atrasada')
  const proximas = prazos.filter((p) => p.s.nivel === 'urgente')
  const porAprovar = x.encomendas.reduce((n, e) => n + fichasPorAprovar(e), 0)
  const porEncomendar = emCurso.map((e) => ({ e, n: resumoCompras(e).porEncomendar })).filter((c) => c.n > 0)
  const porValidar = x.pedidos.filter((p) => p.estado === 'Por validar').length
  const nomes = (l: { e: Encomenda }[]) => l.slice(0, 3).map((p) => `${p.e.cliente} ${p.e.colecao}`.trim()).join(', ') + (l.length > 3 ? ` e mais ${l.length - 3}` : '')
  // uma só encomenda: vai direto a ela; várias: à lista
  const destino = (l: { e: Encomenda }[], aba: string, lista: string) => (l.length === 1 ? `/fichas/${l[0].e.id}?aba=${aba}` : lista)

  const t: Tarefa[] = []
  if (atrasadas.length) t.push({ id: 'atrasadas', nivel: 'urgente', n: atrasadas.length, texto: pl(atrasadas.length, 'encomenda atrasada', 'encomendas atrasadas'), detalhe: nomes(atrasadas), para: destino(atrasadas, 'prazos', '/prazos') })
  if (proximas.length) t.push({ id: 'proximas', nivel: 'atencao', n: proximas.length, texto: pl(proximas.length, 'encomenda a entregar ou com etapa nos próximos 7 dias', 'encomendas a entregar ou com etapas nos próximos 7 dias'), detalhe: nomes(proximas), para: destino(proximas, 'prazos', '/prazos') })
  if (x.emails?.encomendas) t.push({ id: 'emails', nivel: 'atencao', n: x.emails.encomendas, texto: pl(x.emails.encomendas, 'email de encomenda por tratar', 'emails de encomendas por tratar'), para: '/emails' })
  if (porEncomendar.length) { const n = porEncomendar.reduce((s, c) => s + c.n, 0); t.push({ id: 'compras', nivel: 'atencao', n, texto: pl(n, 'material por encomendar', 'materiais por encomendar'), detalhe: nomes(porEncomendar), para: destino(porEncomendar, 'compras', '/compras') }) }
  if (x.diasProducaoEmFalta) t.push({ id: 'producao', nivel: 'atencao', n: x.diasProducaoEmFalta, texto: pl(x.diasProducaoEmFalta, 'dia de produção por introduzir', 'dias de produção por introduzir'), detalhe: 'Dias úteis sem peças na folha da produção.', para: '/producao-diaria/em-falta' })
  if (porAprovar) t.push({ id: 'fichas', nivel: 'normal', n: porAprovar, texto: pl(porAprovar, 'ficha por aprovar', 'fichas por aprovar'), para: '/fichas' })
  if (x.emails?.faturas) t.push({ id: 'faturas', nivel: 'normal', n: x.emails.faturas, texto: pl(x.emails.faturas, 'fatura recebida por lançar', 'faturas recebidas por lançar'), para: '/faturas' })
  if (x.emails?.pedidos) t.push({ id: 'pedidos-email', nivel: 'normal', n: x.emails.pedidos, texto: pl(x.emails.pedidos, 'pedido de preço por email', 'pedidos de preço por email'), para: '/emails-pedidos' })
  if (porValidar) t.push({ id: 'orcamentos', nivel: 'normal', n: porValidar, texto: pl(porValidar, 'orçamento por validar', 'orçamentos por validar'), para: '/orcamentos' })
  if (x.copiaEmFalta) t.push({ id: 'copia', nivel: 'atencao', n: 0, texto: 'Cópia de segurança com mais de uma semana', detalhe: 'Descarregue uma cópia agora.', para: '/copias' })
  return t.sort((a, b) => ORDEM[a.nivel] - ORDEM[b.nivel])
}
