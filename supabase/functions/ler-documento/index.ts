// Supabase Edge Function «ler-documento»
// Lê uma encomenda, tech pack/OF, extrato, fatura, folha de produção ou relatório de picagens (PDF, imagem, Word,
// Excel ou CSV) guardado no bucket «documentos» e devolve JSON com a forma exata do esquema de cada tipo.
// Leitor por omissão: OpenRouter (Claude Opus 5.5, só fornecedores Anthropic/AWS/Azure, sem recolha de dados), como a
// função «ler-email». O esquema vai nas instruções e a resposta é acertada ao esquema aqui (ajustarAoEsquema), com
// reparação automática (response-healing). Em alternativa, LEITOR_IA=vertex usa o Claude na Google Vertex AI (UE).
//
// Segredos (Supabase → Edge Functions → Secrets):
//   OPENROUTER_API_KEY           chave do OpenRouter (a mesma da «ler-email»; nunca no código nem no chat)
//   OPENROUTER_MODELO            opcional, por omissão «anthropic/claude-opus-5.5»
//   OPENROUTER_PDF               opcional: native (omissão) | mistral-ocr | cloudflare-ai
//   OPENROUTER_URL               opcional: https://openrouter.ai/api/v1 (omissão) ou https://eu.openrouter.ai/api/v1 (planos Business/Enterprise)
//   OPENROUTER_ZDR               opcional: «1» para só usar fornecedores com retenção zero de dados
//   OPENROUTER_FORNECEDORES      opcional: por omissão anthropic,claude-on-aws,azure,amazon-bedrock
//   OPENROUTER_OCR               opcional: «1» liga o OCR Mistral de reserva (nunca em extratos, faturas e picagens)
//   LEITOR_IA                    opcional: openrouter (omissão) | vertex
//   — só com LEITOR_IA=vertex —
//   GOOGLE_SERVICE_ACCOUNT_JSON  conteúdo do ficheiro JSON da conta de serviço Google Cloud
//   VERTEX_REGION                opcional, por omissão «eu»
//   CLAUDE_MODEL                 opcional, por omissão «claude-opus-5-5»

import { AnthropicVertex } from 'npm:@anthropic-ai/vertex-sdk@1.1.3'
import { GoogleAuth } from 'npm:google-auth-library@10.9.1'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { encodeBase64 } from 'jsr:@std/encoding@1/base64'
import { unzipSync, strFromU8 } from 'npm:fflate@0.8'
import * as XLSX from 'npm:xlsx@0.18.5'

// ---------------- Esquemas da leitura ----------------

const s = { type: 'string' } as const
const sn = { type: ['string', 'null'] } as const
const nn = { type: ['number', 'null'] } as const
const confianca = { type: 'string', enum: ['alta', 'media', 'baixa'] } as const
const obj = (props: Record<string, unknown>) => ({
  type: 'object', properties: props, required: Object.keys(props), additionalProperties: false,
})

const ESQUEMA_ENCOMENDA = obj({
  cliente: sn,
  numeroDocumento: sn,
  dataDocumento: { ...sn, description: 'AAAA-MM-DD' },
  dataEntrega: { ...sn, description: 'AAAA-MM-DD, só se o documento a indicar' },
  tamanhos: { type: 'array', items: s, description: 'Cabeçalho de tamanhos, pela ordem do documento; vazio se o documento não tiver colunas de tamanhos' },
  linhas: {
    type: 'array',
    items: obj({
      linhaEncomenda: { ...sn, description: 'Nº da linha de encomenda do cliente, se existir (ex.: P261273)' },
      modelo: { ...sn, description: 'Cabeçalho de secção a que a linha pertence, quando o documento agrupa as linhas por títulos (ex.: faixa colorida a azul «BOMBAZINE - 98%COTTON/2%ELASTHANE - RETRODYE»); copiado tal e qual, sem o total da secção; null se não houver secções' },
      referencia: s,
      descricao: s,
      cor: { ...s, description: 'Código e nome da cor como no documento (ex.: "313 - LIGHT BLUE")' },
      quantidades: { type: 'array', items: { type: 'integer' }, description: 'Uma quantidade por tamanho, alinhada com «tamanhos»; 0 onde a célula está vazia' },
      total: { type: ['integer', 'null'] },
      preco: nn,
      pagina: { type: 'integer' },
      confianca,
    }),
  },
  totaisDocumento: obj({
    pecas: { type: ['integer', 'null'] },
    valor: { ...nn, description: 'Total ilíquido (sem IVA), se existir' },
    porTamanho: { type: ['array', 'null'], items: { type: 'integer' } },
  }),
  notas: { type: 'array', items: s, description: 'Observações e normas do documento (ex.: Oeko-Tex, formaldeídos)' },
  perguntas: { type: 'array', items: s, description: 'Perguntas que o cliente faz no documento' },
})

