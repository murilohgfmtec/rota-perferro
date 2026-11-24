import pb from '@/lib/pocketbase/client'

/**
 * Busca o relatório MAIS RECENTE do usuário — de verdade.
 *
 * DOIS ERROS QUE ISSO CORRIGE (24/11/2026)
 *
 * 1. `sort: '-created'` NÃO funciona no PocketBase: devolve 400 ("Something
 *    went wrong while processing your request"), porque os campos de data
 *    automática não entram na resolução de sort. A tela ficava vazia com
 *    relatório salvo.
 *
 * 2. `sort: '-id'` não é cronológico. O id é alfanumérico: "dsq65..." vem
 *    antes de "4ek9..." na ordenação, mesmo tendo sido criado depois. Foi por
 *    isso que o dono pediu relatório de **OS** e a tela abriu o de
 *    **negociações**: o de OS (`dsq65...`) era o mais novo, mas perdia a
 *    ordenação para um mais antigo (`4ek9...`).
 *
 * SOLUÇÃO: buscar uma página e ordenar no navegador pelo campo `created`, que
 * é o único confiável. `sort: '-created'` no servidor já dava erro; ordenar
 * aqui não depende de como o banco resolve campo automático.
 */
export interface RelatorioSalvo {
  id: string
  titulo: string
  periodo: string
  dados: Record<string, unknown> | null
  created?: string
}

export async function buscarRelatorioMaisRecente(quantos = 20): Promise<RelatorioSalvo | null> {
  const lista = await pb.collection('crm_relatorios').getList<RelatorioSalvo>(1, quantos)
  const itens = lista.items || []
  if (!itens.length) return null
  // `created` vem como "2026-11-24 14:03:12.123Z" — comparar como texto ISO
  // funciona, mas converter para data é mais seguro com fusos diferentes.
  const tempo = (r: RelatorioSalvo) => {
    const t = Date.parse(String(r.created || '').replace(' ', 'T'))
    return isNaN(t) ? 0 : t
  }
  return itens.slice().sort((a, b) => tempo(b) - tempo(a))[0]
}

/** Busca um relatório por id; devolve null se não existir. */
export async function buscarRelatorioPorId(id: string): Promise<RelatorioSalvo | null> {
  try {
    return await pb.collection('crm_relatorios').getOne<RelatorioSalvo>(id)
  } catch {
    return null
  }
}
