import { expect, test } from '@playwright/test'
import {
  CONFIG_INICIAL, chaveModelo, custoDia, diasDaGrelha, diasUteisMes, eLaranja, lerConfig, progressoEncomendas, repartirDia, resumirDias, resumirModelos,
  separarModelos, somarDiasUteis, sugerirModelos, valorCorteConfecao, valorPeca, type Celula, type ConfigRentabilidade, type DiaFolha,
} from '../../src/lib/rentabilidade'
import type { Encomenda, Pedido } from '../../src/types'

const H = ['8h-9h', '9h-10h', '10h-11h', '11h-12h', '13h-14h', '14h-15h', '15h-16h', '16h-17h']
const LARANJA = { red: 252 / 255, green: 229 / 255, blue: 205 / 255 }
const serial = (iso: string) => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5
const dia = (data: string, pecas: number[], modelos: string, fins: number[] = []): DiaFolha =>
  ({ data, modelos, horas: pecas.map((p, i) => ({ intervalo: H[i], pecas: p, fim: fins.includes(i) })) })

test('rentabilidade: lê a folha do mês com o laranja do fim de modelo', () => {
  const c = (v: Celula['v'], cor?: Celula['cor']): Celula => ({ v, cor })
  const grelha: Celula[][] = [
    [c('Produção Janeiro 2026')],
    [c('Data'), ...H.slice(0, 4).map((h) => c(h)), c(null), ...H.slice(4).map((h) => c(h)), c('Produção'), c('Modelo')],
    [c(serial('2026-01-09')), c(15), c(15), c(15, LARANJA), c(15), c(null), c(15), c(15), c(11), c(25), c(126), c('BLIZZARD/ BORABORI')],
    [c('FIM DE SEMANA')],
    [c(serial('2026-01-12')), c(21), c(21), c(21), c(21), c(null), c(21), c(21), c(21), c(21), c(168), c('BORABORI')],
  ]
  const d = diasDaGrelha(grelha)
  expect(d.map((x) => x.data)).toEqual(['2026-01-09', '2026-01-12'])
  expect(d[0].horas.map((h) => h.pecas)).toEqual([15, 15, 15, 15, 15, 15, 11, 25])
  expect(d[0].horas.map((h) => h.fim)).toEqual([false, false, true, false, false, false, false, false])
  expect(d[0].modelos).toBe('BLIZZARD/ BORABORI')
  expect(eLaranja({ red: 1, green: 0.6, blue: 0 })).toBe(true) // laranja forte
  expect(eLaranja({ red: 1, green: 1, blue: 1 })).toBe(false) // branco
  expect(eLaranja({ red: 1, green: 1, blue: 0 })).toBe(false) // amarelo
  expect(eLaranja(undefined)).toBe(false)
})

test('rentabilidade: reparte o dia pelos modelos até cada laranja', () => {
  expect(separarModelos('CONSUL PANT/ JN40063')).toEqual(['CONSUL PANT', 'JN40063'])
  expect(chaveModelo(' Borabóri ')).toBe('BORABORI')
  const um = repartirDia(dia('2026-01-12', [21, 21, 21, 21, 21, 21, 21, 21], 'BORABORI'))
  expect(um).toEqual([{ nome: 'BORABORI', chave: 'BORABORI', pecas: 168, confirmar: false }])
  const dois = repartirDia(dia('2026-01-09', [15, 15, 15, 15, 15, 15, 11, 25], 'BLIZZARD/ BORABORI', [2]))
  expect(dois.map((p) => [p.nome, p.pecas, p.confirmar])).toEqual([['BLIZZARD', 45, false], ['BORABORI', 81, false]])
  // sem laranja: por igual e a confirmar
  const semFim = repartirDia(dia('2026-01-13', [15, 15, 15, 15, 15, 15, 13, 20], 'AMBRE/BERGAMOTE'))
  expect(semFim.map((p) => [p.pecas, p.confirmar])).toEqual([[61, true], [62, true]])
  expect(repartirDia(dia('2026-01-14', [10], ''))).toEqual([{ nome: '(sem modelo)', chave: '', pecas: 10, confirmar: true }])
  expect(repartirDia(dia('2026-01-19', [0, 0], 'ALBATROS JACKET'))[0].pecas).toBe(0)
})

test('rentabilidade: custo do dia pelos dias úteis do mês', () => {
  expect(diasUteisMes(2026, 1)).toBe(21) // 1 de janeiro é feriado
  expect(diasUteisMes(2026, 12)).toBe(20) // 23 dias de semana menos 1, 8 e 25 de dezembro
  const cfg: ConfigRentabilidade = { ...CONFIG_INICIAL, custoMensal: 21000 }
  expect(custoDia(cfg, '2026-01-15')).toBe(1000)
  expect(custoDia(CONFIG_INICIAL, '2026-01-15')).toBeNull()
  expect(somarDiasUteis('2026-12-04', 3)).toBe('2026-12-10') // sexta + 3 úteis, salta o fim de semana e o dia 8 (feriado)
  expect(lerConfig({ custoMensal: -5, pessoas: 0 })).toEqual(CONFIG_INICIAL)
})