const campo = obj({ campo: s, valor: s, pagina: { type: 'integer' }, confianca })
const material = obj({
  descricao: s, fornecedor: sn, consumo: nn, unidade: sn, cor: sn, observacoes: sn, pagina: { type: 'integer' }, confianca,
})

const ESQUEMA_TECHPACK = obj({
  marca: sn,
  colecao: sn,
  modelos: {
    type: 'array',
    items: obj({
      referencia: { ...s, description: 'Referência/código do modelo como no tech pack' },
      nome: s,
      tipoPeca: sn,
      paginas: { type: 'array', items: { type: 'integer' } },
      composicao: sn,
      tamanhos: { type: 'array', items: s },
      campos: { type: 'array', items: campo, description: 'Tecido, lavagem/tingimento, gola, botões, pespontos, cuidados, cabide, etc.' },
      tecidos: { type: 'array', items: material },
      acessorios: { type: 'array', items: material },
      bordadosEstampados: {
        type: 'array',
        items: obj({ tipo: { type: 'string', enum: ['Bordado', 'Estampado'] }, posicao: s, medidas: sn, cor: sn, fornecedor: sn, pagina: { type: 'integer' }, confianca }),
      },
      medidas: {
        type: ['object', 'null'],
        properties: {
          tamanhoBase: sn,
          pontos: { type: 'array', items: obj({ ponto: s, valores: { type: 'array', items: nn } }) },
        },
        required: ['tamanhoBase', 'pontos'],
        additionalProperties: false,
      },
      pedidos: { type: 'array', items: s, description: 'Pedidos à fábrica (ex.: «find fabric with EA»), não são dados' },
      observacoes: { type: 'array', items: s },
    }),
  },
})

const ESQUEMA_EXTRATO = obj({
  banco: sn,
  conta: { ...sn, description: 'Nº de conta ou IBAN, como no extrato' },
  titular: sn,
  dataInicio: { ...sn, description: 'AAAA-MM-DD' },
  dataFim: { ...sn, description: 'AAAA-MM-DD' },
  saldoInicial: { ...nn, description: 'Saldo anterior / inicial do período' },
  saldoFinal: { ...nn, description: 'Saldo final do período' },
  movimentos: {
    type: 'array',
    items: obj({
      data: { ...s, description: 'Data do movimento (AAAA-MM-DD); se houver data-movimento e data-valor, usa a data-movimento' },
      descricao: { ...s, description: 'Descritivo exatamente como no extrato' },
      valor: { type: 'number', description: 'Positivo para créditos/entradas, negativo para débitos/saídas' },
      saldo: { ...nn, description: 'Saldo após o movimento, se o extrato o mostrar' },
      pagina: { type: 'integer' },
      confianca,
    }),
  },
})

const ESQUEMA_EFATURA = obj({
  adquirente: obj({ nome: sn, nif: sn }),
  dataInicio: { ...sn, description: 'AAAA-MM-DD (critério «Data Início»)' },
  dataFim: { ...sn, description: 'AAAA-MM-DD (critério «Data Fim»)' },
  totalIndicado: { ...nn, description: 'Número em «Resultados — Total: N», se aparecer' },
  linhas: {
    type: 'array',
    items: obj({
      nif: { ...s, description: 'NIF do emitente (9 dígitos)' },
      emitente: { ...s, description: 'Nome do emitente, completo, numa linha' },
      numero: { ...s, description: 'Nº da fatura, sem o ATCUD (o que está antes de « / »), ex.: «FT FA.26RB/13768»' },
      atcud: sn,
      tipo: { ...s, description: 'Ex.: Fatura, Fatura simplificada, Fatura-recibo, Nota de crédito' },
      data: { ...s, description: 'AAAA-MM-DD (Data Emissão)' },
      total: { type: 'number' }, iva: nn, base: nn,
      situacao: sn,
    }),
  },
  confianca,
})

