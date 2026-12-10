import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCheck, FileStack, Plus, ScanSearch, Trash2, X } from 'lucide-react'
import { useDb } from '../../store/db'
import { Botao, Cabecalho, ConfirmarApagar, Etiqueta, Kpi, Tabela, aviso, type Tom } from '../../components/ui'
import { encomendaComTrabalho, pedePalavra } from '../../lib/apagar'
import { fichasGeradas, fichasPorAprovar, pecasEncomenda, referenciasEncomenda } from '../../lib/calc'
import { dataCurta, int } from '../../lib/format'
import { situacaoPrazos } from '../../lib/prazos'
import type { Encomenda, EstadoEncomenda } from '../../types'

export const tomEstado = (e: EstadoEncomenda): Tom => (e === 'Concluída' ? 'neutro' : e === 'Fichas geradas' ? 'verde' : 'ambar')

export default function Encomendas() {
  const encomendas = useDb((s) => s.encomendas)
  const apagarEncomenda = useDb((s) => s.apagarEncomenda)
  const log = useDb((s) => s.log)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [aApagar, setAApagar] = useState(false)
  const escolhidas = encomendas.filter((e) => sel.has(e.id))
  const nav = useNavigate()
  const [kpi, setKpi] = useState<'' | EstadoEncomenda>('')

  return (
    <>
      <Cabecalho sobre="Fichas de produção" titulo="Encomendas" sub={`${encomendas.length} ${encomendas.length === 1 ? 'encomenda' : 'encomendas'}`}
        acoes={<Botao variante="primario" icone={<Plus size={16} />} onClick={() => nav('/fichas/nova')}>Nova encomenda</Botao>} />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-6">
        <Kpi rotulo="Em revisão" valor={encomendas.filter((e) => e.estado === 'Em revisão').length} sub={`${encomendas.reduce((n, e) => n + fichasPorAprovar(e), 0)} fichas por aprovar`}
          icone={<ScanSearch size={14} />} tom="ambar" ativo={kpi === 'Em revisão'} onClick={() => setKpi(kpi === 'Em revisão' ? '' : 'Em revisão')} />
        <Kpi rotulo="Fichas geradas" valor={encomendas.filter((e) => e.estado === 'Fichas geradas').length} sub={`encomendas neste estado · ${encomendas.reduce((n, e) => n + fichasGeradas(e), 0)} fichas no total`} icone={<FileStack size={14} />}
          ativo={kpi === 'Fichas geradas'} onClick={() => setKpi(kpi === 'Fichas geradas' ? '' : 'Fichas geradas')} />
        <Kpi rotulo="Concluídas" valor={encomendas.filter((e) => e.estado === 'Concluída').length} icone={<CheckCheck size={14} />} tom="verde"
          ativo={kpi === 'Concluída'} onClick={() => setKpi(kpi === 'Concluída' ? '' : 'Concluída')} />
      </div>
      {escolhidas.length > 0 && (
        <div className="mb-3 flex items-center gap-3 flex-wrap rounded-controlo border border-linha bg-papel px-4 py-2.5 text-[14px]">
          <span className="font-medium">{escolhidas.length} {escolhidas.length === 1 ? 'encomenda escolhida' : 'encomendas escolhidas'}</span>
          <Botao pequeno variante="perigo" icone={<Trash2 size={14} />} onClick={() => setAApagar(true)}>Apagar {escolhidas.length === 1 ? 'a escolhida' : `as ${escolhidas.length}`}</Botao>
          <Botao pequeno variante="fantasma" icone={<X size={14} />} onClick={() => setSel(new Set())}>Limpar seleção</Botao>
        </div>
      )}
      <ConfirmarApagar aberto={aApagar} onFechar={() => setAApagar(false)} titulo={escolhidas.length === 1 ? 'Apagar esta encomenda?' : `Apagar ${escolhidas.length} encomendas?`}
        palavra={pedePalavra(escolhidas, encomendaComTrabalho) ? 'APAGAR' : undefined}
        onApagar={() => {
          for (const e of escolhidas) apagarEncomenda(e.id)
          log(escolhidas.length === 1 ? 'Encomenda apagada' : 'Encomendas apagadas', escolhidas.map((e) => `${e.cliente} · ${e.colecao}${e.numeroDocumento ? ` · ${e.numeroDocumento}` : ''} · ${e.modelos.length} modelo(s)`).join('; '))
          aviso(escolhidas.length === 1 ? 'Encomenda apagada.' : `${escolhidas.length} encomendas apagadas.`)
          setSel(new Set()); setAApagar(false)
        }}>
        <p>As fichas, compras e prazos destas encomendas deixam de existir.</p>
        <ul className="max-h-60 overflow-auto space-y-1">
          {escolhidas.map((e) => {
            const guias = (e.guias ?? []).filter((g) => g.estado === 'finalizada').length
            return <li key={e.id}><b>{e.cliente}</b> · {e.colecao} · {e.modelos.length} modelo(s) <span className={encomendaComTrabalho(e) ? 'text-vermelho' : 'text-suave'}>({e.estado.toLowerCase()}{guias ? ` · ${guias} guia(s) finalizada(s), que continuam no TOConline` : ''})</span></li>
          })}
        </ul>
      </ConfirmarApagar>
      <Tabela<Encomenda>
        linhas={encomendas} chave={(e) => e.id} onLinha={(e) => nav(`/fichas/${e.id}`)}
        selecao={sel} onSelecao={setSel}
        filtroExterno={kpi ? (e) => e.estado === kpi : undefined}
        vazio="Ainda não há encomendas. Carregue a primeira em «Nova encomenda»."
        colunas={[
          { id: 'cliente', rotulo: 'Cliente', valor: (e) => e.cliente, filtro: 'texto', render: (e) => <span className="font-medium">{e.cliente}</span> },
          { id: 'colecao', rotulo: 'Coleção', valor: (e) => e.colecao, filtro: 'texto', alinhar: 'centro' },
          { id: 'modo', rotulo: 'Serviço', valor: (e) => e.modoServico, filtro: 'lista', alinhar: 'centro' },
          { id: 'modelos', rotulo: 'Modelos', valor: (e) => e.modelos.length, alinhar: 'centro' },
          { id: 'refs', rotulo: 'Referências', valor: (e) => referenciasEncomenda(e), alinhar: 'centro' },
          { id: 'pecas', rotulo: 'Peças', valor: (e) => pecasEncomenda(e), render: (e) => int(pecasEncomenda(e)), alinhar: 'centro' },
          { id: 'fichas', rotulo: 'Fichas', valor: (e) => fichasGeradas(e), render: (e) => `${fichasGeradas(e)} / ${referenciasEncomenda(e)}`, alinhar: 'centro' },
          { id: 'entrega', rotulo: 'Data de entrega', valor: (e) => e.entrega, render: (e) => (!e.entrega ? <span className="text-ambar">A confirmar</span> : e.estado !== 'Concluída' && situacaoPrazos(e).nivel === 'atrasada' ? <span className="text-vermelho font-medium" title="Encomenda atrasada">{dataCurta(e.entrega)}</span> : dataCurta(e.entrega)), filtro: 'data', alinhar: 'centro' },
          { id: 'estado', rotulo: 'Estado', valor: (e) => e.estado, filtro: 'lista', render: (e) => <Etiqueta tom={tomEstado(e.estado)}>{e.estado}</Etiqueta>, alinhar: 'centro' },
        ]}
      />
    </>
  )
}
