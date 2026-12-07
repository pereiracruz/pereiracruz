import type { LeituraEmailIA } from './emailIA'
import { motivoErroFuncao } from './erroFuncao'
import type { AnexoNaoGuardado } from './anexosEmail'
import { create } from 'zustand'
import { supabase } from './supabase'

/** Emails de encomendas recolhidos pela função do servidor «email-encomendas» (IMAP, só leitura na caixa). */
/** origem: zip (e pasta) de onde o ficheiro saiu, ex.: «Breedys.zip › 3 CALÇAS (1)» */
export interface AnexoEmail { nome: string; caminho: string; tipo: string; tamanho: number; origem?: string }
export interface EmailEncomenda {
  id: string; uid: number; messageId: string | null
  /** conta de email onde chegou (há várias caixas) */
  conta?: string
  /** «fatura» = fatura/recibo verde de fornecedor (Faturas recebidas); «pedido» = pedido de preço/cotação (Emails de pedidos); sem tipo = encomenda */
  tipo?: 'encomenda' | 'fatura' | 'pedido'
  de: string; deNome: string; assunto: string; data: string; texto: string
  anexos: AnexoEmail[]
  /** anexos que vieram no email mas não ficaram guardados (grandes demais, não descarregaram…) */
  anexosNaoGuardados?: AnexoNaoGuardado[]
  /** última vez que se foi à caixa buscar os anexos outra vez */
  anexosRecolhidosEm?: string
  /** os anexos ainda estão a ser recolhidos pelo servidor (aos poucos) */
  anexosPendentes?: boolean
  estado: 'nova' | 'tratada' | 'ignorada'
  encomendaId?: string
  recebidoEm: string
  respostas?: RespostaEmail[]
  /** leitura com IA (OpenRouter, função «ler-email»), guardada para não voltar a pagar */
  leituraIA?: LeituraEmailIA
}
export interface RespostaEmail { data: string; para: string; assunto: string; texto: string; conta: string; por: string; copiaEnviados: boolean }
export interface AssinaturaConta { nome?: string; texto?: string; imagem?: string }
export interface ConfigEmail {
  remetentes: string[]; palavras: string[]; dias: number
  /** palavras procuradas no texto da mensagem (só as inequívocas; as do assunto vão em «palavras») */
  palavrasTexto: string[]
  /** pedidos de preço/cotação: palavras no assunto e no texto (vazio = as da aplicação) */
  palavrasPedidos?: string[]
  palavrasPedidosTexto?: string[]
  /** assuntos com estas palavras nunca são pedidos (faturas, pagamentos, publicidade…) */
  palavrasPedidosExcluir?: string[]
  /** nome a mostrar por conta (endereço → nome), ex.: geral@… → «Geral» */
  nomesContas: Record<string, string>
  /** assinatura das respostas por conta (endereço em minúsculas) */
  assinaturas: Record<string, AssinaturaConta>
  /** contas que deixaram de ser lidas e foram removidas da página (endereços em minúsculas) */
  contasRemovidas?: string[]
}
export const CONFIG_EMAIL_INICIAL: ConfigEmail = { remetentes: [], palavras: [], palavrasTexto: [], dias: 14, nomesContas: {}, assinaturas: {} }
export const nomeConta = (cfg: ConfigEmail, conta?: string) => (conta ? cfg.nomesContas?.[conta.toLowerCase()] || conta : '')

/** Contas mostradas nas assinaturas: as que têm nome guardado e as dos emails recebidos, menos as removidas
 * (uma conta removida volta a aparecer se chegar de novo um email por tratar por ela). */
export function contasDaPagina(cfg: ConfigEmail, emails: Pick<EmailEncomenda, 'conta' | 'estado'>[]): string[] {
  const removidas = new Set((cfg.contasRemovidas ?? []).map((c) => c.toLowerCase()))
  const ativas = new Set(emails.filter((e) => e.estado === 'nova').map((e) => (e.conta ?? '').toLowerCase()))
  const todas = [...Object.keys(cfg.nomesContas ?? {}), ...emails.map((e) => e.conta ?? '')].map((c) => c.toLowerCase()).filter(Boolean)
  return [...new Set(todas)].filter((c) => !removidas.has(c) || ativas.has(c))
}

