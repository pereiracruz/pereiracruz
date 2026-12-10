import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { CircleCheck, ExternalLink, FileText, FileUp, ListChecks, ListRestart, Mail, RefreshCw, Search, Send, X } from 'lucide-react'
import { Botao, Cabecalho, Cartao, Etiqueta, Modal, Pilulas, Vazio, aviso } from '../components/ui'
import { abrirAnexo, carregarEmails, marcarEmail, useEmails, verificarEmails } from '../lib/email'
import {
  atualizarFaturaGuardada, carregarFatura, carregarFaturasGuardadas, conferir, dadosParaLancar, faturasJaVerificadas, faturasPorVerificar, filaParaLancar,
  filtrarFaturas, guardarFaturaRecebida, lerFatura, juntarFaturasDosEmails, limparCacheEfatura, podeLancar, procurarNoEfatura, situacaoConferencia,
  tituloConfirmacao, useFaturasGuardadas, type FiltroEmpresa, type FiltroSituacao, type FaturaRecebida,
} from '../lib/faturasRecebidas'
import { NOME_EMPRESA_TOC, tocDisponivel } from '../lib/toconline'
import { dataHora, eur } from '../lib/format'
import { useDb } from '../store/db'

type Vista = 'por-lancar' | 'lancada' | 'ignorada'
const URL_EFATURA = 'https://app.toconline.pt/purchases/efatura'

