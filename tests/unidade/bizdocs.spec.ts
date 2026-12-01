import { expect, test } from '@playwright/test'
import { cruzar, destinoCopia, faturasDoMesBizdocs, lotes, enviadoBizdocs, fornecedorCurto, idPasta, mesmoFornecedor, nomeFatura, nomeLivre, nomeNaDrive, previaNomes, juntarPasta, mesesBizdocs, numeroNormal, type DocDrive, type LinhaEfatura } from '../../src/lib/bizdocs'

// dados fictícios
const linha = (x: Partial<LinhaEfatura>): LinhaEfatura => ({ nif: '500000001', emitente: 'Fornecedor A', numero: 'FT A/1', atcud: null, tipo: 'Fatura', data: '2026-10-01', total: 10, iva: null, base: null, situacao: 'Registado', ...x })
const doc = (id: string, l?: Partial<NonNullable<DocDrive['leitura']>>): DocDrive => ({
  id, nome: `${id}.pdf`, modificado: '2026-11-01T00:00:00Z', tipo: 'application/pdf', link: null,
  ...(l ? { leitura: { tipoDocumento: 'fatura', numero: 'X', data: '2026-10-01', fornecedor: { nome: 'F', nif: '500000001' }, total: 10, confianca: 'alta', ...l } } : {}),
})

