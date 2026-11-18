/**
 * Feriados nacionais brasileiros — usados para o técnico não agendar serviço
 * em dia que o cliente não abre.
 *
 * Decisão importante: separamos FERIADO NACIONAL de PONTO FACULTATIVO.
 *  - Feriado nacional vale para todo mundo, inclusive empresa privada.
 *  - Ponto facultativo (Carnaval, Corpus Christi, vésperas) é dispensa do
 *    serviço público federal; o comércio pode abrir normalmente.
 * Misturar os dois faria o sistema bloquear dias em que o cliente atende —
 * e o técnico deixaria de visitar um cliente que estava esperando.
 *
 * Os feriados móveis são calculados pela Páscoa, não escritos à mão: assim o
 * calendário continua certo em qualquer ano, sem manutenção.
 *
 * Conferido contra a Portaria MGI nº 11.460/2025 (calendário oficial de 2026):
 * Páscoa 2026 em 05/04 → Carnaval 16 e 17/02, Cinzas 18/02, Paixão 03/04,
 * Corpus Christi 04/06 — todos batem.
 */

export type TipoFeriado = 'nacional' | 'facultativo'

export interface Feriado {
  /** YYYY-MM-DD */
  data: string
  nome: string
  tipo: TipoFeriado
  /** Ex.: "Lei 662/1949", "Portaria MGI 11.460/2025" */
  base?: string
}

/** Algoritmo de Meeus/Jones/Butcher — domingo de Páscoa do ano. */
function domingoDePascoa(ano: number): Date {
  const a = ano % 19
  const b = Math.floor(ano / 100)
  const c = ano % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31)
  const dia = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(ano, mes - 1, dia)
}

/** YYYY-MM-DD sem depender de fuso (evita o dia anterior em UTC-3). */
function paraIso(d: Date): string {
  const ano = d.getFullYear()
  const mes = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${ano}-${mes}-${dia}`
}

function somarDias(base: Date, dias: number): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate())
  d.setDate(d.getDate() + dias)
  return d
}

/**
 * Feriados de um ano, nacionais e pontos facultativos federais.
 * `incluirFacultativos` controla se Carnaval/Corpus Christi entram na lista.
 */
export function feriadosDoAno(ano: number, incluirFacultativos = true): Feriado[] {
  const pascoa = domingoDePascoa(ano)
  const lista: Feriado[] = []

  const fixos: Array<[string, string, string]> = [
    [`${ano}-01-01`, 'Confraternização Universal', 'Lei 662/1949'],
    [`${ano}-04-21`, 'Tiradentes', 'Lei 10.607/2002'],
    [`${ano}-05-01`, 'Dia do Trabalho', 'Lei 662/1949'],
    [`${ano}-09-07`, 'Independência do Brasil', 'Lei 662/1949'],
    [`${ano}-10-12`, 'Nossa Senhora Aparecida', 'Lei 6.802/1980'],
    [`${ano}-11-02`, 'Finados', 'Lei 10.607/2002'],
    [`${ano}-11-15`, 'Proclamação da República', 'Lei 662/1949'],
    [`${ano}-11-20`, 'Consciência Negra', 'Lei 14.759/2023'],
    [`${ano}-12-25`, 'Natal', 'Lei 662/1949'],
  ]
  for (const [data, nome, base] of fixos) {
    lista.push({ data, nome, tipo: 'nacional', base })
  }

  // Paixão de Cristo é feriado em todo o país na prática (sexta antes da Páscoa).
  lista.push({
    data: paraIso(somarDias(pascoa, -2)),
    nome: 'Paixão de Cristo',
    tipo: 'nacional',
    base: 'Lei 9.093/1995',
  })

  if (incluirFacultativos) {
    const facultativos: Array<[number, string]> = [
      [-48, 'Carnaval (segunda)'],
      [-47, 'Carnaval (terça)'],
      [-46, 'Quarta-feira de Cinzas'],
      [60, 'Corpus Christi'],
    ]
    for (const [deslocamento, nome] of facultativos) {
      lista.push({
        data: paraIso(somarDias(pascoa, deslocamento)),
        nome,
        tipo: 'facultativo',
        base: 'Portaria MGI (calendário anual)',
      })
    }
  }

  return lista.sort((a, b) => a.data.localeCompare(b.data))
}

/** Índice por data (YYYY-MM-DD) para consulta rápida no calendário. */
export function mapaDeFeriados(ano: number): Record<string, Feriado> {
  const mapa: Record<string, Feriado> = {}
  for (const f of feriadosDoAno(ano)) mapa[f.data] = f
  return mapa
}

/** O feriado daquela data, se houver. */
export function feriadoEm(dataIso: string): Feriado | null {
  const ano = Number(dataIso.slice(0, 4))
  if (!Number.isFinite(ano)) return null
  return feriadosDoAno(ano).find((f) => f.data === dataIso) || null
}

/** Nome curto para caber no quadradinho do calendário. */
export function nomeCurto(nome: string): string {
  return nome
    .replace('Confraternização Universal', 'Confraternização')
    .replace('Nossa Senhora Aparecida', 'N. Sra. Aparecida')
    .replace('Independência do Brasil', 'Independência')
    .replace('Proclamação da República', 'Proclamação')
    .replace('Dia do Trabalho', 'Trabalho')
    .replace('Paixão de Cristo', 'Paixão de Cristo')
    .replace('Quarta-feira de Cinzas', 'Cinzas')
}
