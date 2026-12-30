import pb from '@/lib/pocketbase/client'
import { offlineDB, pertenceAoTecnico, type ItemFila } from '@/lib/offline'
import { empresaAtivaIdSincrono } from '@/lib/empresaAtiva'
import { serviceOrdersService } from '@/services/serviceOrders'
import { serviceReportsService } from '@/services/serviceReports'
import { stockService } from '@/services/stock'
import { equipmentsService } from '@/services/equipments'
import { questionnaireService } from '@/services/questionnaire'
import { fotosLocais } from '@/lib/fotosLocais'
import { buildPreparationTemplate, initPreparationChecklist } from '@/lib/preparation'
import { comPrazo, PRAZO_GRAVACAO, respostaIncerta } from '@/lib/prazoRequisicao'
import type {
  ChecklistItem,
  Equipment,
  EquipmentReportSection,
  ServiceReport,
  StockItem,
} from '@/types/database'

/**
 * Sincronização entre o aparelho e o servidor para o trabalho em campo.
 *
 * Cenário que resolve: o técnico está no prédio do cliente, sem sinal, e
 * precisa abrir a OS que já baixou ao sair da base. Ao voltar o sinal, o que
 * ele produziu sobe.
 *
 * Premissa confirmada pelo dono — UM dono por OS: o sistema define um único
 * técnico responsável por ordem de serviço, então não existe edição simultânea
 * da mesma OS por duas pessoas. O único caso parecido, o MESMO técnico em dois
 * aparelhos, é tratado pelo `baseUpdated`: se o servidor mudou depois da cópia
 * baixada, o envio é recusado e a decisão fica com a pessoa.
 *
 * Detalhe CRÍTICO do download: o questionário de cada equipamento NÃO existe no
 * registro do relatório até o técnico salvar — ele é resolvido a partir dos
 * templates. Se a cópia local guardasse só o relatório do servidor, o técnico
 * abriria a OS offline SEM o questionário para responder. Por isso o download
 * resolve o questionário (e o de preparação) e guarda já respondível.
 */

export interface ResultadoDownload {
  baixadas: number
  falhas: number
}

export interface ResultadoEnvio {
  enviados: number
  conflitos: Array<{ osId: string; motivo: string }>
  falhas: Array<{ osId: string; motivo: string }>
}

const DEFAULT_CHECKLIST: ChecklistItem[] = [
  { question: 'Limpeza das placas evaporativas e reservatório', type: 'check', isOk: true },
  { question: "Limpeza dos encanamentos e bombas d'água", type: 'check', isOk: true },
  { question: 'Limpeza de hélice e grade', type: 'check', isOk: true },
  { question: 'Teste de sensores, bombas, inversor, swing e motor', type: 'check', isOk: true },
]

type TecnicoOffline = { id: string; empresas?: string[] }
type FotoPendente = { prefixo: string; arquivo: File; equipamento?: string }

let envio: Promise<ResultadoEnvio> | null = null

async function consultarRelatorio(osId: string): Promise<ServiceReport | null> {
  const resposta = await comPrazo((signal) =>
    pb.send<{ relatorio: ServiceReport | null }>('/backend/v1/os/relatorio', {
      method: 'GET',
      query: { os: osId },
      signal,
    }),
  )
  if (resposta?.relatorio === null) return null
  if (resposta?.relatorio?.id && resposta.relatorio.service_order_id === osId)
    return resposta.relatorio
  throw new Error('O servidor não confirmou a existência do relatório desta OS.')
}

function secaoArray(valor: unknown): EquipmentReportSection[] {
  return Array.isArray(valor) ? valor : []
}

function semRepeticao(nomes: string[]): string[] {
  return [...new Set(nomes)]
}

function nomeLocal(nome: string): boolean {
  return /^(localexec|localprep)-[a-f0-9-]+\./i.test(nome)
}

async function prefixoFoto(nome: string, arquivoLegado?: File): Promise<string> {
  // As fotos novas têm um UUID no nome. Para as antigas, o nome (foto-1.jpg)
  // podia se repetir, então inclui os bytes na chave.
  const chave =
    nomeLocal(nome) || !arquivoLegado
      ? new TextEncoder().encode(nome)
      : await new Blob([nome, '\0', arquivoLegado]).arrayBuffer()
  const digest = await crypto.subtle.digest('SHA-256', chave)
  const hash = [...new Uint8Array(digest).subarray(0, 12)]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('')
  return 'offline_' + hash
}

