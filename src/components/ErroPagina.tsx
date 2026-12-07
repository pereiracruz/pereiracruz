import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'
import { useDb } from '../store/db'
import { Botao } from './ui'

/**
 * Apanha um erro inesperado ao mostrar uma página: em vez de a aplicação ficar em branco, mostra uma mensagem
 * e mantém o menu a funcionar («toda»: à volta da aplicação inteira, para erros fora das páginas, ex.: no menu). O erro fica no registo de atividade. Muda de página → volta a tentar (key = caminho).
 */
export class ErroPagina extends Component<{ children: ReactNode; toda?: boolean }, { erro: Error | null }> {
  state = { erro: null as Error | null }
  static getDerivedStateFromError(erro: Error) { return { erro } }
  componentDidCatch(erro: Error, info: ErrorInfo) {
    console.error(erro, info.componentStack)
    try { useDb.getState().log('Erro numa página', `${location.pathname} · ${erro.message}`.slice(0, 300)) } catch { /* o registo não pode partir o aviso */ }
  }
  render() {
    const { erro } = this.state
    if (!erro) return this.props.children
    return (
      <div role="alert" className="max-w-[560px] mx-4 sm:mx-auto my-10 bg-papel border border-vermelho-borda rounded-cartao p-6">
        <p className="flex items-center gap-2 text-[16px] font-semibold text-vermelho"><AlertTriangle size={18} />{this.props.toda ? 'Algo correu mal na aplicação' : 'Algo correu mal nesta página'}</p>
        <p className="mt-2 text-[14px] text-tinta-2">{this.props.toda ? 'Os dados guardados não se perderam. Recarregue; se voltar a acontecer, o erro ficou no registo de atividade.' : 'O resto da aplicação continua a funcionar e os dados guardados não se perderam. O erro ficou no registo de atividade.'}</p>
        <p className="mt-3 text-[12px] text-suave font-mono break-words">{erro.message}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Botao variante="primario" icone={<RotateCcw size={15} />} onClick={() => location.reload()}>Recarregar</Botao>
          <Botao onClick={() => location.assign('/')}>Voltar ao Painel</Botao>
        </div>
      </div>
    )
  }
}
