/**
 * Acesso offline — permite abrir o app sem internet depois de um login válido.
 *
 * O problema: o PocketBase derruba o token depois de um tempo. Se o técnico
 * chegou ao cliente sem sinal e o token venceu, ele não consegue entrar — e o
 * login exige rede para validar a senha.
 *
 * Solução: quando o login é validado COM REDE, guardamos neste aparelho o
 * perfil do usuário e a data. Sem rede, o app aceita abrir com esse perfil
 * enquanto estiver dentro da janela de tolerância.
 *
 * Decisões de segurança, explícitas:
 *  - a janela é curta (padrão 30 dias) e medida a partir do último login que o
 *    servidor confirmou;
 *  - o que fica guardado é o PERFIL (nome, papel, permissões), nunca a senha
 *    nem o hash dela;
 *  - se o usuário for DESATIVADO no painel, o aparelho não descobre isso
 *    offline — a próxima conexão com rede corrige. Por isso o acesso offline é
 *    limitado no tempo e o app sempre avisa que está em modo offline;
 *  - sair do sistema apaga essa credencial, para um aparelho compartilhado não
 *    ficar com acesso aberto.
 */

const CHAVE = 'rota-acesso-offline'
const JANELA_DIAS = 30

export interface AcessoOffline {
  record: Record<string, unknown>
  /** ISO do último login confirmado pelo servidor. */
  validadoEm: string
}

export const sessaoOffline = {
  /** Chamado quando o login foi confirmado pelo servidor. */
  guardar(record: Record<string, unknown>): void {
    try {
      localStorage.setItem(
        CHAVE,
        JSON.stringify({ record, validadoEm: new Date().toISOString() } satisfies AcessoOffline),
      )
    } catch {
      /* sem localStorage o app funciona online normalmente */
    }
  },

  /** Lê o acesso guardado, se ainda estiver dentro da janela. */
  ler(): AcessoOffline | null {
    try {
      const bruto = localStorage.getItem(CHAVE)
      if (!bruto) return null
      const dados = JSON.parse(bruto) as AcessoOffline
      if (!dados?.record || !dados?.validadoEm) return null

      const diasPassados = (Date.now() - new Date(dados.validadoEm).getTime()) / 86_400_000
      if (!Number.isFinite(diasPassados) || diasPassados > JANELA_DIAS) {
        // Vencida: apaga para não ficar lixo que confunde uma próxima tentativa.
        localStorage.removeItem(CHAVE)
        return null
      }
      return dados
    } catch {
      return null
    }
  },

  /** Quantos dias ainda restam de acesso offline. */
  diasRestantes(): number {
    const dados = this.ler()
    if (!dados) return 0
    const passados = (Date.now() - new Date(dados.validadoEm).getTime()) / 86_400_000
    return Math.max(0, Math.ceil(JANELA_DIAS - passados))
  },

  /** Saiu do sistema: apaga o acesso offline. */
  limpar(): void {
    try {
      localStorage.removeItem(CHAVE)
    } catch {
      /* nada a fazer */
    }
  },
}
