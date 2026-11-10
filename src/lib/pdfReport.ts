import type { ServiceOrder, ServiceReport, Equipment, Client } from '@/types/database'
import { generateQRCodeSvg, getPublicEquipmentUrl } from '@/lib/qrcode'
import { serviceReportsService } from '@/services/serviceReports'
import { getServiceTypeLabel, getServiceStatusLabel } from '@/lib/labels'
// Logo usada também no Layout/Login — importada pelo bundler, vira URL estática garantida
import logoPerferro from '@/assets/logos-da-perferro-silmples-verd-azul-1-ea0cb.png'

export interface ServiceReportData {
  order: ServiceOrder
  report?: ServiceReport | null
  equipment?: Equipment | null
  equipments?: Equipment[]
  client?: Client | null
}

/** Escapa texto do usuário para inserção segura no HTML do relatório */
function esc(value?: string | null): string {
  if (value === null || value === undefined) return ''
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function generateReportPrintWindow(data: ServiceReportData) {
  const { order, report, equipment, equipments, client } = data
  const allEquipments: Equipment[] =
    equipments && equipments.length > 0
      ? equipments
      : equipment
        ? [equipment]
        : order.expand?.equipment_ids && order.expand.equipment_ids.length > 0
          ? order.expand.equipment_ids
          : order.expand?.equipment_id
            ? [order.expand.equipment_id]
            : []

  const singleEquip = allEquipments[0]
  const qrUrl = singleEquip
    ? generateQRCodeSvg(getPublicEquipmentUrl(singleEquip.code || singleEquip.id), 120)
    : ''

  const checklistHtml = report?.checklist_data?.length
    ? report.checklist_data
        .map((item, idx) => {
          const ok = item.isOk !== false
          return `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 8px 12px; font-weight: 500; color: #334155;">${idx + 1}. ${esc(item.question)}</td>
        <td style="padding: 8px 12px; text-align: center;">
          <span style="display: inline-block; padding: 2px 8px; border-radius: 9999px; font-size: 11px; font-weight: 600; background: ${ok ? '#dcfce7' : '#fee2e2'}; color: ${ok ? '#15803d' : '#b91c1c'};">
            ${ok ? 'CONFORME' : 'NÃO CONFORME'}
          </span>
        </td>
        <td style="padding: 8px 12px; color: #64748b; font-size: 12px;">${esc(item.answer || item.notes || '-')}</td>
      </tr>
    `
        })
        .join('')
    : '<tr><td colspan="3" style="padding: 12px; text-align: center; color: #94a3b8;">Nenhum item de checklist registrado</td></tr>'

  const cliente = client || order.expand?.client_id
  const equipamento = equipment || order.expand?.equipment_id

  // Mapeia equipamentos para lookup fácil
  const equipMap = new Map<string, Equipment>()
  allEquipments.forEach((eq) => {
    equipMap.set(eq.id, eq)
  })

  // Mapeia foto -> equipamento a partir de equipment_sections
  const photoToEquipLabel = new Map<string, string>()
  if (Array.isArray(report?.equipment_sections)) {
    report.equipment_sections.forEach((sec: any) => {
      const eqName = sec.equipment_code
        ? `${sec.equipment_code} (${sec.equipment_name || 'Climatizador'})`
        : sec.equipment_name || 'Equipamento'
      if (Array.isArray(sec.photos)) {
        sec.photos.forEach((photoName: string) => {
          photoToEquipLabel.set(photoName, eqName)
        })
      }
    })
  }

  const totalItemsCost = (report?.items_used || []).reduce(
    (acc, it) => acc + (it.price ? it.price * it.quantity : 0),
    0,
  )

  const itemsHtml = report?.items_used?.length
    ? report.items_used
        .map((item) => {
          // Identifica equipamento da peça
          let equipTag = ''
          if (item.equipment_code || item.equipment_name) {
            equipTag = item.equipment_code
              ? `${item.equipment_code} — ${item.equipment_name || ''}`
              : item.equipment_name || ''
          } else if (item.equipment_id && equipMap.has(item.equipment_id)) {
            const eq = equipMap.get(item.equipment_id)!
            equipTag = `${eq.code || ''} — ${eq.name}`
          } else if (allEquipments.length === 1) {
            equipTag = `${allEquipments[0].code || ''} — ${allEquipments[0].name}`
          }

          const unitPrice = item.price || 0
          const itemTotal = unitPrice * item.quantity

          return `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 8px 12px; color: #334155; font-weight: 500;">
          <div>${esc(item.name)}</div>
          ${
            equipTag
              ? `<div style="font-size: 10px; color: #166534; font-weight: 600; margin-top: 2px;">
                   Aplicado no: <strong>${esc(equipTag)}</strong>
                 </div>`
              : ''
          }
        </td>
        <td style="padding: 8px 12px; text-align: center; color: #64748b;">${item.quantity} ${esc(item.unit || 'un')}</td>
        <td style="padding: 8px 12px; text-align: right; color: #64748b; font-size: 11px;">R$ ${unitPrice.toFixed(2)}</td>
        <td style="padding: 8px 12px; text-align: right; color: #334155; font-weight: 600;">R$ ${itemTotal.toFixed(2)}</td>
      </tr>
    `
        })
        .join('') +
      `
      <tr style="background: #f8fafc; font-weight: bold; border-top: 2px solid #cbd5e1;">
        <td colspan="3" style="padding: 10px 12px; text-align: right; color: #314366; text-transform: uppercase; font-size: 11px;">
          Valor Total da Ordem de Serviço:
        </td>
        <td style="padding: 10px 12px; text-align: right; color: #166534; font-size: 14px;">
          R$ ${totalItemsCost.toFixed(2)}
        </td>
      </tr>
    `
    : '<tr><td colspan="4" style="padding: 12px; text-align: center; color: #94a3b8;">Nenhuma peça utilizada</td></tr>'

  // Extrai lista de fotos salvas no PocketBase
  const photosList: string[] = report?.photos
    ? Array.isArray(report.photos)
      ? report.photos
      : [report.photos]
    : []

  const photosHtml =
    report && photosList.length > 0
      ? `
    <div class="box" style="page-break-inside: avoid;">
      <div class="section-title">Registro Fotográfico da Execução</div>
      <div style="display: grid; grid-template-columns: repeat(${Math.min(photosList.length, 3)}, 1fr); gap: 12px; margin-top: 8px;">
        ${photosList
          .map((photoName, idx) => {
            const photoUrl = serviceReportsService.getFileUrl(report, photoName)
            const attachedEquip =
              photoToEquipLabel.get(photoName) ||
              (allEquipments.length === 1
                ? `${allEquipments[0].code || ''} ${allEquipments[0].name}`.trim()
                : '')
            return `
          <div style="border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; background: #ffffff;">
            <div style="height: 160px; display: flex; align-items: center; justify-content: center; background: #0f172a;">
              <img src="${photoUrl}" alt="Registro ${idx + 1}" style="max-height: 100%; max-width: 100%; object-fit: contain; display: block;" />
            </div>
            <div style="padding: 6px 8px; font-size: 11px; color: #475569; background: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center;">
              <div style="font-weight: 600; color: #0f172a;">Foto ${idx + 1}</div>
              ${
                attachedEquip
                  ? `<div style="font-size: 10px; color: #166534; font-weight: 700; margin-top: 2px;">
                       Equipamento: ${esc(attachedEquip)}
                     </div>`
                  : `<div style="font-size: 10px; color: #64748b; margin-top: 2px;">Registro Geral</div>`
              }
            </div>
          </div>
        `
          })
          .join('')}
      </div>
    </div>
  `
      : ''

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
        }
        body {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          color: #1e293b;
          background: #ffffff;
          margin: 0;
          padding: 24px;
        }
        .header-bar {
          background: #314366;
          color: white;
          padding: 20px 24px;
          border-radius: 8px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 16px;
          margin-bottom: 24px;
        }
        .logo-box {
          background: #ffffff;
          border-radius: 8px;
          padding: 8px 12px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .logo-box img { height: 44px; width: auto; max-width: 180px; object-fit: contain; display: block; }
        .accent-pill {
          background: #81C64D;
          color: #111827;
          font-weight: 700;
          padding: 4px 12px;
          border-radius: 9999px;
          font-size: 12px;
          text-transform: uppercase;
        }
        .box {
          border: 1px solid #e2e8f0;
          border-radius: 8px;
          padding: 16px;
          margin-bottom: 16px;
          background: #f8fafc;
          page-break-inside: avoid;
        }
        .equipment-card {
          border: 1px solid #cbd5e1;
          border-radius: 8px;
          padding: 12px 14px;
          background: #ffffff;
          page-break-inside: avoid;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .section-title {
          font-size: 14px;
          font-weight: 700;
          color: #314366;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          margin-bottom: 12px;
          border-bottom: 2px solid #81C64D;
          padding-bottom: 4px;
          display: inline-block;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13px;
        }
        th {
          background: #f1f5f9;
          text-align: left;
          padding: 8px 12px;
          color: #475569;
          font-weight: 600;
          border-bottom: 2px solid #cbd5e1;
        }
      </style>
    </head>
    <body>
      <div class="no-print" style="margin-bottom: 20px; text-align: right;">
        <button onclick="window.print()" style="background: #81C64D; color: #0f172a; border: none; padding: 10px 20px; font-weight: bold; border-radius: 6px; cursor: pointer; font-size: 14px;">
          🖨️ Imprimir / Salvar como PDF
        </button>
      </div>

      <div class="header-bar">
        <div class="logo-box">
          <img src="${logoPerferro}" alt="Perferro Climatizadores" />
        </div>
        <div style="flex: 1;">
          <h1 style="margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.02em;">Perferro Climatizadores</h1>
          <p style="margin: 4px 0 0; font-size: 12px; opacity: 0.9;">Relatório Técnico de Execução e Manutenção de Climatizadores Evaporativos</p>
        </div>
        <div style="text-align: right;">
          <div class="accent-pill">${esc(order.order_number)}</div>
          <div style="font-size: 11px; margin-top: 6px; opacity: 0.85;">Data: ${esc(order.scheduled_date)}</div>
        </div>
      </div>

      <div class="box">
        <div class="section-title">Dados do Cliente</div>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px;">
          <div>
            <div style="font-size: 15px; font-weight: 700; color: #0f172a;">${esc(cliente?.name || 'Cliente')}</div>
            ${cliente?.company_name ? `<div style="font-size: 12px; color: #64748b; margin-top: 2px;">${esc(cliente.company_name)}</div>` : ''}
            ${cliente?.document ? `<div style="font-size: 12px; color: #64748b; margin-top: 2px;">CNPJ/CPF: ${esc(cliente.document)}</div>` : ''}
          </div>
          <div style="font-size: 12px; color: #64748b;">
            <div><strong>Endereço:</strong> ${esc(cliente?.address || '-')} ${cliente?.neighborhood ? `- ${esc(cliente.neighborhood)}` : ''}</div>
            <div style="margin-top: 2px;"><strong>Cidade/UF:</strong> ${esc(cliente?.city || '-')}${cliente?.state ? `/${esc(cliente.state)}` : ''}</div>
            <div style="margin-top: 2px;"><strong>Telefone:</strong> ${esc(cliente?.phone || '-')} | <strong>E-mail:</strong> ${esc(cliente?.email || '-')}</div>
          </div>
        </div>
      </div>

      <div class="box" style="page-break-inside: auto;">
        <div class="section-title">
          ${allEquipments.length > 1 ? `Equipamentos Atendidos (${allEquipments.length})` : 'Equipamento Atendido'}
        </div>
        ${
          allEquipments.length === 0
            ? '<div style="font-size: 12px; color: #64748b;">Nenhum equipamento vinculado nesta Ordem de Serviço.</div>'
            : allEquipments.length === 1
              ? `
              <div class="equipment-card">
                <div>
                  <div style="font-size: 14px; font-weight: 700; color: #0f172a;">${esc(singleEquip.name)}</div>
                  <div style="font-size: 12px; color: #64748b; margin-top: 2px;">
                    Tag: <strong style="color: #314366; font-family: monospace;">${esc(singleEquip.code || '-')}</strong>
                    ${singleEquip.type ? ` | Tipo: <strong>${esc(singleEquip.type)}</strong>` : ''}
                    ${singleEquip.capacity_btu ? ` | Vazão: <strong>${esc(singleEquip.capacity_btu)} m³/h</strong>` : ''}
                  </div>
                  ${singleEquip.location_area ? `<div style="font-size: 12px; color: #64748b; margin-top: 2px;">Localização: <strong>${esc(singleEquip.location_area)}</strong></div>` : ''}
                </div>
                ${
                  qrUrl
                    ? `
                  <div style="text-align: center; flex-shrink: 0;">
                    <img src="${qrUrl}" alt="QR Histórico" style="width: 72px; height: 72px; border-radius: 6px; border: 1px solid #cbd5e1; padding: 2px; background: white; display: block;" />
                    <div style="font-size: 9px; color: #64748b; margin-top: 2px; font-weight: 600;">QR Histórico</div>
                  </div>
                `
                    : ''
                }
              </div>
            `
              : `
              <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px;">
                ${allEquipments
                  .map((eq) => {
                    const eqQr = generateQRCodeSvg(getPublicEquipmentUrl(eq.code || eq.id), 60)
                    return `
                      <div class="equipment-card">
                        <div style="flex: 1; min-width: 0;">
                          <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 2px;">
                            <span style="font-family: monospace; font-size: 12px; font-weight: 800; color: #166534; background: #dcfce7; padding: 1px 6px; border-radius: 4px;">
                              ${esc(eq.code || 'S/TAG')}
                            </span>
                            ${eq.type ? `<span style="font-size: 11px; color: #64748b;">${esc(eq.type)}</span>` : ''}
                          </div>
                          <div style="font-size: 13px; font-weight: 700; color: #0f172a; word-break: break-word;">
                            ${esc(eq.name || 'Climatizador')}
                          </div>
                          <div style="font-size: 11px; color: #64748b; margin-top: 3px;">
                            ${eq.location_area ? `📍 ${esc(eq.location_area)}` : 'Setor não informado'}
                            ${eq.capacity_btu ? ` • ${esc(eq.capacity_btu)} m³/h` : ''}
                          </div>
                        </div>
                        ${
                          eqQr
                            ? `
                          <div style="text-align: center; flex-shrink: 0; margin-left: 8px;">
                            <img src="${eqQr}" alt="QR" style="width: 55px; height: 55px; border: 1px solid #cbd5e1; border-radius: 4px; padding: 2px; background: white; display: block;" />
                            <div style="font-size: 8px; color: #64748b; margin-top: 1px;">Histórico</div>
                          </div>
                        `
                            : ''
                        }
                      </div>
                    `
                  })
                  .join('')}
              </div>
            `
        }
      </div>

      <div class="box">
        <div class="section-title">Serviço Realizado</div>
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; font-size: 12px; margin-bottom: 10px;">
          <div><strong>Título:</strong> ${esc(order.title)}</div>
          <div><strong>Tipo de Serviço:</strong> ${esc(getServiceTypeLabel(order.service_type))}</div>
          <div><strong>Técnico:</strong> ${esc(order.expand?.technician_id?.name || 'Não atribuído')}</div>
          <div><strong>Status:</strong> <span style="font-weight: 700; color: #314366;">${esc(getServiceStatusLabel(order.status).toUpperCase())}</span></div>
        </div>
        ${order.description ? `<div style="font-size: 12px; color: #475569;"><strong>Descrição:</strong> ${esc(order.description)}</div>` : ''}
        ${
          report?.technical_summary
            ? `
          <div style="margin-top: 8px; padding-top: 8px; border-top: 1px dashed #cbd5e1; font-size: 12px; color: #1e293b;">
            <strong>Parecer Técnico:</strong><br/>
            ${esc(report.technical_summary)}
          </div>
        `
            : ''
        }
      </div>

      <div class="box">
        <div class="section-title">Checklist de Conformidade Técnica</div>
        <table>
          <thead>
            <tr>
              <th>Item Verificado</th>
              <th style="width: 130px; text-align: center;">Status</th>
              <th>Observação / Leitura</th>
            </tr>
          </thead>
          <tbody>
            ${checklistHtml}
          </tbody>
        </table>
      </div>

      <div class="box">
        <div class="section-title">Peças e Insumos Utilizados do Estoque</div>
        <table>
          <thead>
            <tr>
              <th>Descrição do Item</th>
              <th style="width: 110px; text-align: center;">Quantidade</th>
              <th style="width: 110px; text-align: right;">Valor Unit.</th>
              <th style="width: 120px; text-align: right;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
          </tbody>
        </table>
      </div>

      ${photosHtml}

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 24px; page-break-inside: avoid;">
        <div style="border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; text-align: center;">
          <div style="height: 60px; display: flex; align-items: flex-end; justify-content: center;">
            <div style="font-weight: 600; font-size: 13px; color: #314366;">${esc(order.expand?.technician_id?.name || 'Técnico Responsável')}</div>
          </div>
          <div style="border-top: 1px solid #94a3b8; margin-top: 8px; padding-top: 4px; font-size: 11px; color: #64748b;">
            Assinatura do Técnico Responsável
          </div>
        </div>

        <div style="border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; text-align: center;">
          <div style="height: 60px; display: flex; align-items: center; justify-content: center;">
            ${
              report?.customer_signature
                ? `
              <img src="${report.customer_signature}" alt="Assinatura Cliente" style="max-height: 55px; max-width: 100%; object-fit: contain;" />
            `
                : '<span style="font-size: 12px; color: #94a3b8;">Assinatura Coletada Digitalmente</span>'
            }
          </div>
          <div style="border-top: 1px solid #94a3b8; margin-top: 8px; padding-top: 4px; font-size: 11px; color: #64748b;">
            ${esc(report?.customer_name || 'Assinatura do Cliente / Responsável no Local')}
            ${report?.customer_document ? `<br/><span style="font-size: 10px;">Doc: ${esc(report.customer_document)}</span>` : ''}
          </div>
        </div>
      </div>

      <div style="margin-top: 28px; text-align: center; font-size: 10px; color: #94a3b8; border-top: 1px solid #f1f5f9; padding-top: 8px;">
       Relatório gerado eletronicamente pelo Sistema de Gestão de Equipe Perferro Climatizadores.
       Escaneie o QR Code do equipamento para consultar o histórico completo de manutenções.
     </div>
    </body>
    </html>
  `

  const printWindow = window.open('', '_blank')
  if (!printWindow) {
    alert(
      'O navegador bloqueou a janela de impressão. Permita pop-ups para gerar o relatório em PDF.',
    )
    return
  }
  printWindow.document.open()
  printWindow.document.write(printContent)
  printWindow.document.close()
  // Garante que o diálogo de impressão apareça após a renderização (e da logo carregar)
  printWindow.addEventListener?.('load', () => {
    try {
      printWindow.focus()
    } catch {
      /* intentionally ignored */
    }
  })
}
