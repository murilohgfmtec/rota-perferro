import pb from '@/lib/pocketbase/client'
import { offlineDB } from '@/lib/offline'
import { empresaAtivaIdSincrono } from '@/lib/empresaAtiva'
import { serviceOrdersService } from '@/services/serviceOrders'
import { serviceReportsService } from '@/services/serviceReports'
import { equipmentsService } from '@/services/equipments'
import { questionnaireService } from '@/services/questionnaire'
import { fotosLocais } from '@/lib/fotosLocais'
import { buildPreparationTemplate, initPreparationChecklist } from '@/lib/preparation'
import type { ChecklistItem, Equipment, ServiceReport } from '@/types/database'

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

export const offlineSync = {
  /**
   * Baixa a OS e monta a cópia local COMPLETA para uso sem sinal:
   * OS + relatório + questionário resolvido de cada equipamento + preparação.
   */
  async baixarOrdem(ordemId: string): Promise<void> {
    const ordem = await serviceOrdersService.getById(ordemId)
    /**
     * RELATÓRIO — lido pela ROTA, não pela coleção (18/12/2026).
     *
     * DEFEITO MEDIDO: o técnico recebia 403 ao ler a coleção de relatórios, mesmo
     * na OS em que é o responsável. O download então gravava a cópia SEM o `id`
     * e SEM as fotos — e o PDF offline saía sem imagem, que é a prova do serviço.
     *
     * A rota `/backend/v1/os/relatorio` faz a mesma checagem de permissão do lado
     * do servidor (admin, quem tem service_orders.view, ou o técnico da OS) e
     * devolve o registro completo, com `photos` e `equipment_sections`.
     *
     * Mantenho a coleção como PRIMEIRA tentativa: para admin e vendedor ela
     * funciona e é o caminho normal. A rota só assume quando a coleção recusa.
     */
    let relatorio = await serviceReportsService.getByServiceOrder(ordemId).catch(() => null)
    if (!relatorio) {
      try {
        const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''
        const resp = await fetch(
          `${baseUrl}/backend/v1/os/relatorio?os=${encodeURIComponent(ordemId)}`,
          {
            headers: { Authorization: pb.authStore.token },
          },
        )
        if (resp.ok) {
          const corpo = (await resp.json()) as { relatorio?: Record<string, unknown> | null }
          if (corpo?.relatorio) {
            relatorio = corpo.relatorio as unknown as typeof relatorio
          }
        }
      } catch {
        /* sem a rota: segue com o que a coleção devolveu (pode ser nulo) */
      }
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
    let prepTemplate = null
    if (relatorio && Array.isArray((relatorio as any).checklist_preparation)) {
      preparacao = (relatorio as any).checklist_preparation
    }
    if (preparacao.length === 0) {
      const tpl = await questionnaireService.resolvePreparation(ordem.service_type)
      prepTemplate = buildPreparationTemplate(tpl, ordem.service_type)
      preparacao = initPreparationChecklist(prepTemplate)
    }

    const relatorioLocal = {
      ...(relatorio || {}),
      service_order_id: ordem.id,
      equipment_sections: secoes,
      checklist_preparation: preparacao,
    }

    await offlineDB.salvarOrdem(
      ordem.id,
      ordem as unknown as Record<string, unknown>,
      relatorioLocal as unknown as Record<string, unknown>,
      ordem.updated || '',
    )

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
        await this.baixarOrdem(ordem.id)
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
  async enviarPendentes(): Promise<ResultadoEnvio> {
    const fila = await offlineDB.listarFila()
    const resultado: ResultadoEnvio = { enviados: 0, conflitos: [], falhas: [] }

    for (const item of fila) {
      try {
        const atual = await serviceOrdersService.getById(item.osId)

        if (item.baseUpdated && atual.updated && atual.updated !== item.baseUpdated) {
          resultado.conflitos.push({
            osId: item.osId,
            motivo:
              'Esta OS foi alterada no servidor depois que você baixou. Suas anotações continuam no aparelho — escolha o que vale antes de enviar.',
          })
          await offlineDB.marcarErroFila(item.id, 'conflito: OS alterada no servidor')
          continue
        }

        // `_finalizar` é um sinal nosso, não um campo do banco: sai do payload.
        const { _finalizar, _fotosPorEquip, ...dadosRelatorio } = item.payload as Record<
          string,
          unknown
        >

        // FOTOS tiradas offline: saem do aparelho agora que há rede.
        // Vão pelo multipart do relatório, que é o único caminho que o
        // PocketBase aceita para arquivo.
        const fotosNovas = await fotosLocais.novasDaOrdem(item.osId).catch(() => [])

        const relatorioExistente = await serviceReportsService.getByServiceOrder(item.osId)
        if (relatorioExistente) {
          await serviceReportsService.update(
            relatorioExistente.id,
            dadosRelatorio as never,
            fotosNovas.length > 0 ? { newPhotos: fotosNovas } : undefined,
          )
        } else {
          await serviceReportsService.create(
            dadosRelatorio as never,
            fotosNovas.length > 0 ? { newPhotos: fotosNovas } : undefined,
          )
        }

        // Confirmadas no servidor: apaga a cópia local das fotos.
        if (fotosNovas.length > 0) {
          await fotosLocais.limparNovas(item.osId).catch(() => {})

          // As fotos chegaram, mas o PocketBase gerou nomes novos para elas e o
          // vínculo com o equipamento (equipment_sections[].photos) aponta para
          // nomes antigos. Sem este passo a foto aparece só no bloco geral do
          // PDF, e não na seção do aparelho a que pertence.
          try {
            const atualizado = await serviceReportsService.getByServiceOrder(item.osId)
            if (atualizado && Array.isArray(atualizado.photos)) {
              const existentes = new Set<string>()
              for (const sec of (atualizado as any).equipment_sections || []) {
                for (const p of sec.photos || []) existentes.add(p)
              }
              const semDono = (atualizado.photos as string[]).filter((p) => !existentes.has(p))

              if (semDono.length > 0) {
                const equipsDoRelatorio = (dadosRelatorio as any).equipment_sections || []
                const secoes = equipsDoRelatorio.map((sec: any) => ({
                  ...sec,
                  photos: Array.from(
                    new Set([
                      ...(sec.photos || []),
                      ...(equipsDoRelatorio.length === 1 ? semDono : []),
                    ]),
                  ),
                }))
                // OS com um único equipamento: a foto é claramente dele.
                // Com vários, o técnico escolheu o aparelho ao tirar a foto, e
                // essa informação está no payload original (`_fotosPorEquip`).
                const porEquip = _fotosPorEquip as Record<string, number> | undefined
                if (porEquip && equipsDoRelatorio.length > 1) {
                  let cursor = 0
                  for (const sec of secoes) {
                    const qtd = porEquip[sec.equipment_id] || 0
                    if (qtd > 0) {
                      sec.photos = Array.from(
                        new Set([...(sec.photos || []), ...semDono.slice(cursor, cursor + qtd)]),
                      )
                      cursor += qtd
                    }
                  }
                }
                await serviceReportsService.update(atualizado.id, {
                  equipment_sections: secoes,
                } as never)
              }
            }
          } catch {
            /* o vínculo é melhor-esforço: a foto já está salva no relatório */
          }
        }

        // Finalizou offline: marca a OS como concluída depois de gravar o relatório.
        if (_finalizar) {
          await serviceOrdersService.update(item.osId, { status: 'finished' } as never)
        }

        // Atualiza a cópia local com o estado novo do servidor
        try {
          await this.baixarOrdem(item.osId)
        } catch {
          /* sem rede de novo: a fila já foi limpa, a cópia fica como está */
        }
        await offlineDB.removerDaFila(item.id)
        resultado.enviados += 1
      } catch (err) {
        const motivo = err instanceof Error ? err.message : 'falha ao enviar'
        resultado.falhas.push({ osId: item.osId, motivo })
        await offlineDB.marcarErroFila(item.id, motivo)
      }
    }

    return resultado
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
  async resumo(empresaId?: string): Promise<{
    guardadas: number
    pendentes: number
    deOutrasEmpresas: number
  }> {
    const ordens = await offlineDB.listarOrdens()
    const pendentes = await offlineDB.contarPendentes()

    const id = empresaId !== undefined ? empresaId : empresaAtivaIdSincrono()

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
