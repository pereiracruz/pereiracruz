import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarX, RefreshCw } from 'lucide-react'
import { Botao, Cabecalho, Cartao, Vazio } from '../components/ui'
import { abrirProducao, diasEmFalta, folhaProducao, hojeLocal } from '../lib/producao'
import { AMBITO_FOLHAS, sheetsDisponivel, temToken } from '../lib/sheets'
import { modoServidor } from '../lib/supabase'
import { soProducao } from '../lib/perfis'
import { useDb } from '../store/db'

const AMBITO = `https://www.googleapis.com/auth/drive.file ${AMBITO_FOLHAS}`
const dataLonga = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-PT', { weekday: 'long', day: 'numeric', month: 'long' })
const nomeMes = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-PT', { month: 'long' })

/** Dias úteis sem peças na folha Google da produção (sem fins de semana, feriados nem o dia de hoje). */
export default function ProducaoEmFalta() {
  const nav = useNavigate()
  const viaServidor = useDb((s) => soProducao(s.papel)) // perfil sem conta Google: lê pelo servidor
  const [idFolha, setIdFolha] = useState<string | null>(null)
  const [estado, setEstado] = useState<'inicio' | 'a-ver' | 'feito'>('inicio')
  const [erro, setErro] = useState('')
  const [dias, setDias] = useState<string[]>([])
  const [semFolha, setSemFolha] = useState<string[]>([])
  const [escolhidos, setEscolhidos] = useState<Set<string>>(new Set())

  // tem de começar no clique (a primeira vez abre a janela do Google); se já houver autorização, vê logo ao abrir
  const ver = async (id = idFolha) => {
    if (!id) return
    setEstado('a-ver'); setErro('')
    try {
      const l = await abrirProducao(id, viaServidor)
      const r = await diasEmFalta(l, hojeLocal())
      setDias(r.dias); setSemFolha(r.semFolha); setEscolhidos(new Set()); setEstado('feito')
    } catch (e) { setErro(e instanceof Error ? e.message : String(e)); setEstado('inicio') }
  }
  useEffect(() => { void folhaProducao().then((id) => { setIdFolha(id); if (viaServidor || temToken(AMBITO)) void ver(id) }) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const introduzir = (lista: string[]) => nav(`/producao-diaria?${lista.map((d) => `dia=${d}`).join('&')}`)
  const alternar = (d: string) => setEscolhidos((s) => { const n = new Set(s); if (n.has(d)) n.delete(d); else n.add(d); return n })
  const porMes = dias.reduce<Record<string, string[]>>((acc, d) => { (acc[d.slice(0, 7)] ??= []).push(d); return acc }, {})

  const migalhas = [{ rotulo: 'Produção diária', para: '/producao-diaria' }, { rotulo: 'Dias não criados' }]
  if (!modoServidor || !(sheetsDisponivel || viaServidor)) return <><Cabecalho migalhas={migalhas} titulo="Dias não criados" /><Vazio>Disponível no site publicado (com servidor e Google).</Vazio></>

  return (
    <>
      <Cabecalho migalhas={migalhas} titulo="Dias não criados"
        sub="Dias úteis deste ano que ainda não têm peças na folha Google da produção. Não conta fins de semana, feriados nem o dia de hoje."
        acoes={<>
          {escolhidos.size > 0 && <Botao variante="primario" onClick={() => introduzir([...escolhidos].sort())}>Introduzir {escolhidos.size} dia(s)</Botao>}
          <Botao icone={<RefreshCw size={15} className={estado === 'a-ver' ? 'animate-spin' : ''} />} disabled={!idFolha || estado === 'a-ver'} onClick={() => void ver()}>
            {estado === 'inicio' ? 'Ver na folha Google' : 'Atualizar'}
          </Botao>
        </>} />

      {erro && <p className="mb-4 text-[13px] text-vermelho bg-vermelho-fraco border border-vermelho-borda rounded-controlo px-3 py-2">{erro}</p>}
      {semFolha.length > 0 && <p className="mb-4 text-[13px] text-ambar">Sem folha na folha Google para: {semFolha.join(', ')}.</p>}

      {estado === 'inicio' && <Cartao><Vazio>Carregue em «Ver na folha Google» para procurar os dias sem produção.</Vazio></Cartao>}
      {estado === 'a-ver' && <p className="text-[13px] text-tinta-2 flex items-center gap-2"><RefreshCw size={13} className="animate-spin" />A ler a folha Google…</p>}
      {estado === 'feito' && (dias.length === 0
        ? <Cartao><Vazio>Não falta nenhum dia: todos os dias úteis até ontem têm produção.</Vazio></Cartao>
        : <div className="space-y-4">
            <p className="text-[13px] text-tinta-2">{dias.length} dia(s) por introduzir. Escolha os dias e carregue em «Introduzir», ou introduza um de cada vez.</p>
            {Object.entries(porMes).map(([mes, lista]) => (
              <Cartao key={mes}>
                <div className="px-4 py-2.5 border-b border-linha text-[12px] uppercase tracking-wider text-suave flex items-center gap-2">
                  <CalendarX size={14} /><span className="flex-1">{nomeMes(`${mes}-01`)}</span><span>{lista.length}</span>
                </div>
                <ul>
                  {lista.map((d) => (
                    <li key={d} className="flex items-center gap-3 px-4 py-2 border-b border-linha last:border-0 text-[13px]">
                      <input type="checkbox" checked={escolhidos.has(d)} onChange={() => alternar(d)} aria-label={`Escolher ${dataLonga(d)}`} />
                      <span className="flex-1 first-letter:uppercase">{dataLonga(d)}</span>
                      <Botao pequeno onClick={() => introduzir([d])}>Introduzir</Botao>
                    </li>
                  ))}
                </ul>
              </Cartao>
            ))}
          </div>)}
    </>
  )
}