async function prepararFoto(
  arquivo: File,
  nome: string,
  equipamento?: string,
): Promise<FotoPendente> {
  // O PocketBase acrescenta um sufixo aleatório ao nome enviado.
  const prefixo = await prefixoFoto(nome, arquivo)
  const extensao = /\.[a-z0-9]{2,5}$/i.exec(arquivo.name)?.[0] || '.jpg'
  return {
    prefixo,
    arquivo: new File([arquivo], prefixo + extensao, { type: arquivo.type }),
    equipamento,
  }
}

function nomeDeUpload(prefixo: string, nome: string): boolean {
  return nome.startsWith(prefixo + '_') || nome.startsWith(prefixo + '.')
}

function fotoNoServidor(foto: FotoPendente, nomes: string[] = []): string | undefined {
  return nomes.find((nome) => nomeDeUpload(foto.prefixo, nome))
}

async function nomesParaRemover(removidas: string[], fotos: string[] = []): Promise<string[]> {
  const resultado: string[] = []
  for (const nome of removidas) {
    if (nomeLocal(nome)) {
      const prefixo = await prefixoFoto(nome)
      resultado.push(...fotos.filter((arquivo) => nomeDeUpload(prefixo, arquivo)))
    } else {
      resultado.push(nome)
    }
  }
  return semRepeticao(resultado)
}

function comparar(valor: unknown, esperado: unknown): boolean {
  if (valor === esperado) return true
  if (Array.isArray(esperado)) {
    return (
      Array.isArray(valor) &&
      valor.length === esperado.length &&
      esperado.every((v, i) => comparar(valor[i], v))
    )
  }
  if (!esperado || typeof esperado !== 'object' || !valor || typeof valor !== 'object') return false
  return Object.entries(esperado).every(
    ([chave, v]) => v === undefined || comparar((valor as Record<string, unknown>)[chave], v),
  )
}

function dataRelatorio(valor: unknown): number {
  const texto = String(valor).trim()
  // O formulário grava o ISO de UTC sem o sufixo Z em algumas versões.
  // A comparação deve funcionar também quando o campo do servidor retorna com Z.
  const utcSemFuso = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/
  return Date.parse(utcSemFuso.test(texto) ? texto.replace(' ', 'T') + 'Z' : texto)
}

function relatorioConfere(relatorio: ServiceReport, esperado: Partial<ServiceReport>): boolean {
  return Object.entries(esperado).every(([chave, valor]) => {
    if (valor === undefined) return true
    const real = relatorio[chave as keyof ServiceReport]
    if (real === valor) return true
    if (chave === 'started_at' || chave === 'completed_at') {
      if (!valor) return !real
      return dataRelatorio(real) === dataRelatorio(valor)
    }
    return comparar(real, valor)
  })
}

async function confirmarGravacao<T>(
  gravar: () => Promise<unknown>,
  consultar: () => Promise<T>,
  confere: (registro: T) => boolean,
): Promise<T> {
  let falha: unknown
  try {
    await gravar()
  } catch (erro) {
    if (!respostaIncerta(erro)) throw erro
    falha = erro
  }
  const registro = await consultar()
  if (confere(registro)) return registro
  throw falha || new Error('O servidor não confirmou a gravação. O trabalho continua no aparelho.')
}

function mesmaVersao(atual: ItemFila, anterior: ItemFila): boolean {
  return (
    atual.id === anterior.id &&
    atual.criadoEm === anterior.criadoEm &&
    atual.revisao === anterior.revisao
  )
}

