import { expect, test } from '@playwright/test'
import { cruzar, idPasta, juntarPasta, mesesBizdocs, numeroNormal, type DocDrive, type LinhaEfatura } from '../../src/lib/bizdocs'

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
})
