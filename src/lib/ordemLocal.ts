/**
 * OS ABERTA SEM INTERNET — a ficha inteira, não só a execução (18/12/2026).
 *
 * PEDIDO DO DONO: "Implemente sim a visualização offline de todas as
 * informações da OS".
 *
 * O QUE FALTAVA: a tela de EXECUÇÃO já abria pela cópia do aparelho, mas a ficha
 * da OS (`/servicos/:id`) — cliente, equipamentos, datas, valores, fotos,
 * relatório — só funcionava com rede. Sem sinal ela dizia "Ordem de serviço não
 * encontrada", que é a pior mensagem possível para o técnico que está na frente
 * do cliente e sabe que baixou a ordem.
 *
 * O QUE ESTE MÓDULO FAZ:
 *  - abre a OS e o relatório a partir da cópia local;
 *  - reconstitui os EQUIPAMENTOS pelas seções do relatório quando o `expand` da
 *    cópia não basta (mesmo caminho que a execução offline já usava);
 *  - resolve as FOTOS para `data:` URI, porque sem rede a URL do servidor não
 *    carrega e a foto viraria quadrado em branco — e a foto é a prova do serviço.
 *
 * POR QUE NÃO HÁ CONSULTA NOVA AO SERVIDOR: `offlineSync.baixarOrdem` grava o
 * registro completo da OS e o relatório. O que a tela mostra é exatamente o que
 * o técnico baixou antes de sair.
 */
import { offlineDB } from '@/lib/offline'
import { empresaAtivaIdSincrono } from '@/lib/empresaAtiva'
import { fotosLocais } from '@/lib/fotosLocais'
import type { Equipment, ServiceOrder, ServiceReport, StockItem } from '@/types/database'

export interface OrdemLocal {
  ordem: ServiceOrder
  relatorio: ServiceReport | null
  equipamentos: Equipment[]
  /** Fotos do relatório e da preparação, já em `data:` URI, por nome do arquivo. */
  fotos: Record<string, string>
  baixadaEm: string
  pendente: boolean
  estoque: StockItem[]
}

/**
 * Lê a cópia local de uma OS. Devolve `null` quando a OS não foi baixada —
 * e aí a tela precisa dizer isso claramente, e não fingir erro de conexão.
 */
export async function lerOrdemLocal(
  osId: string,
  tecnico: { id: string; empresas?: string[] },
): Promise<OrdemLocal | null> {
  const empresaId = empresaAtivaIdSincrono()
  if (!empresaId) return null
  const copia = await offlineDB.lerOrdemDoTecnico(osId, tecnico, empresaId).catch(() => null)
  if (!copia) return null

  const ordem = copia.ordem as unknown as ServiceOrder
  const relatorio = (copia.relatorio as unknown as ServiceReport) || null

  /**
   * EQUIPAMENTOS: três caminhos, do mais completo ao mais pobre.
   *  1. o `expand` que veio na cópia (o preferido: tem marca, modelo, série);
   *  2. as seções do relatório (têm código e nome, que é o que o técnico lê);
   *  3. o `equipment_id` solto.
   */
  let equipamentos: Equipment[] = []
  if (Array.isArray(ordem.expand?.equipment_ids) && ordem.expand.equipment_ids.length > 0) {
    equipamentos = ordem.expand.equipment_ids
  } else if (ordem.expand?.equipment_id) {
    equipamentos = [ordem.expand.equipment_id]
  } else if (relatorio && Array.isArray(relatorio.equipment_sections)) {
    equipamentos = relatorio.equipment_sections.map(
      (s) =>
        ({
          id: s.equipment_id,
          code: s.equipment_code || '',
          name: s.equipment_name || '',
          type: s.equipment_type || '',
          client_id: ordem.client_id,
        }) as unknown as Equipment,
    )
  }

  /**
   * FOTOS para `data:` URI.
   *
   * A chave no aparelho é `${reportId}:${nomeDoArquivo}`. Uso `Promise.all` com
   * tratamento por foto: uma imagem que falte não pode derrubar a ficha inteira.
   */
  const fotos: Record<string, string> = {}
  if (relatorio && relatorio.id) {
    const nomes: string[] = []
    if (Array.isArray(relatorio.photos)) nomes.push(...relatorio.photos)
    if (Array.isArray(relatorio.preparation_photos)) nomes.push(...relatorio.preparation_photos)
    if (Array.isArray(relatorio.equipment_sections)) {
      for (const sec of relatorio.equipment_sections) {
        if (Array.isArray(sec.photos)) nomes.push(...sec.photos)
      }
    }
    await Promise.all(
      Array.from(new Set(nomes)).map(async (nome) => {
        const uri = await fotosLocais.comoDataUri(`${relatorio.id}:${nome}`).catch(() => null)
        if (uri) fotos[nome] = uri
      }),
    )
  }

  const fila = (await offlineDB.listarFila()).find((item) => item.osId === osId)
  const anexos = [
    ...(fila?.fotosPreparacao || []).map((arquivo) => ({ nome: arquivo.name, arquivo })),
    ...(fila?.fotosExecucao || []),
  ]
  await Promise.all(
    anexos.map(async ({ nome, arquivo }) => {
      const uri = await new Promise<string | null>((resolve) => {
        const leitor = new FileReader()
        leitor.onloadend = () => resolve(typeof leitor.result === 'string' ? leitor.result : null)
        leitor.readAsDataURL(arquivo)
      })
      if (uri) fotos[nome] = uri
    }),
  )

  return {
    ordem,
    relatorio,
    equipamentos,
    fotos,
    baixadaEm: copia.baixadaEm,
    pendente: !!fila,
    estoque: (copia.estoque || []).filter(
      (item) => item.technician_id === tecnico.id && item.stock_type === 'technician',
    ),
  }
}

/**
 * URL de UMA foto na ficha.
 *
 * Prefere a cópia do aparelho (funciona sem rede). Quando só existe a do
 * servidor, devolve as duas: `src` e `fallback`. Assim o `<img>` tenta a rede e,
 * se falhar, cai na cópia local — em vez de mostrar quadrado vazio.
 */
export function urlDaFoto(
  mapaLocal: Record<string, string>,
  nome: string,
  urlServidor: () => string,
): { src: string; fallback: string } {
  const local = mapaLocal[nome]
  const servidor = urlServidor()
  if (local) return { src: local, fallback: servidor }
  return { src: servidor, fallback: '' }
}