async function enviarFila(baixar: (id: string) => Promise<void>): Promise<ResultadoEnvio> {
  const resultado: ResultadoEnvio = { enviados: 0, conflitos: [], falhas: [] }
  const tecnico = pb.authStore.record as TecnicoOffline | null
  if (!tecnico?.id || !pb.authStore.isValid) return resultado

  for (const item of await offlineDB.listarFila()) {
    const osId = item.osId
    const copia = await offlineDB.lerOrdemDoTecnico(osId, tecnico)
    // Um aparelho compartilhado pode ter uma fila de outra pessoa.
    if (!copia) continue
    const pertence = () => pb.authStore.isValid && pb.authStore.record?.id === tecnico.id
    const versaoAtual = async () => (await offlineDB.listarFila()).some((i) => mesmaVersao(i, item))
    const lerOS = () => comPrazo((signal) => serviceOrdersService.getById(osId, signal))
    const lerRelatorio = () => consultarRelatorio(osId)
    try {
      if (!pertence()) break
      if (!(await versaoAtual())) continue
      const atual = await lerOS()
      if (atual.technician_id !== tecnico.id || atual.empresa_id !== copia.ordem.empresa_id) {
        resultado.conflitos.push({
          osId,
          motivo: 'A OS mudou de empresa ou de técnico. O trabalho continua no aparelho.',
        })
        continue
      }

      const { _finalizar, _fotosPorEquip, equipment_sections, ...campos } = item.payload
      const dados = {
        ...campos,
        service_order_id: osId,
        technician_id: tecnico.id,
      } as Partial<ServiceReport>
      const status = item.statusLocal || (_finalizar ? 'finished' : undefined)
      const conflito = Boolean(item.baseUpdated && atual.updated !== item.baseUpdated)
      if (conflito && atual.status !== status) {
        resultado.conflitos.push({
          osId,
          motivo: 'A OS foi alterada no servidor. O trabalho continua no aparelho.',
        })
        continue
      }

      let relatorio = await lerRelatorio()
      const removidas = await nomesParaRemover(item.fotosExecucaoRemovidas || [], relatorio?.photos)
      const preparacaoRemovidas = await nomesParaRemover(
        item.fotosPreparacaoRemovidas || [],
        relatorio?.preparation_photos,
      )
      const secoes = secaoArray(equipment_sections)
      const porEquip = _fotosPorEquip as Record<string, number> | undefined
      const usaFotosLegadas = item.fotosExecucao === undefined
      const fotosLegadas = usaFotosLegadas ? await fotosLocais.novasDaOrdem(osId) : []
      const equipamentosLegados = secoes.flatMap((secao) =>
        Array<string>(porEquip?.[secao.equipment_id] || 0).fill(secao.equipment_id),
      )
      const fotosExecucao =
        item.fotosExecucao ||
        fotosLegadas.map((arquivo, i) => ({
          arquivo,
          nome: arquivo.name,
          equipamento: secoes.length === 1 ? secoes[0].equipment_id : equipamentosLegados[i],
        }))
      const novas = await Promise.all(
        fotosExecucao.map((foto) => prepararFoto(foto.arquivo, foto.nome, foto.equipamento)),
      )
      const novasPreparacao = await Promise.all(
        (item.fotosPreparacao || []).map((arquivo) => prepararFoto(arquivo, arquivo.name)),
      )
      const fotosLocaisNaSecao = new Set(fotosExecucao.map((foto) => foto.nome))

      function secoesComFotos(relatorio: ServiceReport | null) {
        return secoes.map((secao) => ({
          ...secao,
          photos: semRepeticao([
            ...(secao.photos || []).filter(
              (nome) => !removidas.includes(nome) && !fotosLocaisNaSecao.has(nome),
            ),
            ...novas
              .filter((foto) => foto.equipamento === secao.equipment_id)
              .flatMap((foto) => fotoNoServidor(foto, relatorio?.photos) || []),
          ]),
        }))
      }
      function contemAnexos(relatorio: ServiceReport) {
        return (
          novas.every((foto) => fotoNoServidor(foto, relatorio.photos)) &&
          novasPreparacao.every((foto) => fotoNoServidor(foto, relatorio.preparation_photos)) &&
          removidas.every((nome) => !relatorio.photos?.includes(nome)) &&
          preparacaoRemovidas.every((nome) => !relatorio.preparation_photos?.includes(nome))
        )
      }

      const camposComSecoes = {
        ...dados,
        ...(equipment_sections !== undefined
          ? { equipment_sections: secoesComFotos(relatorio) }
          : {}),
      }
      const relatorioConfirmado =
        relatorio && relatorioConfere(relatorio, camposComSecoes) && contemAnexos(relatorio)

      if (!relatorioConfirmado) {
        if (conflito || atual.status === 'finished' || atual.status === 'canceled') {
          resultado.conflitos.push({
            osId,
            motivo:
              'O servidor não confirmou este relatório e a OS já mudou de estado. O trabalho continua no aparelho.',
          })
          continue
        }
        if (!pertence() || !(await versaoAtual())) continue
        const anterior = relatorio
        relatorio = await confirmarGravacao(
          () =>
            comPrazo((signal) => {
              const opcoes = {
                signal,
                movimentarEstoque: true,
                newPhotos: novas
                  .filter((foto) => !fotoNoServidor(foto, anterior?.photos))
                  .map((foto) => foto.arquivo),
                newPreparationPhotos: novasPreparacao
                  .filter((foto) => !fotoNoServidor(foto, anterior?.preparation_photos))
                  .map((foto) => foto.arquivo),
                deletedPhotos: removidas.filter((nome) => anterior?.photos?.includes(nome)),
                deletedPreparationPhotos: preparacaoRemovidas.filter((nome) =>
                  anterior?.preparation_photos?.includes(nome),
                ),
              }
              return anterior
                ? serviceReportsService.update(anterior.id, camposComSecoes, opcoes)
                : serviceReportsService.create({ ...camposComSecoes, id: osId }, opcoes)
            }, PRAZO_GRAVACAO),
          lerRelatorio,
          (registro) =>
            Boolean(
              registro && relatorioConfere(registro, camposComSecoes) && contemAnexos(registro),
            ),
        )
      }

      if (!relatorio) throw new Error('O servidor não confirmou a gravação do relatório.')
      if (equipment_sections !== undefined) {
        const vinculos = { equipment_sections: secoesComFotos(relatorio) }
        if (!relatorioConfere(relatorio, vinculos)) {
          if (!pertence() || !(await versaoAtual())) continue
          const idRelatorio = relatorio.id
          await confirmarGravacao(
            () =>
              comPrazo(
                (signal) => serviceReportsService.update(idRelatorio, vinculos, { signal }),
                PRAZO_GRAVACAO,
              ),
            lerRelatorio,
            (registro) =>
              Boolean(registro && relatorioConfere(registro, vinculos) && contemAnexos(registro)),
          )
        }
      }
      if (status && atual.status !== status) {
        if (!pertence() || !(await versaoAtual())) continue
        await confirmarGravacao(
          () =>
            comPrazo(
              (signal) => serviceOrdersService.update(osId, { status }, signal),
              PRAZO_GRAVACAO,
            ),
          lerOS,
          (ordem) =>
            ordem.status === status &&
            ordem.technician_id === tecnico.id &&
            ordem.empresa_id === atual.empresa_id,
        )
      }

      if (await offlineDB.removerDaFila(item.id, item)) {
        resultado.enviados += 1
        await fotosLocais.limparNovas(osId).catch(() => {})
        if (pertence()) await baixar(osId).catch(() => {})
      }
    } catch (erro) {
      const motivo = erro instanceof Error ? erro.message : 'Não foi possível enviar o relatório.'
      resultado.falhas.push({ osId, motivo })
    }
  }
  return resultado
}

