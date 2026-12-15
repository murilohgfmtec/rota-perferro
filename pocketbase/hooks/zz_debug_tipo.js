/// <reference path="../pb_data/types.d.ts" />

// PLACEHOLDER — NAO E HOOK ATIVO.
//
// Este arquivo existiu como debug temporario em 15/12/2026 (descobrir como o
// campo `itens` chegava num update). Foi apagado e o QA da versao publicada
// acusou "Hook pocketbase/hooks/zz_debug_tipo.js: file not found on pod",
// porque a versao em producao guarda referencia ao arquivo.
//
// A licao: NUNCA apagar arquivo de hook que ja foi publicado. Deixar assim, so
// comentario, sem nenhum onRecord* nem routerAdd — o pod encontra o arquivo e
// nao registra nada.
//
// O que ele descobriu (e que a correcao usa): em `onRecordUpdateRequest`,
// `e.requestInfo().body.itens` NAO e confiavel para campo `json` — a protecao
// certa le `e.record` e compara com o registro do banco.
