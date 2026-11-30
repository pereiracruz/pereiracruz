import { expect, test } from '@playwright/test'
import { CONFIG_EMAIL_INICIAL, contasDaPagina, nomearConta, nomeConta, removerConta, type ConfigEmail } from '../../src/lib/email'

const cfg: ConfigEmail = {
  ...CONFIG_EMAIL_INICIAL,
  nomesContas: { 'antiga@exemplo.pt': 'Contabilidade', 'geral@exemplo.pt': 'Geral' },
  assinaturas: { 'antiga@exemplo.pt': { nome: 'Contabilidade', texto: 'Cumprimentos' }, 'geral@exemplo.pt': { texto: 'Olá' } },
}

test.describe('Emails: contas nas assinaturas', () => {
  test('mostra as contas com nome e as dos emails, sem repetir', () => {
    expect(contasDaPagina(cfg, [{ conta: 'Nova@Exemplo.pt', estado: 'nova' }, { conta: 'geral@exemplo.pt', estado: 'tratada' }]))
      .toEqual(['antiga@exemplo.pt', 'geral@exemplo.pt', 'nova@exemplo.pt'])
  })
  test('remover apaga o nome e a assinatura e esconde a conta, mesmo com emails antigos dela', () => {
    const r = removerConta(cfg, 'Antiga@exemplo.pt')
    expect(r.nomesContas).toEqual({ 'geral@exemplo.pt': 'Geral' })
    expect(r.assinaturas['antiga@exemplo.pt']).toBeUndefined()
    expect(r.assinaturas['geral@exemplo.pt']).toEqual({ texto: 'Olá' })
    expect(contasDaPagina(r, [{ conta: 'antiga@exemplo.pt', estado: 'tratada' }, { conta: 'antiga@exemplo.pt', estado: 'ignorada' }])).toEqual(['geral@exemplo.pt'])
    expect(cfg.nomesContas['antiga@exemplo.pt']).toBe('Contabilidade') // não muda o original
  })
  test('uma conta removida volta a aparecer se chegar um email por tratar por ela', () => {
    const r = removerConta(cfg, 'antiga@exemplo.pt')
    expect(contasDaPagina(r, [{ conta: 'antiga@exemplo.pt', estado: 'nova' }])).toContain('antiga@exemplo.pt')
  })
  test('dar nome a uma conta (e tirar com nome vazio)', () => {
    const r = nomearConta(removerConta(cfg, 'antiga@exemplo.pt'), 'Contabilidade@exemplo.pt', ' Contabilidade ')
    expect(nomeConta(r, 'contabilidade@exemplo.pt')).toBe('Contabilidade')
    expect(nomeConta(nomearConta(r, 'contabilidade@exemplo.pt', ''), 'contabilidade@exemplo.pt')).toBe('contabilidade@exemplo.pt')
    expect(nomearConta(r, 'antiga@exemplo.pt', 'De volta').contasRemovidas).toEqual([])
  })
})