export const offlineSync = {
  /**
   * Baixa a OS e monta a cópia local COMPLETA para uso sem sinal:
   * OS + relatório + questionário resolvido de cada equipamento + preparação.
   */
  async baixarOrdem(ordemId: string, estoqueBaixado?: StockItem[] | null): Promise<void> {
    if ((await offlineDB.listarFila()).some((item) => item.osId === ordemId)) return
    const ordem = await comPrazo((signal) => serviceOrdersService.getById(ordemId, signal))
    const relatorio = await consultarRelatorio(ordemId)
    let estoque = estoqueBaixado
    if (estoque === undefined && pb.authStore.record?.id === ordem.technician_id) {
      estoque = await comPrazo(
        (signal) => stockService.getByTechnician(ordem.technician_id, undefined, signal),
        10_000,
      ).catch(() => null)
    }

    // Equipamentos da OS (o expand pode vir vazio em OS antiga)
    let equips: Equipment[] = []
    if (Array.isArray(ordem.expand?.equipment_ids) && ordem.expand.equipment_ids.length > 0) {
      equips = ordem.expand.equipment_ids
    } else if (ordem.expand?.equipment_id) {
      equips = [ordem.expand.equipment_id]
    } else if (Array.isArray(ordem.equipment_ids) && ordem.equipment_ids.length > 0) {
      const buscados = await Promise.all(
        ordem.equipment_ids.map((id) => equipmentsService.getById(id).catch(() => null)),
      )
      equips = buscados.filter(Boolean) as Equipment[]
    } else if (ordem.equipment_id) {
      const um = await equipmentsService.getById(ordem.equipment_id).catch(() => null)
      if (um) equips = [um]
    }

    const secoesExistentes: any[] =
      relatorio && Array.isArray((relatorio as any).equipment_sections)
        ? ((relatorio as any).equipment_sections as any[])
        : []

    // Resolve o questionário de cada equipamento e guarda em branco para responder
    const secoes = []
    for (const eq of equips) {
      const existente = secoesExistentes.find((s) => s?.equipment_id === eq.id) || {}
      const respondido = Array.isArray(existente.checklist_data) ? existente.checklist_data : []

      let emBranco: ChecklistItem[] = []
      let nomeTpl = existente.questionnaire_name || ''
      if (respondido.length === 0) {
        const tpl = await questionnaireService.resolveForEquipment(ordem.service_type, eq.type)
        if (tpl && Array.isArray(tpl.questions) && tpl.questions.length > 0) {
          nomeTpl = tpl.name
          emBranco = tpl.questions.map((q) => ({
            question: q.question,
            type: q.type,
            options: q.options,
            required: q.required,
            isOk: q.type === 'check' ? true : undefined,
          }))
        } else {
          nomeTpl = nomeTpl || 'Checklist Padrão'
          emBranco = DEFAULT_CHECKLIST.map((c) => ({ ...c }))
        }
      }

      // Fotos do relatório que ainda não foram atribuídas a nenhum equipamento:
      // numa OS de UM equipamento só, elas são claramente dele.
      let fotosDaSecao: string[] = Array.isArray(existente.photos) ? existente.photos : []
      if (fotosDaSecao.length === 0 && equips.length === 1 && relatorio) {
        const todas = Array.isArray((relatorio as any).photos) ? (relatorio as any).photos : []
        const jaVinculadas = new Set<string>()
        for (const s of secoesExistentes) {
          if (Array.isArray(s?.photos)) for (const p of s.photos) jaVinculadas.add(p)
        }
        fotosDaSecao = todas.filter((p: string) => !jaVinculadas.has(p))
      }

      secoes.push({
        ...existente,
        equipment_id: eq.id,
        equipment_code: eq.code,
        equipment_name: eq.name,
        equipment_type: eq.type,
        technical_summary: existente.technical_summary || '',
        checklist_data: respondido.length > 0 ? respondido : emBranco,
        questionnaire_name: nomeTpl,
        items_used: existente.items_used || [],
        photos: fotosDaSecao,
      })
    }

    // Preparação: usa a salva no relatório ou resolve o template para já vir pronto
    let preparacao: ChecklistItem[] = []
    const tpl = await questionnaireService.resolvePreparation(ordem.service_type)
    const prepTemplate = buildPreparationTemplate(tpl, ordem.service_type)
    if (relatorio && Array.isArray((relatorio as any).checklist_preparation)) {
      preparacao = (relatorio as any).checklist_preparation
    }
    if (preparacao.length === 0) {
      preparacao = initPreparationChecklist(prepTemplate)
    }

    const relatorioLocal = {
      ...(relatorio || {}),
      service_order_id: ordem.id,
      equipment_sections: secoes,
      checklist_preparation: preparacao,
      _preparation_template: prepTemplate,
    }

    const copiada = await offlineDB.salvarOrdem(
      ordem.id,
      ordem as unknown as Record<string, unknown>,
      relatorioLocal as unknown as Record<string, unknown>,
      ordem.updated || '',
      estoque,
    )

    if (copiada === false) return

    // Fotos: baixa agora, com rede, para o PDF sair completo no cliente.
    // Sem isto o relatório impresso offline fica sem imagem, e a foto é prova
    // do serviço prestado.
    if (relatorio) {
      const nomes: string[] = []
      if (Array.isArray((relatorio as any).photos)) nomes.push(...(relatorio as any).photos)
      if (Array.isArray((relatorio as any).preparation_photos))
        nomes.push(...(relatorio as any).preparation_photos)
      for (const sec of secoes) {
        if (Array.isArray(sec.photos)) nomes.push(...sec.photos)
      }
      for (const nome of Array.from(new Set(nomes))) {
        /**
         * URL DO ARQUIVO NO BACKEND (18/12/2026).
         *
         * `getFileUrl` monta a URL pelo host público, que responde com o HTML do
         * aplicativo — foi assim que a foto baixou como `text/html` de 4 KB e a
         * ficha offline mostrava imagem vazia. O binário está no backend.
         */
        const urlFoto = `${pb.baseURL}/api/files/service_reports/${relatorio.id}/${nome}`
        await fotosLocais.guardarDoServidor(relatorio.id, nome, urlFoto).catch(() => false)
      }
    }
  },

  /**
   * Baixa para o aparelho as OS do técnico que ainda não estão concluídas.
   * Chamado quando há rede.
   */
  async baixarMinhasOrdens(technicianId: string): Promise<ResultadoDownload> {
    let baixadas = 0
    let falhas = 0

    const ordens = await serviceOrdersService.getByTechnician(technicianId)
    const estoque = await comPrazo(
      (signal) => stockService.getByTechnician(technicianId, undefined, signal),
      10_000,
    ).catch(() => null)

    // Em série de propósito: poucas OS e um erro numa não derruba as outras.
    //
    // OS finalizadas também são baixadas, por um motivo prático: o técnico
    // muitas vezes precisa REIMPRIMIR o relatório no cliente, depois de já ter
    // finalizado o serviço — e ali pode não ter sinal. A janela é curta (7 dias)
    // para não encher o aparelho com histórico antigo.
    const limiteFinalizadas = Date.now() - 7 * 86_400_000

    for (const ordem of ordens) {
      if (ordem.status === 'canceled') continue
      if (ordem.status === 'finished') {
        const quando = new Date(ordem.updated || ordem.scheduled_date || 0).getTime()
        if (!Number.isFinite(quando) || quando < limiteFinalizadas) continue
      }
      try {
        await this.baixarOrdem(ordem.id, estoque)
        baixadas += 1
      } catch {
        falhas += 1
      }
    }

    return { baixadas, falhas }
  },

  /**
   * Envia o que ficou na fila local.
   *
   * Antes de cada envio confere se o servidor mudou a OS depois da cópia:
   * se mudou, NÃO sobrescreve — devolve como conflito para a pessoa decidir.
   */
  enviarPendentes(): Promise<ResultadoEnvio> {
    if (envio) return envio
    const enviar = () => enviarFila((osId) => this.baixarOrdem(osId))
    const locks = navigator.locks
    envio = (locks ? locks.request('rota-perferro-envio-offline', enviar) : enviar()).finally(
      () => {
        envio = null
      },
    )
    return envio
  },

  /**
   * QUANTAS OS ESTÃO GUARDADAS NO APARELHO — recortado pela EMPRESA ATIVA.
   *
   * PEDIDO DO DONO (18/12/2026): "finalize com o offline", depois de pedir que
   * toda tela mostrasse só a empresa selecionada.
   *
   * O download já baixava recortado (`getByTechnician` soma a cláusula da
   * empresa), mas o que fica GUARDADO no aparelho não tem empresa no contador: o
   * painel dizia "19 OS guardadas" mesmo com o seletor na GF, onde não há OS
   * nenhuma. Número que não corresponde ao que a pessoa vê derruba a confiança
   * no aviso inteiro.
   *
   * A cópia local guarda a OS inteira, então o `empresa_id` está disponível sem
   * ir à rede — que é justamente o ponto: este número é lido SEM sinal.
   */
  async resumo(
    empresaId?: string,
    tecnico?: TecnicoOffline,
  ): Promise<{
    guardadas: number
    pendentes: number
    deOutrasEmpresas: number
  }> {
    const ordens = (await offlineDB.listarOrdens()).filter(
      (item) => !tecnico || pertenceAoTecnico(item.ordem, tecnico),
    )
    const id = empresaId !== undefined ? empresaId : empresaAtivaIdSincrono()
    const visiveis = new Set(
      ordens.filter((item) => !id || item.ordem.empresa_id === id).map((item) => item.id),
    )
    const pendentes = (await offlineDB.listarFila()).filter(
      (item) => !tecnico || visiveis.has(item.osId),
    ).length

    // Sem empresa conhecida, conta tudo: esconder o que está no aparelho faria
    // o técnico sair para a rua achando que baixou nada.
    if (!id) {
      return { guardadas: ordens.length, pendentes, deOutrasEmpresas: 0 }
    }

    let minhas = 0
    let outras = 0
    for (const item of ordens) {
      const daOs = String((item.ordem as { empresa_id?: string })?.empresa_id || '')
      if (!daOs || daOs === id) minhas += 1
      else outras += 1
    }

    return { guardadas: minhas, pendentes, deOutrasEmpresas: outras }
  },
}
