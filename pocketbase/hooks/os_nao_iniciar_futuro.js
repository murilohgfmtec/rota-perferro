/// <reference path="../pb_data/types.d.ts" />

/**
 * INICIAR OS DE DIA FUTURO — TRAVA REMOVIDA (02/12/2026).
 *
 * O dono pediu: "retirar a trava de iniciar apenas OS do dia, agora o técnico
 * pode iniciar uma OS futura".
 *
 * HISTÓRICO: esta trava nasceu em 26/11/2026 com o pedido oposto ("o sistema
 * não deveria deixar dar início a uma OS em um dia no futuro"). Ficou no
 * SERVIDOR de propósito, porque esconder o botão na tela não é regra — link
 * direto, histórico do navegador e o assistente chegariam ao mesmo estado.
 *
 * POR QUE AGORA SÓ O COMENTÁRIO FICA: regra de negócio que mudou. O técnico tem
 * motivo legítimo para começar antes — cliente liberou o local, material
 * chegou adiantado, viagem antecipada. Antes a saída era "altere a data da OS
 * para hoje", o que reescrevia a agenda e escondia o adiantamento de quem
 * acompanha o cronograma.
 *
 * O QUE **NÃO** FOI REMOVIDO: `os_atrasadas.js` continua marcando como atrasada
 * a OS iniciada cujo dia passou. Antecipar não muda a regra do atraso.
 *
 * ESTE ARQUIVO NÃO REGISTRA MAIS NENHUM HOOK. Foi mantido em vez de apagado
 * porque a documentação da decisão importa: quem ler o histórico do projeto vai
 * encontrar a regra e a data em que ela deixou de valer.
 */