test.describe('Bizdocs', () => {
  test('meses de outubro de 2026 até hoje, o mais recente primeiro', () => {
    expect(mesesBizdocs(new Date(2026, 10, 30)).map((m) => m.nome)).toEqual(['Novembro 2026', 'Outubro 2026'])
    expect(mesesBizdocs(new Date(2027, 0, 5)).map((m) => m.id)).toEqual(['2027-01', '2026-12', '2026-11', '2026-10'])
  })

  test('id da pasta a partir do link do Drive', () => {
    expect(idPasta('https://drive.google.com/drive/folders/14JXtnMITHIr6q1NCanACWej9I64bB2o4?usp=drive_link')).toBe('14JXtnMITHIr6q1NCanACWej9I64bB2o4')
    expect(idPasta('14JXtnMITHIr6q1NCanACWej9I64bB2o4')).toBe('14JXtnMITHIr6q1NCanACWej9I64bB2o4')
    expect(idPasta('não é um link')).toBeNull()
  })

  test('número normalizado sem espaços nem ATCUD', () => {
    expect(numeroNormal('FT FA.26RB/13768 / J6TDVWG5-13768')).toBe('FTFA.26RB/13768')
  })

  test('cruzamento: nº igual, nº sem prefixo, nº sequencial + total, total + data, e o que falta', () => {
    const linhas = [
      linha({ numero: 'FT FA.26RB/13768', total: 127.74 }),
      linha({ nif: '500000002', numero: 'FT 101/122058162', total: 77.13 }),
      linha({ nif: '500000003', numero: 'F 266/053357', total: 13.51 }),
      linha({ nif: '500000004', numero: 'FS FS26/79719', total: 57, data: '2026-10-02' }),
      linha({ nif: '500000005', numero: 'FT 9/1', total: 99 }),
    ]
    const docs = [
      doc('igual', { numero: 'FT FA.26RB/13768', total: 127.74 }),
      doc('sem-prefixo', { numero: '101/122058162', fornecedor: { nome: 'V', nif: 'PT 500 000 002' }, total: 77.13 }),
      doc('sequencial', { numero: 'F266-53357', fornecedor: { nome: 'U', nif: '500000003' }, total: 13.51 }),
      doc('valor', { numero: 'sem número', fornecedor: { nome: 'P', nif: '500000004' }, total: 57, data: '2026-10-02' }),
      doc('outro-nif', { numero: 'FT 9/1', fornecedor: { nome: 'Z', nif: '599999999' }, total: 99 }),
      doc('por-ler'),
    ]
    const r = cruzar(linhas, docs)
    expect(r.nosDois.map((x) => `${x.doc.id}:${x.por}`).sort()).toEqual(['igual:numero', 'sem-prefixo:numero', 'sequencial:sequencial', 'valor:valor'])
    expect(r.faltamNaDrive.map((l) => l.nif)).toEqual(['500000005'])
    expect(r.soNaDrive.map((d) => d.id)).toEqual(['outro-nif'])
    expect(r.porLer.map((d) => d.id)).toEqual(['por-ler'])
  })

  test('talões sem NIF legível: casam pelo nome do fornecedor (nº igual, ou total e data)', () => {
    const linhas = [
      linha({ nif: '518850919', emitente: 'Multidão Louvavel - Lda', numero: 'FT 9A2602/12429', total: 174.4, data: '2026-10-09' }),
      linha({ nif: '505354330', emitente: 'Pão Doce do Lago Padaria Pastelaria e Salão de Cha Lda', numero: 'FS FS26/79719', total: 57, data: '2026-10-02' }),
      linha({ nif: '504066897', emitente: 'Ups Of Portugal', numero: 'F 266/053357', total: 13.51, data: '2026-10-01' }),
    ]
    const docs = [
      doc('pepes', { numero: 'FT 9A2602/12429', fornecedor: { nome: 'Multidão Louvavel Lda (Los Pepes Mexican Food)', nif: '' }, total: 174.4, data: '2026-10-09' }),
      doc('pao', { numero: '', fornecedor: { nome: 'PAO DOCE DO LAGO', nif: '' }, total: 57, data: '2026-10-02' }),
      // outra fatura da UPS com o mesmo valor, noutro dia: não casa
      doc('ups', { numero: 'F 261/123876', fornecedor: { nome: 'UPS Of Portugal', nif: '504066897' }, total: 13.51, data: '2026-10-20' }),
    ]
    const r = cruzar(linhas, docs)
    expect(r.nosDois.map((x) => `${x.doc.id}:${x.por}`).sort()).toEqual(['pao:valor', 'pepes:numero'])
    expect(r.faltamNaDrive.map((l) => l.numero)).toEqual(['F 266/053357'])
    expect(r.soNaDrive.map((d) => d.id)).toEqual(['ups'])
  })

  test('sem NIF e sem nome em comum: não casa só pelo valor', () => {
    expect(mesmoFornecedor(linha({ emitente: 'Realfio - Texteis Limitada' }), doc('x', { fornecedor: { nome: 'Padaria Central', nif: '' } }))).toBe(false)
    expect(mesmoFornecedor(linha({ nif: '501131477' }), doc('y', { fornecedor: { nome: 'Outro', nif: 'PT501131477' } }))).toBe(true)
  })

  test('um ficheiro só serve uma linha (faturas repetidas no e-Fatura)', () => {
    const r = cruzar([linha({ numero: 'FT A/1' }), linha({ numero: 'FT A/1' })], [doc('d', { numero: 'FT A/1' })])
    expect(r.nosDois).toHaveLength(1)
    expect(r.faltamNaDrive).toHaveLength(1)
  })

  test('atualizar a pasta guarda as leituras dos ficheiros que não mudaram', () => {
    const lido = { ...doc('a', { numero: 'FT 1' }), lidoEm: '2026-11-01T00:00:00Z' }
    const novo = juntarPasta([lido], [
      { id: 'a', nome: 'a.pdf', modificado: '2026-11-01T00:00:00Z', tipo: 'application/pdf', link: null },
      { id: 'b', nome: 'b.pdf', modificado: '2026-11-02T00:00:00Z', tipo: 'application/pdf', link: null },
    ])
    expect(novo[0].leitura?.numero).toBe('FT 1')
    expect(novo[1].leitura).toBeUndefined()
    expect(juntarPasta([lido], [{ id: 'a', nome: 'a.pdf', modificado: '2026-11-05T00:00:00Z', tipo: 'application/pdf', link: null }])[0].leitura).toBeUndefined()
  })

  test('faturas dos emails: só as da Pereira & Cruz, para o mês da data da fatura, sem repetir', () => {
    const fat = (id: string, x: Record<string, unknown> = {}) => ({
      id, origem: 'email' as const, ficheiro: { nome: `${id}.pdf`, caminho: `faturas/${id}.pdf` }, recebidaEm: '2026-11-02T10:00:00Z', estado: 'lida' as const,
      leitura: { tipoDocumento: 'fatura' as const, numero: 'FT 1/10', data: '2026-10-28', vencimento: null, fornecedor: { nome: 'Fornecedor A', nif: '500000001' },
        cliente: { nome: 'Pereira & Cruz, Unipessoal, Lda', nif: '501311637' }, linhasIva: [], totalSemIva: 10, totalIva: 0, total: 10, retencao: null, taxaRetencao: null,
        aPagar: null, descricao: null, observacoes: [], confianca: 'alta' as const, ...x },
    })
    const meses = [
      { id: '2026-10', drive: [doc('ja', { numero: 'FT 1/99', fornecedor: { nome: 'A', nif: 'PT500000001' } }), { ...doc('mesmo-nome'), nome: 'repetida.pdf' }], copiados: [{ faturaId: 'copiada', driveId: 'x', nome: 'x.pdf', em: '' }] },
      { id: '2026-11', drive: [], copiados: [] },
    ]
    expect(destinoCopia(fat('out'), meses)).toEqual({ acao: 'copiar', mesId: '2026-10' })
    expect(destinoCopia(fat('nov', { data: '2026-11-03' }), meses)).toEqual({ acao: 'copiar', mesId: '2026-11' })
    expect(destinoCopia(fat('pp', { cliente: { nome: "Pereira's Project", nif: 'PT516204475' } }), meses)).toEqual({ acao: 'ignorar', motivo: 'outra empresa' })
    expect(destinoCopia(fat('sem-nif', { cliente: { nome: 'PEREIRA E CRUZ LDA', nif: null } }), meses).acao).toBe('copiar')
    expect(destinoCopia(fat('set', { data: '2026-09-04' }), meses)).toEqual({ acao: 'ignorar', motivo: 'fora dos meses' })
    expect(destinoCopia({ ...fat('nao-lida'), leitura: undefined }, meses)).toEqual({ acao: 'ignorar', motivo: 'por ler' })
    expect(destinoCopia(fat('copiada'), meses).acao).toBe('ja-esta')
    expect(destinoCopia(fat('igual', { numero: 'FT 1/99' }), meses).acao).toBe('ja-esta')
    expect(destinoCopia({ ...fat('outra'), ficheiro: { nome: 'Repetida.PDF', caminho: 'x' } }, meses).acao).toBe('ja-esta')
  })

  test('nome na Drive: «Fornecedor - Nº», sem repetir; sem leitura, o original', () => {
    const f = { id: 'abc123', origem: 'email' as const, ficheiro: { nome: 'fatura.pdf', caminho: 'x' }, recebidaEm: '', estado: 'lida' as const,
      leitura: { fornecedor: { nome: 'EDP', nif: '1' }, numero: 'FT 26/5' } as never }
    expect(nomeNaDrive(f, ['outra.pdf'])).toBe('EDP - FT 26-5.pdf')
    expect(nomeNaDrive(f, ['edp - ft 26-5.pdf'])).toBe('EDP - FT 26-5 (2).pdf')
    const semLeitura = { ...f, leitura: undefined }
    expect(nomeNaDrive(semLeitura, [])).toBe('fatura.pdf')
  })

  test('nome curto do fornecedor e nome «Fornecedor - Nº»', () => {
    expect(fornecedorCurto('Fornecedor Teste - Transportes Internacionais Sociedade Unipessoal Lda')).toBe('Fornecedor Teste')
    expect(fornecedorCurto('Empresa Exemplo Lda')).toBe('Empresa Exemplo')
    expect(fornecedorCurto('Energia Exemplo S A')).toBe('Energia Exemplo')
    expect(fornecedorCurto('Têxteis Fictícios, Lda.')).toBe('Têxteis Fictícios')
    expect(fornecedorCurto('Maria Exemplo da Silva')).toBe('Maria Exemplo da Silva')
    const l = { fornecedor: { nome: 'Empresa Exemplo Lda' }, numero: 'FT FA.2026/1196 / ATCUD:ABC-1' }
    expect(nomeFatura(l, 'scan 1.PDF')).toBe('Empresa Exemplo - FT FA.2026-1196.pdf')
    expect(nomeFatura(l, 'foto', 'image/jpeg')).toBe('Empresa Exemplo - FT FA.2026-1196.jpg')
    expect(nomeFatura({ fornecedor: { nome: 'X' }, numero: '' }, 'a.pdf')).toBeNull()
    expect(nomeLivre('a.pdf', ['A.pdf', 'a (2).pdf'])).toBe('a (3).pdf')
  })

  test('prévia dos nomes: só lidos, sem repetir, dúvidas assinaladas', () => {
    const docs = [
      doc('a', { fornecedor: { nome: 'Empresa Exemplo Lda', nif: '1' }, numero: 'FT 1/2' }),
      doc('b', { fornecedor: { nome: 'Empresa Exemplo Lda', nif: '1' }, numero: 'FT 1/2', confianca: 'baixa' }),
      { ...doc('c', { fornecedor: { nome: 'Outra', nif: '2' }, numero: 'FR 9' }), nome: 'Outra - FR 9.pdf' },
      doc('d'),
    ]
    docs[3].leitura = undefined
    const p = previaNomes(docs)
    expect(p.map((x) => [x.id, x.para, x.duvida])).toEqual([
      ['a', 'Empresa Exemplo - FT 1-2.pdf', false],
      ['b', 'Empresa Exemplo - FT 1-2 (2).pdf', true],
    ])
    // depois de mudados, não volta a propor
    const depois = docs.map((d) => ({ ...d, nome: p.find((x) => x.id === d.id)?.para ?? d.nome }))
    expect(previaNomes(depois)).toEqual([])
  })

  test('Carregar Bizdocs: faturas do mês (PDF e imagens), por data, com as já enviadas assinaladas', () => {
    const drive = [
      { ...doc('b', { data: '2026-11-20' }) },
      { ...doc('a', { data: '2026-11-02' }) },
      { ...doc('folha'), nome: 'notas.xlsx', tipo: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      { ...doc('foto'), nome: 'talao.jpg', tipo: 'image/jpeg' },
    ]
    const m = { drive, enviadosBizdocs: [{ driveId: 'b', nome: 'b.pdf', conta: 'contabilidade@exemplo.pt', em: '2026-11-30T10:00:00Z' }] }
    const l = faturasDoMesBizdocs(m)
    expect(l.map((x) => x.doc.id)).toEqual(['a', 'b', 'foto'])
    expect(l.map((x) => x.enviado)).toEqual([false, true, false])
    expect(enviadoBizdocs(m, 'b')).toBe(true)
    expect(enviadoBizdocs({}, 'b')).toBe(false)
  })

  test('Carregar Bizdocs: um email por grupo de 5 ficheiros', () => {
    expect(lotes([1, 2, 3, 4, 5, 6, 7]).map((g) => g.length)).toEqual([5, 2])
    expect(lotes([])).toEqual([])
  })
})
