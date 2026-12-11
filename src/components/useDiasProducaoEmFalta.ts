import { useEffect, useState } from 'react'
import { useDb } from '../store/db'
import { modoServidor } from '../lib/supabase'
import { abrirProducao, diasEmFalta, folhaProducao, hojeLocal } from '../lib/producao'

const CHAVE = 'pc-dias-em-falta'
const VALIDADE = 2 * 3600e3

/** Nº de dias úteis sem produção na folha Google, lido pelo servidor (sem janela do Google).
 *  Guardado 2 horas na sessão do browser; se a função ou a folha não estiverem disponíveis, fica `null`. */
export function useDiasProducaoEmFalta(): number | null {
  const sessao = useDb((s) => s.sessao)
  const [n, setN] = useState<number | null>(() => lerGuardado())
  useEffect(() => {
    if (!modoServidor || !sessao || lerGuardado() !== null) return
    let ativo = true
    void (async () => {
      try {
        const l = await abrirProducao(await folhaProducao(), true)
        const { dias } = await diasEmFalta(l, hojeLocal())
        try { sessionStorage.setItem(CHAVE, JSON.stringify({ dia: hojeLocal(), em: Date.now(), n: dias.length })) } catch { /* sem armazenamento */ }
        if (ativo) setN(dias.length)
      } catch { /* função por publicar ou folha não partilhada: o Painel não mostra a tarefa */ }
    })()
    return () => { ativo = false }
  }, [sessao])
  return n
}

function lerGuardado(): number | null {
  try {
    const g = JSON.parse(sessionStorage.getItem(CHAVE) ?? 'null') as { dia: string; em: number; n: number } | null
    return g && g.dia === hojeLocal() && Date.now() - g.em < VALIDADE ? g.n : null
  } catch { return null }
}
