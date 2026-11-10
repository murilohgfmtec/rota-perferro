import React, { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { equipmentsService } from '@/services/equipments'
import { serviceOrdersService } from '@/services/serviceOrders'
import { serviceReportsService } from '@/services/serviceReports'
import type { Equipment, ServiceOrder, ServiceReport } from '@/types/database'
import { generateQRCodeSvg, getPublicEquipmentUrl } from '@/lib/qrcode'
import { getServiceStatusLabel } from '@/lib/labels'
import {
  Wrench,
  ShieldCheck,
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Building2,
  FileCheck,
  UserCheck,
  PackageCheck,
} from 'lucide-react'

export default function PublicEquipmentHistory() {
  const { codeOrId } = useParams<{ codeOrId: string }>()
  const [equipment, setEquipment] = useState<Equipment | null>(null)
  const [orders, setOrders] = useState<ServiceOrder[]>([])
  const [reportsMap, setReportsMap] = useState<Record<string, ServiceReport>>({})
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function load() {
      if (!codeOrId) return
      try {
        setLoading(true)
        // Try finding by code, otherwise by id
        let eq = await equipmentsService.getByCode(codeOrId)
        if (!eq) {
          try {
            eq = await equipmentsService.getById(codeOrId)
          } catch {
            /* intentionally ignored */
          }
        }

        if (eq) {
          setEquipment(eq)
          const history = await serviceOrdersService.getByEquipment(eq.id)
          setOrders(history)

          // Preload reports for each order
          const rMap: Record<string, ServiceReport> = {}
          await Promise.all(
            history.map(async (o) => {
              const r = await serviceReportsService.getByServiceOrder(o.id)
              if (r) rMap[o.id] = r
            }),
          )
          setReportsMap(rMap)
        }
      } catch (err) {
        console.error('Erro ao carregar histórico público:', err)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [codeOrId])

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0d131f] flex items-center justify-center text-slate-400 text-sm">
        Carregando histórico do equipamento...
      </div>
    )
  }

  if (!equipment) {
    return (
      <div className="min-h-screen bg-[#0d131f] flex items-center justify-center p-4">
        <div className="bg-[#121926] border border-slate-800 rounded-2xl p-8 max-w-md text-center text-white space-y-3">
          <AlertTriangle className="w-10 h-10 text-amber-400 mx-auto" />
          <h1 className="text-lg font-bold">Equipamento Não Localizado</h1>
          <p className="text-xs text-slate-400">
            A etiqueta ou código QR escaneado não corresponde a nenhum equipamento ativo em nosso
            sistema.
          </p>
        </div>
      </div>
    )
  }

  const qrUrl = generateQRCodeSvg(getPublicEquipmentUrl(equipment.code || equipment.id), 110)

  return (
    <div className="min-h-screen bg-[#0d131f] text-slate-100 p-4 sm:p-6 lg:p-8 font-sans">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Brand Header */}
        <div className="flex items-center justify-between bg-[#121926] border border-slate-800 rounded-2xl p-5 shadow-lg">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-[#81C64D] text-[#121926] font-bold shadow-md shadow-[#81C64D]/25">
              <Wrench className="w-6 h-6" />
            </div>
            <div>
              <div className="font-extrabold text-base tracking-tight text-white font-display">
                CLIMATIZADORES PERFERRO
              </div>
              <div className="text-[11px] uppercase tracking-wider text-[#81C64D] font-semibold">
                Certificado Digital de Manutenção
              </div>
            </div>
          </div>

          <div className="hidden sm:block text-right">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/20">
              <ShieldCheck className="w-3.5 h-3.5" />
              Equipamento Autenticado
            </span>
          </div>
        </div>

        {/* Equipment Profile Card */}
        <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-extrabold text-[#81C64D] bg-[#81C64D]/10 px-2.5 py-0.5 rounded">
                  {equipment.code}
                </span>
                <span className="text-xs text-slate-400">•</span>
                <span className="text-xs text-slate-300 font-semibold">{equipment.type}</span>
              </div>
              <h1 className="text-xl font-bold text-white mt-1.5">{equipment.name}</h1>
              <p className="text-xs text-slate-400 mt-1">
                Cliente:{' '}
                <strong className="text-slate-200">{equipment.expand?.client_id?.name}</strong>
              </p>
            </div>

            <div className="bg-white p-2 rounded-xl border border-slate-700 shrink-0 self-center sm:self-auto">
              <img src={qrUrl} alt="QR Code" className="w-20 h-20" />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-800">
              <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                Marca
              </span>
              <span className="text-white font-medium">{equipment.brand || '-'}</span>
            </div>
            <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-800">
              <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                Modelo
              </span>
              <span className="text-white font-medium">{equipment.model || '-'}</span>
            </div>
            <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-800">
              <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                Vazão de Ar
              </span>
              <span className="text-white font-medium">
                {equipment.capacity_btu ? `${equipment.capacity_btu} m³/h` : '-'}
              </span>
            </div>
            <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-800">
              <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                Localização
              </span>
              <span className="text-white font-medium">{equipment.location_area || '-'}</span>
            </div>
          </div>
        </div>

        {/* Maintenance History */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <FileCheck className="w-5 h-5 text-[#81C64D]" />
              Histórico de Manutenções & Vistorias ({orders.length})
            </h2>
          </div>

          {orders.length === 0 ? (
            <div className="bg-[#121926] border border-slate-800 rounded-2xl p-8 text-center text-slate-500 text-xs">
              Nenhuma manutenção registrada para este equipamento até o momento.
            </div>
          ) : (
            orders.map((order) => {
              const rep = reportsMap[order.id]

              return (
                <div
                  key={order.id}
                  className="bg-[#121926] border border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#81C64D]">
                        {order.order_number}
                      </span>
                      <span className="text-xs text-slate-400">•</span>
                      <span className="text-xs font-semibold text-white">{order.title}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          order.status === 'finished'
                            ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                            : order.status === 'in_progress'
                              ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                              : order.status === 'paused'
                                ? 'bg-violet-500/20 text-violet-400 border border-violet-500/30'
                                : 'bg-sky-500/20 text-sky-400 border border-sky-500/30'
                        }`}
                      >
                        {getServiceStatusLabel(order.status).toUpperCase()}
                      </span>
                      <span className="text-xs text-slate-400 flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {order.scheduled_date}
                      </span>
                    </div>
                  </div>

                  {/* Summary / technical notes */}
                  {(() => {
                    const eqSec = Array.isArray(rep?.equipment_sections)
                      ? rep.equipment_sections.find(
                          (sec) =>
                            sec.equipment_id === equipment.id ||
                            sec.equipment_code === equipment.code,
                        )
                      : null

                    const rawSummary =
                      eqSec?.technical_summary ||
                      eqSec?.observations ||
                      rep?.technical_summary ||
                      ''
                    const summary = typeof rawSummary === 'string' ? rawSummary.trim() : ''

                    if (!summary) return null

                    return (
                      <div className="bg-slate-900/80 p-3 rounded-xl border border-slate-800 text-xs text-slate-300 space-y-1">
                        <strong className="text-slate-200 flex items-center gap-1.5 font-semibold text-[11px] uppercase tracking-wider text-[#81C64D]">
                          <Wrench className="w-3.5 h-3.5" />
                          Parecer Técnico do Equipamento:
                        </strong>
                        <p className="whitespace-pre-line leading-relaxed text-slate-200">
                          {summary}
                        </p>
                      </div>
                    )
                  })()}

                  {/* Peças Trocadas no Equipamento neste serviço */}
                  {(() => {
                    if (!rep?.items_used || rep.items_used.length === 0) return null

                    // Filtra peças deste equipamento específico (ou todas caso a OS seja exclusiva deste equipamento ou peça sem id específico)
                    const relevantItems = rep.items_used.filter((it) => {
                      if (!it.equipment_id && !it.equipment_code) return true
                      return (
                        it.equipment_id === equipment.id ||
                        it.equipment_code === equipment.code ||
                        it.equipment_code === equipment.name
                      )
                    })

                    if (relevantItems.length === 0) return null

                    // Procura descrição ou notas técnicas da seção do equipamento correspondente
                    const eqSection = Array.isArray(rep.equipment_sections)
                      ? rep.equipment_sections.find(
                          (sec) =>
                            sec.equipment_id === equipment.id ||
                            sec.equipment_code === equipment.code,
                        )
                      : null

                    const techDesc =
                      eqSection?.observations ||
                      rep.technical_summary ||
                      'Substituição e manutenção preventiva/corretiva das peças'

                    const serviceDateFormatted =
                      rep.completed_at ||
                      (order.scheduled_date
                        ? order.scheduled_date.split('-').reverse().join('/')
                        : '-')

                    return (
                      <div className="space-y-2 pt-1 border-t border-slate-800/80">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                            <PackageCheck className="w-3.5 h-3.5 text-[#81C64D]" />
                            Peças Trocadas & Componentes ({relevantItems.length})
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            Data: {serviceDateFormatted}
                          </span>
                        </div>

                        <div className="space-y-2">
                          {relevantItems.map((item, idx) => (
                            <div
                              key={idx}
                              className="bg-slate-900/70 border border-slate-800 rounded-xl p-3 text-xs space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="font-semibold text-slate-200 flex items-center gap-2">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#81C64D]" />
                                  <span>{item.name}</span>
                                </div>
                                <span className="font-mono text-xs font-bold text-[#81C64D] bg-[#81C64D]/10 px-2 py-0.5 rounded">
                                  {item.quantity} {item.unit || 'un'}
                                </span>
                              </div>

                              <div className="text-[11px] text-slate-400 pl-3.5 border-l border-slate-800">
                                <span className="text-slate-500 font-medium">
                                  Descrição do Técnico:{' '}
                                </span>
                                <span className="text-slate-300">{techDesc}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  })()}

                  {/* Questionário / Checklist Respondido do Equipamento */}
                  {(() => {
                    // Busca checklist específico deste equipamento nos equipment_sections
                    const eqSec = Array.isArray(rep?.equipment_sections)
                      ? rep.equipment_sections.find(
                          (sec) =>
                            sec.equipment_id === equipment.id ||
                            sec.equipment_code === equipment.code,
                        )
                      : null

                    const checklistToShow = eqSec?.checklist_data?.length
                      ? eqSec.checklist_data
                      : rep?.checklist_data || []

                    if (!checklistToShow || checklistToShow.length === 0) return null

                    return (
                      <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                        <div className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                          <span>
                            Questionário Respondido deste Equipamento ({checklistToShow.length})
                          </span>
                          {eqSec && (
                            <span className="text-[10px] text-[#81C64D] font-normal">
                              Avaliação individual
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          {checklistToShow.map((c, i) => {
                            const itemText = c.item || c.question || `Item ${i + 1}`
                            const isConforme =
                              c.status === 'conforme' ||
                              c.isOk === true ||
                              (!c.status && c.isOk !== false)
                            const isNaoConforme = c.status === 'nao_conforme' || c.isOk === false
                            const isNa = c.status === 'na'

                            return (
                              <div
                                key={i}
                                className="flex flex-col p-2 rounded-lg bg-slate-900/60 border border-slate-800 space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-slate-300 text-[11px] truncate">
                                    {itemText}
                                  </span>
                                  <span
                                    className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                                      isConforme
                                        ? 'bg-emerald-500/20 text-emerald-400'
                                        : isNaoConforme
                                          ? 'bg-rose-500/20 text-rose-400'
                                          : 'bg-slate-800 text-slate-400'
                                    }`}
                                  >
                                    {isConforme
                                      ? 'CONFORME'
                                      : isNaoConforme
                                        ? 'NÃO CONFORME'
                                        : 'N/A'}
                                  </span>
                                </div>
                                {c.notes && (
                                  <p className="text-[10px] text-slate-400 italic">
                                    Obs: {c.notes}
                                  </p>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })()}

                  {/* Customer signature receipt */}
                  {rep?.customer_signature && (
                    <div className="pt-2 flex items-center justify-between text-xs text-slate-400 border-t border-slate-800/80">
                      <div>
                        Assinado por:{' '}
                        <strong className="text-white">{rep.customer_name || 'Responsável'}</strong>
                      </div>
                      <div className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        Assinatura Coletada no Local
                      </div>
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>

        {/* Public Footer */}
        <div className="text-center text-xs text-slate-500 pt-6 border-t border-slate-800/60">
          Perferro Climatizadores • Histórico Público de Manutenções do Climatizador
        </div>
      </div>
    </div>
  )
}
