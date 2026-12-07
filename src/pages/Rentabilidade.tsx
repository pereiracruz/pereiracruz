import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { AlertTriangle, CheckCircle2, Coins, Factory, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react'
import { Aviso, Botao, Cabecalho, Campo, Cartao, CartaoTitulo, Entrada, Etiqueta, Kpi, Pilulas, Vazio, aviso } from '../components/ui'
import { abrirProducao, folhaProducao, hojeLocal, lerAnoComCores } from '../lib/producao'
import {
  CONFIG_INICIAL, custoDia, custoMinuto, diasDaGrelha, lerConfig, progressoEncomendas, resumirDias, resumirModelos, rotuloModelo,
  sugerirModelos, sugerirPedidos, valorCorteConfecao, type Associacao, type ConfigRentabilidade, type DiaFolha, type LinhaModelo,
} from '../lib/rentabilidade'
import { sheetsDisponivel } from '../lib/sheets'
import { modoServidor, supabase } from '../lib/supabase'
import { dataCurta, eur, int, num, parseNum } from '../lib/format'
import { useDb } from '../store/db'
import type { Encomenda, Pedido } from '../types'

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const diaSemana = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-PT', { weekday: 'short' })
const sinal = (v: number) => (v >= 0 ? `+${eur(v)}` : `−${eur(-v)}`)

// Configuração guardada no servidor (documentos/configuracao/rentabilidade): só o acesso total a lê (o perfil «producao» não)
async function lerConfiguracao(): Promise<ConfigRentabilidade> {
  if (!supabase) return CONFIG_INICIAL
  const { data } = await supabase.from('documentos').select('dados').eq('colecao', 'configuracao').eq('id', 'rentabilidade').maybeSingle()
  return lerConfig(data?.dados)
}
async function gravarConfiguracao(c: ConfigRentabilidade) {
  if (!supabase) return
  const { error } = await supabase.from('documentos').upsert({ colecao: 'configuracao', id: 'rentabilidade', dados: c })
  if (error) throw error
}

export default function Rentabilidade() {
  const encomendas = useDb((s) => s.encomendas)
  const pedidos = useDb((s) => s.pedidos)
  const log = useDb((s) => s.log)
  const [cfg, setCfg] = useState<ConfigRentabilidade>(CONFIG_INICIAL)
  const [rascunho, setRascunho] = useState({ custo: '', pessoas: '', minutos: '' })
  const [idFolha, setIdFolha] = useState<string | null>(null)
  const [dias, setDias] = useState<DiaFolha[] | null>(null)
  const [semFolha, setSemFolha] = useState<string[]>([])
  const [aLer, setALer] = useState(false)
  const [erro, setErro] = useState('')
  const hoje = hojeLocal()
  const [mes, setMes] = useState(+hoje.slice(5, 7))

  useEffect(() => {
    void folhaProducao().then(setIdFolha)
    void lerConfiguracao().then((c) => { setCfg(c); setRascunho({ custo: c.custoMensal ? String(c.custoMensal).replace('.', ',') : '', pessoas: String(c.pessoas), minutos: String(c.minutosDia) }) })
  }, [])

  const guardar = async (novo: ConfigRentabilidade, registo: string) => {
    const antes = cfg
    setCfg(novo)
    try { await gravarConfiguracao(novo); log('Rentabilidade: configuração', registo) } catch (e) {
      setCfg(antes); aviso(`Não foi possível guardar: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const guardarCustos = () => {
    const custo = parseNum(rascunho.custo), pessoas = parseNum(rascunho.pessoas), minutos = parseNum(rascunho.minutos)
    if (!pessoas || pessoas <= 0 || !minutos || minutos <= 0) { aviso('Indique as pessoas na linha e os minutos por dia.'); return }
    void guardar({ ...cfg, custoMensal: custo && custo > 0 ? custo : null, pessoas, minutosDia: minutos }, `custo mensal ${custo ? eur(custo) : '—'} · ${pessoas} pessoas · ${minutos} min/dia`)
    aviso('Custos guardados.')
  }
  const associar = (chave: string, nomeFolha: string, mudar: Partial<Associacao>) => {
    const atual = cfg.modelos[chave] ?? { nomeFolha }
    const nova: Associacao = { ...atual, ...mudar, nomeFolha }
    void guardar({ ...cfg, modelos: { ...cfg.modelos, [chave]: nova } }, `${nomeFolha}: ${JSON.stringify(mudar)}`)
  }

  // tem de começar no clique (a primeira vez abre a janela do Google)
  const ler = async () => {
    if (!idFolha) return
    setALer(true); setErro('')
    try {
      const l = await abrirProducao(idFolha)
      const r = await lerAnoComCores(l, hoje)
      setDias(r.meses.flatMap((m) => diasDaGrelha(m.grelha)))
      setSemFolha(r.semFolha)
    } catch (e) { setErro(e instanceof Error ? e.message : String(e)) } finally { setALer(false) }
  }

  const linhasAno = useMemo(() => (dias ? resumirDias(dias, cfg, pedidos) : []), [dias, cfg, pedidos])
  const linhasMes = useMemo(() => linhasAno.filter((l) => +l.data.slice(5, 7) === mes), [linhasAno, mes])
  const modelosMes = useMemo(() => resumirModelos(linhasMes, cfg), [linhasMes, cfg])
  const progresso = useMemo(() => progressoEncomendas(linhasAno, cfg, encomendas, hoje), [linhasAno, cfg, encomendas, hoje])
  const mesesComDados = [...new Set(linhasAno.map((l) => +l.data.slice(5, 7)))].sort((a, b) => a - b)

  const tot = linhasMes.reduce((s, l) => ({ pecas: s.pecas + l.pecas, valor: s.valor + l.valor, custo: s.custo + (l.custo ?? 0), semValor: s.semValor + l.pecasSemValor }), { pecas: 0, valor: 0, custo: 0, semValor: 0 })
  const resultado = cfg.custoMensal ? tot.valor - tot.custo : null
  const porAssociar = modelosMes.filter((m) => m.chave && !m.associacao?.modId).length
  const refMes = `${hoje.slice(0, 4)}-${String(mes).padStart(2, '0')}-01`
  const cMin = custoMinuto(cfg, refMes)

  if (!modoServidor || !sheetsDisponivel) return <><Cabecalho sobre="Produção" titulo="Rentabilidade da produção" /><Vazio>Disponível no site publicado (com servidor e Google).</Vazio></>

  return (
    <>
      <Cabecalho sobre="Produção" titulo="Rentabilidade da produção"
        sub="A partir da folha Google da produção: quanto a linha faturou em corte e confeção, contra o custo da fábrica, por dia e por modelo; e quanto falta de cada encomenda."
        acoes={<Botao variante="primario" icone={<RefreshCw size={15} className={aLer ? 'animate-spin' : ''} />} disabled={!idFolha || aLer} onClick={() => void ler()}>
          {dias ? 'Atualizar' : 'Ler a folha Google'}
        </Botao>} />

      {erro && <p className="mb-4 text-[13px] text-vermelho bg-vermelho-fraco border border-vermelho-borda rounded-controlo px-3 py-2">{erro}</p>}

      <Cartao className="mb-5">
        <CartaoTitulo titulo="Custos da fábrica" icone={<Coins size={17} />} sub="Só o administrador vê estes valores. O custo do dia é o custo mensal a dividir pelos dias úteis do mês (sem fins de semana nem feriados)." />
        <div className="px-5 pb-5 grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-3 items-end">
          <Campo rotulo="Custo mensal (€)" ajuda="Salários, energia, renda, manutenção…"><Entrada inputMode="decimal" value={rascunho.custo} placeholder="ex.: 28 000" onChange={(e) => setRascunho({ ...rascunho, custo: e.target.value })} /></Campo>
          <Campo rotulo="Pessoas na linha"><Entrada inputMode="numeric" value={rascunho.pessoas} onChange={(e) => setRascunho({ ...rascunho, pessoas: e.target.value })} /></Campo>
          <Campo rotulo="Minutos por pessoa e dia" ajuda="8h–12h e 13h–17h10 = 490"><Entrada inputMode="numeric" value={rascunho.minutos} onChange={(e) => setRascunho({ ...rascunho, minutos: e.target.value })} /></Campo>
          <Botao onClick={guardarCustos}>Guardar</Botao>
        </div>
        {cfg.custoMensal && <p className="px-5 pb-4 -mt-2 text-[12px] text-tenue">{MESES[mes - 1]}: {eur(custoDia(cfg, refMes) ?? 0)} por dia útil{cMin ? ` · ${eur(cMin)} por minuto da linha` : ''}</p>}
      </Cartao>

      {!dias && !aLer && <Cartao><Vazio>Carregue em «Ler a folha Google» para ver a produção deste ano.</Vazio></Cartao>}
      {aLer && <p className="text-[13px] text-tinta-2 flex items-center gap-2"><RefreshCw size={13} className="animate-spin" />A ler a folha Google (com as cores do fim de modelo)…</p>}

      {dias && !aLer && (
        <>
          {semFolha.length > 0 && <p className="mb-3 text-[13px] text-ambar">Sem folha na folha Google para: {semFolha.join(', ')}.</p>}
          <Pilulas className="mb-4" valor={String(mes)} onChange={(v) => setMes(+v)}
            opcoes={(mesesComDados.length ? mesesComDados : [mes]).map((m) => ({ id: String(m), rotulo: MESES[m - 1] }))} />

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
            <Kpi rotulo="Peças confecionadas" valor={int(tot.pecas)} sub={`${linhasMes.length} dia(s) com produção`} icone={<Factory size={14} />} />
            <Kpi rotulo="Corte e confeção" valor={eur(tot.valor)} sub={tot.semValor ? `${int(tot.semValor)} peças sem valor` : 'todas as peças com valor'} tom={tot.semValor ? 'ambar' : 'verde'} icone={tot.semValor ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />} />
            <Kpi rotulo="Custo da fábrica" valor={cfg.custoMensal ? eur(tot.custo) : '—'} sub={cfg.custoMensal ? 'dias com produção' : 'indique o custo mensal'} />
            <Kpi rotulo="Resultado" valor={resultado == null ? '—' : sinal(resultado)} tom={resultado == null ? undefined : resultado >= 0 ? 'verde' : 'vermelho'}
              icone={resultado == null ? undefined : resultado >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />} sub={tot.semValor ? 'falta o valor de algumas peças' : undefined} />
          </div>

          {porAssociar > 0 && <div className="mb-4"><Aviso titulo={`${porAssociar} modelo(s) da folha por associar`}>Escolha a encomenda e a ficha de custo de cada nome escrito na folha. Fica guardado para os outros dias e meses.</Aviso></div>}

          <Cartao className="mb-5 overflow-x-auto">
            <CartaoTitulo titulo="Por modelo" sub="Minutos por peça = parte do dia do modelo × pessoas × minutos por dia ÷ peças. Compare o € por minuto com o custo de um minuto da linha." />
            <table className="w-full text-[13px] min-w-[980px]">
              <thead><tr className="text-[11px] uppercase tracking-wider text-suave border-y border-linha">
                <th className="text-left px-4 py-2.5">Na folha</th><th className="text-left px-2">Modelo da encomenda</th><th className="text-left px-2">Ficha de custo</th>
                <th className="text-right px-2">€/peça C&amp;C</th><th className="text-right px-2">Peças</th><th className="text-right px-2">Min/peça</th>
                <th className="text-right px-2">Valor</th><th className="text-right px-4">€/minuto</th>
              </tr></thead>
              <tbody>{modelosMes.map((m) => <LinhaDeModelo key={m.chave || 'sem'} m={m} cMin={cMin} encomendas={encomendas} pedidos={pedidos} associar={associar} />)}</tbody>
            </table>
          </Cartao>

          <Cartao className="mb-5 overflow-x-auto">
            <CartaoTitulo titulo="Por dia" sub="Dias com mais do que um modelo: as horas até ao laranja são do primeiro modelo, as seguintes do próximo." />
            <table className="w-full text-[13px] min-w-[720px]">
              <thead><tr className="text-[11px] uppercase tracking-wider text-suave border-y border-linha">
                <th className="text-left px-4 py-2.5">Data</th><th className="text-left px-2">Modelos (peças)</th><th className="text-right px-2">Peças</th>
                <th className="text-right px-2">Corte e confeção</th><th className="text-right px-2">Custo</th><th className="text-right px-4">Resultado</th>
              </tr></thead>
              <tbody>{linhasMes.map((l) => (
                <tr key={l.data} className="border-b border-linha last:border-0">
                  <td className="px-4 py-2 whitespace-nowrap">{dataCurta(l.data)} <span className="text-tenue text-[11px]">{diaSemana(l.data)}</span></td>
                  <td className="px-2 py-2">{l.parcelas.map((p, i) => (
                    <span key={i} className={clsx('mr-2', p.confirmar && 'text-ambar')} title={p.confirmar ? 'Sem laranja a marcar o fim do modelo: repartido por igual (a confirmar)' : undefined}>
                      {p.nome} <span className="num text-tenue">({int(p.pecas)})</span>{p.confirmar && ' ?'}
                    </span>
                  ))}</td>
                  <td className="px-2 py-2 text-right num">{int(l.pecas)}</td>
                  <td className="px-2 py-2 text-right num">{eur(l.valor)}{l.pecasSemValor > 0 && <span className="block text-[11px] text-ambar">{int(l.pecasSemValor)} sem valor</span>}</td>
                  <td className="px-2 py-2 text-right num text-suave">{l.custo == null ? '—' : eur(l.custo)}</td>
                  <td className={clsx('px-4 py-2 text-right num font-medium', l.resultado != null && (l.resultado >= 0 ? 'text-verde' : 'text-vermelho'))}>{l.resultado == null ? '—' : sinal(l.resultado)}</td>
                </tr>
              ))}</tbody>
            </table>
          </Cartao>

          <Cartao className="overflow-x-auto">
            <CartaoTitulo titulo="Avanço das encomendas" sub="Peças confecionadas segundo a folha, ritmo dos últimos 5 dias desse modelo e quando deve acabar, contra o prazo da confeção (ou a entrega)." />
            {progresso.length === 0 ? <Vazio>Associe os modelos da folha às encomendas para ver o avanço.</Vazio> : (
              <table className="w-full text-[13px] min-w-[860px]">
                <thead><tr className="text-[11px] uppercase tracking-wider text-suave border-y border-linha">
                  <th className="text-left px-4 py-2.5">Modelo</th><th className="text-right px-2">Encomendadas</th><th className="text-right px-2">Confecionadas</th>
                  <th className="text-right px-2">Faltam</th><th className="text-right px-2">Ritmo/dia</th><th className="text-right px-2">Fim previsto</th>
                  <th className="text-right px-2">Prazo</th><th className="text-left px-4">Situação</th>
                </tr></thead>
                <tbody>{progresso.map((p) => (
                  <tr key={`${p.encId}|${p.modId}`} className="border-b border-linha last:border-0">
                    <td className="px-4 py-2">{p.rotulo}</td>
                    <td className="px-2 py-2 text-right num">{int(p.encomendadas)}</td>
                    <td className="px-2 py-2 text-right num">{int(p.confecionadas)}</td>
                    <td className="px-2 py-2 text-right num font-medium">{int(p.faltam)}</td>
                    <td className="px-2 py-2 text-right num">{p.ritmo == null ? '—' : int(Math.round(p.ritmo))}</td>
                    <td className="px-2 py-2 text-right">{p.fimPrevisto ? dataCurta(p.fimPrevisto) : '—'}</td>
                    <td className="px-2 py-2 text-right">{p.limite ? dataCurta(p.limite) : '—'}</td>
                    <td className="px-4 py-2">{p.faltam === 0 ? <Etiqueta tom="verde">Concluído</Etiqueta>
                      : p.atrasoDias ? <Etiqueta tom="vermelho">Atrasa {p.atrasoDias} dia(s) úteis</Etiqueta>
                      : p.limite ? <Etiqueta tom="verde">No prazo</Etiqueta> : <Etiqueta>Sem prazo</Etiqueta>}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </Cartao>
        </>
      )}
    </>
  )
}

function LinhaDeModelo({ m, cMin, encomendas, pedidos, associar }: {
  m: LinhaModelo; cMin: number | null
  encomendas: Encomenda[]; pedidos: Pedido[]
  associar: (chave: string, nomeFolha: string, mudar: Partial<Associacao>) => void
}) {
  const a = m.associacao
  const [valor, setValor] = useState(a?.valorPeca ? String(a.valorPeca).replace('.', ',') : '')
  useEffect(() => { setValor(a?.valorPeca ? String(a.valorPeca).replace('.', ',') : '') }, [a?.valorPeca])
  if (!m.chave) return (
    <tr className="border-b border-linha"><td className="px-4 py-2 text-ambar" colSpan={4}>Dias sem modelo escrito na folha</td><td className="px-2 py-2 text-right num">{int(m.pecas)}</td><td colSpan={3} /></tr>
  )
  const sug = sugerirModelos(m.nome, encomendas)
  const modelo = a?.encId ? encomendas.find((e) => e.id === a.encId)?.modelos.find((x) => x.id === a.modId) : undefined
  const sugP = sugerirPedidos(m.nome, pedidos, modelo)
  const ordemP = [...sugP, ...pedidos.filter((p) => !sugP.includes(p))]
  const valorFicha = a?.pedidoId ? pedidos.find((p) => p.id === a.pedidoId) : undefined
  const sel = 'h-8 w-full max-w-[300px] px-2 rounded-md border border-linha bg-papel text-[12.5px] outline-none focus:border-tinta-2'
  return (
    <tr className={clsx('border-b border-linha last:border-0', !a?.modId && 'bg-ambar-fraco/30')}>
      <td className="px-4 py-2 font-medium whitespace-nowrap">{m.nome}{m.confirmar && <span className="ml-1 text-ambar" title="Há dias repartidos por igual (sem laranja): a confirmar">?</span>}<span className="block text-[11px] text-tenue font-normal">{m.dias} dia(s)</span></td>
      <td className="px-2 py-2">
        <select className={sel} value={a?.modId ? `${a.encId}|${a.modId}` : ''} aria-label={`Modelo da encomenda para ${m.nome}`}
          onChange={(e) => { const [encId, modId] = e.target.value.split('|'); associar(m.chave, m.nome, { encId: encId || undefined, modId: modId || undefined }) }}>
          <option value="">— escolher —</option>
          {sug.length > 0 && <optgroup label="Parecidos">{sug.map((s) => <option key={`s${s.encId}|${s.modId}`} value={`${s.encId}|${s.modId}`}>{s.rotulo}</option>)}</optgroup>}
          {encomendas.filter((e) => e.estado !== 'Concluída' || e.modelos.some((x) => x.id === a?.modId)).map((e) => (
            <optgroup key={e.id} label={`${e.cliente} · ${e.colecao}`}>{e.modelos.map((x) => <option key={x.id} value={`${e.id}|${x.id}`}>{rotuloModelo(e, x)}</option>)}</optgroup>
          ))}
        </select>
      </td>
      <td className="px-2 py-2">
        <select className={sel} value={a?.pedidoId ?? ''} aria-label={`Ficha de custo para ${m.nome}`} onChange={(e) => associar(m.chave, m.nome, { pedidoId: e.target.value || undefined })}>
          <option value="">— sem ficha —</option>
          {ordemP.map((p) => <option key={p.id} value={p.id}>{p.cliente} · {p.peca}{p.variante ? ` · ${p.variante}` : ''} · C&amp;C {eur(valorCorteConfecao(p))}</option>)}
        </select>
      </td>
      <td className="px-2 py-2 text-right">
        <input inputMode="decimal" value={valor} placeholder={valorFicha ? num(valorCorteConfecao(valorFicha)) : '—'} aria-label={`€ por peça de corte e confeção de ${m.nome}`}
          onChange={(e) => setValor(e.target.value)}
          onBlur={() => { const v = parseNum(valor); if ((v ?? undefined) !== a?.valorPeca) associar(m.chave, m.nome, { valorPeca: v && v > 0 ? v : undefined }) }}
          className="w-20 h-8 px-2 text-right rounded-md border border-linha bg-papel num outline-none focus:border-tinta-2" />
      </td>
      <td className="px-2 py-2 text-right num">{int(m.pecas)}</td>
      <td className="px-2 py-2 text-right num">{m.minPeca == null ? '—' : num(Math.round(m.minPeca * 10) / 10)}</td>
      <td className="px-2 py-2 text-right num">{m.valor == null ? '—' : eur(m.valor)}</td>
      <td className={clsx('px-4 py-2 text-right num font-medium', m.euroMinuto != null && cMin != null && (m.euroMinuto >= cMin ? 'text-verde' : 'text-vermelho'))}>{m.euroMinuto == null ? '—' : eur(m.euroMinuto)}</td>
    </tr>
  )
}
