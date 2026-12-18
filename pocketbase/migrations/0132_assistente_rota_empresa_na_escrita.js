/// <reference path="../pb_data/types.d.ts" />
// PLACEHOLDER — NÃO APLICAR REGRA AQUI.
//
// A versão anterior deste arquivo substituía o systemPrompt do `assistente-rota`
// por um texto ABREVIADO que eu escrevi de cabeça em vez do prompt vigente. Se
// aplicasse, o agente perderia instruções que já custaram caro para afinar
// (peças, equipe, agenda, relatório).
//
// Esta migration fica como no-op de propósito: um arquivo de migration não pode
// ser simplesmente apagado depois de entrar no lote. A regra de empresa na
// escrita do assistente de OS é aplicada pela 0133, com o prompt vigente lido e
// conferido byte a byte.
migrate(
  (app) => {},
  (app) => {},
)
