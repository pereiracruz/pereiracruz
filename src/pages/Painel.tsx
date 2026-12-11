import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import { ArrowUpRight, CheckCircle2, ChevronRight, ClipboardList, ListTodo, Receipt, RotateCcw } from 'lucide-react'
import { useDb } from '../store/db'
import { Botao, Cartao, Pilulas, aviso } from '../components/ui'
import { pedirConfirmacao } from '../components/Dialogos'
import { calcularCusto, fichasGeradas, fichasPorAprovar, pecasModelo, soma } from '../lib/calc'
import { dataLonga, eur, int } from '../lib/format'
import { modoServidor } from '../lib/supabase'
import { emailDisponivel, emailsNovos, pedidosNovos, useEmails } from '../lib/email'
import { useFaturasPorLancar } from '../components/useFaturasPorLancar'
import { tarefasDoDia, type NivelTarefa } from '../lib/tarefas'
import { useCopiaEmFalta } from '../components/useCopiaEmFalta'
import { useDiasProducaoEmFalta } from '../components/useDiasProducaoEmFalta'

export default function Painel() {
  const [sep, setSep] = useState<'fichas' | 'orc'>('fichas')
  const { encomendas, pedidos, clientes, repor } = useDb()
  const nav = useNavigate()
  const nEmails = useEmails(emailsNovos), nPedidos = useEmails(pedidosNovos), nFaturas = useFaturasPorLancar(true)
  const copiaEmFalta = useCopiaEmFalta()
  const diasProducaoEmFalta = useDiasProducaoEmFalta()
  const tarefas = tarefasDoDia({ encomendas, pedidos, copiaEmFalta, diasProducaoEmFalta, emails: emailDisponivel ? { encomendas: nEmails, pedidos: nPedidos, faturas: nFaturas } : undefined })

  const ultima = encomendas[0]
  const modelos = ultima ? [...ultima.modelos].sort((a, b) => pecasModelo(b) - pecasModelo(a)) : []
  const maxPecas = modelos.length ? pecasModelo(modelos[0]) : 1
  const totalPecas = soma(modelos.map(pecasModelo))

  const precos = pedidos.map((p) => p.precoMin ?? calcularCusto(p.linhas, clientes.find((c) => c.nome === p.cliente), p.precoFinal, p).final)

  return (
    <>
      <div className="flex items-start justify-between mb-6 gap-4 flex-wrap">
        <h1 className="text-[24px] sm:text-[28px] lg:text-[32px] font-semibold tracking-[-0.02em]">Painel</h1>
        <div className="flex items-center gap-2 sm:gap-4 flex-wrap">
          <span className="text-[14px] text-tenue w-full sm:w-auto">{dataLonga()}</span>
          {!modoServidor && <Botao variante="fantasma" icone={<RotateCcw size={15} />} onClick={async () => {
            if (await pedirConfirmacao({ titulo: 'Repor os dados de exemplo', texto: 'As alterações feitas neste browser perdem-se.', botao: 'Repor', perigo: true, palavra: 'REPOR' })) { repor(); aviso('Dados de exemplo repostos.') }
          }}>Repor exemplo</Botao>}
          <Botao variante="primario" onClick={() => nav('/fichas/nova')}>Nova encomenda</Botao>
        </div>
      </div>

      <ParaFazer tarefas={tarefas} />

      <Pilulas className="mb-5" valor={sep} onChange={setSep} opcoes={[{ id: 'fichas', rotulo: 'Fichas de produção' }, { id: 'orc', rotulo: 'Pré-orçamentação' }]} />

      {sep === 'fichas' ? (
        <Cartao>
          <Cab icone={<ClipboardList size={17} />} titulo="Encomendas" sub="Fichas geradas a partir da encomenda e do tech pack" link="/fichas" linkTxt="Abrir encomendas" />
          <div className="grid grid-cols-3 border-y border-linha">
            <Num v={encomendas.length} r="encomendas" />
            <Num v={soma(encomendas.map(fichasGeradas))} r="fichas geradas" />
            <Num v={soma(encomendas.map(fichasPorAprovar))} r="por aprovar" />
          </div>
          {ultima && (
            <div className="p-4 sm:p-6">
              <div className="flex items-center justify-between gap-3 max-w-[540px] mb-4">
                <p className="text-[11px] font-semibold tracking-[0.12em] uppercase text-suave">Peças por modelo · {ultima.cliente} {ultima.colecao}</p>
                <p className="text-[12px] text-tenue">{int(totalPecas)} peças</p>
              </div>
              <div className="space-y-2.5 max-w-[540px]">
                {modelos.map((m) => (
                  <Link key={m.id} to={`/fichas/${ultima.id}`} className="grid grid-cols-[110px_1fr_44px] sm:grid-cols-[140px_1fr_50px] items-center gap-3 sm:gap-4 group">
                    <span className="text-[14px] truncate group-hover:underline">{m.nome}</span>
                    <span className="h-1.5 rounded-full bg-fundo-2 overflow-hidden"><span className="block h-full bg-tinta rounded-full" style={{ width: `${(pecasModelo(m) / maxPecas) * 100}%` }} /></span>
                    <span className="text-[13px] text-suave text-right num">{int(pecasModelo(m))}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </Cartao>
      ) : (
        <Cartao>
          <Cab icone={<Receipt size={17} />} titulo="Pré-orçamentação" sub="Ficha de custo, peças parecidas e intervalo de preço" link="/orcamentos" linkTxt="Abrir pedidos" />
          <div className="grid grid-cols-3 border-y border-linha">
            <Num v={pedidos.length} r="pedidos" />
            <Num v={pedidos.filter((p) => p.estado === 'Por validar').length} r="por validar" />
            <Num v={precos.length ? eur(soma(precos) / precos.length) : '—'} r="preço médio por peça" />
          </div>
          <div className="p-4 sm:p-6 max-w-[540px]">
            <p className="text-[11px] font-semibold tracking-[0.12em] uppercase text-suave mb-4">Preço por peça · mais recente primeiro</p>
            {pedidos.map((p, i) => (
              <Link key={p.id} to={`/orcamentos/${p.id}`} className="flex justify-between py-2 border-b border-linha last:border-0 hover:underline">
                <span className="text-[14px]">{p.peca} · {p.variante}</span><span className="text-[14px] num">{eur(precos[i])}</span>
              </Link>
            ))}
          </div>
        </Cartao>
      )}
    </>
  )
}

const Cab = ({ icone, titulo, sub, link, linkTxt }: { icone: React.ReactNode; titulo: string; sub: string; link: string; linkTxt: string }) => (
  <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-5 flex-wrap">
    <div className="flex gap-3"><span className="text-suave mt-1">{icone}</span><div><h2 className="text-[18px] font-semibold">{titulo}</h2><p className="text-[13px] text-suave">{sub}</p></div></div>
    <Link to={link} className="text-[14px] text-tinta-2 hover:text-tinta flex items-center gap-1">{linkTxt} <ArrowUpRight size={14} /></Link>
  </div>
)
const Num = ({ v, r }: { v: React.ReactNode; r: string }) => (
  <div className="px-3 sm:px-6 py-4 sm:py-5 border-r border-linha last:border-0 min-w-0"><p className="text-[22px] sm:text-[30px] font-semibold tracking-tight num truncate">{v}</p><p className="text-[12px] text-suave">{r}</p></div>
)


const COR: Record<NivelTarefa, string> = { urgente: 'bg-vermelho', atencao: 'bg-ambar', normal: 'bg-azul' }
const NUM: Record<NivelTarefa, string> = { urgente: 'text-vermelho bg-vermelho-fraco', atencao: 'text-ambar bg-ambar-fraco', normal: 'text-tinta-2 bg-fundo-2' }
function ParaFazer({ tarefas }: { tarefas: ReturnType<typeof tarefasDoDia> }) {
  return (
    <Cartao className="mb-5">
      <div className="flex items-center gap-3 px-4 sm:px-6 py-4 border-b border-linha">
        <ListTodo size={17} className="text-suave" />
        <h2 className="text-[18px] font-semibold flex-1">Para fazer</h2>
        {tarefas.length > 0 && <span className="text-[13px] text-suave">{tarefas.length} {tarefas.length === 1 ? 'assunto' : 'assuntos'}</span>}
      </div>
      {tarefas.length === 0 ? (
        <p className="px-4 sm:px-6 py-5 text-[14px] text-verde flex items-center gap-2"><CheckCircle2 size={16} />Está tudo em dia.</p>
      ) : (
        <ul aria-label="Para fazer">
          {tarefas.map((t) => (
            <li key={t.id} className="border-b border-linha last:border-0">
              <Link to={t.para} className="flex items-center gap-3 px-4 sm:px-6 py-3 hover:bg-fundo-2/60 group">
                <span className={clsx('w-1.5 self-stretch rounded-full shrink-0', COR[t.nivel])} aria-hidden />
                <span className={clsx('min-w-8 text-center text-[13px] font-semibold rounded-full px-2 py-0.5 num', NUM[t.nivel])}>{t.n > 0 ? t.n : '!'}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] group-hover:underline first-letter:uppercase">{t.texto.replace(/^\d+ /, '')}</span>
                  {t.detalhe && <span className="block text-[12px] text-suave truncate">{t.detalhe}</span>}
                </span>
                <ChevronRight size={16} className="text-tenue shrink-0" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Cartao>
  )
}
