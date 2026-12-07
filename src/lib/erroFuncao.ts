/**
 * Motivo legível de um erro de `supabase.functions.invoke`.
 * - FunctionsHttpError: `context` é a resposta (Response) e a função devolve `{ erro }` com o motivo;
 * - FunctionsFetchError / FunctionsRelayError: `context` pode não ser uma Response (ex.: a ligação caiu a meio,
 *   a função foi reiniciada): não se pode chamar `.json()`; fica a mensagem do próprio erro.
 */
export async function motivoErroFuncao(error: { message?: string; name?: string; context?: unknown }, nomeFuncao: string): Promise<string> {
  const ctx = error.context as { status?: number; json?: () => Promise<unknown>; clone?: () => { json: () => Promise<unknown> } } | undefined
  if (ctx?.status === 546) return `A função «${nomeFuncao}» passou o limite de processamento do servidor (ficheiro pesado). Tente outra vez: o que não der para tratar passa à frente.`
  if (ctx && typeof ctx.json === 'function') {
    try {
      const corpo = (typeof ctx.clone === 'function' ? await ctx.clone().json() : await ctx.json()) as { erro?: unknown } | null
      if (corpo && typeof corpo.erro === 'string' && corpo.erro) return corpo.erro
    } catch { /* resposta sem JSON */ }
  }
  const msg = error.message ?? ''
  if (/not found|404/i.test(msg)) return `A função «${nomeFuncao}» ainda não existe no Supabase.`
  if (error.name === 'FunctionsFetchError' || /failed to send|fetch|network/i.test(msg)) return `A ligação à função «${nomeFuncao}» falhou ou foi interrompida. Tente de novo dentro de segundos.`
  return msg || `A função «${nomeFuncao}» falhou.`
}
