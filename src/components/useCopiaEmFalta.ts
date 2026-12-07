import { useEffect, useState } from 'react'
import { useDb } from '../store/db'
import { ACAO_AUTOMATICA, ACAO_DESCARREGADA, ultimaCopiaServidor } from '../lib/copias'
import { copiaEmAtraso } from '../lib/tarefas'

/** Há mais de uma semana sem cópia de segurança (automática no servidor ou descarregada). */
export function useCopiaEmFalta() {
  const [ultimaAuto, setUltimaAuto] = useState<string | null>(null)
  const sessao = useDb((s) => s.sessao)
  useEffect(() => { if (sessao) ultimaCopiaServidor().then(setUltimaAuto).catch(() => { /* sem tabela: conta só a descarregada */ }) }, [sessao])
  const ultimaDescarregada = useDb((s) => s.atividade.find((a) => a.acao === ACAO_DESCARREGADA || a.acao === ACAO_AUTOMATICA)?.data ?? null)
  return copiaEmAtraso([ultimaAuto, ultimaDescarregada])
}
