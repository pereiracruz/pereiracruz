import { expect, test } from '../apoio/app'

test('janelas da aplicação: apagar uma linha dos dados mestre só depois de escrever APAGAR', async ({ pagina: p }) => {
  await p.goto('/dados')
  await p.getByRole('button', { name: 'Fornecedores' }).click()
  await p.locator('main').getByText('Troficolor', { exact: true }).click()
  const editar = p.getByRole('dialog')
  await editar.getByRole('button', { name: 'Apagar' }).click()
  const janela = p.getByRole('dialog').filter({ hasText: 'Apagar esta linha' })
  await expect(janela).toContainText('Fornecedores: Troficolor')
  const confirmar = janela.getByRole('button', { name: 'Apagar' })
  await expect(confirmar).toBeDisabled()
  // Esc fecha só a confirmação: a janela de edição continua aberta
  await p.keyboard.press('Escape')
  await expect(janela).toBeHidden()
  await expect(editar).toBeVisible()
  // cancelar não apaga
  await editar.getByRole('button', { name: 'Apagar' }).click()
  await janela.getByRole('button', { name: 'Cancelar' }).click()
  await expect(janela).toBeHidden()
  await editar.getByRole('button', { name: 'Apagar' }).click()
  await janela.getByLabel('Escreva APAGAR para confirmar').fill('apagar')
  await expect(confirmar).toBeEnabled()
  await confirmar.click()
  await expect(p.locator('main')).not.toContainText('Troficolor')
  await p.goto('/atividade')
  await expect(p.locator('main')).toContainText('Troficolor')
})

test('janelas da aplicação: repor os dados de exemplo pede REPOR', async ({ pagina: p }) => {
  await p.goto('/')
  await p.getByRole('button', { name: 'Repor exemplo' }).click()
  const janela = p.getByRole('dialog').filter({ hasText: 'Repor os dados de exemplo' })
  await expect(janela.getByLabel('Escreva REPOR para confirmar')).toBeFocused() // o foco entra na janela
  await expect(janela.getByRole('button', { name: 'Repor' })).toBeDisabled()
  await janela.getByLabel('Escreva REPOR para confirmar').fill('REPOR')
  await janela.getByRole('button', { name: 'Repor' }).click()
  await expect(janela).toBeHidden()
  await expect(p.getByText('Dados de exemplo repostos.')).toBeVisible()
})
