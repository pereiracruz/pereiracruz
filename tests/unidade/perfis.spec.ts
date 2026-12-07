import { expect, test } from '@playwright/test'
import { lerPapel, paginaInicial, podeAbrir, soProducao } from '../../src/lib/perfis'

test('perfis: o perfil produção só abre a Produção diária e a conta', () => {
  expect(podeAbrir('producao', '/producao-diaria')).toBe(true)
  expect(podeAbrir('producao', '/producao-diaria/em-falta?x=1')).toBe(true)
  expect(podeAbrir('producao', '/producao-diaria/')).toBe(true)
  expect(podeAbrir('producao', '/conta')).toBe(true)
  for (const c of ['/', '/fichas', '/faltas', '/faturas', '/dados', '/atividade', '/copias', '/emails', '/orcamentos/novo']) expect(podeAbrir('producao', c), c).toBe(false)
  for (const c of ['/', '/fichas', '/faltas']) expect(podeAbrir('administrador', c)).toBe(true)
  expect(paginaInicial('producao')).toBe('/producao-diaria')
  expect(paginaInicial('administrador')).toBe('/')
})

test('perfis: valor desconhecido nunca dá mais acesso', () => {
  expect(lerPapel('administrador')).toBe('administrador')
  expect(lerPapel('producao')).toBe('producao')
  expect(lerPapel(null)).toBe('administrador') // perfis antigos (só havia o administrador)
  expect(soProducao(lerPapel('qualquer-coisa'))).toBe(true)
  expect(soProducao(lerPapel(42))).toBe(true)
})
