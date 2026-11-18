/**
 * Fotos guardadas no aparelho, para o relatório sair completo sem internet.
 *
 * O problema: no PDF as fotos eram carregadas por URL do servidor
 * (`serviceReportsService.getFileUrl`). Sem rede a imagem não carrega e o
 * relatório sai sem nenhuma foto — inútil como prova do serviço.
 *
 * Aqui a foto é baixada uma vez (com rede, junto com as OS) e guardada como
 * Blob no IndexedDB. Ao montar o PDF, a URL da foto é trocada por um
 * `data:` gerado do blob local, então a imagem aparece mesmo offline.
 *
 * Limite conhecido: foto tirada NO APARELHO e ainda não enviada também entra
 * aqui (chave `nova`), mas ela nunca sobe sozinha — o envio de arquivo precisa
 * de rede de qualquer forma. O relatório sai com ela; o servidor é que fica
 * sem ela até o técnico reenviar.
 */

const DBS = 'rota-perferro-offline'
/**
 * Versão 3: a 2 chegou a ser criada em aparelhos ANTES de a loja `fotos`
 * existir (o offline.ts abria na 2 e criava só `os`/`fila`). Abrir de novo na 2
 * não dispara o onupgradeneeded, então a loja `fotos` nunca era criada e toda
 * escrita de foto falhava em silêncio — a foto simplesmente não subia.
 *
 * Regra: este número é COMPARTILHADO com src/lib/offline.ts. Ao adicionar uma
 * loja, suba nos DOIS arquivos e crie todas as lojas no onupgradeneeded.
 */
const VERSAO = 3
const LOJA_FOTOS = 'fotos'

export interface FotoLocal {
  /** `${reportId}:${nomeDoArquivo}` ou `${osId}:nova:${indice}` */
  id: string
  blob: Blob
  tipo: string
  salvoEm: string
}

function abrir(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DBS, VERSAO)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('os')) db.createObjectStore('os', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('fila')) db.createObjectStore('fila', { keyPath: 'id' })
      if (!db.objectStoreNames.contains(LOJA_FOTOS))
        db.createObjectStore(LOJA_FOTOS, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function comLoja<T>(
  modo: IDBTransactionMode,
  acao: (store: IDBObjectStore) => IDBRequest | void,
): Promise<T> {
  return abrir().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(LOJA_FOTOS, modo)
        let resultado: unknown
        const req = acao(tx.objectStore(LOJA_FOTOS)) as IDBRequest | undefined
        if (req) req.onsuccess = () => (resultado = req.result)
        tx.oncomplete = () => {
          db.close()
          resolve(resultado as T)
        }
        tx.onerror = () => {
          db.close()
          reject(tx.error)
        }
      }),
  )
}

export const fotosLocais = {
  /** Guarda uma foto vinda do servidor (baixada com rede). */
  async guardarDoServidor(reportId: string, nomeArquivo: string, url: string): Promise<boolean> {
    try {
      const resposta = await fetch(url)
      if (!resposta.ok) return false
      const blob = await resposta.blob()
      await comLoja('readwrite', (s) =>
        s.put({
          id: `${reportId}:${nomeArquivo}`,
          blob,
          tipo: blob.type || 'image/jpeg',
          salvoEm: new Date().toISOString(),
        } satisfies FotoLocal),
      )
      return true
    } catch {
      return false
    }
  },

  /** Guarda uma foto tirada no aparelho e ainda não enviada. */
  async guardarNova(osId: string, indice: number, file: File | Blob): Promise<void> {
    await comLoja('readwrite', (s) =>
      s.put({
        id: `${osId}:local:${indice}`,
        blob: file,
        tipo: file.type || 'image/jpeg',
        salvoEm: new Date().toISOString(),
      } satisfies FotoLocal),
    )
  },

  /**
   * Lista as fotos novas da OS que ainda não foram enviadas, na ordem.
   * Devolve `File` para poder entrar direto no envio multipart do relatório.
   */
  async novasDaOrdem(osId: string): Promise<File[]> {
    const todas = (await comLoja<FotoLocal[]>('readonly', (s) => s.getAll())) || []
    const prefixo = `${osId}:local:`
    return todas
      .filter((f) => f.id.startsWith(prefixo))
      .sort((a, b) => Number(a.id.slice(prefixo.length)) - Number(b.id.slice(prefixo.length)))
      .map(
        (f, i) =>
          new File([f.blob], `foto-${i + 1}.jpg`, {
            type: f.tipo || 'image/jpeg',
          }),
      )
  },

  /** Apaga as fotos novas já enviadas de uma OS (o servidor passou a ter). */
  async limparNovas(osId: string): Promise<void> {
    const todas = (await comLoja<FotoLocal[]>('readonly', (s) => s.getAll())) || []
    const prefixo = `${osId}:local:`
    for (const f of todas) {
      if (f.id.startsWith(prefixo)) {
        await comLoja('readwrite', (s) => s.delete(f.id))
      }
    }
  },

  /** Quantas fotos novas estão esperando envio nesta OS. */
  async contarNovas(osId: string): Promise<number> {
    const todas = (await comLoja<FotoLocal[]>('readonly', (s) => s.getAll())) || []
    return todas.filter((f) => f.id.startsWith(`${osId}:local:`)).length
  },

  async ler(id: string): Promise<FotoLocal | null> {
    return (await comLoja<FotoLocal>('readonly', (s) => s.get(id))) || null
  },

  /**
   * Devolve a foto como data URI, pronta para entrar no HTML do PDF.
   * Retorna null quando a foto não está no aparelho (aí o PDF mostra o aviso).
   */
  async comoDataUri(id: string): Promise<string | null> {
    const foto = await this.ler(id)
    if (!foto?.blob) return null
    return new Promise<string | null>((resolve) => {
      const leitor = new FileReader()
      leitor.onloadend = () => resolve(typeof leitor.result === 'string' ? leitor.result : null)
      leitor.onerror = () => resolve(null)
      leitor.readAsDataURL(foto.blob)
    })
  },

  /** Quantas fotos estão guardadas no aparelho. */
  async contar(): Promise<number> {
    const todas = await comLoja<FotoLocal[]>('readonly', (s) => s.getAll())
    return todas?.length || 0
  },
}
