/**
 * Tipo real de um PDF ou imagem pelos primeiros bytes (e, em último caso, pela extensão).
 * Os anexos de email chegam muitas vezes como «application/octet-stream»: a IA só aceita
 * application/pdf, image/jpeg, image/png, image/gif e image/webp. Copiado para supabase/functions/ler-documento.
 */
// ==== INÍCIO tipoPorConteudo ====
export function tipoPorConteudo(bytes: Uint8Array, nome: string): 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' | null {
  const b = (i: number) => bytes[i] ?? -1
  const texto = (i: number, n: number) => String.fromCharCode(...bytes.slice(i, i + n))
  // o «%PDF» pode vir depois de lixo no início (até 1 KB), como aceitam os leitores de PDF
  if (texto(0, 1024).includes('%PDF-')) return 'application/pdf'
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg'
  if (b(0) === 0x89 && texto(1, 3) === 'PNG') return 'image/png'
  if (texto(0, 4) === 'GIF8') return 'image/gif'
  if (texto(0, 4) === 'RIFF' && texto(8, 4) === 'WEBP') return 'image/webp'
  const ext = nome.toLowerCase().split('.').pop() ?? ''
  return ext === 'pdf' ? 'application/pdf' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : null
}
// ==== FIM tipoPorConteudo ====