/** Tira a conta da página: apaga o nome e a assinatura guardados e marca-a como removida. Os emails ficam como estão. */
export function removerConta(cfg: ConfigEmail, conta: string): ConfigEmail {
  const c = conta.toLowerCase()
  const nomesContas = { ...cfg.nomesContas }; delete nomesContas[c]
  const assinaturas = { ...cfg.assinaturas }; delete assinaturas[c]
  return { ...cfg, nomesContas, assinaturas, contasRemovidas: [...new Set([...(cfg.contasRemovidas ?? []), c])] }
}

/** Dá (ou tira, com nome vazio) o nome a mostrar de uma conta. */
export function nomearConta(cfg: ConfigEmail, conta: string, nome: string): ConfigEmail {
  const c = conta.toLowerCase()
  const nomesContas = { ...cfg.nomesContas }
  if (nome.trim()) nomesContas[c] = nome.trim(); else delete nomesContas[c]
  return { ...cfg, nomesContas, contasRemovidas: (cfg.contasRemovidas ?? []).filter((x) => x !== c) }
}

export const emailDisponivel = !!supabase

async function chamar<T>(corpo: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('A leitura de emails só funciona no site publicado (com servidor).')
  const { data, error } = await supabase.functions.invoke('email-encomendas', { body: corpo })
  if (error) {
    throw new Error(await motivoErroFuncao(error, 'email-encomendas'))
  }
  if ((data as { erro?: string })?.erro) throw new Error((data as { erro: string }).erro)
  return data as T
}

export interface TesteConta { conta: string; pasta: string; soFaturas?: boolean; ok: boolean; mensagens?: number; porLer?: number; erro?: string }
export const testarEmail = () => chamar<{ contas: TesteConta[] }>({ acao: 'testar' }).then((r) => r.contas)
export interface ResultadoVerificar {
  novos: { id: string; conta: string; assunto: string; de: string; anexos: number; tipo?: string }[]
  restantes: number; dias: number
  /** contas que falharam (as outras foram lidas na mesma) */
  erros: { conta: string; erro: string }[]
}

// ---------- estado partilhado (lista, número de novos no menu e no sino) ----------
interface EstadoEmails {
  emails: EmailEncomenda[]
  config: ConfigEmail
  carregado: boolean
  aVerificar: boolean
  ultimaVerificacao: string | null
  erro: string
  /** ao procurar por fatias: «semana 3 de 9» */
  progresso: string
}
export const useEmails = create<EstadoEmails>(() => ({
  emails: [], config: CONFIG_EMAIL_INICIAL, carregado: false, aVerificar: false, ultimaVerificacao: null, erro: '', progresso: '',
}))

/** Fatias de 7 dias (desde/até, ISO) para procurar períodos longos; até 14 dias, uma só chamada sem fatias. */
export function fatiasDeDias(dias: number, hoje: Date): { desde?: string; ate?: string }[] {
  if (dias <= 14) return [{}]
  const out: { desde?: string; ate?: string }[] = []
  const fim = new Date(hoje.getTime() + 864e5) // amanhã: inclui hoje
  for (let ini = new Date(hoje.getTime() - dias * 864e5); ini < fim;) {
    const ate = new Date(Math.min(ini.getTime() + 7 * 864e5, fim.getTime()))
    out.push({ desde: ini.toISOString().slice(0, 10), ate: ate.toISOString().slice(0, 10) })
    ini = ate
  }
  return out
}

/** Lê da base de dados os emails já recolhidos e os filtros. */
export async function carregarEmails() {
  if (!supabase) return
  const { data, error } = await supabase.from('documentos').select('colecao,id,dados').in('colecao', ['emails', 'configuracao'])
  if (error) { useEmails.setState({ erro: error.message }); return }
  const emails = (data ?? []).filter((l) => l.colecao === 'emails').map((l) => l.dados as EmailEncomenda)
    .sort((a, b) => b.data.localeCompare(a.data))
  const cfg = (data ?? []).find((l) => l.colecao === 'configuracao' && l.id === 'email')?.dados as Partial<ConfigEmail> | undefined
  useEmails.setState({ emails, config: { ...CONFIG_EMAIL_INICIAL, ...cfg }, carregado: true })
}

