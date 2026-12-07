# Rentabilidade da produção e avanço das encomendas

Página **Fichas de produção → Rentabilidade** (`src/pages/Rentabilidade.tsx`, lógica em `src/lib/rentabilidade.ts`,
leitura da folha em `lerAnoComCores` de `src/lib/producao.ts`). Só para quem tem acesso total (o perfil «producao» não a vê).

## De onde vêm os números

- **Peças por dia e por hora** e **modelo(s)**: folha Google « É ESTE!!! Produção2026», folhas de janeiro até ao mês atual,
  lida no clique com a conta Google do administrador (valores **e cores**).
- **Dias com vários modelos** («BLIZZARD/ BORABORI»): as horas até à célula a laranja (fim de modelo) são do 1.º modelo,
  as seguintes do 2.º, e assim por diante. Se faltarem laranjas, reparte por igual e marca «a confirmar» (?).
- **Associação** (uma vez por nome escrito na folha, serve para todos os dias e meses): modelo da encomenda e ficha de custo.
  A aplicação sugere os modelos parecidos (nome, ref. do cliente, ref. das cores, números). Nomes escritos de maneiras
  diferentes («JN40075», «JN 40075») podem apontar para o mesmo modelo: as peças somam-se.
- **€ por peça de corte e confeção**: soma das linhas da P&C na ficha de custo associada (corte, confeção, revista…),
  ou valor escrito à mão (sobrepõe-se ao da ficha).
- **Custo da fábrica**: custo mensal escrito na página ÷ dias úteis do mês (sem fins de semana nem feriados nacionais).
- **Minutos por peça** = (peças do modelo ÷ peças do dia) × pessoas na linha × minutos por pessoa e dia ÷ peças.
  **€ por minuto** do modelo compara-se com o custo de um minuto da linha (verde = paga-se; vermelho = não).

Configuração guardada em `documentos/configuracao/rentabilidade` (custo mensal, pessoas, minutos por dia, associações).
A regra de segurança só deixa ler esta configuração a quem tem acesso total.

## Avanço das encomendas

Para cada modelo de encomenda associado: encomendadas (quantidades da encomenda), confecionadas (soma da folha),
faltam, ritmo (média dos últimos 5 dias com peças desse modelo), fim previsto (dias úteis a partir de hoje) e comparação
com o prazo da **Confeção** da encomenda (ou a data de entrega). «Atrasa N dias úteis» quando o fim previsto passa o prazo.

## O que não faz (ainda)

- Não altera as quantidades confecionadas das fichas (a folha não diz os tamanhos nem as cores).
- Os avisos de atraso aparecem só nesta página (não ainda no Painel nem nos Prazos).
- Não escreve no Excel PLAN_RENT.

## Voltar atrás

A página só lê a folha Google. As associações e os custos apagam-se apagando o documento
`configuracao/rentabilidade` no Supabase (Table Editor → documentos).