export default function FaturasRecebidas() {
  const log = useDb((s) => s.log)
  const { emails, carregado, aVerificar } = useEmails()
  const guardadas = useFaturasGuardadas((s) => s.guardadas)
  const [filtroEmpresa, setFiltroEmpresa] = useState<FiltroEmpresa>('todas')
  const [filtroSituacao, setFiltroSituacao] = useState<FiltroSituacao>('todas')
  const [abertas, setAbertas] = useState<Set<string>>(() => new Set())
  const [vista, setVista] = useState<Vista>('por-lancar')
  const [aTrabalhar, setATrabalhar] = useState<string | null>(null)
  const [lote, setLote] = useState<{ feitos: number; total: number } | null>(null)
  const pararLote = useRef(false)
  // confirmação antes de lançar: passo 1 confirmar os dados, passo 2 «Criar e associar» no TOConline e voltar
  // «fila»: depois de «Ler e verificar todas», as faturas que podem ser associadas, confirmadas uma a uma
  const [aLancar, setALancar] = useState<{ id: string; passo: 'dados' | 'associar'; aindaPorAssociar?: boolean; fila?: string[] } | null>(null)
  /** Passa à fatura seguinte da fila (ou fecha). */
  const seguinte = (atual: string) => setALancar((a) => {
    const fila = (a?.fila ?? []).filter((id) => id !== atual)
    return fila.length ? { id: fila[0], passo: 'dados', fila } : null
  })
  const input = useRef<HTMLInputElement>(null)

  const recarregar = () => carregarFaturasGuardadas().catch((e) => aviso(e.message))
  useEffect(() => { if (tocDisponivel) { void recarregar(); if (!carregado) void carregarEmails() } }, [carregado])

  // anexos (PDF/imagem) dos emails de faturas que ainda não estão na lista
  const todas = useMemo(() => juntarFaturasDosEmails(guardadas ?? [], emails), [guardadas, emails])

  const daVista = todas.filter((f) => (vista === 'por-lancar' ? !['lancada', 'ignorada'].includes(f.estado) : f.estado === vista))
  const visiveis = filtrarFaturas(daVista, filtroEmpresa, vista === 'por-lancar' ? filtroSituacao : 'todas')
  const filaToda = filaParaLancar(todas)
  const conta = (v: Vista) => todas.filter((f) => (v === 'por-lancar' ? !['lancada', 'ignorada'].includes(f.estado) : f.estado === v)).length

  const atualizar = atualizarFaturaGuardada
  const trabalhar = async (f: FaturaRecebida, passo: (f: FaturaRecebida) => Promise<FaturaRecebida>) => {
    setATrabalhar(f.id)
    try { atualizar(await passo(f)) } catch (e) { aviso(e instanceof Error ? e.message : String(e)) } finally { setATrabalhar(null) }
  }
  // ler + procurar no e-Fatura + conferir, de uma vez
  const passoVerificar = async (x: FaturaRecebida, usarCache = false) => {
    const lida = x.leitura ? x : await lerFatura(x)
    const registo = await procurarNoEfatura(lida.leitura!, { usarCache })
    const verificacoes = conferir(lida.leitura!, registo)
    return guardarFaturaRecebida({ ...lida, registo, verificacoes, estado: registo && registo.estado !== 'pending' ? 'lancada' : 'conferida' })
  }
  const verificar = (f: FaturaRecebida) => trabalhar(f, passoVerificar)

  // «Ler e verificar todas» (as por verificar) e «Verificar de novo todas» (as já verificadas, sem nova leitura com IA):
  // uma de cada vez (para não esbarrar no limite de pedidos); um erro não pára as outras
  const verificarTodas = async (deNovo = false) => {
    const lista = deNovo ? faturasJaVerificadas(todas) : faturasPorVerificar(todas)
    if (!lista.length) { aviso(deNovo ? 'Não há faturas por lançar já verificadas.' : 'Todas as faturas por lançar já estão verificadas.'); return }
    pararLote.current = false
    limparCacheEfatura()
    let ok = 0, prontas = 0
    const falhas: string[] = []
    const verificadas: FaturaRecebida[] = []
    setLote({ feitos: 0, total: lista.length })
    for (const [i, f] of lista.entries()) {
      if (pararLote.current) break
      setATrabalhar(f.id)
      try {
        const g = await passoVerificar(f, true)
        atualizar(g); ok++; verificadas.push(g)
        if (situacaoConferencia(g) === 'pronta') prontas++
      } catch (e) { falhas.push(`${f.ficheiro.nome}: ${e instanceof Error ? e.message : String(e)}`) }
      setLote({ feitos: i + 1, total: lista.length })
    }
    setATrabalhar(null); setLote(null)
    if (ok) log(deNovo ? 'Faturas recebidas verificadas de novo' : 'Faturas recebidas verificadas', `${ok} de ${lista.length}${falhas.length ? ` · ${falhas.length} com erro` : ''}`)
    aviso(`${pararLote.current ? 'Parado. ' : ''}${ok} fatura(s) verificada(s)${prontas ? `, ${prontas} pronta(s) a lançar` : ''}.${falhas.length ? ` ${falhas.length} com erro — ${falhas[0]}${falhas.length > 1 ? ' …' : ''}` : ''}`)
    // as que podem ser associadas: confirmar uma a uma (nada é lançado sem a pessoa confirmar)
    const fila = filaParaLancar([...todas.filter((f) => !verificadas.some((v) => v.id === f.id)), ...verificadas])
    if (fila.length) setALancar({ id: fila[0], passo: 'dados', fila })
  }
  const marcar = (f: FaturaRecebida, estado: FaturaRecebida['estado']) => trabalhar(f, (x) => mudarEstado(x, estado))
  const marcarLancada = (x: FaturaRecebida) => mudarEstado(x, 'lancada')
  const mudarEstado = async (x: FaturaRecebida, estado: FaturaRecebida['estado']) => {
    const g = await guardarFaturaRecebida({ ...x, estado })
    if (estado === 'lancada') log('Fatura de compra lançada', `${x.leitura?.fornecedor.nome ?? x.ficheiro.nome} · ${x.leitura?.numero ?? ''}`)
    // quando todos os anexos de um email estão tratados, o email sai de «por tratar»
    const email = emails.find((e) => e.id === x.emailId)
    if (email && email.estado === 'nova') {
      const outros = todas.filter((o) => o.emailId === email.id && o.id !== x.id)
      if (outros.every((o) => ['lancada', 'ignorada'].includes(o.estado))) await marcarEmail(email, 'tratada')
    }
    return g
  }

  // passo 2 do lançamento: confirmar no e-Fatura que ficou associada; se ainda não, avisa e deixa marcar à mão
  const confirmarAssociacao = (f: FaturaRecebida, mesmoAssim = false) => trabalhar(f, async (x) => {
    if (mesmoAssim) { seguinte(x.id); return marcarLancada(x) }
    const registo = await procurarNoEfatura(x.leitura!)
    if (registo && registo.estado !== 'pending') { seguinte(x.id); return marcarLancada({ ...x, registo }) }
    setALancar((a) => ({ id: x.id, passo: 'associar', aindaPorAssociar: true, fila: a?.fila }))
    return x
  })

  const carregar = async (fl: FileList | null) => {
    if (!fl) return
    for (const f of Array.from(fl)) {
      try { atualizar(await carregarFatura(f)) } catch (e) { aviso(e instanceof Error ? e.message : String(e)) }
    }
  }

  if (!tocDisponivel) return <><Cabecalho sobre="Financeiro" titulo="Faturas recebidas" /><Vazio>Disponível no site publicado (com servidor).</Vazio></>

  return (
    <>
      <Cabecalho sobre="Financeiro" titulo="Faturas recebidas"
        sub="Faturas e recibos verdes de fornecedores que chegam por email (a todas as contas ligadas) ou que carrega aqui. A aplicação lê-os, procura o registo no e-Fatura do TOConline e confere valores, IVA, retenção e vencimento."
        acoes={<>
          <Botao variante="fantasma" icone={<RefreshCw size={15} className={clsx(aVerificar && 'animate-spin')} />} disabled={aVerificar} onClick={() => verificarEmails().then((r) => aviso(r.novos.length ? `${r.novos.length} email(s) novo(s).` : 'Sem emails novos.')).catch(() => aviso('Não foi possível ver os emails.'))}>Ver emails</Botao>
          {lote
            ? <Botao variante="secundario" icone={<X size={15} />} onClick={() => { pararLote.current = true }}>A verificar {lote.feitos}/{lote.total} · Parar</Botao>
            : <Botao variante="secundario" icone={<ListChecks size={15} />} disabled={!!aTrabalhar || !guardadas || faturasPorVerificar(todas).length === 0}
                title="Lê com IA e confere no e-Fatura todas as faturas por lançar que ainda não foram verificadas"
                onClick={() => void verificarTodas()}>Ler e verificar todas{guardadas && faturasPorVerificar(todas).length ? ` (${faturasPorVerificar(todas).length})` : ''}</Botao>}
          {!lote && <Botao variante="secundario" icone={<ListRestart size={15} />} disabled={!!aTrabalhar || !guardadas || faturasJaVerificadas(todas).length === 0}
              title="Volta a procurar no e-Fatura e a conferir todas as faturas por lançar já verificadas (usa a leitura que já existe, sem gastar IA)"
              onClick={() => void verificarTodas(true)}>Verificar de novo todas{guardadas && faturasJaVerificadas(todas).length ? ` (${faturasJaVerificadas(todas).length})` : ''}</Botao>}
          <Botao variante="primario" icone={<FileUp size={15} />} onClick={() => input.current?.click()}>Carregar faturas</Botao>
          <input ref={input} type="file" hidden multiple accept=".pdf,image/*" onChange={(e) => { void carregar(e.target.files); e.target.value = '' }} />
        </>} />

      <Pilulas className="mb-4" valor={vista} onChange={setVista} opcoes={[
        { id: 'por-lancar', rotulo: `Por lançar${conta('por-lancar') ? ` (${conta('por-lancar')})` : ''}` },
        { id: 'lancada', rotulo: 'Lançadas' },
        { id: 'ignorada', rotulo: 'Ignoradas' },
      ]} />

      {guardadas && daVista.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px]">
          <label className="flex items-center gap-1.5 text-suave">Empresa
            <select value={filtroEmpresa} onChange={(e) => setFiltroEmpresa(e.target.value as FiltroEmpresa)} className="rounded-controlo border border-linha bg-papel px-2 py-1 text-tinta">
              <option value="todas">Todas</option><option value="PC">{NOME_EMPRESA_TOC.PC}</option><option value="PP">{NOME_EMPRESA_TOC.PP}</option><option value="sem">Sem registo no e-Fatura</option>
            </select>
          </label>
          {vista === 'por-lancar' && <label className="flex items-center gap-1.5 text-suave">Situação
            <select value={filtroSituacao} onChange={(e) => setFiltroSituacao(e.target.value as FiltroSituacao)} className="rounded-controlo border border-linha bg-papel px-2 py-1 text-tinta">
              <option value="todas">Todas</option><option value="pronta">Prontas a lançar</option><option value="confirmar">Com pontos a confirmar</option>
              <option value="diferencas">Com diferenças</option><option value="nao-encontrada">Não encontradas no e-Fatura</option><option value="por-verificar">Por verificar</option>
            </select>
          </label>}
          {visiveis.length !== daVista.length && <span className="text-suave">{visiveis.length} de {daVista.length}</span>}
          {vista === 'por-lancar' && filaToda.length > 0 && !lote && (
            <Botao pequeno variante="secundario" icone={<Send size={14} />} className="ml-auto" disabled={!!aTrabalhar}
              title="Abre a caixa de confirmação para cada fatura com o registo no e-Fatura por associar, primeiro as que batem certo"
              onClick={() => setALancar({ id: filaToda[0], passo: 'dados', fila: filaToda })}>Lançar uma a uma ({filaToda.length})</Botao>
          )}
        </div>
      )}

      <Cartao>
        {!guardadas ? <Vazio>A carregar…</Vazio> : visiveis.length === 0 ? <Vazio>{daVista.length ? 'Nenhuma fatura com estes filtros.' : vista === 'por-lancar' ? 'Nenhuma fatura por lançar.' : 'Nada aqui.'}</Vazio> : (
          <ul className="divide-y divide-linha">
            {visiveis.map((f) => {
              const l = f.leitura, r = f.registo
              const problemas = (f.verificacoes ?? []).filter((v) => v.ok === false).length
              const confirmar = (f.verificacoes ?? []).filter((v) => v.ok === null).length
              const aberta = abertas.has(f.id)
              const linhas = (f.verificacoes ?? []).filter((v) => aberta || v.ok !== true)
              const escondidas = (f.verificacoes?.length ?? 0) - linhas.length
              const alternar = () => setAbertas((a) => { const n = new Set(a); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n })
              return (
                <li key={f.id} className="px-5 py-4">
                  <div className="flex items-start gap-3 flex-wrap">
                    {f.origem === 'email' ? <Mail size={17} className="text-suave mt-0.5" /> : <FileText size={17} className="text-suave mt-0.5" />}
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-[15px]">
                        {l ? <>{l.fornecedor.nome} · {l.numero} · {eur(l.total)}</> : f.ficheiro.nome}
                        {r && <span className="text-suave font-normal"> · {NOME_EMPRESA_TOC[r.empresa]}</span>}
                      </p>
                      <p className="text-[13px] text-suave">
                        {l ? `${l.tipoDocumento} · ${l.data.split('-').reverse().join('/')} · NIF ${l.fornecedor.nif}` : f.obs ?? 'Carregada aqui'} · recebida {dataHora(f.recebidaEm)}
                      </p>
                      <button onClick={() => abrirAnexo({ nome: f.ficheiro.nome, caminho: f.ficheiro.caminho, tipo: '', tamanho: 0 }).catch((e) => aviso(e.message))}
                        className="mt-1 inline-flex items-center gap-1.5 text-[12px] text-suave hover:text-tinta"><FileText size={12} />{f.ficheiro.nome}</button>

                      {f.verificacoes && linhas.length > 0 && (
                        <table className="mt-3 text-[13px] w-full max-w-2xl">
                          <thead><tr className="text-[11px] uppercase tracking-wider text-suave"><th className="text-left py-1">Verificação</th><th className="text-left">Documento</th><th className="text-left">e-Fatura / esperado</th><th /></tr></thead>
                          <tbody>
                            {linhas.map((v, i) => (
                              <tr key={i} className="border-t border-linha align-top">
                                <td className="py-1 pr-2">{v.campo}{v.nota && <span className="block text-[11px] text-tenue">{v.nota}</span>}</td>
                                <td className="pr-2">{v.lido}</td><td className="pr-2">{v.efatura}</td>
                                <td>{v.ok === true ? <Etiqueta tom="verde">ok</Etiqueta> : v.ok === false ? <Etiqueta tom="vermelho">diferente</Etiqueta> : <Etiqueta tom="ambar">confirmar</Etiqueta>}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      {f.verificacoes && (escondidas > 0 || aberta) && (
                        <button onClick={alternar} className="mt-1.5 text-[12px] text-suave hover:text-tinta underline-offset-2 hover:underline">
                          {aberta ? 'Esconder as verificações ok' : `Ver as ${escondidas} verificações ok`}
                        </button>
                      )}
                      {r && r.estado !== 'pending' && <p className="mt-2 text-[13px] text-verde">Já está associada no TOConline{r.documentoLocal ? ` (${r.documentoLocal})` : ''}.</p>}
                      {f.verificacoes && r?.estado === 'pending' && (
                        <p className={clsx('mt-2 text-[13px]', problemas ? 'text-vermelho' : confirmar ? 'text-ambar' : 'text-verde')}>
                          {problemas ? `${problemas} diferença(s): não lançar sem verificar.` : confirmar ? `Tudo bate; ${confirmar} ponto(s) a confirmar.` : 'Tudo bate com o e-Fatura: pronta a lançar.'}
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      {f.estado !== 'lancada' && f.estado !== 'ignorada' && <>
                        {f.verificacoes && f.leitura &&
                          <Botao pequeno variante={podeLancar(f) && situacaoConferencia(f) !== 'diferencas' ? 'primario' : 'secundario'} icone={<Send size={14} />} disabled={!!aTrabalhar} onClick={() => setALancar({ id: f.id, passo: 'dados' })}>Lançar</Botao>}
                        <Botao pequeno variante={f.verificacoes ? 'secundario' : 'primario'} icone={<Search size={14} />} disabled={aTrabalhar === f.id || !!lote} onClick={() => verificar(f)}>
                          {aTrabalhar === f.id ? 'A verificar…' : f.verificacoes ? 'Verificar de novo' : 'Ler e verificar'}
                        </Botao>
                        {r?.estado === 'pending' && <a href={URL_EFATURA} target="_blank" rel="noreferrer"><Botao pequeno icone={<ExternalLink size={14} />}>e-Fatura</Botao></a>}
                        {!f.verificacoes && <Botao pequeno icone={<CircleCheck size={14} />} disabled={aTrabalhar === f.id} title="Marcar como já lançada no TOConline, sem ler" onClick={() => marcar(f, 'lancada')}>Lançada</Botao>}
                        <Botao pequeno variante="fantasma" icone={<X size={14} />} onClick={() => marcar(f, 'ignorada')}>Ignorar</Botao>
                      </>}
                      {(f.estado === 'lancada' || f.estado === 'ignorada') && <Botao pequeno variante="fantasma" onClick={() => marcar(f, 'conferida')}>Voltar a por lançar</Botao>}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Cartao>

      {(() => {
        const f = aLancar ? todas.find((x) => x.id === aLancar.id) : undefined
        if (!aLancar || !f?.leitura) return null
        const registo = f.registo && f.registo.estado === 'pending' ? f.registo : null
        const pontos = (f.verificacoes ?? []).filter((v) => v.ok === null)
        const diferencas = (f.verificacoes ?? []).filter((v) => v.ok === false)
        const fila = aLancar.fila
        const posicao = fila ? `Fatura ${fila.length > 0 ? (fila.indexOf(f.id) + 1) : 1} de ${fila.length} · ` : ''
        const fechar = () => setALancar(null)
        return aLancar.passo === 'dados' ? (
          <Modal aberto onFechar={fechar} largura="max-w-xl" titulo={tituloConfirmacao(f)}
            sub={registo
              ? `${posicao}${f.leitura.fornecedor.nome} · ${f.leitura.numero}. É isto que vai ficar registado na compra do TOConline: confira com o documento antes de continuar.`
              : `${posicao}${f.leitura.fornecedor.nome} · ${f.leitura.numero}. Sem o registo no e-Fatura não dá para «Criar e associar». Marque como lançada só se já a lançou no TOConline de outra forma.`}
            rodape={<>
              <Botao variante="fantasma" onClick={fechar}>{fila && fila.length > 1 ? 'Parar' : 'Cancelar'}</Botao>
              {fila && fila.length > 1 && <Botao variante="secundario" onClick={() => seguinte(f.id)}>Não associar — seguinte</Botao>}
              {!registo && <a href={URL_EFATURA} target="_blank" rel="noreferrer"><Botao variante="secundario" icone={<ExternalLink size={15} />}>Abrir o e-Fatura</Botao></a>}
              {!registo && <Botao variante="primario" icone={<CircleCheck size={15} />} disabled={aTrabalhar === f.id} onClick={() => {
                log('Fatura de compra marcada como lançada sem e-Fatura', `${f.leitura!.fornecedor.nome} · ${f.leitura!.numero}`)
                seguinte(f.id); void marcar(f, 'lancada')
              }}>Marcar como lançada na mesma</Botao>}
              {registo && <Botao variante="primario" icone={<ExternalLink size={15} />} onClick={() => {
                window.open(URL_EFATURA, '_blank', 'noopener,noreferrer')
                log(diferencas.length ? 'Fatura de compra: associar com diferenças' : 'Fatura de compra: dados confirmados',
                  `${f.leitura!.fornecedor.nome} · ${f.leitura!.numero}${diferencas.length ? ` · ${diferencas.map((v) => v.campo).join(', ')}` : ''}`)
                setALancar((a) => ({ id: f.id, passo: 'associar', fila: a?.fila }))
              }}>{diferencas.length ? 'Associar na mesma — abrir o e-Fatura' : 'Confirmo — abrir o e-Fatura'}</Botao>}
            </>}>
            {diferencas.length > 0 && (
              <div className="mb-4 rounded-controlo border border-vermelho/40 bg-vermelho/10 px-3 py-2 text-[13px]">
                <p className="font-medium text-vermelho">Diferente do e-Fatura:</p>
                <ul className="mt-1 space-y-0.5">
                  {diferencas.map((v, i) => <li key={i}><b>{v.campo}</b>: documento {v.lido || '—'}{v.efatura ? ` · e-Fatura ${v.efatura}` : ''}{v.nota ? ` (${v.nota})` : ''}</li>)}
                </ul>
                {registo && <p className="mt-1 text-suave">Ao «Criar e associar», o TOConline parte dos dados do e-Fatura (comunicados pelo fornecedor à AT): confira lá antes de gravar.</p>}
              </div>
            )}
            <table className="text-[14px] w-full">
              <tbody>
                {dadosParaLancar(f.leitura, registo).map((d) => (
                  <tr key={d.campo} className="border-t border-linha first:border-t-0"><td className="py-1.5 pr-3 text-suave whitespace-nowrap">{d.campo}</td><td className="py-1.5 font-medium">{d.valor}</td></tr>
                ))}
              </tbody>
            </table>
            {pontos.length > 0 && (
              <div className="mt-4 rounded-controlo border border-ambar/40 bg-ambar/10 px-3 py-2 text-[13px]">
                <p className="font-medium">A confirmar no documento:</p>
                <ul className="list-disc pl-5">{pontos.map((v, i) => <li key={i}>{v.campo}: {v.lido}{v.nota ? ` — ${v.nota}` : ''}</li>)}</ul>
              </div>
            )}
            <button onClick={() => abrirAnexo({ nome: f.ficheiro.nome, caminho: f.ficheiro.caminho, tipo: '', tamanho: 0 }).catch((e) => aviso(e.message))}
              className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-suave hover:text-tinta"><FileText size={13} />Ver o documento ({f.ficheiro.nome})</button>
          </Modal>
        ) : registo && (
          <Modal aberto onFechar={fechar} titulo={`${posicao}Criar e associar no TOConline`}
            sub={`No e-Fatura da ${NOME_EMPRESA_TOC[registo.empresa]}, procure ${f.leitura.fornecedor.nome} · ${f.leitura.numero} e carregue em «Criar e associar». Depois volte aqui.`}
            rodape={<>
              <Botao variante="fantasma" onClick={fechar}>Fechar</Botao>
              {fila && fila.length > 1 && <Botao variante="secundario" onClick={() => seguinte(f.id)}>Não associei — seguinte</Botao>}
              {aLancar.aindaPorAssociar && <Botao variante="secundario" disabled={aTrabalhar === f.id} onClick={() => confirmarAssociacao(f, true)}>Marcar como lançada mesmo assim</Botao>}
              <Botao variante="primario" icone={<CircleCheck size={15} />} disabled={aTrabalhar === f.id} onClick={() => confirmarAssociacao(f)}>{aTrabalhar === f.id ? 'A confirmar…' : 'Já associei'}</Botao>
            </>}>
            <p className="text-[14px]">Ao carregar em «Já associei», a aplicação confirma no e-Fatura que o documento ficou associado e marca-o como lançado.</p>
            {aLancar.aindaPorAssociar && <p className="mt-3 text-[13px] text-ambar">O e-Fatura ainda mostra este documento por associar. Se acabou de o fazer, espere uns segundos e tente outra vez.</p>}
            <a href={URL_EFATURA} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-suave hover:text-tinta"><ExternalLink size={13} />Abrir o e-Fatura outra vez</a>
          </Modal>
        )
      })()}
    </>
  )
}
