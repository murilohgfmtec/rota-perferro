import { ServiceOrder, Client, ServiceReport, Equipment, ChecklistItem } from '@/types/database'
import { getServiceStatusLabel, getServiceTypeLabel, equipmentKindNoun } from './labels'

import { serviceReportsService } from '@/services/serviceReports'
import { readPreparationChecklist } from './preparation'
import logoPerferroAsset from '@/assets/logos-da-perferro-silmples-verd-azul-1-ea0cb.png'

export interface ServiceReportData {
  order: ServiceOrder
  cliente?: Client
  report?: ServiceReport
  equipments?: Equipment[]
  /**
   * Fotos do aparelho por nome de arquivo, já em `data:` URI.
   * Quando presente, o PDF usa esta versão em vez da URL do servidor — é o que
   * faz as fotos aparecerem no relatório sem internet.
   */
  fotosLocais?: Record<string, string>
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

/**
 * Monta o documento HTML completo do relatório (head + estilo + corpo).
 *
 * Antes esta função abria uma janela `window.open('', '_blank')` e escrevia
 * nela. No computador funcionava; no celular a janela nasce sem histórico e
 * sem botão de fechar — e com o app instalado (PWA) sem barra nenhuma —,
 * deixando o técnico preso. Agora o HTML é só o conteúdo: quem exibe é a rota
 * /servicos/:id/relatorio (src/lib/reportDocument.ts escopa o CSS e extrai o
 * miolo para dentro do app).
 *
 * A folha de estilo daqui é a ÚNICA fonte da aparência do relatório (tela e
 * PDF): alterar aqui muda os dois.
 */
export function buildReportDocumentHtml(data: ServiceReportData): string {
  const { order, cliente, report, equipments = [], fotosLocais } = data

  /**
   * Resolve a URL de uma foto: usa a versão guardada no aparelho (data: URI)
   * quando existir, senão cai na URL do servidor.
   *
   * Por que isso importa: sem internet a URL do servidor não carrega e o
   * relatório sai sem foto nenhuma — e ele é entregue ao cliente na hora.
   */
  const urlDaFoto = (nomeArquivo: string): string => {
    const local = fotosLocais?.[nomeArquivo]
    if (local) return local
    return report ? serviceReportsService.getFileUrl(report, nomeArquivo) : ''
  }

  const allEquipments: Equipment[] =
    equipments.length > 0
      ? equipments
      : order.expand?.equipment_id
        ? [order.expand.equipment_id]
        : []

  const equipMap = new Map<string, Equipment>()
  allEquipments.forEach((eq) => {
    equipMap.set(eq.id, eq)
  })

  const esc = (val: unknown) => (val !== undefined && val !== null ? escapeHtml(String(val)) : '')

  const logoPerferro = logoPerferroAsset

  /**
   * SEPARAÇÃO PEÇA x MÃO DE OBRA (pedido do dono, 02/12/2026):
   * "sai errado, com a mão de obra constando junto com as peças, mas precisa
   * estar vinculada junto com o valor da OS".
   *
   * O QUE ESTAVA ERRADO: todo item do relatório entrava no mesmo balde. A mão
   * de obra aparecia como "Peças/Serviços" e inflava o valor de peças, então o
   * cliente lia "Peças: R$ 470" numa OS em que a peça custou R$ 320.
   *
   * REGRA CERTA:
   *  - PEÇA/PRODUTO  -> soma em Peças.
   *  - SERVIÇO/MÃO DE OBRA -> soma no SERVIÇO, junto com o valor fechado da OS
   *    (`order.total_value`). É a mesma natureza: trabalho, não material.
   *
   * COMO CLASSIFICAR: o item do relatório é JSON e nem sempre guarda o tipo do
   * catálogo (relatórios antigos não guardam). Por isso três pistas, na ordem:
   * `type`, `unit = 'serviço'` e o próprio nome.
   */
  const ehServico = (it: any) => {
    const tipo = String(it?.type || '').toLowerCase()
    if (tipo === 'service') return true
    if (tipo === 'part' || tipo === 'product') return false
    const unidade = String(it?.unit || '').toLowerCase()
    if (unidade.indexOf('servi') >= 0) return true
    const semAcento = String(it?.name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
    return /^(MAO DE OBRA|SERVICO|INSTALACAO|RELOCACAO|ESTRUTURA|VISITA|LAUDO)/.test(semAcento)
  }

  const todosItensRelatorio: any[] = Array.isArray(report?.items_used) ? report!.items_used! : []
  const itensServico = todosItensRelatorio.filter((it) => ehServico(it))
  const itensPeca = todosItensRelatorio.filter((it) => !ehServico(it))

  const somaItens = (lista: any[]) =>
    lista.reduce((acc, it) => acc + (Number(it.price) || 0) * (Number(it.quantity) || 0), 0)

  const totalItemsCost = somaItens(todosItensRelatorio)
  const maoDeObraCost = somaItens(itensServico)
  const pecasCost = somaItens(itensPeca)
  const totalPecasUnidades = itensPeca.reduce((a, b) => a + (Number(b.quantity) || 0), 0)

  // Map de fotos do relatório
  const photosList: string[] = report?.photos
    ? Array.isArray(report.photos)
      ? report.photos
      : [report.photos]
    : []

  // Sessões por equipamento registradas no relatório
  const equipmentSections = report?.equipment_sections || []

  // Questionário e fotos de Preparação (campo real checklist_preparation + alias legado)
  const preparationChecklist: ChecklistItem[] = readPreparationChecklist(report)

  let preparationPhotos: string[] = []
  const rawPrepPhotos = report?.preparation_photos
  if (Array.isArray(rawPrepPhotos)) {
    preparationPhotos = rawPrepPhotos.filter(
      (p): p is string => typeof p === 'string' && p.trim().length > 0,
    )
  } else if (typeof rawPrepPhotos === 'string' && (rawPrepPhotos as string).trim()) {
    preparationPhotos = [(rawPrepPhotos as string).trim()]
  }

  // HTML da Seção de Preparação Inicial (EPIs, isolamento etc.)
  let preparationHtml = ''
  if (preparationChecklist.length > 0 || preparationPhotos.length > 0) {
    const prepItemsHtml = preparationChecklist
      .map((item) => {
        const itemLabel = item.question || item.item || 'Item'
        let statusBadge = ''
        if (
          item.status === 'conforme' ||
          item.isOk === true ||
          item.answer === 'Conforme' ||
          item.answer === 'Sim'
        ) {
          statusBadge = '<span class="status-badge status-conforme">✓ Conforme</span>'
        } else if (
          item.status === 'nao_conforme' ||
          item.isOk === false ||
          item.answer === 'Não Conforme' ||
          item.answer === 'Irregular' ||
          item.answer === 'Não'
        ) {
          statusBadge = '<span class="status-badge status-nao-conforme">✗ Não Conforme</span>'
        } else if (item.answer) {
          statusBadge = `<span class="status-badge status-conforme">${esc(item.answer)}</span>`
        } else {
          statusBadge = '<span class="status-badge status-na">N/A</span>'
        }
        const noteText =
          item.notes ||
          (item.answer &&
          item.answer !== 'Conforme' &&
          item.answer !== 'Não Conforme' &&
          item.answer !== 'Irregular' &&
          item.answer !== 'Sim' &&
          item.answer !== 'Não'
            ? item.answer
            : '-')
        return `
          <tr style="border-bottom: 1px solid #e2e8f0;">
            <td style="padding: 7px 10px; color: #1e293b; font-weight: 500;">${esc(itemLabel)}</td>
            <td style="padding: 7px 10px; text-align: center;">${statusBadge}</td>
            <td style="padding: 7px 10px; color: #64748b; font-size: 11px;">${esc(noteText)}</td>
          </tr>
        `
      })
      .join('')

    const prepPhotosHtml =
      report && preparationPhotos.length > 0
        ? `
        <div style="margin-top: 12px;">
          <div style="font-size: 11px; font-weight: 700; color: #475569; margin-bottom: 6px; text-transform: uppercase;">
            Fotos Comprobatórias de Preparação / Segurança (${preparationPhotos.length}):
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 8px;">
            ${preparationPhotos
              .map((photoName, pIdx) => {
                const photoUrl = urlDaFoto(photoName)
                return `
                  <div style="border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; background: #ffffff; width: 140px;">
                    <div style="height: 100px; background: #0f172a; display: flex; align-items: center; justify-content: center;">
                      <img src="${photoUrl}" alt="Foto Preparação ${pIdx + 1}" style="max-width: 100%; max-height: 100%; object-fit: contain;" />
                    </div>
                    <div style="padding: 3px 6px; font-size: 9px; text-align: center; color: #64748b; background: #f8fafc; border-top: 1px solid #e2e8f0;">
                      Comprovação ${pIdx + 1}
                    </div>
                  </div>
                `
              })
              .join('')}
          </div>
        </div>
      `
        : ''

    preparationHtml = `
      <div class="box" style="page-break-inside: avoid; border-left: 4px solid #81C64D; margin-bottom: 18px;">
        <div class="section-title">Preparação Obrigatória do Local e Segurança (EPIs / Pré-Serviço)</div>
        ${
          preparationChecklist.length > 0
            ? `
          <table>
            <thead>
              <tr>
                <th>Item de Preparação / Segurança</th>
                <th style="width: 130px; text-align: center;">Status</th>
                <th>Observações</th>
              </tr>
            </thead>
            <tbody>
              ${prepItemsHtml}
            </tbody>
          </table>
        `
            : ''
        }
        ${prepPhotosHtml}
      </div>
    `
  }

  // Bloco agrupado POR EQUIPAMENTO
  let equipmentsBlocksHtml = ''

  if (allEquipments.length > 0) {
    equipmentsBlocksHtml = allEquipments
      .map((eq, index) => {
        const sectionData = equipmentSections.find((sec) => sec.equipment_id === eq.id)

        // Peças deste equipamento
        const eqItems = (report?.items_used || []).filter((it) => {
          if (it.equipment_id) return it.equipment_id === eq.id
          if (allEquipments.length === 1) return true
          return false
        })

        const eqItemsCost = eqItems.reduce(
          (acc, it) => acc + (it.price ? it.price * it.quantity : 0),
          0,
        )

        // Checklist do equipamento
        const eqChecklist = sectionData?.checklist_data || []
        const checklistRows = eqChecklist
          .map((item) => {
            const itemLabel = item.question || item.item || 'Item'
            let statusBadge = ''
            if (item.status === 'conforme' || item.isOk === true) {
              statusBadge = '<span class="status-badge status-conforme">✓ Conforme</span>'
            } else if (item.status === 'nao_conforme' || item.isOk === false) {
              statusBadge = '<span class="status-badge status-nao-conforme">✗ Não Conforme</span>'
            } else if (item.answer) {
              statusBadge = `<span class="status-badge status-conforme">${esc(item.answer)}</span>`
            } else {
              statusBadge = '<span class="status-badge status-na">N/A</span>'
            }
            const noteText =
              item.notes ||
              (item.answer && item.answer !== 'Conforme' && item.answer !== 'Irregular'
                ? item.answer
                : '-')
            return `
              <tr style="border-bottom: 1px solid #e2e8f0;">
                <td style="padding: 7px 10px; color: #1e293b; font-weight: 500;">${esc(itemLabel)}</td>
                <td style="padding: 7px 10px; text-align: center;">${statusBadge}</td>
                <td style="padding: 7px 10px; color: #64748b; font-size: 11px;">${esc(noteText)}</td>
              </tr>
            `
          })
          .join('')

        // Peças do equipamento
        const eqItemsRows = eqItems.length
          ? eqItems
              .map((it) => {
                const uPrice = it.price || 0
                const tot = uPrice * it.quantity
                return `
                  <tr style="border-bottom: 1px solid #e2e8f0;">
                    <td style="padding: 7px 10px; color: #1e293b; font-weight: 500;">${esc(it.name)}</td>
                    <td style="padding: 7px 10px; text-align: center; color: #64748b;">${it.quantity} ${esc(it.unit || 'un')}</td>
                    <td style="padding: 7px 10px; text-align: right; color: #64748b; font-size: 11px;">R$ ${uPrice.toFixed(2)}</td>
                    <td style="padding: 7px 10px; text-align: right; color: #1e293b; font-weight: 600;">R$ ${tot.toFixed(2)}</td>
                  </tr>
                `
              })
              .join('') +
            `
              <tr style="background: #f8fafc; font-weight: bold; border-top: 2px solid #cbd5e1;">
                <td colspan="3" style="padding: 8px 10px; text-align: right; color: #314366; text-transform: uppercase; font-size: 10px;">
                  Subtotal das Peças deste ${esc(equipmentKindNoun(eq.type))}:
                </td>
                <td style="padding: 8px 10px; text-align: right; color: #166534; font-size: 12px;">
                  R$ ${eqItemsCost.toFixed(2)}
                </td>
              </tr>
            `
          : '<tr><td colspan="4" style="padding: 8px 10px; text-align: center; color: #94a3b8; font-size: 11px;">Nenhuma peça ou serviço com valor aplicado diretamente neste equipamento.</td></tr>'

        // Fotos do equipamento
        const eqPhotos = sectionData?.photos || []
        const eqPhotosHtml =
          report && eqPhotos.length > 0
            ? `
            <div style="margin-top: 12px;">
              <div style="font-size: 11px; font-weight: 700; color: #475569; margin-bottom: 6px; text-transform: uppercase;">
                Fotos do ${esc(equipmentKindNoun(eq.type))} (${eqPhotos.length}):
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 8px;">
                ${eqPhotos
                  .map((photoName, pIdx) => {
                    const photoUrl = urlDaFoto(photoName)
                    return `
                      <div style="border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; background: #ffffff; width: 140px;">
                        <div style="height: 100px; background: #0f172a; display: flex; align-items: center; justify-content: center;">
                          <img src="${photoUrl}" alt="Foto ${pIdx + 1}" style="max-width: 100%; max-height: 100%; object-fit: contain;" />
                        </div>
                        <div style="padding: 3px 6px; font-size: 9px; text-align: center; color: #64748b; background: #f8fafc; border-top: 1px solid #e2e8f0;">
                          Foto ${pIdx + 1}
                        </div>
                      </div>
                    `
                  })
                  .join('')}
              </div>
            </div>
          `
            : ''

        return `
          <div class="equipment-section-box">
            <div class="equipment-header-banner">
              <div style="flex: 1; min-width: 0;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                  <span style="background: #314366; color: #ffffff; font-size: 11px; font-weight: 800; padding: 2px 8px; border-radius: 4px;">
                    EQUIPAMENTO #${index + 1}
                  </span>
                  <span style="font-family: monospace; font-size: 13px; font-weight: 800; color: #166534; background: #dcfce7; padding: 2px 8px; border-radius: 4px; border: 1px solid #86efac;">
                    TAG: ${esc(eq.code || 'S/TAG')}
                  </span>
                  ${eq.type ? `<span style="font-size: 12px; color: #475569; font-weight: 600;">Tipo: ${esc(eq.type)}</span>` : ''}
                </div>
                <div style="font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 4px;">
                  ${esc(eq.name || 'Climatizador')}
                </div>
                <div style="font-size: 11px; color: #64748b; margin-top: 2px;">
                  ${eq.location_area ? `📍 Localização: <strong>${esc(eq.location_area)}</strong>` : ''}
                  ${eq.capacity_btu ? ` • Vazão: <strong>${esc(eq.capacity_btu)} m³/h</strong>` : ''}
                  ${eq.brand ? ` • Marca: <strong>${esc(eq.brand)}</strong>` : ''}
                  ${eq.model ? ` • Modelo: <strong>${esc(eq.model)}</strong>` : ''}
                  ${eq.serial_number ? ` • Nº de série: <strong>${esc(eq.serial_number)}</strong>` : ''}
                </div>
              </div>
              ${
                allEquipments.length > 1
                  ? `
                <div style="flex-shrink: 0; margin-left: 10px; text-align: center; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 10px; background: #f8fafc;">
                  <div style="font-size: 8px; color: #64748b; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;">Equipamento</div>
                  <div style="font-size: 16px; font-weight: 800; color: #314366; line-height: 1.1;">${index + 1} de ${allEquipments.length}</div>
                </div>
              `
                  : ''
              }
            </div>

            <!-- Vínculo desta seção com o equipamento: sem isto, com vários
                 aparelhos na mesma OS, o cliente não sabe de qual se trata. -->
            <div style="margin-top: 6px; font-size: 10px; color: #475569; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 4px; padding: 5px 8px;">
              Esta seção trata <strong>exclusivamente</strong> do equipamento de TAG
              <strong>${esc(eq.code || 'S/TAG')}</strong>${eq.name ? ` — ${esc(eq.name)}` : ''}.
            </div>

            <!-- Parecer Técnico Específico deste equipamento -->
            <div style="margin-top: 10px; padding: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px;">
              <div style="font-size: 11px; font-weight: 700; color: #314366; text-transform: uppercase; margin-bottom: 4px;">
                Parecer Técnico & Diagnóstico do Equipamento:
              </div>
              <div style="font-size: 12px; color: #1e293b; line-height: 1.4;">
                ${
                  sectionData?.technical_summary
                    ? esc(sectionData.technical_summary).replace(/\n/g, '<br/>')
                    : '<span style="color: #94a3b8; font-style: italic;">Nenhum parecer específico registrado.</span>'
                }
              </div>
            </div>

            <!-- Questionário / Checklist deste equipamento -->
            ${
              eqChecklist.length > 0
                ? `
              <div style="margin-top: 12px;">
                <div style="font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 6px;">
                  Questionário de Avaliação Técnica deste Equipamento (${eqChecklist.length} itens):
                </div>
                <table>
                  <thead>
                    <tr>
                      <th>Item Verificado</th>
                      <th style="width: 120px; text-align: center;">Status</th>
                      <th>Observação / Leitura</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${checklistRows}
                  </tbody>
                </table>
              </div>
            `
                : ''
            }

            <!-- Peças / Serviços com valores aplicados neste equipamento -->
            <div style="margin-top: 12px;">
              <div style="font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; margin-bottom: 6px;">
                Peças e Serviços Utilizados neste Equipamento:
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Descrição do Item</th>
                    <th style="width: 100px; text-align: center;">Quantidade</th>
                    <th style="width: 100px; text-align: right;">Valor Unit.</th>
                    <th style="width: 110px; text-align: right;">Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${eqItemsRows}
                </tbody>
              </table>
            </div>

            <!-- Fotos específicas deste equipamento -->
            ${eqPhotosHtml}
          </div>
        `
      })
      .join('')
  } else {
    // OS sem equipamento cadastrado
    equipmentsBlocksHtml = `
      <div class="box">
        <div class="section-title">Equipamentos</div>
        <div style="font-size: 12px; color: #64748b;">Nenhum equipamento específico vinculado nesta Ordem de Serviço.</div>
        ${
          report?.technical_summary
            ? `
          <div style="margin-top: 10px; padding: 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px;">
            <div style="font-size: 11px; font-weight: 700; color: #314366; text-transform: uppercase; margin-bottom: 4px;">
              Parecer Técnico Geral:
            </div>
            <div style="font-size: 12px; color: #1e293b;">${esc(report.technical_summary)}</div>
          </div>
        `
            : ''
        }
      </div>
    `
  }

  /**
   * Fotos do relatório que não estão vinculadas a nenhum equipamento.
   *
   * Antes elas só eram CONTADAS no resumo financeiro ("Fotos Anexadas: 1") e
   * nunca apareciam — o cliente assinava um relatório dizendo ter foto que ele
   * não via. Agora elas saem num bloco próprio, identificadas como registro
   * geral da OS.
   */
  let fotosSemVinculoHtml = ''
  const fotosVinculadas = new Set<string>()
  for (const sec of equipmentSections) {
    if (Array.isArray(sec?.photos)) for (const p of sec.photos) fotosVinculadas.add(p)
  }
  if (Array.isArray(report?.preparation_photos)) {
    for (const p of report.preparation_photos) fotosVinculadas.add(p)
  }
  const fotosSemDono = photosList.filter((p) => !fotosVinculadas.has(p))

  if (fotosSemDono.length > 0) {
    fotosSemVinculoHtml = `
      <div class="box" style="page-break-inside: avoid;">
        <div class="section-title">Registro Fotográfico Geral da OS (${fotosSemDono.length})</div>
        <div style="display: flex; flex-wrap: wrap; gap: 8px;">
          ${fotosSemDono
            .map(
              (nome, i) => `
            <div style="border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; background: #ffffff; width: 160px;">
              <div style="height: 110px; background: #0f172a; display: flex; align-items: center; justify-content: center;">
                <img src="${urlDaFoto(nome)}" alt="Foto ${i + 1}" style="max-width: 100%; max-height: 100%; object-fit: contain;" />
              </div>
              <div style="padding: 3px 6px; font-size: 9px; text-align: center; color: #64748b; background: #f8fafc; border-top: 1px solid #e2e8f0;">
                Foto ${i + 1} — sem equipamento vinculado
              </div>
            </div>
          `,
            )
            .join('')}
        </div>
      </div>
    `
  }

  // Checklist legado (se for OS antiga que tinha checklist geral e não tem equipment_sections)
  let legacyChecklistHtml = ''
  if (
    (!equipmentSections || equipmentSections.length === 0) &&
    report?.checklist_data &&
    report.checklist_data.length > 0
  ) {
    const legRows = report.checklist_data
      .map((item) => {
        const itemLabel = item.question || item.item || 'Item'
        let statusBadge = ''
        if (item.status === 'conforme' || item.isOk === true) {
          statusBadge = '<span class="status-badge status-conforme">✓ Conforme</span>'
        } else if (item.status === 'nao_conforme' || item.isOk === false) {
          statusBadge = '<span class="status-badge status-nao-conforme">✗ Não Conforme</span>'
        } else if (item.answer) {
          statusBadge = `<span class="status-badge status-conforme">${esc(item.answer)}</span>`
        } else {
          statusBadge = '<span class="status-badge status-na">N/A</span>'
        }
        const noteText =
          item.notes ||
          (item.answer && item.answer !== 'Conforme' && item.answer !== 'Irregular'
            ? item.answer
            : '-')
        return `
          <tr style="border-bottom: 1px solid #e2e8f0;">
            <td style="padding: 7px 10px; color: #1e293b; font-weight: 500;">${esc(itemLabel)}</td>
            <td style="padding: 7px 10px; text-align: center;">${statusBadge}</td>
            <td style="padding: 7px 10px; color: #64748b; font-size: 11px;">${esc(noteText)}</td>
          </tr>
        `
      })
      .join('')

    legacyChecklistHtml = `
      <div class="box" style="page-break-inside: avoid;">
        <div class="section-title">Checklist de Conformidade Técnica (Geral - Histórico)</div>
        <table>
          <thead>
            <tr>
              <th>Item Verificado</th>
              <th style="width: 130px; text-align: center;">Status</th>
              <th>Observação / Leitura</th>
            </tr>
          </thead>
          <tbody>
            ${legRows}
          </tbody>
        </table>
      </div>
    `
  }

  /**
   * PEÇAS E MÃO DE OBRA — SEÇÃO PRÓPRIA DO RELATÓRIO (02/12/2026).
   *
   * BUG RELATADO PELO DONO: "no relatório, não apareceu no PDF qual serviço e
   * qual peça foi adicionado na OS, apenas o valor".
   *
   * CAUSA: a lista de itens vivia DENTRO do bloco de cada equipamento
   * (`eqItems`, filtrado por `equipment_id`). Quando a OS não tem equipamento —
   * ou quando o item é lançado na seção geral da tela, que não carrega
   * `equipment_id` — não existe bloco onde ele caiba. O valor entrava no total
   * (`totalItemsCost`) e o item sumia da vista. O cliente recebia um papel
   * dizendo "R$ 470,00" sem dizer do quê.
   *
   * REGRA NOVA: TODO item do relatório aparece. Os itens que já saem dentro do
   * bloco do equipamento continuam lá (com subtotal); aqui entram os ÓRFÃOS (sem
   * equipamento) e, se a OS não tiver nenhum bloco de equipamento, entram todos.
   * A marcação evita contar duas vezes o mesmo item.
   */
  const todosItens = Array.isArray(report?.items_used) ? report!.items_used! : []
  const idsDosEquipamentos = new Set(allEquipments.map((e) => e.id))
  /**
   * QUEM APARECE NESTA SEÇÃO — sem duplicar (corrigido 02/12/2026).
   *
   * O bloco de cada equipamento mostra: itens com `equipment_id` daquele
   * equipamento E, quando a OS tem UM só equipamento, também os itens SEM
   * `equipment_id` (regra que já existia, para OS antigas).
   *
   * Minha primeira versão desta seção pegava todo item sem `equipment_id`. Numa
   * OS de um equipamento só, o mesmo item sairia DUAS vezes no PDF do cliente —
   * uma no bloco e outra aqui. Duplicar linha em documento que vai assinado é
   * pior que omitir: parece cobrança em dobro.
   *
   * Regra agora: esta seção recebe o COMPLEMENTO exato do que o bloco mostra.
   */
  let itensForaDeBloco: any[]
  if (allEquipments.length === 0) {
    // OS sem equipamento: não existe bloco, então todos vêm para cá.
    itensForaDeBloco = todosItens
  } else if (allEquipments.length === 1) {
    // O bloco já absorve os itens sem vínculo: aqui só restam os órfãos
    // (apontando para equipamento que não está mais na OS).
    itensForaDeBloco = todosItens.filter(
      (it) => it.equipment_id && !idsDosEquipamentos.has(it.equipment_id),
    )
  } else {
    // Vários equipamentos: o bloco só mostra o que tem vínculo com o dele.
    itensForaDeBloco = todosItens.filter(
      (it) => !it.equipment_id || !idsDosEquipamentos.has(it.equipment_id),
    )
  }

  // `ehServico` é declarada uma única vez, no bloco financeiro acima.
  const linhasItensGerais = itensForaDeBloco
    .map((it) => {
      const uPrice = Number(it.price) || 0
      const qtd = Number(it.quantity) || 1
      const servico = ehServico(it)
      const tot = uPrice * qtd
      return `
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 7px 10px; color: #1e293b; font-weight: 500;">
            ${esc(it.name)}
            ${
              servico
                ? '<span style="display: inline-block; margin-left: 6px; padding: 1px 6px; background: #dcfce7; color: #166534; border-radius: 4px; font-size: 9px; font-weight: 700; text-transform: uppercase;">Mão de obra</span>'
                : ''
            }
            ${
              it.equipment_code
                ? '<span style="display: block; font-size: 10px; color: #94a3b8; font-weight: 400;">Equipamento ' +
                  esc(it.equipment_code) +
                  '</span>'
                : ''
            }
          </td>
          <td style="padding: 7px 10px; text-align: center; color: #64748b;">${
            servico ? '—' : qtd + ' ' + esc(it.unit || 'un')
          }</td>
          <td style="padding: 7px 10px; text-align: right; color: #64748b; font-size: 11px;">R$ ${uPrice.toFixed(2)}</td>
          <td style="padding: 7px 10px; text-align: right; color: #1e293b; font-weight: 600;">R$ ${tot.toFixed(2)}</td>
        </tr>
      `
    })
    .join('')

  const itensGeraisHtml = itensForaDeBloco.length
    ? `
      <div class="box" style="page-break-inside: avoid;">
        <div class="section-title">Peças e Mão de Obra Aplicadas</div>
        <table>
          <thead>
            <tr>
              <th>Descrição do Item</th>
              <th style="width: 100px; text-align: center;">Quantidade</th>
              <th style="width: 100px; text-align: right;">Valor Unit.</th>
              <th style="width: 110px; text-align: right;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${linhasItensGerais}
          </tbody>
        </table>
        <div style="margin-top: 8px; font-size: 9px; color: #94a3b8;">
          Serviços não têm quantidade: são cobrados por serviço, não por unidade.
        </div>
      </div>
    `
    : ''

  // Resumo Financeiro Geral da OS.
  // Um único total fecha o bloco: valor do serviço (order.total_value) + peças/insumos
  // lançados no relatório. Antes o mesmo valor aparecia até três vezes ("Valor da OS",
  // "Valor Definido da OS" e "Total Peças/Serviços") e o total não existia — o cliente
  // tinha de somar de cabeça. total_value pode ser null/'' na base: conta como 0.
  const serviceValue = Number(order.total_value) || 0

  /**
   * MÃO DE OBRA VAI JUNTO COM O VALOR DA OS (dono, 02/12/2026).
   *
   * "precisa estar vinculada junto com o valor da OS".
   *
   * Os dois são a mesma coisa para o cliente: TRABALHO. Somam na linha
   * "Serviço". Peça é MATERIAL e fica na sua própria linha. Antes tudo caía em
   * "Peças/Serviços" e o papel dizia que a OS tinha R$ 470 de peça quando a
   * peça custou R$ 320 — a mão de obra ia embutida no lugar errado.
   */
  const maoDeObra = Number(maoDeObraCost) || 0
  const pecas = Number(pecasCost) || 0
  const servicoComMaoDeObra = serviceValue + maoDeObra
  const serviceTotalValue = servicoComMaoDeObra + pecas

  const money = (value: number) =>
    (Number(value) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const fmtServico = money(servicoComMaoDeObra)
  const fmtMaoObra = money(maoDeObra)
  const fmtPecas = money(pecas)
  const formattedServiceTotal = money(serviceTotalValue)

  // Detalhamento: Serviço (OS + mão de obra) e Peças, separados. Quando há mão
  // de obra, ela aparece aberta dentro de "Serviço" para o cliente conferir.
  const summaryBreakdownHtml =
    servicoComMaoDeObra > 0 || pecas > 0
      ? `<div style="display: flex; flex-wrap: wrap; gap: 4px 18px; margin-top: 10px; padding-top: 8px; border-top: 1px dashed #cbd5e1; font-size: 11px; color: #64748b;">
          ${
            servicoComMaoDeObra > 0
              ? `<span>Serviço: <strong style="color: #475569;">${fmtServico}</strong>${
                  maoDeObra > 0
                    ? `<span style="color: #94a3b8;"> (OS ${money(serviceValue)} + mão de obra ${fmtMaoObra})</span>`
                    : ''
                }</span>`
              : ''
          }
          ${
            pecas > 0
              ? `<span>Peças: <strong style="color: #475569;">${fmtPecas}</strong></span>`
              : ''
          }
        </div>`
      : ''

  const summaryTotalHtml = `
      <div style="margin-top: 10px; padding: 10px 14px; background: #f0fdf4; border: 1px solid #bbf7d0; border-left: 4px solid #81C64D; border-radius: 6px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px; page-break-inside: avoid;">
        <div>
          <div style="font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; color: #166534; font-weight: 800;">
            Valor Total do Serviço
          </div>
          ${summaryBreakdownHtml}
        </div>
        <div style="font-size: 20px; font-weight: 800; color: #166534; white-space: nowrap;">
          ${formattedServiceTotal}
        </div>
      </div>
  `

  const summaryBoxHtml = `
    <div class="box" style="page-break-inside: avoid;">
      <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #81C64D; padding-bottom: 6px; margin-bottom: 10px; flex-wrap: wrap; gap: 8px;">
        <div class="section-title" style="margin-bottom: 0; border-bottom: none; padding-bottom: 0;">
          Resumo Geral da Ordem de Serviço
        </div>
      </div>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; font-size: 12px; color: #475569;">
        <div><strong>Equipamentos Atendidos:</strong> ${allEquipments.length}</div>
        <div><strong>Total de Peças/Insumos:</strong> ${totalPecasUnidades} un</div>
        <div><strong>Fotos Anexadas:</strong> ${photosList.length}</div>
      </div>
      ${summaryTotalHtml}
    </div>
  `

  const printContent = `
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
      <meta charset="UTF-8">
      <title>Relatório de Serviço - ${esc(order.order_number)}</title>
      <style>
        @media print {
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .no-print { display: none !important; }
          .equipment-section-box { page-break-inside: avoid; margin-bottom: 24px; }
        }
        body {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          color: #0f172a;
          margin: 0;
          padding: 24px;
          background: #ffffff;
          line-height: 1.5;
        }
        .header-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-bottom: 4px solid #81C64D;
          margin-bottom: 20px;
          background: #314366;
          color: #ffffff;
          padding: 14px 20px;
          border-radius: 8px;
          gap: 16px;
        }
        .logo-box {
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          background: #ffffff;
          padding: 8px 14px;
          border-radius: 8px;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
        }
        .logo-box img {
          display: block;
          height: auto;
          max-height: 54px;
          max-width: 180px;
          object-fit: contain;
          object-position: center;
        }
        .accent-pill {
          background: #81C64D;
          color: #121926;
          font-weight: 800;
          font-size: 12px;
          padding: 4px 10px;
          border-radius: 9999px;
          display: inline-block;
          letter-spacing: 0.05em;
        }
        .box {
          border: 1px solid #cbd5e1;
          border-radius: 8px;
          padding: 14px 16px;
          margin-bottom: 16px;
          background: #f8fafc;
        }
        .equipment-section-box {
          border: 1px solid #cbd5e1;
          border-radius: 8px;
          padding: 14px 16px;
          margin-bottom: 18px;
          background: #ffffff;
        }
        .equipment-header-banner {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          border-bottom: 2px solid #81C64D;
          padding-bottom: 10px;
          margin-bottom: 10px;
        }
        .section-title {
          font-size: 13px;
          font-weight: 700;
          color: #314366;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          margin-bottom: 10px;
          border-bottom: 2px solid #81C64D;
          padding-bottom: 4px;
          display: inline-block;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 12px;
          background: #ffffff;
          border: 1px solid #e2e8f0;
          border-radius: 6px;
          overflow: hidden;
        }
        th {
          background: #f1f5f9;
          text-align: left;
          padding: 8px 10px;
          color: #475569;
          font-weight: 600;
          border-bottom: 2px solid #cbd5e1;
        }
        .status-badge {
          display: inline-block;
          padding: 2px 8px;
          border-radius: 9999px;
          font-weight: 700;
          font-size: 10px;
        }
        .status-conforme {
          background: #dcfce7;
          color: #166534;
        }
        .status-nao-conforme {
          background: #fee2e2;
          color: #991b1b;
        }
        .status-na {
          background: #f1f5f9;
          color: #64748b;
        }
      </style>
    </head>
    <body>
      <div class="header-bar">
        <div class="logo-box">
          <img src="${logoPerferro}" alt="Perferro Climatizadores" />
        </div>
        <div style="flex: 1;">
          <h1 style="margin: 0; font-size: 18px; font-weight: 800; letter-spacing: -0.02em;">Perferro Climatizadores</h1>
          <p style="margin: 2px 0 0; font-size: 11px; opacity: 0.9;">Relatório Técnico de Execução e Manutenção de Climatizadores Evaporativos</p>
        </div>
        <div style="text-align: right;">
          <div class="accent-pill">${esc(order.order_number)}</div>
          <div style="font-size: 11px; margin-top: 4px; opacity: 0.85;">Data: ${esc(order.scheduled_date)}</div>
        </div>
      </div>

      <!-- Dados do Cliente e da OS -->
      <div class="box" style="page-break-inside: avoid;">
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
          <div>
            <div class="section-title">Dados do Cliente</div>
            <div style="font-size: 14px; font-weight: 700; color: #0f172a;">${esc(cliente?.name || 'Cliente')}</div>
            ${cliente?.company_name ? `<div style="font-size: 11px; color: #64748b;">${esc(cliente.company_name)}</div>` : ''}
            ${cliente?.document ? `<div style="font-size: 11px; color: #64748b;">CNPJ/CPF: ${esc(cliente.document)}</div>` : ''}
            <div style="font-size: 11px; color: #64748b; margin-top: 4px;">
              ${esc(cliente?.address || '-')} ${cliente?.neighborhood ? `- ${esc(cliente.neighborhood)}` : ''}<br/>
              ${esc(cliente?.city || '-')}${cliente?.state ? `/${esc(cliente.state)}` : ''} | Tel: ${esc(cliente?.phone || '-')}
            </div>
          </div>
          <div>
            <div class="section-title">Dados do Serviço</div>
            <div style="font-size: 13px; font-weight: 700; color: #314366;">${esc(order.title)}</div>
            <div style="font-size: 11px; color: #475569; margin-top: 2px;">
              <strong>Tipo:</strong> ${esc(getServiceTypeLabel(order.service_type))} | <strong>Status:</strong> ${esc(getServiceStatusLabel(order.status).toUpperCase())}<br/>
              <strong>Técnico Responsável:</strong> ${esc(order.expand?.technician_id?.name || 'Não atribuído')}<br/>
              ${order.description ? `<strong>Orientações:</strong> ${esc(order.description)}` : ''}
            </div>
          </div>
        </div>
      </div>

      <!-- 1. Preparação Obrigatória Inicial -->
      ${preparationHtml}

      <!-- 2. Detalhamento Separado POR EQUIPAMENTO -->
      ${equipmentsBlocksHtml}

      <!-- 2b. Peças e mão de obra que não pertencem a um bloco de equipamento.
           Sem esta seção, OS sem equipamento (ou item lançado na parte geral da
           tela) mostrava só o valor no resumo, sem dizer do quê (02/12/2026). -->
      ${itensGeraisHtml}

      <!-- Fotos que não pertencem a nenhum equipamento -->
      ${fotosSemVinculoHtml}

      <!-- Checklist legado se existir -->
      ${legacyChecklistHtml}

      <!-- 3. Resumo Financeiro e Peças -->
      ${summaryBoxHtml}

      <!-- 4. Assinaturas -->
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 20px; page-break-inside: avoid;">
        <div style="border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; text-align: center;">
          <div style="height: 50px; display: flex; align-items: flex-end; justify-content: center;">
            <div style="font-weight: 600; font-size: 12px; color: #314366;">${esc(order.expand?.technician_id?.name || 'Técnico Responsável')}</div>
          </div>
          <div style="border-top: 1px solid #94a3b8; margin-top: 6px; padding-top: 4px; font-size: 10px; color: #64748b;">
            Assinatura do Técnico Responsável
          </div>
        </div>

        <div style="border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; text-align: center;">
          <div style="height: 50px; display: flex; align-items: center; justify-content: center;">
            ${
              report?.customer_signature
                ? `
              <img src="${report.customer_signature}" alt="Assinatura Cliente" style="max-height: 48px; max-width: 100%; object-fit: contain;" />
            `
                : '<span style="font-size: 11px; color: #94a3b8;">Assinatura Coletada Digitalmente</span>'
            }
          </div>
          <div style="border-top: 1px solid #94a3b8; margin-top: 6px; padding-top: 4px; font-size: 10px; color: #64748b;">
            ${esc(report?.customer_name || 'Assinatura do Cliente / Responsável no Local')}
            ${report?.customer_document ? `<br/><span style="font-size: 9px;">Doc: ${esc(report.customer_document)}</span>` : ''}
          </div>
        </div>
      </div>

      <div style="margin-top: 24px; text-align: center; font-size: 9px; color: #94a3b8; border-top: 1px solid #f1f5f9; padding-top: 8px;">
        Relatório gerado eletronicamente pelo Sistema de Gestão de Equipe Perferro Climatizadores.
        Escaneie o QR Code individual do climatizador para consultar seu histórico completo de manutenções.
      </div>
    </body>
    </html>
  `

  return printContent
}

/**
 * Miolo do relatório (conteúdo de <body>, sem head/estilo).
 *
 * A rota /servicos/:id/relatorio injeta este HTML na própria página com
 * dangerouslySetInnerHTML e aplica REPORT_PRINT_CSS (src/lib/reportStyles.ts).
 * Assim a estrutura do relatório continua tendo UMA fonte — o documento
 * montado acima — e a tela não reinventa o markup.
 */
export function buildReportBodyHtml(data: ServiceReportData): string {
  const documentHtml = buildReportDocumentHtml(data)
  const match = documentHtml.match(/<body[^>]*>([\s\S]*)<\/body>/i)
  return match ? match[1].trim() : documentHtml
}
