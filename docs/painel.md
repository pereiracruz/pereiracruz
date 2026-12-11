# Painel e erros inesperados

## Para fazer (Painel)
`src/lib/tarefas.ts` (`tarefasDoDia`) junta o que precisa de atenção hoje, cada assunto com ligação à página certa
(uma só encomenda → abre essa encomenda no separador certo; várias → a lista):

| Nível | Assunto | Vai para |
|---|---|---|
| urgente (vermelho) | Encomendas com entrega ou etapa atrasada | Prazos |
| atenção (âmbar) | Entrega ou etapa nos próximos 7 dias · emails de encomendas por tratar · materiais por encomendar · dias de produção por introduzir · cópia de segurança com mais de 8 dias | Prazos · Emails · Compras · Dias não criados · Cópias |
| normal (azul) | Fichas por aprovar · faturas recebidas por conferir · pedidos de preço por email · orçamentos por validar | Encomendas · Faturas · Emails de pedidos · Pedidos |

Os emails só contam com servidor. Encomendas concluídas não contam. Sem nada: «Está tudo em dia».
Os dias de produção por introduzir (dias úteis sem peças na folha Google, como em «Dias não criados») são lidos pelo
servidor (função `folha-producao`, sem janela do Google) em `src/components/useDiasProducaoEmFalta.ts` e guardados
2 horas na sessão do browser. Sem servidor, função por publicar ou folha não partilhada, a tarefa simplesmente não aparece.

## Erros inesperados
`src/components/ErroPagina.tsx`: em vez de a aplicação ficar em branco, mostra «Algo correu mal nesta página»
com «Recarregar» e «Voltar ao Painel», e grava «Erro numa página» no registo de atividade.
- À volta de cada página (`Layout.tsx`, muda ao mudar de página): o menu continua a funcionar.
- À volta da aplicação inteira (`main.tsx`): para erros fora das páginas (ex.: no menu).
