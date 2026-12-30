/**
 * Armazenamento local do técnico — a base do trabalho sem internet.
 *
 * Regra de desenho: **um único dono por OS**. O sistema de campo da Perferro
 * define um técnico responsável por ordem de serviço, então não existe edição
 * simultânea da mesma OS por duas pessoas. Isso simplifica muito: não há merge
 * de campos e não há "quem vence" — a última gravação de uma OS é sempre do seu
 * responsável.
 *
 * O que ainda pode dar errado (e o código trata):
 *  - o MESMO técnico com dois aparelhos mexendo na mesma OS;
 *  - o admin editar a OS no painel enquanto o técnico está offline;
 *  - o aparelho perder o armazenamento do navegador.
 *
 * Por isso cada OS guardada aqui carrega `baseUpdated`: o `updated` que o
 * servidor tinha quando a cópia foi baixada. Na hora de enviar, se o servidor
 * estiver com outro `updated`, a gravação é recusada e a pessoa decide — nunca
 * sobrescreve escondido.
 */

import type { StockItem } from '@/types/database'

const DBS = 'rota-perferro-offline'
// ATENÇÃO: a versão do banco é COMPARTILHADA com src/lib/fotosLocais.ts.
// Se um módulo abrir numa versão menor que a existente, o navegador lança
// VersionError e a leitura da cópia local falha inteira — foi o que fez o
// relatório não abrir offline. Ao adicionar uma loja nova, suba o número nos
// DOIS arquivos.
const DB_VERSION = 3
const LOJA_OS = 'os'
const LOJA_FILA = 'fila'

export interface OrdemOffline {
  id: string
  ordem: Record<string, unknown>
  relatorio: Record<string, unknown> | null
  baseUpdated: string
  baixadaEm: string
  estoque?: StockItem[] | null
}

export interface ItemFila {
  id: string
  osId: string
  tipo: 'relatorio' | 'status'
  payload: Record<string, unknown>
  baseUpdated: string
  criadoEm: string
  tentativas: number
  ultimoErro?: string
  revisao?: string
  statusLocal?: 'in_progress' | 'finished'
  fotosPreparacao?: File[]
  fotosExecucao?: Array<{ nome: string; arquivo: File; equipamento?: string }>
  fotosPreparacaoRemovidas?: string[]
  fotosExecucaoRemovidas?: string[]
}

type PerfilOffline = { id: string; empresas?: string[] }

export function pertenceAoTecnico(
  ordem: Record<string, unknown>,
  tecnico: PerfilOffline,
  empresaId?: string,
): boolean {
  const empresa = ordem.empresa_id
  return (
    ordem.technician_id === tecnico.id &&
    typeof empresa === 'string' &&
    !!empresa &&
    (!empresaId || empresa === empresaId) &&
    (!tecnico.empresas?.length || tecnico.empresas.includes(empresa))
  )
}

