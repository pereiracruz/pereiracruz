import { useEffect, useMemo } from 'react'
import { faturasNovas, useEmails } from '../lib/email'
import { carregarFaturasGuardadas, juntarFaturasDosEmails, porLancar, useFaturasGuardadas } from '../lib/faturasRecebidas'
import { tocDisponivel } from '../lib/toconline'

/**
 * Nº de faturas por lançar — o mesmo número do separador «Por lançar» da página (anexos dos emails + faturas carregadas).
 * Enquanto a lista do servidor não chega, usa os emails de faturas por tratar.
 */
export function useFaturasPorLancar(carregar = false): number {
  const guardadas = useFaturasGuardadas((s) => s.guardadas)
  const emails = useEmails((s) => s.emails)
  const porTratar = useEmails(faturasNovas)
  useEffect(() => {
    if (carregar && tocDisponivel && !useFaturasGuardadas.getState().guardadas) carregarFaturasGuardadas().catch(() => { /* fica o nº dos emails */ })
  }, [carregar])
  return useMemo(() => (guardadas ? juntarFaturasDosEmails(guardadas, emails).filter(porLancar).length : porTratar), [guardadas, emails, porTratar])
}
