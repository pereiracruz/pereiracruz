import { expect, test } from '@playwright/test'
import { encomendasIniciais, pedidosIniciais } from '../../src/data/seed'
import { copiaEmAtraso, tarefasDoDia } from '../../src/lib/tarefas'

test('para fazer: cópia de segurança em atraso só depois de 8 dias', () => {
  const agora = Date.parse('2026-12-07T10:00:00Z')
  expect(copiaEmAtraso([null, undefined], agora)).toBe(true)
  expect(copiaEmAtraso(['2026-12-01T10:00:00Z', null], agora)).toBe(false)
  expect(copiaEmAtraso(['2026-11-28T10:00:00Z', null], agora)).toBe(true)
  expect(copiaEmAtraso([null, '2026-11-30T10:00:00Z'], agora)).toBe(false)
})

test('para fazer: atrasadas primeiro, ligações para a página certa e nada quando está tudo em dia', () => {
  const [lgx, drc] = encomendasIniciais()
  const atrasada = { ...lgx, entrega: '2026-11-20' }
  const t = tarefasDoDia({ encomendas: [atrasada, drc], pedidos: pedidosIniciais(), copiaEmFalta: true, emails: { encomendas: 2, pedidos: 0, faturas: 1 }, hoje: '2026-12-07' })
  expect(t[0]).toMatchObject({ id: 'atrasadas', nivel: 'urgente', n: 1, para: `/fichas/${lgx.id}?aba=prazos` })
  expect(t[0].detalhe).toContain(lgx.cliente)
  const ids = t.map((x) => x.id)
  expect(ids).toEqual(expect.arrayContaining(['emails', 'faturas', 'copia', 'fichas']))
  expect(ids).not.toContain('pedidos-email') // 0 pedidos por email: não aparece
  expect(t.find((x) => x.id === 'emails')).toMatchObject({ n: 2, texto: '2 emails de encomendas por tratar', para: '/emails' })
  expect(t.find((x) => x.id === 'faturas')?.texto).toBe('1 fatura recebida por lançar')
  // ordem: urgente → atenção → normal
  const ordem = { urgente: 0, atencao: 1, normal: 2 }
  expect(t.map((x) => ordem[x.nivel])).toEqual([...t.map((x) => ordem[x.nivel])].sort())
  // encomendas concluídas não contam
  expect(tarefasDoDia({ encomendas: [{ ...atrasada, estado: 'Concluída', modelos: atrasada.modelos.map((m) => ({ ...m, estado: 'finalizada' as const })) }], pedidos: [], hoje: '2026-12-07' })).toEqual([])
})

test('para fazer: dias de produção por introduzir levam a «Dias não criados» e só aparecem quando se sabem', () => {
  const t = tarefasDoDia({ encomendas: [], pedidos: [], diasProducaoEmFalta: 3, hoje: '2026-12-07' })
  expect(t).toEqual([expect.objectContaining({ id: 'producao', nivel: 'atencao', n: 3, texto: '3 dias de produção por introduzir', para: '/producao-diaria/em-falta' })])
  expect(tarefasDoDia({ encomendas: [], pedidos: [], diasProducaoEmFalta: 1 })[0].texto).toBe('1 dia de produção por introduzir')
  expect(tarefasDoDia({ encomendas: [], pedidos: [], diasProducaoEmFalta: 0 })).toEqual([])
  expect(tarefasDoDia({ encomendas: [], pedidos: [], diasProducaoEmFalta: null })).toEqual([])
})