const ESQUEMA_FATURA = obj({
  tipoDocumento: { type: 'string', enum: ['fatura', 'fatura-recibo', 'fatura simplificada', 'nota de crédito', 'nota de débito', 'recibo verde', 'recibo', 'outro'] },
  numero: { ...s, description: 'Número do documento exatamente como impresso (ex.: «FT 2026/123», «FR ATSIRE01FR/35»)' },
  data: { ...s, description: 'Data de emissão AAAA-MM-DD' },
  vencimento: { ...sn, description: 'Data de vencimento AAAA-MM-DD, se existir' },
  fornecedor: obj({ nome: s, nif: { ...s, description: 'NIF do emitente, só algarismos (sem PT)' } }),
  cliente: obj({ nome: sn, nif: { ...sn, description: 'NIF do adquirente, só algarismos' } }),
  linhasIva: {
    type: 'array', description: 'Uma linha por taxa de IVA (incluindo isento 0 %)',
    items: obj({ taxa: { type: 'number' }, base: { type: 'number' }, iva: { type: 'number' }, motivoIsencao: sn }),
  },
  totalSemIva: { type: 'number' },
  totalIva: { type: 'number' },
  total: { type: 'number', description: 'Total do documento (com IVA), antes de retenções' },
  retencao: { ...nn, description: 'Valor da retenção na fonte de IRS/IRC, se existir' },
  taxaRetencao: { ...nn, description: 'Percentagem da retenção (ex.: 25, 23, 11.5), se indicada' },
  aPagar: { ...nn, description: 'Valor a pagar (total menos retenção), se indicado' },
  descricao: { ...sn, description: 'Resumo do que foi comprado/prestado (uma linha)' },
  observacoes: { type: 'array', items: s },
  confianca,
})

const ESQUEMA_PRODUCAO = obj({
  dias: {
    type: 'array',
    items: obj({
      data: { ...s, description: 'AAAA-MM-DD' },
      horas: {
        type: 'array', description: 'Uma entrada por intervalo de hora que aparece na folha, pela ordem',
        items: obj({
          intervalo: { ...s, description: 'Como «8h-9h», «9h-10h», …, «17h-18h»' },
          pecas: { type: ['integer', 'null'], description: 'Peças produzidas nessa hora; null se estiver em branco; 0 se estiver escrito 0' },
          fimModelo: { type: 'boolean', description: 'true se nessa hora a folha marca o fim de um modelo (risco, seta, círculo, «fim», troca de modelo)' },
        }),
      },
      modelos: { ...s, description: 'Modelo(s) feitos nesse dia, como escritos, separados por «/» (ex.: «E26-107-3/E26-107-6»)' },
      totalEscrito: { type: ['integer', 'null'], description: 'Total do dia se estiver escrito na folha (para conferir a soma)' },
      observacoes: { type: 'array', items: s },
      confianca,
    }),
  },
})

const ESQUEMA_PICAGENS = obj({
  pessoas: {
    type: 'array',
    items: obj({
      numero: { ...s, description: 'Número do funcionário no relógio, como impresso' },
      nome: s,
      dias: {
        type: 'array',
        items: obj({
          data: { ...s, description: 'AAAA-MM-DD' },
          picagens: { type: 'array', items: { ...s, description: 'HH:MM' }, description: 'Todas as picagens desse dia pela ordem; vazio se não picou' },
        }),
      },
    }),
  },
})

// ---------------- Resposta sem modo estrito: acertar ao esquema (cópia de src/lib/esquemaJson.ts) ----------------
// ==== INÍCIO ajustarAoEsquema ====
export type EsquemaJson = { type?: string | readonly string[]; properties?: Record<string, EsquemaJson>; items?: EsquemaJson; enum?: readonly unknown[] }

/** Devolve o valor com a forma exata do esquema: só as propriedades do esquema, todas presentes, nos tipos certos.
 *  Num enum, o valor em falta ou desconhecido passa ao ÚLTIMO da lista (o mais prudente: «baixa», «outro»). */
export function ajustarAoEsquema(v: unknown, e: EsquemaJson): unknown {
  const tipos: readonly string[] = Array.isArray(e.type) ? e.type : e.type ? [e.type as string] : []
  const tem = (t: string) => tipos.includes(t)
  const numero = tem('integer') || tem('number')
  if (v === undefined || v === null) {
    if (tem('null')) return null
    if (tem('object')) return ajustarAoEsquema({}, e)
    if (tem('array')) return []
    if (e.enum) return e.enum[e.enum.length - 1]
    if (tem('string')) return ''
    if (numero) return 0
    if (tem('boolean')) return false
    return null
  }
  if (tem('object') && e.properties) {
    if (typeof v !== 'object' || Array.isArray(v)) return tem('null') ? null : ajustarAoEsquema({}, e)
    const o = v as Record<string, unknown>
    return Object.fromEntries(Object.entries(e.properties).map(([k, sub]) => [k, ajustarAoEsquema(o[k], sub)]))
  }
  if (tem('array')) {
    if (!Array.isArray(v)) return tem('null') ? null : []
    return e.items ? v.map((x) => ajustarAoEsquema(x, e.items!)) : v
  }
  if (e.enum) {
    if (e.enum.includes(v)) return v
    const igual = e.enum.find((x) => typeof x === 'string' && typeof v === 'string' && x.toLowerCase() === v.trim().toLowerCase())
    return igual ?? e.enum[e.enum.length - 1]
  }
  if (numero) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.trim().replace(/\s/g, '').replace(',', '.')) : NaN
    if (Number.isFinite(n)) return tem('integer') ? Math.round(n) : n
    return tem('null') ? null : 0
  }
  if (tem('string') && typeof v !== 'string') return typeof v === 'object' ? JSON.stringify(v) : String(v)
  if (tem('boolean') && typeof v !== 'boolean') return v === 'true' || v === 1
  return v
}
// ==== FIM ajustarAoEsquema ====

