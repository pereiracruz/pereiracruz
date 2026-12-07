import { expect, test } from '../apoio/app'

// Simula em modo local o perfil «producao» (no site publicado o papel vem do Supabase e o servidor também bloqueia).
test('perfil produção: só vê a Produção diária e a conta', async ({ pagina: p }) => {
  await p.evaluate(() => {
    const e = JSON.parse(localStorage.getItem('pc-fichas-v1')!)
    e.state.papel = 'producao'
    localStorage.setItem('pc-fichas-v1', JSON.stringify(e))
  })
  await p.goto('/fichas')
  await expect(p).toHaveURL(/\/producao-diaria$/)
  await expect(p.locator('main')).toContainText('Produção diária')
  const menu = p.locator('aside')
  await expect(menu.getByText('Produção diária', { exact: true })).toBeVisible()
  for (const t of ['Encomendas', 'Painel', 'Faltas', 'Registo de atividade', 'Cópias de segurança']) await expect(menu.getByText(t, { exact: true })).toHaveCount(0)
  await expect(p.getByLabel('Pendentes')).toHaveCount(0)

  await p.goto('/conta')
  await expect(p.locator('main')).toContainText('Produção diária ·')
  await expect(p.locator('main')).not.toContainText('Ligação ao TOConline')
  for (const url of ['/', '/faltas', '/atividade', '/dados']) {
    await p.goto(url)
    await expect(p).toHaveURL(/\/producao-diaria$/)
  }
})

test('perfil produção: telemóvel sem pesquisa nem sino', async ({ pagina: p }) => {
  await p.setViewportSize({ width: 390, height: 664 })
  await p.evaluate(() => {
    const e = JSON.parse(localStorage.getItem('pc-fichas-v1')!)
    e.state.papel = 'producao'
    localStorage.setItem('pc-fichas-v1', JSON.stringify(e))
  })
  await p.goto('/producao-diaria')
  await expect(p.locator('main')).toContainText('Produção diária')
  await expect(p.getByLabel('Pesquisar')).toHaveCount(0)
  await p.getByRole('button', { name: 'Abrir o menu' }).click()
  await expect(p.locator('nav').getByText('Produção diária', { exact: true })).toBeVisible()
  const r = await p.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: innerWidth }))
  expect(r.doc).toBeLessThanOrEqual(r.vw)
})
