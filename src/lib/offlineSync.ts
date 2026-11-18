import { offlineDB } from '@/lib/offline'
import { serviceOrdersService } from '@/services/serviceOrders'
import { serviceReportsService } from '@/services/serviceReports'

/**
 * Sincronização entre o aparelho e o servidor para o trabalho em campo.
 *
 * Cenário que isso resolve: o técnico está no prédio do cliente, sem sinal, e
 * precisa abrir a OS que já tinha baixado ao sair da base. Ao voltar o sinal,
 * o que ele produziu sobe.
 *
 * Decisão de projeto — um dono por OS: o sistema define um técnico responsável
 * por ordem de serviço, então não existe edição simultânea da mesma OS por
 * duas pessoas. O único caso parecido, o MESMO técnico em dois aparelhos, é
 * tratado pelo baseUpdated: se o servidor mudou depois da cópia baixada, o
 * envio é recusado e a decisão fica com a pessoa.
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

export const offlineSync = {
  /** Baixa uma OS específica (usada ao abrir a OS com rede). */
  async baixarOrdem(ordemId: string): Promise<void> {
    const ordem = await serviceOrdersService.getById(ordemId)
    const relatorio = await serviceReportsService.getByServiceOrder(ordemId)
    await offlineDB.salvarOrdem(
      ordemId,
      ordem as unknown as Record<string, unknown>,
      (relatorio as unknown as Record<string, unknown>) || null,
      ordem.updated || '',
    )
  },

  /**
   * Baixa para o aparelho as OS do técnico que ainda não estão concluídas,
   * junto com o relatório de cada uma. Chamado quando há rede.
   */
  async baixarMinhasOrdens(technicianId: string): Promise<ResultadoDownload> {
    let baixadas = 0
    let falhas = 0

    const ordens = await serviceOrdersService.getByTechnician(technicianId)

    // Em série de propósito: poucas OS e um erro numa não derruba as outras.
    for (const ordem of ordens) {
      if (ordem.status === 'finished' || ordem.status === 'canceled') continue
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

        const relatorioExistente = await serviceReportsService.getByServiceOrder(item.osId)

        if (relatorioExistente) {
          await serviceReportsService.update(relatorioExistente.id, item.payload as never)
        } else {
          await serviceReportsService.create(item.payload as never)
        }

        await this.baixarOrdem(item.osId)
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

  /** Quantas OS estão guardadas no aparelho e quantas têm envio pendente. */
  async resumo(): Promise<{ guardadas: number; pendentes: number }> {
    const ordens = await offlineDB.listarOrdens()
    const pendentes = await offlineDB.contarPendentes()
    return { guardadas: ordens.length, pendentes }
  },
}
