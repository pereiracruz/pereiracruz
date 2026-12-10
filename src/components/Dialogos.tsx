import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Botao, Modal } from './ui'

/**
 * Janelas da aplicação no lugar de confirm / prompt / alert do browser (iguais no computador e no telemóvel).
 * Usar com await: `if (!(await pedirConfirmacao({ … }))) return`.
 */
type Pedido =
  | { tipo: 'confirmar'; titulo: string; texto?: ReactNode; botao?: string; perigo?: boolean; palavra?: string; resolver: (ok: boolean) => void }
  | { tipo: 'texto'; titulo: string; texto?: ReactNode; botao?: string; rotulo?: string; valor?: string; marcador?: string; tipoCampo?: 'text' | 'email'; resolver: (v: string | null) => void }
  | { tipo: 'erro'; titulo: string; texto?: ReactNode; resolver: () => void }

let abrir: ((p: Pedido) => void) | null = null
let proximoId = 0
type NaFila = Pedido & { id: number }

/** Pergunta sim/não. Com «palavra», só deixa confirmar depois de a escrever (ações que não se desfazem). */
export function pedirConfirmacao(o: { titulo: string; texto?: ReactNode; botao?: string; perigo?: boolean; palavra?: string }): Promise<boolean> {
  if (!abrir && o.palavra) return Promise.resolve(false) // sem a janela da aplicação não há como pedir a palavra
  if (!abrir) return Promise.resolve(window.confirm([o.titulo, typeof o.texto === 'string' ? o.texto : ''].filter(Boolean).join('\n\n')))
  return new Promise((resolver) => abrir!({ tipo: 'confirmar', ...o, resolver }))
}
/** Pede um texto (ex.: um email). Devolve null se cancelar. */
export function pedirTexto(o: { titulo: string; texto?: ReactNode; botao?: string; rotulo?: string; valor?: string; marcador?: string; tipoCampo?: 'text' | 'email' }): Promise<string | null> {
  if (!abrir) return Promise.resolve(window.prompt(o.titulo, o.valor ?? ''))
  return new Promise((resolver) => abrir!({ tipo: 'texto', ...o, resolver }))
}
/** Mostra um erro que a pessoa tem de ler (no lugar de alert). */
export function avisoErro(titulo: string, texto?: ReactNode): Promise<void> {
  if (!abrir) { window.alert([titulo, typeof texto === 'string' ? texto : ''].filter(Boolean).join('\n\n')); return Promise.resolve() }
  return new Promise((resolver) => abrir!({ tipo: 'erro', titulo, texto, resolver }))
}

/** Montado uma vez (no Layout). */
export function Dialogos() {
  const [fila, setFila] = useState<NaFila[]>([])
  const [valor, setValor] = useState('')
  const campo = useRef<HTMLInputElement>(null)
  useEffect(() => { abrir = (p) => setFila((f) => [...f, { ...p, id: ++proximoId }]); return () => { abrir = null } }, [])
  const atual = fila[0]
  useEffect(() => {
    setValor(atual?.tipo === 'texto' ? atual.valor ?? '' : '')
    if (atual && atual.tipo !== 'erro') setTimeout(() => campo.current?.focus(), 30)
  }, [atual])
  if (!atual) return null

  const fechar = (ok: boolean) => {
    if (atual.tipo === 'confirmar') atual.resolver(ok)
    else if (atual.tipo === 'texto') atual.resolver(ok ? valor.trim() : null)
    else atual.resolver()
    setValor('')
    setFila((f) => f.slice(1))
  }
  const palavraCerta = atual.tipo !== 'confirmar' || !atual.palavra || valor.trim().toUpperCase() === atual.palavra.toUpperCase()
  const perigo = atual.tipo === 'confirmar' && !!atual.perigo
  const temCampo = atual.tipo === 'texto' || (atual.tipo === 'confirmar' && !!atual.palavra)

  return (
    <Modal key={atual.id} aberto onFechar={() => fechar(false)} titulo={atual.titulo}
      rodape={atual.tipo === 'erro'
        ? <Botao variante="primario" autoFocus onClick={() => fechar(true)}>OK</Botao>
        : <>
          <Botao variante="fantasma" autoFocus={!temCampo && perigo} onClick={() => fechar(false)}>Cancelar</Botao>
          <Botao variante={perigo ? 'perigo' : 'primario'} autoFocus={!temCampo && !perigo} disabled={!palavraCerta} onClick={() => fechar(true)}>
            {atual.botao ?? (atual.tipo === 'texto' ? 'OK' : 'Confirmar')}
          </Botao>
        </>}>
      <form onSubmit={(e) => { e.preventDefault(); if (palavraCerta) fechar(true) }} className="space-y-3 text-[14px] text-tinta-2">
        {atual.tipo === 'erro' && <p className="flex items-center gap-2 text-vermelho font-medium"><AlertTriangle size={16} />Não foi possível concluir.</p>}
        {atual.texto && <div className="whitespace-pre-line">{atual.texto}</div>}
        {atual.tipo === 'texto' && (
          <label className="block">
            {atual.rotulo && <span className="block text-[13px] text-suave mb-1">{atual.rotulo}</span>}
            <input ref={campo} type={atual.tipoCampo ?? 'text'} value={valor} placeholder={atual.marcador} onChange={(e) => setValor(e.target.value)}
              className="w-full h-10 px-3 rounded-controlo border border-linha bg-papel text-[14px] text-tinta outline-none focus:border-linha-forte" />
          </label>
        )}
        {atual.tipo === 'confirmar' && atual.palavra && (
          <label className="block">
            <span className="block text-[13px] text-suave mb-1">Para confirmar, escreva <b className="text-tinta">{atual.palavra}</b></span>
            <input ref={campo} value={valor} onChange={(e) => setValor(e.target.value)} autoComplete="off" aria-label={`Escreva ${atual.palavra} para confirmar`}
              className="w-full h-10 px-3 rounded-controlo border border-linha bg-papel text-[14px] text-tinta outline-none focus:border-linha-forte" />
          </label>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
