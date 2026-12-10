import { expect, test } from '../apoio/app'

// ecrã de telemóvel (iPhone 13), no Chromium
test.use({ viewport: { width: 390, height: 664 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })

const PAGINAS = ['/', '/fichas', '/fichas/longratex-frqm2026-0130', '/fichas/longratex-frqm2026-0130?aba=compras', '/fichas/longratex-frqm2026-0130?aba=prazos',
  '/compras', '/prazos', '/orcamentos', '/margens', '/historico', '/dados', '/conta', '/copias', '/orcamentos/novo',
  '/conciliacao', '/faturas', '/bizdocs', '/producao-diaria', '/producao-diaria/em-falta', '/rentabilidade', '/faltas']

test('telemóvel: nenhuma página passa a largura do ecrã', async ({ pagina: p }) => {
  for (const url of PAGINAS) {
    await p.goto(url)
    await expect(p.locator('main')).toBeVisible()
    await p.waitForTimeout(150)
    const r = await p.evaluate(() => { const m = document.querySelector('main')!; return { doc: document.documentElement.scrollWidth, vw: innerWidth, main: m.scrollWidth, mainW: m.clientWidth } })
    expect.soft(r.doc, `${url}: página mais larga do que o ecrã`).toBeLessThanOrEqual(r.vw)
    expect.soft(r.main, `${url}: conteúdo mais largo do que o ecrã`).toBeLessThanOrEqual(r.mainW + 1)
  }
})

test('telemóvel: menu ☰, marcar compra recebida e etapa feita', async ({ pagina: p }) => {
  await p.goto('/')
  await p.getByRole('button', { name: 'Abrir o menu' }).click()
  await p.locator('nav').getByText('Prazos', { exact: true }).click()
  await expect(p).toHaveURL(/\/prazos$/)

  await p.goto('/fichas/longratex-frqm2026-0130?aba=compras')
  const estado = p.locator('select').filter({ hasText: 'Por encomendar' }).first()
  await estado.selectOption('Recebido')
  await expect(p.locator('select').first()).toHaveValue('Recebido')

  await p.goto('/fichas/longratex-frqm2026-0130?aba=prazos')
  await p.getByTitle('Marcar como feita hoje').filter({ visible: true }).first().click()
  await expect(p.locator('main')).toContainText('Feita a')
})

test('telemóvel: compras e prazos em cartões, com o botão do próximo passo', async ({ pagina: p }) => {
  await p.goto('/compras')
  const lista = p.getByRole('list', { name: 'Materiais' })
  const primeiro = lista.getByRole('listitem').first()
  const ref = await primeiro.getAttribute('data-material')
  await primeiro.getByRole('button', { name: 'Encomendado' }).click()
  const mesmo = lista.locator(`li[data-material="${ref}"]`).first()
  await expect(mesmo.locator('select')).toHaveValue('Encomendado')
  await mesmo.getByRole('button', { name: 'Recebido' }).click()
  await expect(lista.locator(`li[data-material="${ref}"]`)).toHaveCount(0) // «Por receber»: sai da lista
  await p.getByRole('button', { name: 'Recebido', exact: true }).first().click() // filtro (as pílulas vêm antes da lista)
  await expect(lista.locator(`li[data-material="${ref}"]`).first().locator('select')).toHaveValue('Recebido')

  await p.goto('/prazos')
  await p.getByRole('list', { name: 'Encomendas' }).getByRole('button', { name: /Longratex/ }).click()
  await expect(p).toHaveURL(/aba=prazos/)
  await expect(p.getByRole('list', { name: 'Etapas' })).toContainText('Corte')
})