const pedido: Pedido = {
  id: 'p1', cliente: 'Cliente X', peca: 'JN40075', variante: '', tipoPeca: 'Calça', tecido: 'Ganga', tratamento: '', entrega: '', estado: 'Validado', criadoEm: '2026-01-01',
  linhas: [
    { id: 'l1', descricao: 'Corte e confeção', consumo: 1, valor: 4.2, origem: 'Segura' },
    { id: 'l2', descricao: 'Tecido', consumo: 1.3, valor: 3, origem: 'Segura' },
  ],
}
const enc = (id: string, entrega: string, qtd: number, prazoConfecao?: string): Encomenda => ({
  id, cliente: 'Cliente X', colecao: 'SS27', modoServico: 'Produto acabado', entrega, criadaEm: '2026-01-01', estado: 'Fichas geradas',
  preEncomenda: 0, stock: 0, ficheiros: [], numeroInterno: 82, prazos: prazoConfecao ? [{ etapa: 'Confeção', data: prazoConfecao }] : undefined,
  modelos: [{ id: 'm1', nome: 'Calça Jean', refCliente: 'JN40075', tipoPeca: 'Calça', descricao: '', escala: ['S'], techPack: true, estado: 'aprovada',
    variantes: [{ id: 'v1', ref: 'JN40075-AZ', nome: 'Azul', refCor: '', codigoLavagem: '', qtdEncomenda: [qtd], qtd: [qtd], preco: 10, fichaGerada: true }],
    materiais: [], operacoes: [], observacoes: [], novasObservacoes: [], medidas: [], versoes: [], caixaMax: 20 }],
})

test('rentabilidade: valor de corte e confeção, resultado do dia e € por minuto', () => {
  expect(valorCorteConfecao(pedido)).toBe(4.2)
  expect(valorPeca({ nomeFolha: 'x', pedidoId: 'p1' }, [pedido])).toBe(4.2)
  expect(valorPeca({ nomeFolha: 'x', pedidoId: 'p1', valorPeca: 5 }, [pedido])).toBe(5)
  expect(valorPeca(undefined, [pedido])).toBeNull()
  const cfg: ConfigRentabilidade = { ...CONFIG_INICIAL, custoMensal: 21000, pessoas: 20, minutosDia: 490, modelos: { JN40075: { nomeFolha: 'JN40075', encId: 'e1', modId: 'm1', pedidoId: 'p1' } } }
  const linhas = resumirDias([dia('2026-01-27', [26, 26, 26, 26, 26, 27, 27, 27], 'JN40075'), dia('2026-01-29', [20, 20], 'CONSUL PANT')], cfg, [pedido])
  expect(linhas[0].pecas).toBe(211)
  expect(linhas[0].valor).toBeCloseTo(886.2)
  expect(linhas[0].custo).toBe(1000)
  expect(linhas[0].resultado).toBeCloseTo(-113.8)
  expect(linhas[1].pecasSemValor).toBe(40)
  const mods = resumirModelos(linhas, cfg)
  const jn = mods.find((m) => m.chave === 'JN40075')!
  expect(jn.minutos).toBe(9800)
  expect(jn.minPeca).toBeCloseTo(46.45, 1)
  expect(jn.euroMinuto).toBeCloseTo(886.2 / 9800)
  expect(mods.find((m) => m.chave === 'CONSUL PANT')!.valor).toBeNull()
})

test('rentabilidade: avanço da encomenda, ritmo e atraso face ao prazo da confeção', () => {
  const cfg: ConfigRentabilidade = { ...CONFIG_INICIAL, modelos: { JN40075: { nomeFolha: 'JN40075', encId: 'e1', modId: 'm1' }, 'JN 40075': { nomeFolha: 'JN 40075', encId: 'e1', modId: 'm1' } } }
  const dias = [dia('2026-12-01', [100], 'JN40075'), dia('2026-12-02', [100], 'JN 40075'), dia('2026-12-03', [100], 'JN40075')]
  const linhas = resumirDias(dias, cfg, [])
  const [p] = progressoEncomendas(linhas, cfg, [enc('e1', '2026-12-31', 1000, '2026-12-09')], '2026-12-04')
  expect(p.confecionadas).toBe(300)
  expect(p.faltam).toBe(700)
  expect(p.ritmo).toBe(100)
  expect(p.fimPrevisto).toBe('2026-12-16') // 7 dias úteis depois de 4/12 (sem fins de semana nem o dia 8)
  expect(p.limite).toBe('2026-12-09')
  expect(p.atrasoDias).toBe(5) // 10, 11, 14, 15 e 16 de dezembro
  const [ok] = progressoEncomendas(linhas, cfg, [enc('e1', '2026-12-31', 300)], '2026-12-04')
  expect(ok.faltam).toBe(0)
  expect(ok.atrasoDias).toBeNull()
})

test('rentabilidade: sugere o modelo da encomenda pelo nome escrito na folha', () => {
  const e = enc('e1', '2026-12-31', 100)
  expect(sugerirModelos('JN40075', [e])[0]?.modId).toBe('m1')
  expect(sugerirModelos('jn 40075', [e])[0]?.modId).toBe('m1')
  expect(sugerirModelos('BORABORI', [e])).toEqual([])
})
