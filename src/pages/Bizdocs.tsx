import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, Archive, CheckCircle2, CopyPlus, ExternalLink, FileSearch, FileUp, FolderOpen, PencilLine, RefreshCw, Send, Undo2, X } from 'lucide-react'
import { useDb } from '../store/db'
import { Botao, Cabecalho, Cartao, Entrada, Etiqueta, Kpi, Modal, Pilulas, Vazio, aviso } from '../components/ui'
import { abrirAnexo, carregarEmails, contasDaPagina, enviarParaBizdocs, nomeConta, useEmails } from '../lib/email'
import { juntarFaturasDosEmails, lerFatura, listarFaturasRecebidas } from '../lib/faturasRecebidas'
import { eur } from '../lib/format'
import { modoServidor } from '../lib/supabase'
import { AMBITO_DRIVE, obterToken, prepararGoogle, sheetsDisponivel } from '../lib/sheets'
import {
  BIZDOCS_INBOX, PASTA_INICIAL, copiarParaDrive, faturasDoMesBizdocs, porEnviarBizdocs, garantirNoStorage, lotes, cruzar, destinoCopia, guardarMesBizdocs, idPasta, juntarPasta, lerDocDrive, lerListaEfatura, lerMesBizdocs, listarPasta,
  mesesBizdocs, mudarNomeNaDrive, nomeNaDrive, pastaDoMes, previaNomes,
  type DocDrive, type MudancaNome, type LinhaEfatura, type MesBizdocs,
} from '../lib/bizdocs'

const dt = (s: string | null | undefined) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s || '—')
const POR = { numero: 'nº igual', sequencial: 'nº e total', valor: 'total e data' } as const

