import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { tipoPorConteudo } from '../../src/lib/tipoFicheiro'

const bytes = (...x: (number | string)[]) => new Uint8Array(x.flatMap((v) => (typeof v === 'string' ? [...v].map((c) => c.charCodeAt(0)) : [v])))

test.describe('Tipo real do ficheiro (anexos que chegam como application/octet-stream)', () => {
  test('PDF, mesmo com nome sem extensão ou com bytes antes do %PDF', () => {
    expect(tipoPorConteudo(bytes('%PDF-1.7\n'), 'documento')).toBe('application/pdf')
    expect(tipoPorConteudo(bytes(0xef, 0xbb, 0xbf, '\n%PDF-1.4'), 'Factura.PDF')).toBe('application/pdf')
  })
  test('imagens pelos primeiros bytes, mesmo com a extensão errada', () => {
    expect(tipoPorConteudo(bytes(0xff, 0xd8, 0xff, 0xe0), 'scan.png')).toBe('image/jpeg')
    expect(tipoPorConteudo(bytes(0x89, 'PNG', 0x0d, 0x0a), 'foto')).toBe('image/png')
    expect(tipoPorConteudo(bytes('GIF89a'), 'x')).toBe('image/gif')
    expect(tipoPorConteudo(bytes('RIFF', 0, 0, 0, 0, 'WEBP'), 'x')).toBe('image/webp')
  })
  test('sem assinatura conhecida: pela extensão; sem extensão conhecida: não suportado', () => {
    expect(tipoPorConteudo(bytes('????'), 'fatura.pdf')).toBe('application/pdf')
    expect(tipoPorConteudo(bytes('????'), 'foto.JPG')).toBe('image/jpeg')
    expect(tipoPorConteudo(bytes('????'), 'ficheiro.bin')).toBeNull()
  })
  test('a função do servidor tem a mesma cópia', () => {
    const bloco = (f: string) => {
      const t = readFileSync(f, 'utf8')
      const a = t.indexOf('// ==== INÍCIO tipoPorConteudo ===='), b = t.indexOf('// ==== FIM tipoPorConteudo ====')
      expect(a, f).toBeGreaterThanOrEqual(0)
      return t.slice(a, b)
    }
    expect(bloco('supabase/functions/ler-documento/index.ts')).toBe(bloco('src/lib/tipoFicheiro.ts'))
  })
})
