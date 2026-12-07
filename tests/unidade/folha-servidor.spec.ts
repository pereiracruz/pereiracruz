import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { pedidoPermitido } from '../../src/lib/folhaServidor'

const F = '1NEw040dsMajgU88KeP_Y8rpehL409t1eFR1o1mZgxX4'
const S = 'https://sheets.googleapis.com/v4/spreadsheets'

test('folha pelo servidor: só os pedidos da Produção diária, à folha configurada', () => {
  expect(pedidoPermitido(F, 'GET', `${S}/${F}?fields=properties.title,sheets.properties(sheetId,title)`)).toBe(true)
  expect(pedidoPermitido(F, 'GET', `${S}/${F}/values/${encodeURIComponent("'Dezembro'!A1:Z60")}?valueRenderOption=UNFORMATTED_VALUE`)).toBe(true)
  expect(pedidoPermitido(F, 'POST', `${S}/${F}/values:batchUpdate`, { valueInputOption: 'USER_ENTERED', data: [] })).toBe(true)
  expect(pedidoPermitido(F, 'POST', `${S}/${F}:batchUpdate`, { requests: [{ repeatCell: {} }, { repeatCell: {} }] })).toBe(true)
})

test('folha pelo servidor: recusa outras folhas, outros sites e alterações à estrutura', () => {
  const outra = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdEF'
  expect(pedidoPermitido(F, 'GET', `${S}/${outra}`)).toBe(false)
  expect(pedidoPermitido(F, 'GET', `${S}/${F}/values/../../${outra}`)).toBe(false)
  expect(pedidoPermitido(F, 'GET', `${S}/${F}/values/%2e%2e/%2e%2e/${outra}`)).toBe(false)
  expect(pedidoPermitido(F, 'GET', `https://www.googleapis.com/drive/v3/files`)).toBe(false)
  expect(pedidoPermitido(F, 'GET', `https://exemplo.com/v4/spreadsheets/${F}`)).toBe(false)
  expect(pedidoPermitido(F, 'DELETE', `${S}/${F}`)).toBe(false)
  expect(pedidoPermitido(F, 'POST', `${S}/${F}:batchUpdate`, { requests: [{ deleteSheet: { sheetId: 1 } }] })).toBe(false)
  expect(pedidoPermitido(F, 'POST', `${S}/${F}:batchUpdate`, { requests: [{ repeatCell: {}, deleteSheet: {} }] })).toBe(false)
  expect(pedidoPermitido(F, 'POST', `${S}/${F}:batchUpdate`, { requests: [] })).toBe(false)
  expect(pedidoPermitido(F, 'POST', `${S}/${F}/values:clear`, {})).toBe(false)
  expect(pedidoPermitido('../x', 'GET', `${S}/../x`)).toBe(false)
})

test('folha pelo servidor: a regra da função é a mesma da aplicação', () => {
  const corpo = (t: string) => t.slice(t.indexOf('function pedidoPermitido'), t.indexOf('\n}\n', t.indexOf('function pedidoPermitido')))
  const lib = readFileSync('src/lib/folhaServidor.ts', 'utf8').replace('export function', 'function')
  const fn = readFileSync('supabase/functions/folha-producao/index.ts', 'utf8')
  expect(corpo(fn)).toBe(corpo(lib))
})