// ---------------- Sem modo estrito: campo obrigatório em falta → confiança «baixa» ----------------
// O ajustarAoEsquema preenche o que falta com 0/''/false; para não passar por certo um valor inventado, o registo mais
// próximo com «confianca» (a linha, o movimento, a fatura…) desce para «baixa». Devolve quantos campos faltavam.
function marcarEmFalta(v: unknown, e: EsquemaJson, dono: Record<string, unknown> | null = null): number {
  const tipos: readonly string[] = Array.isArray(e.type) ? e.type : e.type ? [e.type as string] : []
  if (tipos.includes('array')) return Array.isArray(v) && e.items ? v.reduce((n: number, x) => n + marcarEmFalta(x, e.items!, dono), 0) : 0
  if (!tipos.includes('object') || !e.properties || !v || typeof v !== 'object' || Array.isArray(v)) return 0
  const o = v as Record<string, unknown>
  const meu = 'confianca' in e.properties ? o : dono
  let n = 0
  for (const [k, sub] of Object.entries(e.properties)) {
    if (k === 'confianca') continue
    const st: readonly string[] = Array.isArray(sub.type) ? sub.type : sub.type ? [sub.type as string] : []
    const aceitaNull = st.includes('null')
    if ((o[k] === undefined || o[k] === null) && !aceitaNull && !st.includes('array')) {
      n++
      if (meu) meu.confianca = 'baixa'
      if (st.includes('object')) n += marcarEmFalta({}, sub, meu)
    } else n += marcarEmFalta(o[k], sub, meu)
  }
  return n
}

// ---------------- Tipo real do ficheiro (cópia de src/lib/tipoFicheiro.ts) ----------------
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

