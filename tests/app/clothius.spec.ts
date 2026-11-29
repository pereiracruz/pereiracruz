import { expect, fichaModelo, test } from '../apoio/app'

test('lavandaria pela tabela da Clothius: tingimento ao kg e lavagem à peça', async ({ pagina: p }) => {
  await fichaModelo(p, { cliente: 'Longratex', peca: 'Sarja teste', tipo: 'Calças', tecido: 'Sarja' })
  await p.getByRole('button', { name: 'Tabela Clothius' }).click()
  await expect(p.getByRole('button', { name: 'Usar na ficha' })).toBeDisabled() // sem peso
  await p.getByPlaceholder('ex.: 0,35').fill('0,35')
  await p.getByRole('button', { name: /^Escura/ }).click()
  await expect(p.getByRole('dialog')).toContainText('0,35 kg × 3,55 € = 1,24 € por peça')
  await p.getByRole('button', { name: 'Usar na ficha' }).click()
  await expect(p.locator('input[value="Lavandaria - Clothius (tingimento reativo, cor escura)"]')).toHaveCount(1)

  await fichaModelo(p, { cliente: 'Imprevu', peca: 'Ganga teste', tipo: 'Calções', tecido: 'Ganga' })
  await p.getByRole('button', { name: 'Tabela Clothius' }).click()
  for (const t of ['Lavagem normal', 'Stone wash', 'Bigodes lixa 1 (frente)']) await p.getByRole('dialog').locator('label', { hasText: t }).first().locator('input').check()
  await expect(p.getByRole('dialog')).toContainText('1,80 € por peça')
  await p.getByRole('button', { name: 'Usar na ficha' }).click()
  await expect(p.locator('input[value*="Clothius (lavagem normal + stone wash"]')).toHaveCount(1)
})

test('lavandaria: código da Clothius guarda os processos e traz o preço noutra calça', async ({ pagina: p }) => {
  await fichaModelo(p, { cliente: 'Imprevu', peca: 'Dark indigo', tipo: 'Calças', tecido: 'Ganga' })
  await p.getByRole('button', { name: 'Tabela Clothius' }).click()
  const d = p.getByRole('dialog')
  await d.getByPlaceholder('ex.: 910 (opcional)').fill('910')
  for (const t of ['Stone wash', 'Trapo / fade out', 'Pinos (cada)']) await d.locator('label', { hasText: t }).first().locator('input[type=checkbox]').check()
  await d.getByLabel('Quantidade · Pinos (cada)').fill('4')
  await expect(d).toContainText('3,25 € por peça') // grupo B: 0,85 + 1,80 + 4 × 0,15
  await p.getByRole('button', { name: 'Usar na ficha' }).click()
  await expect(p.locator('input[value="Lavandaria - Clothius 910 (stone wash + trapo / fade out + pinos (cada) ×4)"]')).toHaveCount(1)

  // ao reabrir, os processos continuam marcados
  await p.getByRole('button', { name: 'Tabela Clothius' }).click()
  await expect(d.locator('label', { hasText: 'Trapo / fade out' }).first().locator('input[type=checkbox]')).toBeChecked()
  await p.getByRole('button', { name: 'Cancelar' }).click()

  // outra calça: escrever o código traz os processos e o preço
  await fichaModelo(p, { cliente: 'Imprevu', peca: 'Outra calça', tipo: 'Calças', tecido: 'Ganga' })
  await p.getByRole('button', { name: 'Tabela Clothius' }).click()
  await d.getByPlaceholder('ex.: 910 (opcional)').fill('910')
  await expect(d).toContainText('Código 910 (Imprevu): Stone wash + Trapo / fade out + Pinos (cada) ×4')
  await expect(d).toContainText('3,25 € por peça')

  await p.goto('/dados')
  await p.getByText('Lavagens e tingimentos').click()
  await expect(p.locator('tbody')).toContainText('Stone wash + Trapo / fade out + Pinos (cada) ×4')
})

test('dados mestre: tabelas da Clothius', async ({ pagina: p }) => {
  await p.goto('/dados')
  await p.getByText('Clothius · tingimento').click()
  await expect(p.locator('tbody tr')).toHaveCount(14)
  await p.getByText('Clothius · lavandaria').click()
  await expect(p.locator('tbody tr')).toHaveCount(35)
})
