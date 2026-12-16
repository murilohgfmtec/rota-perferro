/// <reference path="../pb_data/types.d.ts" />

/**
 * CONSERTO APAGÁVEL — a ciência deixa de travar a exclusão (16/12/2026).
 *
 * RELATO DO DONO: "Tentei apagar e não funcionou, apareceu um erro em inglês...
 * veja o porque não consigo apagar a OS de concerto."
 *
 * CAUSA MEDIDA: o erro do banco era
 *   "Failed to delete record. Make sure that the record is not part of a
 *    required relation reference."
 *
 * `conserto_ciencia.conserto_id` é uma relação **obrigatória** (`required: true`)
 * e **sem cascata** (`cascadeDelete: false`). Isso significa: enquanto existir
 * UMA linha de ciência apontando para o conserto, o banco recusa apagar o
 * conserto — porque apagar deixaria aquela linha apontando para nada.
 *
 * Pior: eu tinha concluído que a tabela estava vazia porque a consulta devolvia
 * zero. **A tabela não estava vazia — a regra de leitura é
 * `usuario_id = @request.auth.id`**, então cada pessoa só vê a própria ciência.
 * Consultando como admin, eu via apenas as linhas do admin (nenhuma). Erro de
 * leitura minha, não do banco.
 *
 * A CORREÇÃO É DE MODELO, não de contorno:
 *   - `cascadeDelete: true` em `conserto_ciencia.conserto_id` — quando o
 *     conserto sai, as ciências dele saem junto. É o comportamento correto: a
 *     ciência não tem vida própria, ela existe PARA o conserto.
 *   - `cascadeDelete: true` também em `usuario_id`: usuário apagado não deve
 *     deixar ciência órfã (e hoje isso travaria a exclusão do usuário).
 *
 * POR QUE NÃO APAGAR AS LINHAS À MÃO: seria remédio para um caso e o problema
 * voltaria na próxima ordem aberta. A cascata resolve para sempre.
 *
 * ⚠ Efeito colateral esperado e desejado: apagar um conserto apaga o histórico
 * de "quem já viu" dele. Não faz falta — sem o conserto, o aviso não existe.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('conserto_ciencia')
    for (let i = 0; i < col.fields.length; i++) {
      const f = col.fields[i]
      if (f.name === 'conserto_id') {
        f.cascadeDelete = true
      }
      if (f.name === 'usuario_id') {
        f.cascadeDelete = true
      }
    }
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('conserto_ciencia')
    for (let i = 0; i < col.fields.length; i++) {
      const f = col.fields[i]
      if (f.name === 'conserto_id' || f.name === 'usuario_id') {
        f.cascadeDelete = false
      }
    }
    app.save(col)
  },
)