// ---------------- Função ----------------
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const INSTRUCOES = {
  efatura: `És o assistente administrativo de uma empresa portuguesa. Lê a lista «Verificar Faturas» do e-Fatura (Portal das Finanças), impressa em PDF, e extrai TODAS as linhas da tabela de resultados, por ordem, sem saltar nem juntar nenhuma (uma tabela pode continuar na página seguinte).
- Cada linha tem: Setor, Emitente («NIF - Nome», o nome pode ocupar várias linhas: junta-o), «Nº Fatura / ATCUD» (separa o número do ATCUD pelo « / »; o número pode estar partido em duas linhas: junta-o sem espaços a mais), Tipo, Data Emissão, Total, IVA, Base Tributável, Situação.
- Valores em euros como números (127,74 € → 127.74). Notas de crédito com o valor como aparece.
- adquirente: «Bem-vindo(a) <nome>»; NIF se aparecer. dataInicio/dataFim dos critérios de pesquisa. totalIndicado = «Total: N».
- Não inventes linhas; se uma célula não se lê, usa null e confiança baixa.`,
  encomenda: `És o assistente do escritório de uma confeção têxtil portuguesa (Pereira & Cruz).
Lê a encomenda do cliente e extrai TODAS as linhas, sem resumir nem saltar nenhuma.
- As quantidades por tamanho têm de ficar alinhadas com o cabeçalho de tamanhos: uma célula vazia é 0. Usa a posição na coluna, não a ordem dos números.
- Se o documento não tiver colunas de tamanhos, devolve «tamanhos» vazio, «quantidades» vazio e a quantidade total de cada modelo/cor em «total».
- Se a mesma cor aparece em mais de uma linha da mesma referência, mantém as linhas separadas (a aplicação junta-as).
- Secções: se as linhas estão agrupadas debaixo de cabeçalhos (faixas coloridas, normalmente a azul, com o nome do tecido/modelo e às vezes o total da secção, ex.: «0591 STRETCH LINEN - LAVAGEM NORMAL   1265»), cada cabeçalho é um MODELO e as linhas debaixo dele são as cores/referências desse modelo: põe o texto do cabeçalho (sem o total) em «modelo» de cada linha. Nunca juntes linhas de cabeçalhos diferentes. Sem cabeçalhos, «modelo» é null.
- Copia referências, códigos e textos exatamente como estão, mesmo cortados ("...").
- Extrai os totais do próprio documento (por tamanho, peças, valor sem IVA) para a aplicação conferir a leitura.
- Indica a página de cada linha e a confiança (baixa quando a leitura for duvidosa).
- Não inventes: se um campo não existe no documento, devolve null.`,
  techpack: `És o assistente do escritório de uma confeção têxtil portuguesa (Pereira & Cruz).
Lê o tech pack do cliente (pode estar em inglês ou francês, com texto dentro de imagens e etiquetas fotografadas).
Para cada modelo/referência extrai: tecidos (com fornecedor, composição e consumo se existirem), lavagem/tingimento, bordados e estampados (posição, medidas, cor), gola, botões, pespontos, acessórios, cuidados de lavagem, medidas (só se houver tabela) e observações.
- Escreve os valores em português, mantendo referências e nomes comerciais como estão.
- Indica a página de onde veio cada valor e a confiança (baixa quando não tiveres a certeza).
- Pedidos à fábrica (ex.: "find fabric with EA", "possible to produce?") vão para «pedidos», não para os campos.
- Não inventes: o que não estiver no documento fica de fora ou a null.`,
  producao: `És o assistente de uma confeção têxtil portuguesa. Lê a folha de produção escrita à mão (fotografia): para cada dia, as peças feitas em cada hora (8h-9h, 9h-10h, 10h-11h, 11h-12h, 13h-14h, 14h-15h, 15h-16h, 16h-17h e, se existir, 17h-18h), o(s) modelo(s) e o total escrito.
- Lê cada número com cuidado (é letra manuscrita): se tiveres dúvidas, confiança baixa.
- Célula em branco = null; «0» ou traço de zero = 0.
- Marca fimModelo na hora em que a folha indica que um modelo acabou.
- Os códigos de modelo têm normalmente o formato E26-107-3: copia-os como estão escritos.
- Não inventes dias nem valores.`,
  picagens: `És o assistente administrativo de uma confeção têxtil portuguesa. Lê o relatório de picagens do relógio de ponto (PDF) e extrai, para cada funcionário, TODAS as picagens de cada dia, pela ordem.
- Copia as horas exatamente como impressas (HH:MM); não arredondes nem corrijas.
- Dia sem picagens: lista vazia. Não inventes picagens em falta (a aplicação trata disso).
- Número e nome do funcionário como aparecem no relatório.
- Datas em AAAA-MM-DD.`,
  fatura: `És o assistente administrativo de uma empresa portuguesa. Lê o documento de compra (fatura, fatura-recibo, nota de crédito ou recibo verde/ato isolado do Portal das Finanças) e extrai os dados fiscais.
- Copia o número do documento exatamente como impresso.
- NIF só com algarismos. O fornecedor é quem emite; o cliente é a nossa empresa.
- Uma linha de IVA por taxa, com base tributável e valor de IVA; isento = taxa 0 (indica o motivo de isenção se estiver escrito).
- Nos recibos verdes: valor base, IVA (se houver), retenção na fonte de IRS (valor e taxa) e o valor a pagar; a data de vencimento é a data indicada para pagamento (se não existir, null).
- Não inventes: se um campo não está no documento, devolve null.`,
  extrato: `És o assistente administrativo de uma empresa portuguesa. Lê o extrato bancário e extrai TODOS os movimentos, pela ordem do extrato, sem resumir nem saltar nenhum (incluindo comissões, impostos do selo e despesas bancárias).
- Débitos/saídas ficam com valor NEGATIVO; créditos/entradas com valor POSITIVO. Confirma o sinal pelas colunas Débito/Crédito ou pela evolução do saldo.
- Copia o descritivo exatamente como está (sem traduzir nem corrigir).
- Datas em AAAA-MM-DD. Se o extrato só tem dia/mês, usa o ano do período do extrato.
- Extrai o saldo inicial e o saldo final do período para a aplicação conferir a soma dos movimentos.
- Indica a página de cada movimento e a confiança (baixa quando a leitura for duvidosa).
- Não inventes: o que não estiver no extrato fica a null.`,
} as const

/** Texto de um ficheiro CSV/TXT: UTF-8 ou, se não for válido, Windows-1252 (extratos da CGD, Montepio…). */
function textoCsv(bytes: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
}
/** Texto de uma folha de cálculo (.xlsx/.xls): cada folha em CSV com «;». */
function textoFolha(bytes: Uint8Array): string {
  const wb = XLSX.read(bytes, { type: 'array', cellDates: true })
  return wb.SheetNames.map((n) => `### Folha ${n}\n${XLSX.utils.sheet_to_csv(wb.Sheets[n], { FS: ';', dateNF: 'yyyy-mm-dd' })}`).join('\n\n')
}

