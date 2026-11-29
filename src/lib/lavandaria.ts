import type { Lavagem, PrecoLavagem } from '../types'
import type { GrupoLavandaria } from './calc'

/**
 * Lavagens da Clothius por código. Depois de cada amostra a lavandaria dá um código (ex.: «910») e o comercial diz que
 * processos estão incluídos (ex.: stone wash + trapo / fade out). O código fica guardado nos dados mestre (Lavagens e
 * tingimentos) com os processos, para se reutilizar o preço noutras calças.
 */

export interface ProcessoEscolhido { descricao: string; qtd: number }

const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** Processos que se contam à unidade (pinos, abraçadeiras): levam quantidade por peça. */
export const contaAUnidade = (descricao: string) => /\(cada\)/i.test(descricao)

/** «Pinos (cada) ×4» ↔ { descricao: 'Pinos (cada)', qtd: 4 } */
export function textoProcesso(p: ProcessoEscolhido): string {
  return p.qtd > 1 ? `${p.descricao} ×${p.qtd}` : p.descricao
}
export function lerProcesso(texto: string): ProcessoEscolhido {
  const m = texto.trim().match(/^(.*?)\s*[×x]\s*(\d+)$/)
  return m && contaAUnidade(m[1]) ? { descricao: m[1].trim(), qtd: Number(m[2]) } : { descricao: texto.trim(), qtd: 1 }
}

/** Encontra o processo na tabela da Clothius (sem ligar a maiúsculas e acentos). */
export function procurarProcesso(tabela: PrecoLavagem[], descricao: string): PrecoLavagem | undefined {
  const n = norm(descricao)
  return tabela.find((x) => norm(x.descricao) === n)
}

/** Preço por peça dos processos escolhidos, no grupo da peça. Os que não existem na tabela ou no grupo ficam em `emFalta`. */
export function precoProcessos(tabela: PrecoLavagem[], processos: ProcessoEscolhido[], grupo: GrupoLavandaria) {
  let total = 0
  const partes: { descricao: string; qtd: number; preco: number }[] = []
  const emFalta: string[] = []
  for (const p of processos) {
    const x = procurarProcesso(tabela, p.descricao)
    const preco = x?.[grupo]
    if (preco == null) { emFalta.push(p.descricao); continue }
    total += preco * p.qtd
    partes.push({ descricao: x!.descricao, qtd: p.qtd, preco })
  }
  return { total: Math.round(total * 10000) / 10000, partes, emFalta }
}

/** Código da Clothius já guardado (o do mesmo cliente primeiro). */
export function procurarCodigo(lavagens: Lavagem[], codigo: string, cliente?: string): Lavagem | undefined {
  const c = norm(codigo)
  if (!c) return undefined
  const iguais = lavagens.filter((l) => norm(l.codigo) === c && l.processos?.length)
  return iguais.find((l) => l.cliente === cliente) ?? iguais[0]
}

/** Linha de dados mestre a guardar para o código: atualiza a que existe (mesmo código e cliente) ou cria uma nova. */
export function lavagemDoCodigo(lavagens: Lavagem[], codigo: string, cliente: string, processos: ProcessoEscolhido[], novoId: string): Lavagem {
  const c = norm(codigo)
  const existe = lavagens.find((l) => norm(l.codigo) === c && l.cliente === cliente)
  const textos = processos.map(textoProcesso)
  return existe
    ? { ...existe, processos: textos }
    : { id: novoId, sufixo: '—', nome: `Clothius ${codigo.trim()}`, cliente, codigo: codigo.trim(), processos: textos }
}
