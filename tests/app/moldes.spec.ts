import { expect, fichaModelo, test } from '../apoio/app'

test('cliente novo: moldes da modelista cotados pela tabela e faturados à parte', async ({ pagina: p }) => {
  await fichaModelo(p, { cliente: 'Imprevu', peca: 'Calça nova', tipo: 'Calças', tecido: 'Ganga', moldes: true })
  const d = p.getByRole('dialog')
  await expect(d).toContainText('Moldes deste orçamento')
  const custoAntes = await p.locator('main').getByText('Total do custo').locator('..').innerText()
  await d.getByRole('button', { name: 'Cliente novo' }).click()
  await d.getByRole('button', { name: 'Nós, com a modelista' }).click()
  await expect(d.locator('select')).toHaveValue('Calça denim / chino')
  await d.getByPlaceholder('ex.: 6').fill('6')
  await d.getByRole('button', { name: /^básica/ }).click()
  await expect(d).toContainText('base 35 € + escala 6 × 5 € + tabela de medidas básica 10 € = custo 75,00 €')
  await d.getByRole('button', { name: 'Confirmar' }).click()
  await expect(d).toHaveCount(0)
  await expect(p.locator('main')).toContainText('a faturar à parte: 75,00 €')
  // fora do custo por peça
  await expect(p.locator('main').getByText('Total do custo').locator('..')).toHaveText(custoAntes)

  // mudar: moldes do cliente
  await p.getByRole('button', { name: 'Mudar' }).click()
  await d.getByRole('button', { name: 'O cliente dá os moldes' }).click()
  await d.getByRole('button', { name: 'Confirmar' }).click()
  await expect(p.locator('main')).toContainText('Moldes: dados pelo cliente')
})

test('repetição: os moldes já existem, sem cotar', async ({ pagina: p }) => {
  await fichaModelo(p, { cliente: 'Longratex', peca: 'Repetição teste', tecido: 'Sarja', moldes: true })
  const d = p.getByRole('dialog')
  await d.getByRole('button', { name: 'Repetição · moldes já existem' }).click()
  await expect(d.getByRole('button', { name: 'Nós, com a modelista' })).toHaveCount(0)
  await d.getByRole('button', { name: 'Confirmar' }).click()
  await expect(p.locator('main')).toContainText('Moldes: já existem')
})

test('dados mestre: tabela da modelista', async ({ pagina: p }) => {
  await p.goto('/dados')
  await p.getByText('Modelista · moldes').click()
  await expect(p.locator('tbody tr')).toHaveCount(20)
})
