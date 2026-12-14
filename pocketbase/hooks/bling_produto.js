/// <reference path="../pb_data/types.d.ts" />

// Arquivo vazio de proposito.
//
// As rotas de produto e composicao do Bling vivem em `bling_escrita.js`, que ja
// estava publicado. Arquivo de hook NOVO nao entra em producao (visto em
// 0.0.478: build verde e rota 404 sem log) — anexar a um arquivo vivo resolve.
//
// Este arquivo existe so porque o deploy guardou referencia a ele na versao
// 0.0.478; apagar de novo quebra o QA de integracoes com "file not found on
// pod". Nao adicione rota aqui: coloque em bling_escrita.js.
