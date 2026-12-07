import { expect, test } from '@playwright/test'
import { motivoErroFuncao } from '../../src/lib/erroFuncao'

test('erro de função: lê o motivo da resposta da função', async () => {
  const r = new Response(JSON.stringify({ erro: 'Utilizador sem acesso.' }), { status: 403 })
  expect(await motivoErroFuncao({ name: 'FunctionsHttpError', message: 'Edge Function returned a non-2xx status code', context: r }, 'email-encomendas')).toBe('Utilizador sem acesso.')
})

test('erro de função: ligação caída não rebenta (contexto sem .json)', async () => {
  // era isto que dava «s.json is not a function»
  const e = { name: 'FunctionsFetchError', message: 'Failed to send a request to the Edge Function', context: new TypeError('Failed to fetch') }
  expect(await motivoErroFuncao(e, 'email-encomendas')).toBe('A ligação à função «email-encomendas» falhou ou foi interrompida. Tente de novo dentro de segundos.')
  expect(await motivoErroFuncao({ message: 'x', context: { json: 'não é função' } }, 'f')).toBe('x')
})

test('erro de função: resposta sem JSON, função inexistente', async () => {
  expect(await motivoErroFuncao({ message: 'Edge Function returned a non-2xx status code', context: new Response('Internal error', { status: 500 }) }, 'toconline')).toBe('Edge Function returned a non-2xx status code')
  expect(await motivoErroFuncao({ message: 'Requested function was not found', context: new Response('', { status: 404 }) }, 'ler-email')).toBe('A função «ler-email» ainda não existe no Supabase.')
})

test('erro de função: limite de processamento do servidor (546)', async () => {
  const r = new Response('{"code":"WORKER_LIMIT","message":"Function failed due to not having enough compute resources"}', { status: 546 })
  expect(await motivoErroFuncao({ message: 'Edge Function returned a non-2xx status code', context: r }, 'email-encomendas')).toContain('limite de processamento')
})
