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
