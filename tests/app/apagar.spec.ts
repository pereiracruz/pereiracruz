import { expect, fichaModelo, test } from '../apoio/app'

test('pedido criado sem querer: Apagar → confirmar → sai da lista e fica no registo de atividade', async ({ pagina: p }) => {
  await fichaModelo(p, { cliente: 'Imprevu', peca: 'Criado sem querer', tipo: 'Calções', tecido: 'Ganga' })
  await p.getByRole('button', { name: 'Apagar', exact: true }).click()
  const caixa = p.getByRole('dialog')
  await expect(caixa).toContainText('Apagar este pedido?')
  await expect(caixa).toContainText('Criado sem querer')
  // rascunho: não pede palavra
  await caixa.getByRole('button', { name: 'Apagar', exact: true }).click()
  await expect(p).toHaveURL(/\/orcamentos$/)
  await expect(p.locator('main')).not.toContainText('Criado sem querer')
  await p.goto('/atividade')
  await expect(p.locator('main')).toContainText('Pedido de orçamento apagado')
})

test('pedido: Cancelar não apaga', async ({ pagina: p }) => {
  await fichaModelo(p, { cliente: 'Imprevu', peca: 'Fica cá', tipo: 'Calções', tecido: 'Ganga' })
  await p.getByRole('button', { name: 'Apagar', exact: true }).click()
  await p.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click()
  await expect(p.getByRole('dialog')).toHaveCount(0)
  await expect(p.locator('h1')).toContainText('Fica cá')
})

test('encomenda concluída com fichas enviadas: só apaga depois de escrever APAGAR', async ({ pagina: p }) => {
  await p.goto('/fichas/dr-collectors-ss27')
  await p.getByRole('button', { name: 'Apagar', exact: true }).click()
  const caixa = p.getByRole('dialog')
  await expect(caixa).toContainText('Apagar esta encomenda?')
  const apagar = caixa.getByRole('button', { name: 'Apagar', exact: true })
  await expect(apagar).toBeDisabled()
  await caixa.getByRole('textbox').fill('apagar')
  await expect(apagar).toBeEnabled()
  await apagar.click()
  await expect(p).toHaveURL(/\/fichas$/)
  await expect(p.locator('main')).not.toContainText('SS/27')
})

test('pedidos: escolher vários na lista e apagar de uma vez (pede APAGAR)', async ({ pagina: p }) => {
  await fichaModelo(p, { cliente: 'Imprevu', peca: 'Engano um', tipo: 'Calções', tecido: 'Ganga' })
  await fichaModelo(p, { cliente: 'Imprevu', peca: 'Engano dois', tipo: 'Calções', tecido: 'Ganga' })
  await p.goto('/orcamentos')
  for (const nome of ['Engano um', 'Engano dois']) await p.locator('tbody tr', { hasText: nome }).getByRole('checkbox').check()
  await expect(p.locator('main')).toContainText('2 pedidos escolhidos')
  await p.getByRole('button', { name: 'Apagar os 2' }).click()
  const caixa = p.getByRole('dialog')
  await expect(caixa).toContainText('Apagar 2 pedidos?')
  const apagar = caixa.getByRole('button', { name: 'Apagar', exact: true })
  await expect(apagar).toBeDisabled()
  await caixa.getByRole('textbox').fill('APAGAR')
  await apagar.click()
  await expect(p.locator('main')).not.toContainText('Engano um')
  await expect(p.locator('main')).not.toContainText('Engano dois')
  await expect(p.locator('main')).toContainText('Shirt Mao') // o que não foi escolhido fica
})

test('encomendas: escolher todas pelo cabeçalho, limpar seleção e apagar uma', async ({ pagina: p }) => {
  await p.goto('/fichas')
  await p.getByRole('checkbox', { name: 'Escolher todas' }).check()
  await expect(p.locator('main')).toContainText('2 encomendas escolhidas')
  await p.getByRole('button', { name: 'Limpar seleção' }).click()
  await expect(p.locator('main')).not.toContainText('escolhidas')
  // clicar na caixa não abre a encomenda
  await p.locator('tbody tr', { hasText: 'Longratex' }).getByRole('checkbox').check()
  await expect(p).toHaveURL(/\/fichas$/)
  await p.getByRole('button', { name: 'Apagar a escolhida' }).click()
  // em revisão, sem fichas aprovadas: só confirmar
  await p.getByRole('dialog').getByRole('button', { name: 'Apagar', exact: true }).click()
  await expect(p.locator('tbody tr')).toHaveCount(1)
  await expect(p.locator('tbody')).toContainText('Dr. Collectors')
})