/** Texto de um documento Word (.docx): parágrafos e células de tabela separados. */
function textoDocx(bytes: Uint8Array): string {
  const ficheiros = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' })
  const xml = ficheiros['word/document.xml']
  if (!xml) throw new Error('O ficheiro Word não tem conteúdo legível.')
  return strFromU8(xml)
    .replace(/<w:tab\/>/g, '\t').replace(/<\/w:tc>/g, ' | ').replace(/<\/w:tr>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
}

let cliente: AnthropicVertex | null = null
function claude() {
  if (cliente) return cliente
  const json = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON')
  if (!json) throw new Error('Falta o segredo GOOGLE_SERVICE_ACCOUNT_JSON.')
  const credenciais = JSON.parse(json)
  cliente = new AnthropicVertex({
    region: Deno.env.get('VERTEX_REGION') ?? 'eu',
    projectId: credenciais.project_id,
    googleAuth: new GoogleAuth({ credentials: credenciais, scopes: ['https://www.googleapis.com/auth/cloud-platform'] }),
  })
  return cliente
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return resposta({ erro: 'Método não permitido' }, 405)
  const inicio = Date.now()

  try {
    // só utilizadores com sessão iniciada na aplicação (não depende da opção «Verify JWT»)
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
    if (!token) return resposta({ erro: 'Sessão necessária.' }, 401)
    const chave = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, chave, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: quem, error: eSessao } = await supabase.auth.getUser(token)
    if (eSessao || !quem.user) return resposta({ erro: 'Sessão inválida ou expirada. Volte a entrar na aplicação.' }, 401)

    const { caminho, tipo, contexto } = await req.json() as { caminho: string; tipo: 'encomenda' | 'techpack' | 'extrato' | 'fatura' | 'producao' | 'picagens' | 'efatura'; contexto?: string }
    if (!caminho || !['encomenda', 'techpack', 'extrato', 'fatura', 'producao', 'picagens', 'efatura'].includes(tipo)) return resposta({ erro: 'Pedido inválido' }, 400)
    // perfil «producao» (só a Produção diária): só lê folhas de produção
    const { data: perfil } = await supabase.from('perfis').select('ativo,papel').eq('id', quem.user.id).maybeSingle()
    if (!perfil?.ativo) return resposta({ erro: 'Utilizador sem acesso.' }, 403)
    if (perfil.papel === 'producao' && tipo !== 'producao') return resposta({ erro: 'Este utilizador só tem acesso à Produção diária.' }, 403)
    if (/\.doc$/i.test(caminho)) return resposta({ erro: 'Ficheiros .doc antigos não são suportados: guarde o extrato como .docx ou PDF.' }, 422)

    // descarregar o ficheiro com a sessão de quem pediu (respeita as regras de acesso)
    const { data: ficheiro, error } = await supabase.storage.from('documentos').download(caminho)
    if (error || !ficheiro) return resposta({ erro: 'Não consegui abrir o ficheiro guardado.' }, 404)

    const bytes = new Uint8Array(await ficheiro.arrayBuffer())
    const ehWord = /\.docx$/i.test(caminho) || ficheiro.type.includes('wordprocessingml')
    const ehCsv = /\.(csv|txt)$/i.test(caminho) || /text\/(csv|plain)/.test(ficheiro.type)
    const ehFolha = /\.(xlsx|xls)$/i.test(caminho) || /spreadsheetml|ms-excel/.test(ficheiro.type)
    // pelo conteúdo: os anexos de email vêm muitas vezes como «application/octet-stream»
    const tipoFicheiro = ehWord || ehCsv || ehFolha ? null : tipoPorConteudo(bytes, caminho)
    if (!ehWord && !ehCsv && !ehFolha && !tipoFicheiro) return resposta({ erro: 'Formato de ficheiro não suportado: use PDF, JPG, PNG, GIF ou WebP (ou Word/Excel/CSV).' }, 422)
    const bloco = ehWord
      ? { type: 'text' as const, text: `Conteúdo do documento Word (tabelas com colunas separadas por «|»):\n\n${textoDocx(bytes)}` }
      : ehCsv
        ? { type: 'text' as const, text: `Conteúdo do ficheiro CSV (números em formato português: 1.234,56):\n\n${textoCsv(bytes)}` }
      : ehFolha
        ? { type: 'text' as const, text: `Conteúdo da folha de cálculo (colunas separadas por «;»):\n\n${textoFolha(bytes)}` }
      : tipoFicheiro === 'application/pdf'
        ? { type: 'document' as const, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: encodeBase64(bytes) } }
        : { type: 'image' as const, source: { type: 'base64' as const, media_type: tipoFicheiro as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp', data: encodeBase64(bytes) } }

    const esquema = tipo === 'efatura' ? ESQUEMA_EFATURA : tipo === 'encomenda' ? ESQUEMA_ENCOMENDA : tipo === 'extrato' ? ESQUEMA_EXTRATO : tipo === 'fatura' ? ESQUEMA_FATURA : tipo === 'producao' ? ESQUEMA_PRODUCAO : tipo === 'picagens' ? ESQUEMA_PICAGENS : ESQUEMA_TECHPACK
    const pedido = `Extrai os dados deste ${tipo === 'efatura' ? 'documento (lista «Verificar Faturas» do e-Fatura)' : tipo === 'encomenda' ? 'documento de encomenda' : tipo === 'extrato' ? 'extrato bancário' : tipo === 'fatura' ? 'documento de compra' : tipo === 'producao' ? 'folha de produção' : tipo === 'picagens' ? 'relatório de picagens' : 'tech pack'}.${contexto ? `\nContexto: ${contexto}` : ''}`

    const leitor = (Deno.env.get('LEITOR_IA') || 'openrouter').trim().toLowerCase()
    if (leitor === 'vertex') {
      const stream = claude().messages.stream({
        model: Deno.env.get('CLAUDE_MODEL') ?? 'claude-opus-5-5',
        max_tokens: 32000,
        system: INSTRUCOES[tipo],
        output_config: { effort: 'high', format: { type: 'json_schema', schema: esquema } },
        messages: [{ role: 'user', content: [bloco, { type: 'text', text: pedido }] }],
      })
      const msg = await stream.finalMessage()
      if (msg.stop_reason === 'refusal') return resposta({ erro: 'A IA recusou ler este documento.' }, 422)
      if (msg.stop_reason === 'max_tokens') return resposta({ erro: 'O documento é demasiado grande para uma leitura. Divida-o em partes.' }, 422)
      const texto = msg.content.find((b) => b.type === 'text')
      if (!texto || texto.type !== 'text') return resposta({ erro: 'A IA não devolveu dados.' }, 502)
      return resposta({ ok: true, tipo, dados: JSON.parse(texto.text), modelo: msg.model, uso: { entrada: msg.usage.input_tokens, saida: msg.usage.output_tokens } })
    }

    // ---- OpenRouter (omissão) ----
    const chaveOR = Deno.env.get('OPENROUTER_API_KEY')
    if (!chaveOR) return resposta({ erro: 'Falta o segredo OPENROUTER_API_KEY (Supabase → Edge Functions → Secrets).' }, 500)
    const parte = bloco.type === 'text'
      ? { type: 'text', text: bloco.text }
      : bloco.type === 'document'
        ? { type: 'file', file: { filename: caminho.split('/').pop() || 'documento.pdf', file_data: `data:application/pdf;base64,${bloco.source.data}` } }
        : { type: 'image_url', image_url: { url: `data:${bloco.source.media_type};base64,${bloco.source.data}` } }
    const base = (Deno.env.get('OPENROUTER_URL') || 'https://openrouter.ai/api/v1').replace(/\/+$/, '')
    const modelo = Deno.env.get('OPENROUTER_MODELO') || 'anthropic/claude-opus-5.5'
    const motorPdf = Deno.env.get('OPENROUTER_PDF') || 'native'
    const ordem = (Deno.env.get('OPENROUTER_FORNECEDORES') || 'anthropic,claude-on-aws,azure,amazon-bedrock').split(',').map((x) => x.trim()).filter(Boolean)
    // Sem modo estrito (os esquemas grandes dão «compiled grammar is too large»): o esquema vai nas instruções.
    const sistema = `${INSTRUCOES[tipo]}

Responde APENAS com um objeto JSON (sem texto antes ou depois, sem blocos de código) que cumpra exatamente este JSON Schema (todos os campos presentes; null quando não existe):
${JSON.stringify(esquema)}`
    type Corpo = { choices?: { message?: { content?: string }; finish_reason?: string }[]; model?: string; provider?: string
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number }
      error?: { message?: string; code?: number; metadata?: { provider_name?: string; raw?: unknown } } }
    // a Edge Function tem ~150 s: cada pedido usa só o tempo que resta (com margem) e não se repete sem tempo
    const limite = inicio + 140_000
    const resta = () => limite - Date.now()
    const pedir = async (pdf: string) => {
      const r = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        signal: AbortSignal.timeout(Math.max(1000, resta())),
        headers: { Authorization: `Bearer ${chaveOR}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://pereirasproject.netlify.app', 'X-Title': "Pereira's Project" },
        body: JSON.stringify({
          model: modelo, max_tokens: 32000,
          messages: [{ role: 'system', content: sistema }, { role: 'user', content: [parte, { type: 'text', text: pedido }] }],
          response_format: { type: 'json_object' },
          plugins: [{ id: 'file-parser', pdf: { engine: pdf } }, { id: 'response-healing' }],
          provider: { order: ordem, only: ordem, data_collection: 'deny', ...(Deno.env.get('OPENROUTER_ZDR') === '1' ? { zdr: true } : {}) },
        }),
      })
      const corpo = await r.json().catch(() => ({})) as Corpo
      if (!r.ok || corpo.error) console.log('ler-documento: OpenRouter', r.status, pdf, corpo.error?.message, corpo.error?.metadata?.provider_name ?? '', JSON.stringify(corpo.error?.metadata?.raw ?? '').slice(0, 600))
      return { r, corpo }
    }
    type Res = { r: Response; corpo: Corpo }
    const codigo = (x: Res) => x.corpo.error?.code ?? x.r.status
    const falhou = (x: Res) => !x.r.ok || !!x.corpo.error
    const tentar = async (pdf: string) => {
      try { return await pedir(pdf) } catch (e) {
        if (e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError')) return null
        throw e
      }
    }
    const semTempo = () => resposta({ erro: 'A leitura demorou demasiado. Tente outra vez; se voltar a acontecer, divida o documento em partes.' }, 504)
    let res = await tentar(motorPdf)
    if (!res) return semTempo()
    // limite de pedidos: espera um pouco e tenta outra vez (uma vez, se houver tempo)
    if (falhou(res) && codigo(res) === 429 && resta() > 60_000) {
      await new Promise((ok) => setTimeout(ok, 8000))
      res = await tentar(motorPdf); if (!res) return semTempo()
    }
    // fornecedor recusou o PDF: OCR Mistral só se ligado (OPENROUTER_OCR=1), fora de extratos, faturas e picagens
    // (o OCR sai dos fornecedores da lista «only»; esses documentos têm IBAN, NIF e nomes de trabalhadores)
    let notaOcr = false
    const ocrPermitido = Deno.env.get('OPENROUTER_OCR') === '1' && !['extrato', 'fatura', 'picagens', 'efatura'].includes(tipo)
    if (falhou(res) && [400, 413, 415, 422].includes(codigo(res)) && bloco.type === 'document' && motorPdf === 'native' && ocrPermitido && resta() > 60_000) {
      const r2 = await tentar('mistral-ocr'); if (!r2) return semTempo()
      res = r2; notaOcr = !falhou(res)
    }
    if (falhou(res)) {
      const { r, corpo } = res
      const raw = corpo.error?.metadata?.raw
      const det = raw ? (typeof raw === 'string' ? raw : JSON.stringify(raw)).match(/"message"\s*:\s*"([^"]+)"/)?.[1] ?? '' : ''
      const msg = `${corpo.error?.message ?? `HTTP ${r.status}`}${corpo.error?.metadata?.provider_name ? ` (${corpo.error.metadata.provider_name}${det ? `: ${det}` : ''})` : ''}`
      const c = codigo(res)
      const dica = c === 401 ? ' Confirme a chave OPENROUTER_API_KEY.' : c === 402 ? ' Sem crédito na conta OpenRouter.' : c === 429 ? ' Limite de pedidos: tente daqui a um minuto.' : c === 413 || /entity too large|payload too large|request too large/i.test(msg) ? ' O ficheiro é grande demais para um só pedido.' : /no endpoints|require/i.test(msg) ? ' Nenhum fornecedor do modelo aceita este pedido sem recolha de dados: experimente outro OPENROUTER_MODELO.' : ''
      return resposta({ erro: `OpenRouter: ${msg}.${dica}` }, c === 429 ? 429 : 502)
    }
    const { corpo } = res
    const fim = corpo.choices?.[0]?.finish_reason
    if (fim === 'length') return resposta({ erro: 'O documento é demasiado grande para uma leitura. Divida-o em partes.' }, 422)
    const texto = corpo.choices?.[0]?.message?.content ?? ''
    let dados: unknown
    let emFalta = 0
    try {
      // a IA pode embrulhar o JSON em texto ou num bloco de código: fica só o objeto
      const limpo = texto.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '')
      const i = limpo.indexOf('{'), j = limpo.lastIndexOf('}')
      const bruto = JSON.parse(i >= 0 && j > i ? limpo.slice(i, j + 1) : limpo)
      emFalta = marcarEmFalta(bruto, esquema as unknown as EsquemaJson)
      dados = ajustarAoEsquema(bruto, esquema as unknown as EsquemaJson)
    } catch {
      return resposta({ erro: `A resposta da IA não é JSON válido (${fim ?? 'sem motivo'}). Tente outra vez.` }, 502)
    }
    return resposta({
      ok: true, tipo, dados,
      modelo: corpo.model ?? modelo,
      fornecedor: corpo.provider ?? null,
      nota: [notaOcr ? 'PDF lido por OCR (Mistral): o fornecedor não aceitou o PDF diretamente.' : '', emFalta ? `${emFalta} campo(s) não vieram na leitura: ficaram com confiança baixa, a confirmar.` : ''].filter(Boolean).join(' ') || null,
      uso: { entrada: corpo.usage?.prompt_tokens ?? 0, saida: corpo.usage?.completion_tokens ?? 0, custo: corpo.usage?.cost ?? null },
    })
  } catch (e) {
    console.error(e)
    return resposta({ erro: e instanceof Error ? e.message : String(e) }, 500)
  }
})
