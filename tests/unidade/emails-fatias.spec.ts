import { expect, test } from '@playwright/test'
import { fatiasDeDias } from '../../src/lib/email'

test.describe('Emails: procurar períodos longos por semanas', () => {
  test('até 14 dias: uma só chamada, sem fatias', () => {
    expect(fatiasDeDias(14, new Date('2026-11-30T12:00:00Z'))).toEqual([{}])
  })
  test('desde 1 de outubro (61 dias): semanas seguidas, a última inclui hoje', () => {
    const f = fatiasDeDias(61, new Date('2026-11-30T12:00:00Z'))
    expect(f[0].desde).toBe('2026-09-30')
    expect(f.at(-1)!.ate).toBe('2026-12-01')
    expect(f).toHaveLength(9)
    for (let i = 1; i < f.length; i++) expect(f[i].desde).toBe(f[i - 1].ate)
  })
})
