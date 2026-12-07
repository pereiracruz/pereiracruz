import { expect, test } from '../apoio/app'

test('painel: «Para fazer» com fichas por aprovar e materiais por encomendar, com ligação', async ({ pagina: p }) => {
  await p.goto('/')
  const lista = p.getByRole('list', { name: 'Para fazer' })
  await expect(lista).toContainText('fichas por aprovar')
  await expect(lista).toContainText('materiais por encomendar')
  await lista.getByRole('link', { name: /fichas por aprovar/ }).click()
  await expect(p).toHaveURL(/\/fichas$/)
})

test('erro numa página: mostra aviso, o menu continua a funcionar e fica no registo', async ({ page: p }) => {
  const { entrar } = await import('../apoio/app')
  await entrar(p)
  // dados estragados de propósito: notas que não são uma lista fazem falhar só a página da encomenda
  await p.evaluate(() => {
    const k = 'pc-fichas-v1'; const d = JSON.parse(localStorage.getItem(k)!)
    d.state.encomendas[0].notas = { length: 1 }
    localStorage.setItem(k, JSON.stringify(d))
  })
  const id = await p.evaluate(() => JSON.parse(localStorage.getItem('pc-fichas-v1')!).state.encomendas[0].id)
  await p.goto(`/fichas/${id}`)
  await expect(p.getByRole('alert')).toContainText('Algo correu mal nesta página')
  // o menu continua lá e outra página abre normalmente
  await p.locator('aside').getByRole('link', { name: 'Margens' }).click()
  await expect(p.locator('main h1').first()).toHaveText('Margens')
  await p.goto('/atividade')
  await expect(p.locator('main')).toContainText('Erro numa página')
})

test('erro fora das páginas (ex.: no menu): aviso em vez de ecrã branco', async ({ page: p }) => {
  const { entrar } = await import('../apoio/app')
  await entrar(p)
  await p.evaluate(() => {
    const k = 'pc-fichas-v1'; const d = JSON.parse(localStorage.getItem(k)!)
    d.state.encomendas[0].modelos = null // os contadores do menu deixam de conseguir contar
    localStorage.setItem(k, JSON.stringify(d))
  })
  await p.goto('/margens')
  await expect(p.getByRole('alert')).toContainText('Algo correu mal na aplicação')
  await expect(p.getByRole('button', { name: 'Recarregar' })).toBeVisible()
})
