/**
 * Cliente da API do Bling v3.
 *
 * Fatos da documentação oficial que moldaram este código:
 *  - Base: https://api.bling.com.br/Api/v3, autenticação Bearer.
 *  - Limites **por conta**: 3 req/s e 120.000/dia. Estou 429. Abuso bloqueia
 *    até por IP (300 erros/10s, 600 req/10s, 20 chamadas de token por 60s).
 *    Por isso: uma requisição por vez, com intervalo mínimo, e fila em vez de
 *    laço disparado.
 *  - A LISTA de pedidos NÃO traz itens — o detalhe exige 1 chamada por pedido.
 *    Consultar 50 pedidos custa 51 requisições: por isso o cache.
 *  - Filtro de período maior que 1 ano devolve 400.
 *  - OAuth 2.0 Authorization Code é o único fluxo: o token vem de autorização
 *    humana e é renovado com refresh_token.
 *
 * Nenhum segredo aparece aqui: tudo vem de $secrets, lido no hook chamador.
 */

export const BLING_BASE = 'https://api.bling.com.br/Api/v3'

/** Intervalo mínimo entre chamadas — 3 req/s é o teto da conta. */
export const BLING_INTERVALO_MS = 350

export interface TokenBling {
  accessToken: string
  refreshToken?: string
  /** ISO com a hora em que expira (calculada a partir de expires_in). */
  expiraEm?: string
}

export interface RespostaBling<T> {
  ok: boolean
  status: number
  dados?: T
  erro?: string
  /** true quando o token precisa ser renovado antes de continuar. */
  precisaRenovar?: boolean
}

/**
 * Espera o intervalo entre chamadas. Simples e suficiente porque a integração
 * é sequencial; não há concorrência dentro do processo.
 */
let ultimaChamada = 0
async function respeitarIntervalo(): Promise<void> {
  const agora = Date.now()
  const espera = BLING_INTERVALO_MS - (agora - ultimaChamada)
  if (espera > 0) {
    await new Promise((r) => setTimeout(r, espera))
  }
  ultimaChamada = Date.now()
}

/**
 * Chamada autenticada à API.
 * Não tenta renovar token sozinho: devolve `precisaRenovar` para o chamador
 * decidir (a renovação consome uma das 20 chamadas de token por minuto).
 */
export async function chamarBling<T>(
  caminho: string,
  token: TokenBling,
  opcoes: { metodo?: string; corpo?: unknown } = {},
): Promise<RespostaBling<T>> {
  await respeitarIntervalo()

  const url = caminho.startsWith('http') ? caminho : `${BLING_BASE}${caminho}`

  let resposta: Response
  try {
    resposta = await fetch(url, {
      method: opcoes.metodo || 'GET',
      headers: {
        Authorization: `Bearer ${token.accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined,
    })
  } catch (err) {
    return {
      ok: false,
      status: 0,
      erro: `Falha de rede ao chamar o Bling: ${err instanceof Error ? err.message : 'desconhecida'}`,
    }
  }

  if (resposta.status === 401) {
    return { ok: false, status: 401, precisaRenovar: true, erro: 'Token expirado ou inválido.' }
  }

  if (resposta.status === 429) {
    return {
      ok: false,
      status: 429,
      erro: 'Limite de requisições do Bling atingido (3/s ou 120 mil/dia). Tente mais tarde.',
    }
  }

  if (!resposta.ok) {
    let detalhe = ''
    try {
      const corpo = (await resposta.json()) as {
        error?: { description?: string; message?: string }
        message?: string
      }
      detalhe = corpo?.error?.description || corpo?.error?.message || corpo?.message || ''
    } catch {
      /* resposta sem JSON */
    }
    return {
      ok: false,
      status: resposta.status,
      erro: detalhe || `Bling respondeu ${resposta.status}.`,
    }
  }

  try {
    const dados = (await resposta.json()) as T
    return { ok: true, status: resposta.status, dados }
  } catch {
    return { ok: false, status: resposta.status, erro: 'Resposta do Bling sem JSON válido.' }
  }
}

/** Troca o refresh_token por um access_token novo. */
export async function renovarToken(
  clientId: string,
  clientSecret: string,
  refreshToken: string,
): Promise<RespostaBling<{ access_token: string; refresh_token: string; expires_in: number }>> {
  const basic = btoa(`${clientId}:${clientSecret}`)
  try {
    const resposta = await fetch(`${BLING_BASE}/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: '1.0',
      },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
    })
    if (!resposta.ok) {
      return { ok: false, status: resposta.status, erro: `Renovação falhou (${resposta.status}).` }
    }
    const dados = (await resposta.json()) as {
      access_token: string
      refresh_token: string
      expires_in: number
    }
    return { ok: true, status: 200, dados }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      erro: `Falha de rede ao renovar: ${err instanceof Error ? err.message : 'desconhecida'}`,
    }
  }
}

/** Data/hora de expiração a partir de expires_in (segundos). */
export function calcularExpiracao(expiresIn: number): string {
  return new Date(Date.now() + expiresIn * 1000).toISOString()
}

/** Considera vencido com 5 minutos de folga, para não falhar no meio do uso. */
export function tokenVencido(expiraEm?: string): boolean {
  if (!expiraEm) return false
  const quando = new Date(expiraEm).getTime()
  if (!Number.isFinite(quando)) return false
  return Date.now() > quando - 5 * 60 * 1000
}
