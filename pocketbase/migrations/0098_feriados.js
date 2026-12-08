/// <reference path="../pb_data/types.d.ts" />

/**
 * FERIADOS NO SERVIDOR (08/12/2026).
 *
 * PEDIDO DO DONO: "Precisa contar sim feriados".
 *
 * POR QUE UMA CÓPIA AQUI
 * A lista já existe em `src/lib/feriados.ts`, mas ela roda no NAVEGADOR. Quem
 * calcula a fila de produção e de serviço é o servidor (hooks), e o motor de
 * hooks do PocketBase não importa módulo do frontend. Então a mesma regra vive
 * aqui, calculada — não escrita à mão:
 *
 *  - feriados FIXOS em tabela;
 *  - móveis pela PÁSCOA (Meeus/Jones/Butcher): Carnaval −48/−47, Cinzas −46,
 *    Paixão −2, Corpus Christi +60.
 *
 * Assim vale para qualquer ano, sem ninguém editar lista.
 *
 * O QUE CONTA COMO DIA PARADO — e isto é decisão de negócio, não preguiça:
 *  - FERIADO NACIONAL: não se fabrica e não se instala. Todo mundo fecha.
 *  - PONTO FACULTATIVO (Carnaval, Corpus Christi, Cinzas): a Perferro atende
 *    cliente que está aberto — o comércio trabalha. Marcá-lo como parado faria
 *    o sistema empurrar serviço sem necessidade e o cliente esperar mais.
 *    Fica como dia ÚTIL.
 *  - SÁBADO E DOMINGO: já estavam fora antes (não é dia de fábrica nem de
 *    instalação).
 *
 * A regra é a mesma do arquivo do frontend, de propósito: duas verdades sobre
 * feriado fariam o calendário e a fila discordarem.
 */
migrate(
  (app) => {
    const col = new Collection({
      name: 'feriados',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.role = 'admin'",
      updateRule: "@request.auth.role = 'admin'",
      deleteRule: "@request.auth.role = 'admin'",
      fields: [
        { name: 'data', type: 'text', required: true },
        { name: 'nome', type: 'text', required: false },
        {
          name: 'tipo',
          type: 'select',
          required: false,
          maxSelect: 1,
          values: ['nacional', 'facultativo'],
        },
        { name: 'base', type: 'text', required: false },
        { name: 'ano', type: 'number', required: false },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_feriado_data ON feriados (data)',
        'CREATE INDEX idx_feriado_ano ON feriados (ano)',
      ],
    })
    app.save(col)

    // ---------- gera a tabela para os anos em uso ----------
    //
    // 2026 a 2028 cobre o planejamento atual com folga. O cálculo é anual e
    // determinístico: rodar de novo atualiza (upsert), sem duplicar.
    const anos = [2026, 2027, 2028]
    for (let i = 0; i < anos.length; i++) {
      const ano = anos[i]

      // Páscoa — Meeus/Jones/Butcher.
      const a = ano % 19
      const b = Math.floor(ano / 100)
      const c = ano % 100
      const d = Math.floor(b / 4)
      const e2 = b % 4
      const f = Math.floor((b + 8) / 25)
      const g = Math.floor((b - f + 1) / 3)
      const h = (19 * a + b - d - g + 15) % 30
      const ii = Math.floor(c / 4)
      const k = c % 4
      const l = (32 + 2 * e2 + 2 * ii - h - k) % 7
      const m = Math.floor((a + 11 * h + 22 * l) / 451)
      const mesP = Math.floor((h + l - 7 * m + 114) / 31)
      const diaP = ((h + l - 7 * m + 114) % 31) + 1
      const pascoaMs = Date.UTC(ano, mesP - 1, diaP)

      const isoDe = function (ms) {
        const dt = new Date(ms)
        return (
          dt.getUTCFullYear() +
          '-' +
          String(dt.getUTCMonth() + 1).padStart(2, '0') +
          '-' +
          String(dt.getUTCDate()).padStart(2, '0')
        )
      }

      const lista = [
        [ano + '-01-01', 'Confraternização Universal', 'nacional', 'Lei 662/1949'],
        [ano + '-04-21', 'Tiradentes', 'nacional', 'Lei 10.607/2002'],
        [ano + '-05-01', 'Dia do Trabalho', 'nacional', 'Lei 662/1949'],
        [ano + '-09-07', 'Independência do Brasil', 'nacional', 'Lei 662/1949'],
        [ano + '-10-12', 'Nossa Senhora Aparecida', 'nacional', 'Lei 6.802/1980'],
        [ano + '-11-02', 'Finados', 'nacional', 'Lei 10.607/2002'],
        [ano + '-11-15', 'Proclamação da República', 'nacional', 'Lei 662/1949'],
        [ano + '-11-20', 'Consciência Negra', 'nacional', 'Lei 14.759/2023'],
        [ano + '-12-25', 'Natal', 'nacional', 'Lei 662/1949'],
        [isoDe(pascoaMs - 2 * 86400000), 'Paixão de Cristo', 'nacional', 'Lei 9.093/1995'],
        [isoDe(pascoaMs - 48 * 86400000), 'Carnaval (segunda)', 'facultativo', 'Portaria MGI'],
        [isoDe(pascoaMs - 47 * 86400000), 'Carnaval (terça)', 'facultativo', 'Portaria MGI'],
        [isoDe(pascoaMs - 46 * 86400000), 'Quarta-feira de Cinzas', 'facultativo', 'Portaria MGI'],
        [isoDe(pascoaMs + 60 * 86400000), 'Corpus Christi', 'facultativo', 'Portaria MGI'],
      ]

      for (let j = 0; j < lista.length; j++) {
        const linha = lista[j]
        let existe = null
        try {
          existe = app.findFirstRecordByFilter('feriados', 'data = {:d}', { d: linha[0] })
        } catch (_) {
          existe = null
        }
        const rec = existe || new Record(col)
        rec.set('data', linha[0])
        rec.set('nome', linha[1])
        rec.set('tipo', linha[2])
        rec.set('base', linha[3])
        rec.set('ano', ano)
        app.save(rec)
      }
    }
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('feriados'))
    } catch (_) {}
  },
)
