import React, { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { generateQRCodeSvg, getPublicEquipmentUrl } from '@/lib/qrcode'
import { getServiceTypeLabel } from '@/lib/labels'
import { ShieldCheck, Calendar, FileCheck, Wrench, Loader2, AlertTriangle } from 'lucide-react'

/**
 * Histórico público do equipamento, aberto pelo QR Code do aparelho.
 *
 * Mudou junto com o fechamento das regras de acesso: antes esta página lia as
 * coleções direto do banco, e por isso `equipments` precisava ficar pública —
 * o que deixava 79 equipamentos visíveis para qualquer pessoa na internet.
 * Agora ela lê uma rota própria (`/backend/v1/publico/equipamento/{codigo}`)
 * que devolve apenas o necessário.
 *
 * O que a versão pública mostra: código, nome, tipo, localização, vazão e as
 * manutenções CONCLUÍDAS, com número, data, tipo de serviço e resumo.
 * O que saiu: nome do cliente, peças trocadas com quantidade, questionário com
 * observações e assinatura. Quem lê o QR na rua não precisa disso.
 */

interface EquipamentoPublico {
  codigo: string
  nome: string
  tipo: string
  local: string
  vazao: string
}

interface ManutencaoPublica {
  numero: string
  data: string
  tipo: string
  resumo: string
}

const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''

export default function PublicEquipmentHistory() {
  const { codeOrId } = useParams<{ codeOrId: string }>()
  const [equipamento, setEquipamento] = useState<EquipamentoPublico | null>(null)
  const [historico, setHistorico] = useState<ManutencaoPublica[]>([])
  const [loading, setLoading] = useState(true)
  const [naoEncontrado, setNaoEncontrado] = useState(false)

  useEffect(() => {
    async function load() {
      if (!codeOrId) return
      try {
        setLoading(true)
        setNaoEncontrado(false)
        const res = await fetch(
          `${baseUrl}/backend/v1/publico/equipamento/${encodeURIComponent(codeOrId)}`,
        )
        if (res.status === 404) {
          setNaoEncontrado(true)
          return
        }
        if (!res.ok) throw new Error('falha ao consultar')
        const data = await res.json()
        setEquipamento(data.equipamento)
        setHistorico(Array.isArray(data.historico) ? data.historico : [])
      } catch {
        setNaoEncontrado(true)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [codeOrId])

  const formatarData = (valor: string) => {
    if (!valor) return '-'
    const partes = valor.slice(0, 10).split('-')
    return partes.length === 3 ? `${partes[2]}/${partes[1]}/${partes[0]}` : valor
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0d131f] flex items-center justify-center text-slate-400 text-sm gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        Carregando histórico...
      </div>
    )
  }

  if (naoEncontrado || !equipamento) {
    return (
      <div className="min-h-screen bg-[#0d131f] text-slate-100 p-6 flex items-center justify-center">
        <div className="bg-[#121926] border border-slate-800 rounded-2xl p-8 text-center max-w-md space-y-3">
          <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
          <h1 className="text-base font-bold text-white">Equipamento não encontrado</h1>
          <p className="text-xs text-slate-400">
            Confira o código do aparelho na etiqueta do QR Code. Se o problema continuar, fale com a
            Perferro Climatizadores.
          </p>
        </div>
      </div>
    )
  }

  const qrUrl = generateQRCodeSvg(getPublicEquipmentUrl(equipamento.codigo), 110)

  return (
    <div className="min-h-screen bg-[#0d131f] text-slate-100 p-4 sm:p-6 lg:p-8 font-sans">
      <div className="max-w-3xl mx-auto space-y-6">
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
                Histórico de Manutenção
              </div>
            </div>
          </div>

          <div className="hidden sm:block text-right">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/20">
              <ShieldCheck className="w-3.5 h-3.5" />
              Registro Oficial
            </span>
          </div>
        </div>

        <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-extrabold text-[#81C64D] bg-[#81C64D]/10 px-2.5 py-0.5 rounded">
                  {equipamento.codigo}
                </span>
                {equipamento.tipo && (
                  <>
                    <span className="text-xs text-slate-400">•</span>
                    <span className="text-xs text-slate-300 font-semibold">{equipamento.tipo}</span>
                  </>
                )}
              </div>
              <h1 className="text-xl font-bold text-white mt-1.5">{equipamento.nome}</h1>
            </div>

            <div className="bg-white p-2 rounded-xl border border-slate-700 shrink-0 self-center sm:self-auto">
              <img src={qrUrl} alt="QR Code" className="w-20 h-20" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-800">
              <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                Vazão
              </span>
              <span className="text-white font-medium">
                {equipamento.vazao ? `${equipamento.vazao} m³/h` : '-'}
              </span>
            </div>
            <div className="bg-slate-900/60 p-3 rounded-xl border border-slate-800">
              <span className="text-slate-500 block text-[10px] uppercase font-semibold">
                Localização
              </span>
              <span className="text-white font-medium">{equipamento.local || '-'}</span>
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <FileCheck className="w-5 h-5 text-[#81C64D]" />
            Manutenções Realizadas ({historico.length})
          </h2>

          {historico.length === 0 ? (
            <div className="bg-[#121926] border border-slate-800 rounded-2xl p-8 text-center text-slate-500 text-xs">
              Nenhuma manutenção concluída registrada para este equipamento até o momento.
            </div>
          ) : (
            historico.map((m, idx) => (
              <div
                key={`${m.numero}-${idx}`}
                className="bg-[#121926] border border-slate-800 rounded-2xl p-5 space-y-3 shadow-sm"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold text-[#81C64D]">{m.numero}</span>
                    <span className="text-xs text-slate-400">•</span>
                    <span className="text-xs font-semibold text-white">
                      {getServiceTypeLabel(m.tipo)}
                    </span>
                  </div>
                  <span className="text-xs text-slate-400 flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    {formatarData(m.data)}
                  </span>
                </div>

                {m.resumo && (
                  <div className="bg-slate-900/80 p-3 rounded-xl border border-slate-800 text-xs text-slate-300 space-y-1">
                    <strong className="text-slate-200 flex items-center gap-1.5 font-semibold text-[11px] uppercase tracking-wider text-[#81C64D]">
                      <Wrench className="w-3.5 h-3.5" />
                      Resumo do Serviço
                    </strong>
                    <p className="whitespace-pre-line leading-relaxed text-slate-200">{m.resumo}</p>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="text-center text-xs text-slate-500 pt-6 border-t border-slate-800/60">
          Perferro Climatizadores • Histórico de Manutenções do Equipamento
        </div>
      </div>
    </div>
  )
}