export default function Bizdocs() {
  const log = useDb((s) => s.log)
  const meses = mesesBizdocs()
  const [mesId, setMesId] = useState(meses[meses.length - 1].id) // começa em outubro
  const [m, setM] = useState<MesBizdocs | null>(null)
  const [aCarregar, setACarregar] = useState(true)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [progresso, setProgresso] = useState<{ feitos: number; total: number } | null>(null)
  const [vista, setVista] = useState<'faltam' | 'nosDois' | 'soDrive'>('faltam')
  const parar = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const info = meses.find((x) => x.id === mesId)!

  useEffect(() => { void prepararGoogle() }, [])
  useEffect(() => {
    if (!modoServidor) return
    let vivo = true
    setACarregar(true); setM(null)
    lerMesBizdocs(mesId)
      .then((g) => { if (vivo) setM(g ?? { id: mesId, ano: info.ano, mes: info.mes, pasta: PASTA_INICIAL[mesId] ?? '', drive: [], atualizadoEm: '' }) })
      .catch((e) => aviso(e.message))
      .finally(() => { if (vivo) setACarregar(false) })
    return () => { vivo = false }
  }, [mesId]) // eslint-disable-line react-hooks/exhaustive-deps


  const guardar = async (novo: MesBizdocs) => { const g = await guardarMesBizdocs(novo); setM(g); return g }

  const carregarEfatura = async (f: File | undefined) => {
    if (!f || !m) return
    setOcupado('efatura')
    try {
      const efatura = await lerListaEfatura(f, mesId)
      await guardar({ ...m, efatura })
      const n = efatura.lista.linhas.length, ind = efatura.lista.totalIndicado
      log('Bizdocs: lista do e-Fatura lida', `${info.nome} · ${f.name} · ${n} faturas`)
      aviso(`${n} faturas lidas do e-Fatura${ind != null && ind !== n ? ` — atenção: o documento diz «Total: ${ind}»` : ''}.`)
    } catch (e) { aviso(e instanceof Error ? e.message : String(e)) } finally { setOcupado(null) }
  }

  // tem de pedir o token logo no clique (sem esperas antes), para a janela do Google não ser bloqueada
  const lerDrive = async (soNovos = true) => {
    if (!m) return
    const pasta = idPasta(m.pasta)
    if (!pasta) { aviso('Cole primeiro o link da pasta do Google Drive deste mês.'); return }
    let token: string
    try { token = await obterToken(AMBITO_DRIVE) } catch (e) { aviso(e instanceof Error ? e.message : String(e)); return }
    setOcupado('drive'); parar.current = false
    try {
      // primeiro vai aos emails (todas as contas) buscar as faturas da P&C que ainda não estão na Drive
      let base = m, resumoEmails = ''
      if (soNovos) {
        try { resumoEmails = `Emails: ${await copiarComToken(token)} ` } catch (e) { resumoEmails = `Emails: ${e instanceof Error ? e.message : String(e)} ` } finally { setCopia(null) }
        base = { ...((await lerMesBizdocs(mesId)) ?? m), pasta: m.pasta }
      }
      let atual = await guardar({ ...base, drive: juntarPasta(base.drive, await listarPasta(pasta, token)) })
      const fila = atual.drive.filter((d) => !soNovos || !d.leitura)
      setProgresso({ feitos: 0, total: fila.length })
      let erros = 0
      for (const [i, d] of fila.entries()) {
        if (parar.current) break
        const lido = await lerDocDrive(d, mesId, token)
        if (lido.erro) erros++
        atual = await guardar({ ...atual, drive: atual.drive.map((x) => (x.id === lido.id ? lido : x)) })
        setProgresso({ feitos: i + 1, total: fila.length })
      }
      log('Bizdocs: faturas da Drive lidas', `${info.nome} · ${atual.drive.length} ficheiros na pasta · ${fila.length} lidos agora${erros ? ` · ${erros} com erro` : ''}`)
      aviso(`${resumoEmails}${parar.current ? 'Parado. ' : ''}${atual.drive.length} ficheiro(s) na pasta, ${fila.length} lido(s) agora${erros ? `, ${erros} com erro` : ''}.`)
    } catch (e) { aviso(e instanceof Error ? e.message : String(e)) } finally { setOcupado(null); setProgresso(null) }
  }

  // faturas da Pereira & Cruz que chegaram por email (Faturas recebidas) → pasta do mês da fatura na Drive
  const [copia, setCopia] = useState<{ fase: string; feitos: number; total: number } | null>(null)
  const diasEmails = useEmails((s) => s.config.dias)
  useEffect(() => { void carregarEmails() }, [])
  /** Faturas da P&C dos emails (todas as contas) → pasta do mês. Devolve o resumo para mostrar. */
  const copiarComToken = async (token: string): Promise<string> => {
    await carregarEmails()
    let faturas = juntarFaturasDosEmails(await listarFaturasRecebidas(), useEmails.getState().emails).filter((f) => f.estado !== 'ignorada')
    // 1) ler as que ainda não foram lidas (para saber a empresa, o nº e a data)
    const porLer = faturas.filter((f) => !f.leitura)
    let errosLeitura = 0
    for (const [i, f] of porLer.entries()) {
      if (parar.current) break
      setCopia({ fase: 'A ler faturas', feitos: i, total: porLer.length })
      try { const g = await lerFatura(f); faturas = faturas.map((x) => (x.id === g.id ? g : x)) } catch { errosLeitura++ }
    }
    // 2) pastas dos meses (cria a que faltar) e o que já lá está
    setCopia({ fase: 'A ver as pastas', feitos: 0, total: meses.length })
    const porMes = new Map<string, MesBizdocs>()
    for (const x of meses) {
      const g = (await lerMesBizdocs(x.id)) ?? { id: x.id, ano: x.ano, mes: x.mes, pasta: PASTA_INICIAL[x.id] ?? '', drive: [], atualizadoEm: '' }
      const pasta = idPasta(g.pasta) ?? await pastaDoMes(x.mes, token)
      porMes.set(x.id, { ...g, pasta: g.pasta || pasta, drive: juntarPasta(g.drive, await listarPasta(pasta, token)) })
    }
    // 3) copiar
    const aCopiar = faturas.flatMap((f) => { const d = destinoCopia(f, [...porMes.values()]); return d.acao === 'copiar' ? [{ f, mesId: d.mesId }] : [] })
    const resumo = { copiadas: 0, erros: 0, porMes: {} as Record<string, number> }
    for (const [i, { f, mesId: alvoId }] of aCopiar.entries()) {
      if (parar.current) break
      setCopia({ fase: 'A copiar para a Drive', feitos: i, total: aCopiar.length })
      const alvo = porMes.get(alvoId)!
      // pode ter ficado igual a outra copiada antes nesta volta
      if (destinoCopia(f, [alvo]).acao !== 'copiar') continue
      try {
        const doc = await copiarParaDrive(f, idPasta(alvo.pasta)!, nomeNaDrive(f, alvo.drive.map((x) => x.nome)), token)
        const novo = { ...alvo, drive: [...alvo.drive, doc], copiados: [...(alvo.copiados ?? []), { faturaId: f.id, driveId: doc.id, nome: doc.nome, em: new Date().toISOString() }] }
        porMes.set(alvoId, await guardarMesBizdocs(novo))
        resumo.copiadas++; resumo.porMes[alvoId] = (resumo.porMes[alvoId] ?? 0) + 1
      } catch (e) { resumo.erros++; console.warn('Bizdocs: cópia falhou', f.ficheiro.nome, e) }
    }
    for (const g of porMes.values()) if (!resumo.porMes[g.id]) await guardarMesBizdocs(g) // guarda a pasta criada e a lista atualizada
    const atual = porMes.get(mesId); if (atual) setM(atual)
    const textoMeses = Object.entries(resumo.porMes).map(([id, n]) => `${meses.find((x) => x.id === id)?.nome}: ${n}`).join(' · ')
    log('Bizdocs: faturas dos emails copiadas para a Drive', `${resumo.copiadas} copiada(s)${textoMeses ? ` (${textoMeses})` : ''}${resumo.erros ? ` · ${resumo.erros} com erro` : ''}`)
    return `${parar.current ? 'Parado. ' : ''}${resumo.copiadas} fatura(s) copiada(s) para a Drive${textoMeses ? ` — ${textoMeses}` : ''}.${resumo.erros ? ` ${resumo.erros} com erro.` : ''}${errosLeitura ? ` ${errosLeitura} não se conseguiram ler.` : ''}`
  }
  const copiarDosEmails = async () => {
    let token: string
    try { token = await obterToken(AMBITO_DRIVE) } catch (e) { aviso(e instanceof Error ? e.message : String(e)); return }
    setOcupado('copiar'); parar.current = false
    try { aviso(await copiarComToken(token)) } catch (e) { aviso(e instanceof Error ? e.message : String(e)) } finally { setOcupado(null); setCopia(null) }
  }

  // nomes dos ficheiros da pasta → «Fornecedor - Nº fatura» (com prévia; guarda o nome anterior para repor)
  const [nomes, setNomes] = useState<{ lista: MudancaNome[]; escolhidos: Set<string>; repor: boolean } | null>(null)
  const abrirNomes = () => {
    if (!m) return
    const lista = previaNomes(m.drive)
    if (!lista.length) { aviso('Os ficheiros lidos desta pasta já têm o nome «Fornecedor - Nº fatura».'); return }
    setNomes({ lista, escolhidos: new Set(lista.filter((x) => !x.duvida).map((x) => x.id)), repor: false })
  }
  const abrirRepor = () => {
    if (!m) return
    const lista = m.drive.filter((d) => d.nomeAnterior && d.nomeAnterior !== d.nome).map((d) => ({ id: d.id, de: d.nome, para: d.nomeAnterior!, duvida: false }))
    setNomes({ lista, escolhidos: new Set(lista.map((x) => x.id)), repor: true })
  }
  const aplicarNomes = async () => {
    if (!m || !nomes) return
    let token: string
    try { token = await obterToken(AMBITO_DRIVE) } catch (e) { aviso(e instanceof Error ? e.message : String(e)); return }
    const fila = nomes.lista.filter((x) => nomes.escolhidos.has(x.id))
    const repor = nomes.repor
    setNomes(null); setOcupado('nomes'); parar.current = false
    let atual = m, feitos = 0, erros = 0
    try {
      for (const [i, x] of fila.entries()) {
        if (parar.current) break
        setProgresso({ feitos: i, total: fila.length })
        try {
          const modificado = await mudarNomeNaDrive(x.id, x.para, token)
          atual = { ...atual, drive: atual.drive.map((d) => d.id !== x.id ? d : {
            ...d, nome: x.para, modificado, lidoEm: d.lidoEm === d.modificado ? modificado : d.lidoEm,
            nomeAnterior: repor ? undefined : (d.nomeAnterior ?? x.de) }) }
          feitos++
        } catch (e) { erros++; console.warn('Bizdocs: mudar nome falhou', x.de, e) }
      }
      atual = await guardar(atual)
      log(repor ? 'Bizdocs: nomes anteriores repostos' : 'Bizdocs: nomes mudados para fornecedor e nº', `${info.nome} · ${feitos} ficheiro(s)${erros ? ` · ${erros} com erro` : ''}`)
      aviso(`${parar.current ? 'Parado. ' : ''}${feitos} nome(s) ${repor ? 'reposto(s)' : 'mudado(s)'} na Drive.${erros ? ` ${erros} com erro (o Google recusou).` : ''}`)
    } catch (e) { aviso(e instanceof Error ? e.message : String(e)) } finally { setOcupado(null); setProgresso(null) }
  }

  // Carregar Bizdocs: as faturas da pasta do mês → arquivo digital Bizdocs, por email (mailbox registada no Bizdocs)
  const configEmail = useEmails((s) => s.config)
  const emailsTodos = useEmails((s) => s.emails)
  const contas = contasDaPagina(configEmail, emailsTodos)
  const [biz, setBiz] = useState<{ escolhidos: Set<string>; conta: string } | null>(null)
  const abrirBizdocs = () => {
    if (!m) return
    let guardada = ''
    try { guardada = localStorage.getItem('pc-bizdocs-conta') ?? '' } catch { /* sem armazenamento */ }
    const conta = contas.includes(guardada) ? guardada : contas.find((c) => c.startsWith('contabilidade@')) ?? contas[0] ?? ''
    setBiz({ conta, escolhidos: new Set(porEnviarBizdocs(faturasDoMesBizdocs(m)).map((x) => x.doc.id)) })
  }
  const enviarBizdocs = async () => {
    if (!m || !biz) return
    // nunca envia cópias de uma fatura que já está na lista (nem as já enviadas), mesmo que tenham ficado marcadas
    const copias = new Set(faturasDoMesBizdocs(m).filter((x) => x.duplicadoDe || x.enviado).map((x) => x.doc.id))
    const fila = m.drive.filter((d) => biz.escolhidos.has(d.id) && !copias.has(d.id))
    if (!fila.length || !biz.conta) return
    // os que ainda não têm cópia no servidor vêm da Drive (pede a autorização logo no clique)
    let token = ''
    if (fila.some((d) => !d.caminho)) {
      try { token = await obterToken(AMBITO_DRIVE) } catch (e) { aviso(e instanceof Error ? e.message : String(e)); return }
    }
    const conta = biz.conta
    try { localStorage.setItem('pc-bizdocs-conta', conta) } catch { /* sem armazenamento */ }
    setBiz(null); setOcupado('bizdocs'); parar.current = false
    let atual = m, enviados = 0, erro = ''
    try {
      const prontos: typeof fila = []
      for (const [i, d] of fila.entries()) {
        if (parar.current) break
        setProgresso({ feitos: i, total: fila.length })
        try {
          const g = await garantirNoStorage(d, mesId, token)
          if (g !== d) atual = { ...atual, drive: atual.drive.map((x) => (x.id === g.id ? g : x)) }
          prontos.push(g)
        } catch (e) { erro = `${d.nome}: ${e instanceof Error ? e.message : String(e)}` }
      }
      for (const grupo of lotes(prontos)) {
        if (parar.current) break
        setProgresso({ feitos: enviados, total: prontos.length })
        try {
          await enviarParaBizdocs(conta, grupo.map((d) => ({ nome: d.nome, caminho: d.caminho! })), `Faturas ${info.nome} — Pereira & Cruz`)
          const em = new Date().toISOString()
          atual = { ...atual, enviadosBizdocs: [...(atual.enviadosBizdocs ?? []), ...grupo.map((d) => ({ driveId: d.id, nome: d.nome, conta, em }))] }
          enviados += grupo.length
          atual = await guardar(atual)
        } catch (e) { erro = e instanceof Error ? e.message : String(e); break }
      }
      atual = await guardar(atual)
      log('Bizdocs: faturas enviadas para o arquivo digital', `${info.nome} · ${enviados} ficheiro(s) por ${conta}${erro ? ` · erro: ${erro}` : ''}`)
      aviso(`${parar.current ? 'Parado. ' : ''}${enviados} fatura(s) enviada(s) para o Bizdocs (entram no Inbox do Bizdocs em poucos minutos).${erro ? ` Erro: ${erro}` : ''}`)
    } catch (e) { aviso(e instanceof Error ? e.message : String(e)) } finally { setOcupado(null); setProgresso(null) }
  }

  if (!modoServidor) return (<><Cabecalho sobre="Financeiro" titulo="Bizdocs" /><Cartao><Vazio>O Bizdocs precisa do servidor (Supabase) e da ligação ao Google.</Vazio></Cartao></>)

  const linhas = m?.efatura?.lista.linhas ?? []
  const res = cruzar(linhas, m?.drive ?? [])
  const pastaOk = !!idPasta(m?.pasta ?? '')

  return (
    <>
      <Cabecalho sobre="Financeiro" titulo="Bizdocs"
        sub="Por mês: cruza a lista «Verificar Faturas» do e-Fatura com as faturas da pasta do Google Drive e mostra as que faltam." />
      <Pilulas className="mb-5" valor={mesId} onChange={setMesId} opcoes={[...meses].reverse().map((x) => ({ id: x.id, rotulo: x.nome }))} />
      <Modal aberto={!!nomes} onFechar={() => setNomes(null)} largura="max-w-3xl"
        titulo={nomes?.repor ? 'Repor nomes anteriores' : 'Mudar nomes para «Fornecedor - Nº fatura»'}
        sub={nomes?.repor ? 'Os ficheiros voltam a ter o nome que tinham antes.' : 'Muda o nome dos ficheiros na pasta da Drive. Pode repor os nomes anteriores depois. As leituras com dúvida vêm desmarcadas.'}
        rodape={<>
          <Botao variante="fantasma" onClick={() => setNomes(null)}>Cancelar</Botao>
          <Botao variante="primario" disabled={!nomes?.escolhidos.size} onClick={() => void aplicarNomes()}>{nomes?.repor ? 'Repor' : 'Mudar'} {nomes?.escolhidos.size ?? 0} nome(s)</Botao>
        </>}>
        {nomes && (
          <div className="max-h-[60vh] overflow-y-auto">
            <table className="w-full">
              <thead><tr><th className={th}><input type="checkbox" aria-label="Escolher todos" checked={nomes.escolhidos.size === nomes.lista.length}
                onChange={(e) => setNomes({ ...nomes, escolhidos: new Set(e.target.checked ? nomes.lista.map((x) => x.id) : []) })} /></th>
                <th className={th}>Nome atual</th><th className={th}>Nome novo</th></tr></thead>
              <tbody>
                {nomes.lista.map((x) => (
                  <tr key={x.id}>
                    <td className={td}><input type="checkbox" aria-label={`Mudar ${x.de}`} checked={nomes.escolhidos.has(x.id)} onChange={() => {
                      const e = new Set(nomes.escolhidos); if (e.has(x.id)) e.delete(x.id); else e.add(x.id); setNomes({ ...nomes, escolhidos: e })
                    }} /></td>
                    <td className={`${td} text-suave break-all`}>{x.de}</td>
                    <td className={`${td} font-medium break-all`}>{x.para}{x.duvida && <Etiqueta tom="ambar">a confirmar</Etiqueta>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
      <Modal aberto={!!biz} onFechar={() => setBiz(null)} largura="max-w-4xl"
        titulo={`Carregar Bizdocs — ${info.nome}`}
        sub={`Faturas da pasta da Drive de ${info.nome.toLowerCase()}. As escolhidas vão por email para o Inbox do Bizdocs (${BIZDOCS_INBOX}). As já enviadas vêm desmarcadas.`}
        rodape={<>
          <Botao variante="fantasma" onClick={() => setBiz(null)}>Cancelar</Botao>
          <Botao variante="primario" icone={<Send size={15} />} disabled={!biz?.escolhidos.size || !biz?.conta} onClick={() => void enviarBizdocs()}>Enviar {biz?.escolhidos.size ?? 0} para o Bizdocs</Botao>
        </>}>
        {biz && m && (() => {
          const lista = faturasDoMesBizdocs(m)
          return (
            <>
              <label className="text-[13px] flex items-center gap-2 flex-wrap mb-3">Enviar a partir de
                <select className="border border-linha rounded-md px-2 py-1 bg-white" value={biz.conta} aria-label="Conta que envia"
                  onChange={(e) => setBiz({ ...biz, conta: e.target.value })}>
                  {!contas.length && <option value="">(sem contas de email)</option>}
                  {contas.map((c) => <option key={c} value={c}>{nomeConta(configEmail, c) !== c ? `${nomeConta(configEmail, c)} (${c})` : c}</option>)}
                </select>
              </label>
              <p className="text-[12px] text-tenue mb-3">Esta conta tem de estar registada no Bizdocs: Configurações › Minha Empresa › Emails › Adicionar mailbox.</p>
              {!lista.length ? <Vazio>Não há faturas na pasta deste mês. Leia primeiro a pasta da Drive (cartão 2).</Vazio> : (
                <div className="max-h-[55vh] overflow-y-auto">
                  <table className="w-full">
                    <thead><tr><th className={th}><input type="checkbox" aria-label="Escolher todas" checked={biz.escolhidos.size > 0 && biz.escolhidos.size === porEnviarBizdocs(lista).length}
                      onChange={(e) => setBiz({ ...biz, escolhidos: new Set(e.target.checked ? porEnviarBizdocs(lista).map((x) => x.doc.id) : []) })} /></th>
                      <th className={th}>Ficheiro</th><th className={th}>Fornecedor</th><th className={th}>Nº / data</th><th className={`${th} text-right`}>Total</th><th className={th}>Bizdocs</th></tr></thead>
                    <tbody>
                      {lista.map(({ doc: d, enviado, duplicadoDe }) => {
                        const env = (m.enviadosBizdocs ?? []).filter((x) => x.driveId === d.id).pop()
                        return (
                          <tr key={d.id}>
                            <td className={td}><input type="checkbox" aria-label={`Enviar ${d.nome}`} checked={biz.escolhidos.has(d.id)} disabled={enviado || !!duplicadoDe} onChange={() => {
                              const e = new Set(biz.escolhidos); if (e.has(d.id)) e.delete(d.id); else e.add(d.id); setBiz({ ...biz, escolhidos: e })
                            }} /></td>
                            <td className={`${td} break-all`}>{d.link ? <a className="underline" href={d.link} target="_blank" rel="noreferrer">{d.nome}</a> : d.nome}</td>
                            <td className={td}>{d.leitura?.fornecedor.nome ?? <span className="text-tenue">—</span>}</td>
                            <td className={`${td} num`}>{d.leitura?.numero ?? '—'}<span className="block text-[12px] text-suave">{dt(d.leitura?.data)}</span></td>
                            <td className={`${td} text-right num whitespace-nowrap`}>{d.leitura ? eur(d.leitura.total) : '—'}</td>
                            <td className={td}>{enviado ? <Etiqueta tom="verde">enviada {dt(env?.em.slice(0, 10))}</Etiqueta>
                              : duplicadoDe ? <span title={`Cópia de ${duplicadoDe}`}><Etiqueta tom="ambar">duplicado</Etiqueta><span className="block text-[12px] text-tenue break-all">igual a {duplicadoDe}</span></span>
                              : <span className="text-tenue text-[12px]">por enviar</span>}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )
        })()}
      </Modal>

      {aCarregar || !m ? <Cartao><Vazio>A carregar…</Vazio></Cartao> : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-5">
            <Cartao className="p-5">
              <p className="font-medium flex items-center gap-2"><FileSearch size={16} />1. Lista do e-Fatura</p>
              <p className="text-[13px] text-suave mt-1">No Portal das Finanças: e-Fatura › Verificar faturas, datas do mês, e imprima/guarde a lista em PDF.</p>
              {m.efatura
                ? <p className="text-[13px] mt-3">
                    <button className="underline" onClick={() => abrirAnexo({ nome: m.efatura!.ficheiro.nome, caminho: m.efatura!.ficheiro.caminho, tipo: '', tamanho: 0 }).catch((e) => aviso(e.message))}>{m.efatura.ficheiro.nome}</button>
                    {' · '}<b>{linhas.length}</b> faturas{m.efatura.lista.dataInicio ? ` de ${dt(m.efatura.lista.dataInicio)} a ${dt(m.efatura.lista.dataFim)}` : ''}
                    {m.efatura.lista.adquirente.nome ? ` · ${m.efatura.lista.adquirente.nome}` : ''}
                    {m.efatura.lista.totalIndicado != null && m.efatura.lista.totalIndicado !== linhas.length &&
                      <span className="block text-ambar mt-1"><AlertTriangle size={13} className="inline -mt-0.5 mr-1" />O documento diz «Total: {m.efatura.lista.totalIndicado}», mas foram lidas {linhas.length}. Confira ou leia de novo.</span>}
                  </p>
                : <p className="text-[13px] text-tenue mt-3">Ainda não carregou a lista deste mês.</p>}
              <Botao className="mt-3" variante={m.efatura ? 'secundario' : 'primario'} icone={<FileUp size={15} />} disabled={!!ocupado} onClick={() => input.current?.click()}>
                {ocupado === 'efatura' ? 'A ler a lista…' : m.efatura ? 'Carregar outra lista' : 'Carregar lista do e-Fatura (PDF)'}
              </Botao>
              <input ref={input} type="file" hidden accept=".pdf,application/pdf" onChange={(e) => { void carregarEfatura(e.target.files?.[0]); e.target.value = '' }} />
            </Cartao>

            <Cartao className="p-5">
              <p className="font-medium flex items-center gap-2"><FolderOpen size={16} />2. Pasta do Google Drive</p>
              <p className="text-[13px] text-suave mt-1">Cole o link da pasta com as faturas de {info.nome.toLowerCase()}. A aplicação lê cada PDF com IA (fornecedor, NIF, nº, data e total).</p>
              <div className="flex gap-2 mt-3">
                <Entrada value={m.pasta} placeholder="https://drive.google.com/drive/folders/…" aria-label="Link da pasta do Google Drive"
                  onChange={(e) => setM({ ...m, pasta: e.target.value })} onBlur={() => { void guardar(m) }} />
                {pastaOk && <a href={`https://drive.google.com/drive/folders/${idPasta(m.pasta)}`} target="_blank" rel="noreferrer" title="Abrir a pasta"><Botao icone={<ExternalLink size={15} />} /></a>}
              </div>
              <p className="text-[13px] mt-2">{m.drive.length ? <><b>{m.drive.length}</b> ficheiro(s) · {m.drive.filter((d) => d.leitura).length} lido(s){m.drive.some((d) => d.erro) && <span className="text-vermelho"> · {m.drive.filter((d) => d.erro).length} com erro</span>}</> : <span className="text-tenue">Ainda não leu a pasta.</span>}</p>
              <div className="flex gap-2 flex-wrap mt-3">
                {progresso && ocupado !== 'bizdocs'
                  ? <Botao icone={<X size={15} />} onClick={() => { parar.current = true }}>{ocupado === 'nomes' ? 'A mudar nomes' : 'A ler'} {progresso.feitos}/{progresso.total} · Parar</Botao>
                  : <Botao variante={m.drive.length ? 'secundario' : 'primario'} icone={<RefreshCw size={15} />} disabled={!!ocupado || !pastaOk || !sheetsDisponivel} onClick={() => void lerDrive(true)}>
                      {m.drive.length ? 'Atualizar e ler as novas' : 'Ler faturas da Drive'}
                    </Botao>}
                {!progresso && m.drive.some((d) => d.leitura) && <Botao variante="secundario" icone={<PencilLine size={15} />} disabled={!!ocupado || !sheetsDisponivel} onClick={abrirNomes}>Mudar nomes para fornecedor e nº</Botao>}
                {!progresso && m.drive.some((d) => d.leitura) && <Botao variante="fantasma" disabled={!!ocupado} onClick={() => void lerDrive(false)}>Ler todas de novo</Botao>}
                {!progresso && m.drive.some((d) => d.nomeAnterior && d.nomeAnterior !== d.nome) && <Botao variante="fantasma" icone={<Undo2 size={15} />} disabled={!!ocupado} onClick={abrirRepor}>Repor nomes anteriores</Botao>}
              </div>
              {!sheetsDisponivel && <p className="text-[12px] text-ambar mt-2">A ligação ao Google não está configurada nesta instalação.</p>}
            </Cartao>
          </div>

          <Cartao className="p-5 mb-5">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="max-w-2xl">
                <p className="font-medium flex items-center gap-2"><CopyPlus size={16} />3. Faturas que chegaram por email</p>
                <p className="text-[13px] text-suave mt-1">Junta as faturas de todas as caixas de correio ligadas, incluindo o Gmail (as de «Faturas recebidas»), lê as que ainda não foram lidas e copia as da <b>Pereira &amp; Cruz</b> para a pasta do mês da fatura, com o nome «Fornecedor - Nº fatura» (cria a pasta do mês se faltar). As que já estão na pasta não se copiam outra vez. «Atualizar e ler as novas» (cartão 2) também faz isto antes de ler a pasta.</p>
                <p className="text-[12px] text-tenue mt-1">Os emails são procurados nos últimos {diasEmails} dias (Emails de encomendas › Filtros).</p>
              </div>
              {copia
                ? <Botao icone={<X size={15} />} onClick={() => { parar.current = true }}>{copia.fase} {copia.feitos}/{copia.total} · Parar</Botao>
                : <Botao variante="primario" icone={<CopyPlus size={15} />} disabled={!!ocupado || !sheetsDisponivel} onClick={() => void copiarDosEmails()}>Copiar faturas dos emails para a Drive</Botao>}
            </div>
            {(m.copiados ?? []).length > 0 && <p className="text-[13px] mt-3">{info.nome}: <b>{m.copiados!.length}</b> fatura(s) copiada(s) dos emails para esta pasta.</p>}
          </Cartao>

          <Cartao className="p-5 mb-5">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div className="max-w-2xl">
                <p className="font-medium flex items-center gap-2"><Archive size={16} />4. Bizdocs (arquivo digital)</p>
                <p className="text-[13px] text-suave mt-1">Mostra as faturas de {info.nome.toLowerCase()} (pasta da Drive) e envia as escolhidas para o Bizdocs, como no «Carregar Documentos» do site. As já enviadas ficam assinaladas e não voltam a ir.</p>
                {(() => { const l = faturasDoMesBizdocs(m), n = l.filter((x) => x.enviado).length, dup = l.filter((x) => x.duplicadoDe).length
                  return <p className="text-[13px] mt-2">{l.length ? <><b>{n}</b> de {l.length - dup} fatura(s) já enviada(s) para o Bizdocs.{dup ? ` ${dup} ficheiro(s) da pasta são cópias de outra fatura e não se enviam.` : ''}</> : <span className="text-tenue">Ainda não há faturas lidas da pasta deste mês.</span>}</p> })()}
              </div>
              {ocupado === 'bizdocs' && progresso
                ? <Botao icone={<X size={15} />} onClick={() => { parar.current = true }}>A enviar {progresso.feitos}/{progresso.total} · Parar</Botao>
                : <Botao variante="primario" icone={<Archive size={15} />} disabled={!!ocupado} onClick={abrirBizdocs}>Carregar Bizdocs</Botao>}
            </div>
          </Cartao>

          {!m.efatura || !m.drive.length ? (
            <Cartao><Vazio>Carregue a lista do e-Fatura e leia a pasta da Drive para ver o cruzamento.</Vazio></Cartao>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-4">
                <Kpi rotulo="Faltam na Drive" valor={res.faltamNaDrive.length} tom={res.faltamNaDrive.length ? 'vermelho' : 'verde'} icone={<AlertTriangle size={14} />}
                  sub={eur(res.faltamNaDrive.reduce((s, l) => s + l.total, 0))} ativo={vista === 'faltam'} onClick={() => setVista('faltam')} />
                <Kpi rotulo="No e-Fatura e na Drive" valor={res.nosDois.length} tom="verde" icone={<CheckCircle2 size={14} />} ativo={vista === 'nosDois'} onClick={() => setVista('nosDois')} />
                <Kpi rotulo="Só na Drive" valor={res.soNaDrive.length + res.porLer.length} tom={res.soNaDrive.length + res.porLer.length ? 'ambar' : undefined} icone={<FolderOpen size={14} />}
                  sub={res.porLer.length ? `${res.porLer.length} por ler` : 'não estão nesta lista do e-Fatura'} ativo={vista === 'soDrive'} onClick={() => setVista('soDrive')} />
              </div>
              <Cartao className="overflow-x-auto">
                {vista === 'faltam' && (res.faltamNaDrive.length
                  ? <TabelaEfatura linhas={res.faltamNaDrive} />
                  : <Vazio>Todas as faturas do e-Fatura estão na Drive.</Vazio>)}
                {vista === 'nosDois' && (res.nosDois.length
                  ? <TabelaEfatura linhas={res.nosDois.map((x) => x.efatura)} extra={(i) => {
                      const x = res.nosDois[i]
                      return <span className="text-[12px]">{x.doc.link ? <a className="underline" href={x.doc.link} target="_blank" rel="noreferrer">{x.doc.nome}</a> : x.doc.nome}{x.por !== 'numero' && <Etiqueta tom="ambar">{POR[x.por]}</Etiqueta>}</span>
                    }} />
                  : <Vazio>Nenhuma fatura em comum.</Vazio>)}
                {vista === 'soDrive' && (res.soNaDrive.length + res.porLer.length
                  ? <TabelaDrive docs={[...res.soNaDrive, ...res.porLer]} />
                  : <Vazio>Todos os ficheiros da Drive estão no e-Fatura.</Vazio>)}
              </Cartao>
              <p className="text-[12px] text-tenue mt-2">Cruzamento pelo NIF do fornecedor e o nº da fatura; se o nº não bater, pelo nº sequencial e total, ou pelo total e data (assinalado a amarelo).</p>
            </>
          )}
        </>
      )}
    </>
  )
}

const th = 'px-4 pt-4 pb-2 text-[11px] font-semibold tracking-[0.08em] uppercase text-suave text-left'
const td = 'px-4 py-2.5 text-[13px] border-t border-linha'

function TabelaEfatura({ linhas, extra }: { linhas: LinhaEfatura[]; extra?: (i: number) => ReactNode }) {
  return (
    <table className="w-full">
      <thead><tr><th className={th}>Data</th><th className={th}>Fornecedor</th><th className={th}>Nº fatura</th><th className={th}>Tipo</th><th className={`${th} text-right`}>Total</th>{extra && <th className={th}>Ficheiro na Drive</th>}</tr></thead>
      <tbody>
        {linhas.map((l, i) => (
          <tr key={`${l.nif}-${l.numero}-${i}`}>
            <td className={`${td} whitespace-nowrap`}>{dt(l.data)}</td>
            <td className={td}><span className="font-medium">{l.emitente}</span><span className="block text-[12px] text-suave">NIF {l.nif}</span></td>
            <td className={`${td} num`}>{l.numero}</td>
            <td className={td}>{l.tipo}</td>
            <td className={`${td} text-right whitespace-nowrap num`}>{eur(l.total)}</td>
            {extra && <td className={td}>{extra(i)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function TabelaDrive({ docs }: { docs: DocDrive[] }) {
  return (
    <table className="w-full">
      <thead><tr><th className={th}>Ficheiro</th><th className={th}>Fornecedor</th><th className={th}>Nº / data</th><th className={`${th} text-right`}>Total</th></tr></thead>
      <tbody>
        {docs.map((d) => (
          <tr key={d.id}>
            <td className={td}>{d.link ? <a className="underline" href={d.link} target="_blank" rel="noreferrer">{d.nome}</a> : d.nome}</td>
            {d.leitura
              ? <>
                  <td className={td}><span className="font-medium">{d.leitura.fornecedor.nome}</span><span className="block text-[12px] text-suave">NIF {d.leitura.fornecedor.nif}</span></td>
                  <td className={`${td} num`}>{d.leitura.numero}<span className="block text-[12px] text-suave">{dt(d.leitura.data)}</span></td>
                  <td className={`${td} text-right num`}>{eur(d.leitura.total)}</td>
                </>
              : <td className={td} colSpan={3}>{d.erro ? <span className="text-vermelho">Erro ao ler: {d.erro}</span> : <span className="text-tenue">Por ler</span>}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