/** Pede ao servidor que vá à caixa de correio buscar emails novos; depois recarrega a lista. */
export async function verificarEmails(reclassificar = false): Promise<ResultadoVerificar> {
  if (useEmails.getState().aVerificar) throw new Error('Já está a verificar.')
  useEmails.setState({ aVerificar: true, erro: '' })
  try {
    // a função trata poucos emails de cada vez (limites do servidor): repete enquanto houver mais.
    // Períodos longos (mais de 14 dias) vão por fatias de uma semana, das mais antigas para as mais recentes.
    const dias = useEmails.getState().config.dias || 14
    const r: ResultadoVerificar = { novos: [], restantes: 0, erros: [], dias }
    const fatias = fatiasDeDias(dias, new Date())
    for (const [i, f] of fatias.entries()) {
      useEmails.setState({ progresso: fatias.length > 1 ? `semana ${i + 1} de ${fatias.length}` : '' })
      let parte = await chamar<ResultadoVerificar>({ acao: 'verificar', reclassificar: reclassificar && i === 0, ...f })
      r.novos.push(...parte.novos); r.erros = parte.erros
      for (let j = 0; j < 15 && parte.restantes > 0; j++) {
        parte = await chamar<ResultadoVerificar>({ acao: 'verificar', ...f })
        r.novos.push(...parte.novos); r.erros = parte.erros
      }
      r.restantes += parte.restantes
    }
    useEmails.setState({ progresso: '' })
    await carregarEmails()
    useEmails.setState({ ultimaVerificacao: new Date().toISOString(), erro: (r.erros ?? []).map((e) => `${e.conta}: ${e.erro}`).join(' · ') })
    await recolherPendentes()
    return r
  } catch (e) {
    useEmails.setState({ erro: e instanceof Error ? e.message : String(e) })
    throw e
  } finally {
    useEmails.setState({ aVerificar: false })
  }
}

export async function guardarConfigEmail(config: ConfigEmail) {
  if (!supabase) throw new Error('Sem servidor.')
  const { error } = await supabase.from('documentos').upsert({ colecao: 'configuracao', id: 'email', dados: config })
  if (error) throw new Error(error.message)
  useEmails.setState({ config })
}

export async function marcarEmail(email: EmailEncomenda, estado: EmailEncomenda['estado'], encomendaId?: string) {
  if (!supabase) return
  const novo = { ...email, estado, encomendaId: encomendaId ?? email.encomendaId }
  const { error } = await supabase.from('documentos').upsert({ colecao: 'emails', id: email.id, dados: novo })
  if (error) throw new Error(error.message)
  useEmails.setState((s) => ({ emails: s.emails.map((e) => (e.id === email.id ? novo : e)) }))
}

/** Descarrega um anexo guardado e devolve-o como ficheiro (para a Nova encomenda o ler como se fosse carregado). */
export async function anexoComoFicheiro(a: AnexoEmail): Promise<File> {
  if (!supabase) throw new Error('Sem servidor.')
  const { data, error } = await supabase.storage.from('documentos').download(a.caminho)
  if (error || !data) throw new Error(`Não consegui abrir o anexo ${a.nome}.`)
  return new File([data], a.nome, { type: a.tipo || data.type })
}

export async function abrirAnexo(a: AnexoEmail) {
  if (!supabase) return
  const { data, error } = await supabase.storage.from('documentos').createSignedUrl(a.caminho, 300)
  if (error || !data) throw new Error(`Não consegui abrir o anexo ${a.nome}.`)
  window.open(data.signedUrl, '_blank', 'noopener')
}

type PassoRecolha = { concluido: boolean; feitos: number; total: number; anexos?: AnexoEmail[]; naoGuardados?: AnexoNaoGuardado[] }

/** Recolhe os anexos de um email no servidor, aos poucos (o Supabase só dá ~2 s de processador por chamada):
 *  repete a ação «rebuscar» até vir «concluido». recomecar = voltar à caixa de correio e refazer a lista. */
