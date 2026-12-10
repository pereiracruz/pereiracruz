import { useNavigate } from 'react-router-dom'
import { useDb } from '../../store/db'
import { ChevronRight } from 'lucide-react'
import { Cabecalho, Cartao, Etiqueta, Kpi, Tabela, Vazio, type Tom } from '../../components/ui'
import { ETAPAS, prazoDe, situacaoPrazos, type NivelPrazo } from '../../lib/prazos'
import { dataCurta, int } from '../../lib/format'
import { pecasEncomenda, idInternoEncomenda } from '../../lib/calc'
import type { Encomenda } from '../../types'
import { textoDias } from './PrazosEncomenda'

export const NIVEL: Record<NivelPrazo, { rotulo: string; tom: Tom }> = {
  atrasada: { rotulo: 'Atrasada', tom: 'vermelho' }, urgente: { rotulo: 'Atenção', tom: 'ambar' }, ok: { rotulo: 'Dentro do prazo', tom: 'verde' },
  'sem-data': { rotulo: 'Sem data', tom: 'neutro' }, concluida: { rotulo: 'Concluída', tom: 'azul' },
}

export default function Prazos() {
  const nav = useNavigate()
  const encomendas = useDb((s) => s.encomendas).filter((e) => e.estado !== 'Concluída')
    .sort((a, b) => (a.entrega || '9999').localeCompare(b.entrega || '9999'))
  const sit = new Map(encomendas.map((e) => [e.id, situacaoPrazos(e)]))
  const n = (k: NivelPrazo) => encomendas.filter((e) => sit.get(e.id)!.nivel === k).length
  return (
    <>
      <Cabecalho sobre="Fichas de produção" titulo="Prazos" sub="Encomendas em curso por data de entrega, com a próxima etapa e os atrasos. Clique numa encomenda para planear as datas." />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4 mb-5">
        <Kpi rotulo="Atrasadas" valor={n('atrasada')} tom={n('atrasada') ? 'vermelho' : undefined} />
        <Kpi rotulo="Precisam de atenção" valor={n('urgente')} sub="entrega em 7 dias ou materiais por receber" tom={n('urgente') ? 'ambar' : undefined} />
        <Kpi rotulo="Dentro do prazo" valor={n('ok')} tom="verde" />
        <Kpi rotulo="Sem data de entrega" valor={n('sem-data')} />
      </div>
      {/* telemóvel: uma encomenda por cartão */}
      <div className="lg:hidden">
        {encomendas.length === 0 ? <Cartao><Vazio>Não há encomendas em curso.</Vazio></Cartao> : (
          <Cartao><ul aria-label="Encomendas">
            {encomendas.map((e) => { const st = sit.get(e.id)!
              return (
                <li key={e.id} className="border-b border-linha last:border-0">
                  <button onClick={() => nav(`/fichas/${e.id}?aba=prazos`)} className="w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-fundo-2/60">
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[14px] truncate">{e.cliente} · {e.colecao}</span>
                        <Etiqueta tom={NIVEL[st.nivel].tom}>{NIVEL[st.nivel].rotulo}</Etiqueta>
                      </span>
                      <span className="block text-[12px] text-tenue">{idInternoEncomenda(e)} · {int(pecasEncomenda(e))} peças · {e.entrega ? `entrega ${dataCurta(e.entrega)} (${textoDias(st.diasEntrega!)})` : 'entrega a confirmar'}</span>
                      <span className="mt-1.5 flex gap-1" aria-hidden>{ETAPAS.map(({ etapa }) => { const p = prazoDe(e, etapa); const atras = !p.feito && p.data && p.data < new Date().toISOString().slice(0, 10)
                        return <span key={etapa} className={`h-1.5 flex-1 rounded-full ${p.feito ? 'bg-verde' : atras ? 'bg-vermelho' : p.data ? 'bg-linha' : 'bg-fundo border border-linha'}`} /> })}</span>
                      {st.proxima && <span className="block mt-1 text-[12.5px] text-tinta-2">Próxima: {st.proxima.etapa}{st.proxima.data ? ` · ${dataCurta(st.proxima.data)} (${textoDias(st.proxima.dias!)})` : ' · sem data'}</span>}
                      {st.alertas.length > 0 && <span className="block text-[12.5px] text-ambar">{st.alertas.join(' · ')}</span>}
                    </span>
                    <ChevronRight size={16} className="text-tenue mt-1 shrink-0" />
                  </button>
                </li>
              ) })}
          </ul></Cartao>)}
      </div>
      <div className="hidden lg:block">
      <Tabela<Encomenda> linhas={encomendas} chave={(e) => e.id} onLinha={(e) => nav(`/fichas/${e.id}?aba=prazos`)} vazio="Não há encomendas em curso."
        colunas={[
          { id: 'enc', rotulo: 'Encomenda', filtro: 'texto', valor: (e) => `${e.cliente} ${e.colecao}`, render: (e) => <div><p className="font-medium">{e.cliente} · {e.colecao}</p><p className="text-[12px] text-tenue">{idInternoEncomenda(e)} · {int(pecasEncomenda(e))} peças</p></div> },
          { id: 'entrega', rotulo: 'Entrega', filtro: 'data', valor: (e) => e.entrega, render: (e) => e.entrega
            ? <div><p>{dataCurta(e.entrega)}</p><p className="text-[12px] text-tenue">{textoDias(sit.get(e.id)!.diasEntrega!)}</p></div> : <Etiqueta tom="ambar">a confirmar</Etiqueta> },
          { id: 'etapas', rotulo: 'Etapas', valor: (e) => ETAPAS.filter(({ etapa }) => prazoDe(e, etapa).feito).length, render: (e) => (
            <div className="flex gap-1" title={ETAPAS.map(({ etapa }) => `${etapa}: ${prazoDe(e, etapa).feito ? 'feita' : prazoDe(e, etapa).data ? dataCurta(prazoDe(e, etapa).data) : 'sem data'}`).join('\n')}>
              {ETAPAS.map(({ etapa }) => { const p = prazoDe(e, etapa); const atras = !p.feito && p.data && p.data < new Date().toISOString().slice(0, 10)
                return <span key={etapa} className={`h-2 w-6 rounded-full ${p.feito ? 'bg-verde' : atras ? 'bg-vermelho' : p.data ? 'bg-linha' : 'bg-fundo border border-linha'}`} /> })}
            </div>) },
          { id: 'prox', rotulo: 'Próxima etapa', valor: (e) => sit.get(e.id)!.proxima?.etapa ?? '', render: (e) => { const p = sit.get(e.id)!.proxima
            return p ? <div><p>{p.etapa}</p><p className="text-[12px] text-tenue">{p.data ? `${dataCurta(p.data)} · ${textoDias(p.dias!)}` : 'sem data'}</p></div> : <span className="text-tenue">—</span> } },
          { id: 'alertas', rotulo: 'Alertas', valor: (e) => sit.get(e.id)!.alertas.join(' '), render: (e) => <span className="text-[12.5px] text-tinta-2">{sit.get(e.id)!.alertas.join(' · ') || <span className="text-tenue">—</span>}</span> },
          { id: 'nivel', rotulo: 'Situação', filtro: 'lista', alinhar: 'centro', valor: (e) => NIVEL[sit.get(e.id)!.nivel].rotulo, render: (e) => <Etiqueta tom={NIVEL[sit.get(e.id)!.nivel].tom}>{NIVEL[sit.get(e.id)!.nivel].rotulo}</Etiqueta> },
        ]} />
      </div>
    </>
  )
}
