import pb from '@/lib/pocketbase/client'
import type { StockItem, UsedItem } from '@/types/database'

/**
 * Controle de baixa/devolução de estoque a partir do relatório de serviço.
 *
 * Regras (estabelecidas pelo usuário):
 * 1. Estoque DIMINUI quando peça/produto é lançado no relatório da OS.
 * 2. Estoque VOLTA quando a peça é removida, a quantidade diminui, a OS é
 *    cancelada ou excluída.
 * 3. NUNCA baixa itens do tipo "service" do catálogo — só "product" e "part".
 * 4. A baixa é sempre no estoque DO TÉCNICO que executa a OS
 *    (stock_items com technician_id = técnico da OS e stock_type 'technician').
 *
 * O ajuste é consciente de DELTA: compara o estado ANTERIOR do relatório
 * (o que já foi baixado) com o NOVO estado e aplica só a diferença. Salvar
 * rascunho várias vezes, pausar/retomar e reabrir a OS não baixam duas vezes.
 */

/** Itens do catálogo que movimentam estoque (nunca "service") */
const STOCK_MOVING_TYPES = new Set(['product', 'part'])

interface CatalogTypeMap {
  [catalogItemId: string]: string
}

/**
 * Agrega a quantidade total por catalogItemId em uma lista de itens usados
 * (somando as ocorrências por equipamento e itens sem equipamento).
 */
function aggregateQuantities(items: UsedItem[] | undefined | null): Map<string, number> {
  const map = new Map<string, number>()
  if (!Array.isArray(items)) return map
  for (const item of items) {
    if (!item?.catalogItemId) continue
    const qty = Number(item.quantity) || 0
    if (qty <= 0) continue
    map.set(item.catalogItemId, (map.get(item.catalogItemId) || 0) + qty)
  }
  return map
}

/**
 * Extrai TODOS os itens de peças/produtos do relatório:
 * - itens por equipamento (equipment_sections[].items_used)
 * - itens gerais legados (items_used) — evita dupla contagem quando o mesmo
 *   item aparece nas duas estruturas (o payload do relatório grava nas seções
 *   e no campo geral legado).
 */
export function extractStockItems(report: any): {
  quantities: Map<string, number>
  catalogTypes: CatalogTypeMap
} {
  const quantities = new Map<string, number>()
  const catalogTypes: CatalogTypeMap = {}
  const addItem = (item: any) => {
    if (!item?.catalogItemId) return
    const qty = Number(item.quantity) || 0
    if (qty <= 0) return
    quantities.set(item.catalogItemId, (quantities.get(item.catalogItemId) || 0) + qty)
  }

  const sections = report?.equipment_sections
  const hasSections = Array.isArray(sections) && sections.length > 0
  if (hasSections) {
    for (const sec of sections) {
      if (Array.isArray(sec?.items_used)) sec.items_used.forEach(addItem)
    }
  }
  // Campo legado/geral (items_used): o payload atual espelha as seções, então
  // quando há seções ele já foi contado acima. Só conta quando NÃO há seções
  // (relatórios legados de OS sem equipamentos) para evitar dupla contagem.
  if (!hasSections && Array.isArray(report?.items_used)) {
    report.items_used.forEach(addItem)
  }

  return { quantities, catalogTypes }
}

/** Tipo do estoque carregado na tela (StockItem[] de stockService.getByTechnician) */
export type TechStockList = Pick<StockItem, 'catalog_item_id' | 'expand'>[]

/**
 * Resolve o tipo de catálogo (product/part/service) de cada item — primeiro
 * pelo expand do estoque do técnico, depois buscando o catálogo que faltar.
 * Serviços ("service") são excluídos do mapa de quantidades.
 */