export async function rebuscarAnexos(email: EmailEncomenda, recomecar = true, progresso?: (feitos: number, total: number) => void): Promise<EmailEncomenda> {
  // um ficheiro pesado pode passar o limite de processador do servidor (erro 546): o servidor marca cada tentativa
  // e à 2.ª falha passa esse ficheiro à frente, por isso repete-se (também no primeiro passo)
  let r: PassoRecolha = { concluido: false, feitos: 0, total: 0 }
  let falhas = 0, primeiro = true
  for (let i = 0; i < 200 && !r.concluido; i++) {
    if (!primeiro) progresso?.(r.feitos, r.total)
    try {
      r = await chamar<PassoRecolha>({ acao: 'rebuscar', emailId: email.id, ...(primeiro ? { recomecar } : {}) })
      primeiro = false; falhas = 0
    } catch (e) {
      if (++falhas >= 4) throw e
      await new Promise((ok) => setTimeout(ok, 1500))
    }
  }
  if (!r.concluido) throw new Error('A recolha dos anexos não terminou. Carregue outra vez para continuar.')
  const novo: EmailEncomenda = { ...email, anexos: r.anexos ?? [], anexosNaoGuardados: r.naoGuardados ?? [], anexosPendentes: false, anexosRecolhidosEm: new Date().toISOString() }
  useEmails.setState((s) => ({ emails: s.emails.map((e) => (e.id === email.id ? novo : e)) }))
  return novo
}

/** Recolhe os anexos dos emails que chegaram com anexos por recolher (um de cada vez). */
async function recolherPendentes() {
  for (const e of useEmails.getState().emails.filter((x) => x.anexosPendentes && x.estado === 'nova')) {
    try { await rebuscarAnexos(e, false) } catch (x) {
      useEmails.setState({ erro: `Anexos de «${e.assunto}»: ${x instanceof Error ? x.message : String(x)}` })
    }
  }
}

/** Envia a resposta pela conta onde o email chegou (com a assinatura dessa conta) e guarda cópia em Enviados. */
export async function responderEmail(email: EmailEncomenda, texto: string): Promise<RespostaEmail> {
  const r = await chamar<{ resposta: RespostaEmail }>({ acao: 'responder', emailId: email.id, texto })
  useEmails.setState((s) => ({ emails: s.emails.map((e) => (e.id === email.id ? { ...e, respostas: [...(e.respostas ?? []), r.resposta] } : e)) }))
  return r.resposta
}

/** Envia ficheiros guardados (pasta «bizdocs/» do Storage) para o Bizdocs, por email, a partir de uma conta ligada.
 * O destino é fixo no servidor (inbox.arquivodigital@bizdocs.mobi). */
export async function enviarParaBizdocs(conta: string, ficheiros: { nome: string; caminho: string }[], assunto: string): Promise<{ enviados: number; copiaEnviados: boolean }> {
  return chamar<{ enviados: number; copiaEnviados: boolean }>({ acao: 'bizdocs', conta, ficheiros, assunto })
}

/** Guarda a imagem da assinatura de uma conta no servidor e devolve o caminho. */
export async function guardarImagemAssinatura(conta: string, f: File): Promise<string> {
  if (!supabase) throw new Error('Sem servidor.')
  const ext = (f.name.match(/\.[a-z0-9]+$/i)?.[0] ?? '.png').toLowerCase()
  const caminho = `assinaturas/${conta.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}${ext}`
  const { error } = await supabase.storage.from('documentos').upload(caminho, f, { contentType: f.type || undefined })
  if (error) throw new Error(error.message)
  return caminho
}
export async function urlImagem(caminho: string) {
  if (!supabase) return ''
  const { data } = await supabase.storage.from('documentos').createSignedUrl(caminho, 3600)
  return data?.signedUrl ?? ''
}

export const ehEncomenda = (e: EmailEncomenda) => e.tipo !== 'fatura' && e.tipo !== 'pedido'
export const emailsNovos = (s: EstadoEmails) => s.emails.filter((e) => e.estado === 'nova' && ehEncomenda(e)).length
export const pedidosNovos = (s: EstadoEmails) => s.emails.filter((e) => e.estado === 'nova' && e.tipo === 'pedido').length
export const faturasNovas = (s: EstadoEmails) => s.emails.filter((e) => e.estado === 'nova' && e.tipo === 'fatura').length