function abrirBanco(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DBS, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      // TODAS as lojas do banco são criadas aqui, mesmo as que este módulo não
      // usa: quem abrir primeiro tem que deixar o banco completo.
      if (!db.objectStoreNames.contains(LOJA_OS)) db.createObjectStore(LOJA_OS, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(LOJA_FILA))
        db.createObjectStore(LOJA_FILA, { keyPath: 'id' })
      if (!db.objectStoreNames.contains('fotos')) db.createObjectStore('fotos', { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function transacao<T>(
  loja: string,
  modo: IDBTransactionMode,
  acao: (store: IDBObjectStore) => IDBRequest | void,
): Promise<T> {
  const db = await abrirBanco()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(loja, modo)
    const store = tx.objectStore(loja)
    let resultado: unknown
    const req = acao(store) as IDBRequest | undefined
    if (req) req.onsuccess = () => (resultado = req.result)
    tx.oncomplete = () => {
      db.close()
      resolve(resultado as T)
    }
    tx.onerror = () => {
      db.close()
      reject(tx.error)
    }
    tx.onabort = () => {
      db.close()
      reject(tx.error)
    }
  })
}

export const offlineDB = {
  /** Guarda (ou atualiza) a cópia local de uma OS com o relatório dela. */
  async salvarOrdem(
    id: string,
    ordem: Record<string, unknown>,
    relatorio: Record<string, unknown> | null,
    baseUpdated: string,
    estoque?: StockItem[] | null,
  ): Promise<boolean> {
    const db = await abrirBanco()
    return new Promise((resolve, reject) => {
      const tx = db.transaction([LOJA_OS, LOJA_FILA], 'readwrite')
      const pendencia = tx.objectStore(LOJA_FILA).get(id + '-relatorio')
      let gravou = false
      pendencia.onsuccess = () => {
        if (pendencia.result) return
        tx.objectStore(LOJA_OS).put({
          id,
          ordem,
          relatorio,
          baseUpdated,
          estoque,
          baixadaEm: new Date().toISOString(),
        } satisfies OrdemOffline)
        gravou = true
      }
      tx.oncomplete = () => {
        db.close()
        resolve(gravou)
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    })
  },

  async lerOrdem(id: string): Promise<OrdemOffline | null> {
    return (await transacao<OrdemOffline>(LOJA_OS, 'readonly', (s) => s.get(id))) || null
  },

  async listarOrdens(): Promise<OrdemOffline[]> {
    return (await transacao<OrdemOffline[]>(LOJA_OS, 'readonly', (s) => s.getAll())) || []
  },

  async lerOrdemDoTecnico(id: string, tecnico: PerfilOffline, empresaId?: string) {
    const copia = await this.lerOrdem(id)
    return copia && pertenceAoTecnico(copia.ordem, tecnico, empresaId) ? copia : null
  },

  /** Persiste a cópia e a fila juntas antes de confirmar o salvamento local. */
  async trabalharNaOrdem(
    copia: OrdemOffline,
    pendencia: Omit<ItemFila, 'id' | 'criadoEm' | 'tentativas'>,
  ): Promise<void> {
    const db = await abrirBanco()
    return new Promise((resolve, reject) => {
      const tx = db.transaction([LOJA_OS, LOJA_FILA], 'readwrite')
      const fila = tx.objectStore(LOJA_FILA)
      const id = pendencia.osId + '-relatorio'
      const leitura = fila.get(id)
      leitura.onsuccess = () => {
        const anterior = leitura.result as ItemFila | undefined
        tx.objectStore(LOJA_OS).put(copia)
        fila.put({
          ...anterior,
          ...pendencia,
          statusLocal: pendencia.statusLocal ?? anterior?.statusLocal,
          id,
          revisao: crypto.randomUUID(),
          criadoEm: new Date().toISOString(),
          tentativas: 0,
        } satisfies ItemFila)
      }
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    })
  },

  async removerOrdem(id: string): Promise<void> {
    await transacao(LOJA_OS, 'readwrite', (store) => store.delete(id))
  },

  /**
   * Enfileira uma gravação para enviar quando a rede voltar.
   * Uma entrada por OS: salvar de novo substitui a anterior, sem acumular lixo.
   */
  async enfileirar(item: Omit<ItemFila, 'id' | 'criadoEm' | 'tentativas'>): Promise<string> {
    const id = `${item.osId}-${item.tipo}`
    await transacao(LOJA_FILA, 'readwrite', (store) =>
      store.put({ ...item, id, criadoEm: new Date().toISOString(), tentativas: 0 }),
    )
    return id
  },

  async listarFila(): Promise<ItemFila[]> {
    return (await transacao<ItemFila[]>(LOJA_FILA, 'readonly', (s) => s.getAll())) || []
  },

  async removerDaFila(id: string, versao: ItemFila): Promise<boolean> {
    let removida = false
    await transacao(LOJA_FILA, 'readwrite', (store) => {
      const leitura = store.get(id)
      leitura.addEventListener('success', () => {
        const atual = leitura.result as ItemFila | undefined
        if (atual?.criadoEm === versao.criadoEm && atual?.revisao === versao.revisao) {
          store.delete(id)
          removida = true
        }
      })
      return leitura
    })
    return removida
  },

  async marcarErroFila(id: string, erro: string): Promise<void> {
    const item = await transacao<ItemFila>(LOJA_FILA, 'readonly', (s) => s.get(id))
    if (!item) return
    await transacao(LOJA_FILA, 'readwrite', (store) =>
      store.put({ ...item, tentativas: (item.tentativas || 0) + 1, ultimoErro: erro }),
    )
  },

  /** Quantos envios estão pendentes (para o aviso no cabeçalho). */
  async contarPendentes(): Promise<number> {
    const fila = await this.listarFila()
    return fila.length
  },
}
