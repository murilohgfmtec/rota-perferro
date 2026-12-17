import pb from '@/lib/pocketbase/client'

/**
 * QUAL EMPRESA GRAVAR — sem depender de React.
 *
 * CONTEXTO (dono, 17/12/2026): "escolher de quem será esse pedido ou OS".
 *
 * O seletor no cabeçalho guarda a empresa ativa em `localStorage`. Este módulo
 * é a ponte para os SERVIÇOS, que não são componentes React e por isso não
 * podem usar `useEmpresa()`.
 *
 * ---------------------------------------------------------------------------
 * POR QUE A TRAVA VIVE AQUI, E NÃO EM CADA TELA
 *
 * Se cada tela tivesse de lembrar de mandar `empresa_id`, a primeira que
 * esquecesse criaria registro sem empresa — e registro sem empresa volta a ser
 * o problema que o dono quis resolver. Colocando no ponto por onde TODO create
 * passa (os services), é impossível esquecer: a tela nem precisa saber que o
 * campo existe.
 * ---------------------------------------------------------------------------
 *
 * POR QUE AINDA ASSIM CONFIRO SE O REGISTRO TEM EMPRESA ANTES DE CRIAR:
 * se o `localStorage` estiver vazio (primeiro acesso após a migração, navegador
 * novo, modo privado), busco a primeira empresa ativa no servidor. Criar com
 * empresa vazia e "consertar depois" é pior: o dado nasce ambíguo e alguém
 * precisa classificar na mão.
 */

const CHAVE = 'rota.empresa_ativa'

/** Cache curto: dentro de uma mesma tela, não vale uma requisição por item. */
let cacheId = ''
let cacheQuando = 0

/**
 * Devolve o id da empresa ativa, pronto para o campo `empresa_id`.
 * Nunca lança: no pior caso devolve string vazia e a criação segue.
 */
export async function empresaAtivaId(): Promise<string> {
  // 1) o que o seletor escolheu
  try {
    const guardada = localStorage.getItem(CHAVE) || ''
    if (guardada) return guardada
  } catch {
    /* modo privado sem storage: cai para a busca no servidor */
  }

  // 2) cache de 1 minuto
  if (cacheId && Date.now() - cacheQuando < 60 * 1000) return cacheId

  // 3) primeira empresa ativa (a Perferro, por `ordem`)
  try {
    const lista = await pb.collection('empresa').getList(1, 1, {
      sort: 'ordem',
      filter: 'ativa = true',
      requestKey: null,
    })
    const id = lista.items?.[0]?.id || ''
    if (id) {
      cacheId = id
      cacheQuando = Date.now()
    }
    return id
  } catch {
    return ''
  }
}

/**
 * Versão SÍNCRONA, para quando a tela já tem o contexto carregado e não pode
 * esperar. Devolve vazio se nada estiver guardado — quem chama deve preferir a
 * assíncrona quando puder esperar.
 */
export function empresaAtivaIdSincrono(): string {
  try {
    return localStorage.getItem(CHAVE) || cacheId || ''
  } catch {
    return cacheId || ''
  }
}