async function resolveCatalogTypes(
  catalogIds: string[],
  techStock: TechStockList,
): Promise<CatalogTypeMap> {
  const types: CatalogTypeMap = {}
  const missing: string[] = []

  for (const id of catalogIds) {
    const fromStock = techStock.find((s) => s.catalog_item_id === id)?.expand?.catalog_item_id
    if (fromStock?.type) {
      types[id] = fromStock.type
    } else {
      missing.push(id)
    }
  }

  if (missing.length > 0) {
    const uniqueMissing = Array.from(new Set(missing))
    const results = await Promise.all(
      uniqueMissing.map(async (catId) => {
        try {
          const rec = await pb.collection('catalog_items').getOne(catId)
          return { id: catId, type: (rec as any)?.type as string | undefined }
        } catch {
          return { id: catId, type: undefined }
        }
      }),
    )
    for (const r of results) {
      if (r.type) types[r.id] = r.type
    }
  }
  return types
}

/** Filtra quantidades, mantendo somente peças e produtos (nunca serviços) */
function onlyStockMoving(
  quantities: Map<string, number>,
  types: CatalogTypeMap,
): Map<string, number> {
  const filtered = new Map<string, number>()
  for (const [catalogId, qty] of quantities) {
    if (STOCK_MOVING_TYPES.has(types[catalogId] || '')) {
      filtered.set(catalogId, qty)
    }
  }
  return filtered
}

async function getStockRecord(
  technicianId: string,
  catalogItemId: string,
): Promise<{ id: string; quantity: number } | null> {
  try {
    const rec = await pb
      .collection('stock_items')
      .getFirstListItem(
        `technician_id = "${technicianId}" && catalog_item_id = "${catalogItemId}" && stock_type = "technician"`,
      )
    return { id: rec.id, quantity: Number((rec as any).quantity) || 0 }
  } catch {
    return null
  }
}

async function setStockQuantity(stockId: string, quantity: number): Promise<void> {
  try {
    await pb.collection('stock_items').update(stockId, { quantity: Math.max(0, quantity) })
  } catch (e) {
    console.error('stockMovements: falha ao atualizar quantidade do estoque:', e)
  }
}

/**
 * Aplica o DELTA de estoque entre o estado anterior do relatório e o novo.
 *
 * @param technicianId técnico dono do estoque (ord.technician_id)
 * @param previousReport estado ANTERIOR do relatório salvo (null na criação)
 * @param newReportItems itens NOVOS do relatório (estado atual do formulário)
 * @param techStock estoque atual do técnico carregado na tela (para tipos)
 */
export async function applyStockDeltas(
  technicianId: string | undefined,
  previousReport: any | null,
  newReportItems: UsedItem[],
  techStock: TechStockList,
): Promise<void> {
  if (!technicianId) return

  const prev = extractStockItems(previousReport)
  const nextRaw = aggregateQuantities(newReportItems)

  const allIds = Array.from(new Set([...prev.quantities.keys(), ...nextRaw.keys()]))
  if (allIds.length === 0) return

  const types = await resolveCatalogTypes(allIds, techStock)
  const prevStock = onlyStockMoving(prev.quantities, types)
  const nextStock = onlyStockMoving(nextRaw, types)

  // Delta por catálogo: > 0 => baixar a mais; < 0 => devolver
  const deltas = new Map<string, number>()
  for (const id of allIds) {
    const delta = (nextStock.get(id) || 0) - (prevStock.get(id) || 0)
    if (delta !== 0) deltas.set(id, delta)
  }
  if (deltas.size === 0) return

  for (const [catalogItemId, delta] of deltas) {
    const record = await getStockRecord(technicianId, catalogItemId)
    if (!record) {
      // Sem registro de estoque para o técnico: devoluções são descartadas;
      // baixas também (não há de onde baixar).
      console.warn(
        `stockMovements: sem estoque do técnico para o catálogo ${catalogItemId} (delta ${delta}).`,
      )
      continue
    }
    // Delta negativo = devolução (estoque volta a subir); positivo = baixa.
    await setStockQuantity(record.id, record.quantity - delta)
  }
}

/**
 * Devolve TODO o estoque baixado por um relatório (usado ao CANCELAR a OS ou
 * EXCLUIR a OS/relatório). Equivale a um delta de -estadoAtual do relatório.
 */
export async function returnStockForReport(
  technicianId: string | undefined,
  report: any | null,
  techStock: TechStockList,
): Promise<void> {
  if (!technicianId || !report) return
  await applyStockDeltas(technicianId, report, [], techStock)
}
