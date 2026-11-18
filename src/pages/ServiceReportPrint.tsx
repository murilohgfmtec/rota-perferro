import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Loader2, Printer } from 'lucide-react'
import { serviceOrdersService } from '@/services/serviceOrders'
import { serviceReportsService } from '@/services/serviceReports'
import { equipmentsService } from '@/services/equipments'
import type { Equipment, ServiceOrder, ServiceReport } from '@/types/database'
import { buildReportBodyHtml } from '@/lib/pdfReport'
import { REPORT_PRINT_CSS } from '@/lib/reportStyles'
import { fotosLocais } from '@/lib/fotosLocais'
import { offlineDB } from '@/lib/offline'
import { Button } from '@/components/ui/button'

/**
 * Relatório da OS em tela cheia, DENTRO do app (rota autenticada).
 *
 * Por que existe: o botão "Imprimir / Gerar PDF" abria uma janela
 * `window.open('', '_blank')` preenchida com document.write. No computador
 * funcionava; no celular essa janela nasce sem histórico e sem botão de fechar
 * e, com o app instalado (PWA em standalone), sem barra de navegador — o
 * técnico ficava preso e precisava fechar e reabrir o app.
 *
 * Agora o relatório é uma rota normal: "Voltar" é navegação do app e
 * "Imprimir" é window.print() nesta mesma página. O CSS de impressão esconde
 * as barras de ação, então o PDF sai igual ao de antes.
 *
 * A rota é registrada FORA do <Layout> (sem menu lateral): a tela é só o
 * relatório, e não há cromo do app para atrapalhar a impressão.
 */
export default function ServiceReportPrint() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [order, setOrder] = useState<ServiceOrder | null>(null)
  const [report, setReport] = useState<ServiceReport | null>(null)
  const [equipments, setEquipments] = useState<Equipment[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  // Fotos em data: URI, vindas do aparelho — é o que faz a foto aparecer sem rede.
  const [fotosMapa, setFotosMapa] = useState<Record<string, string>>({})
  // iPhone com o app instalado: o window.print() pode não abrir a impressão
  // (limitação do iOS em modo standalone). Só nesse caso mostramos a saída.
  const [showIosPrintHint, setShowIosPrintHint] = useState(false)

  useEffect(() => {
    async function load() {
      if (!id) return
      try {
        setLoading(true)
        setLoadFailed(false)

        // SEM REDE: vai direto na cópia do aparelho. Tentar o servidor primeiro
        // gastaria segundos de espera para depois falhar, e o técnico no cliente
        // não tem tempo para isso.
        const semRede = typeof navigator !== 'undefined' && !navigator.onLine
        let ord: ServiceOrder | null = null
        let copia = null

        if (semRede) {
          copia = await offlineDB.lerOrdem(id).catch(() => null)
          if (copia?.ordem) ord = copia.ordem as unknown as ServiceOrder
        }
        if (!ord) {
          ord = await serviceOrdersService.getById(id)
          setOrder(ord)
        } else {
          setOrder(ord)
        }

        // Mesma resolução de equipamentos usada na tela de detalhe da OS:
        // expand.equipment_ids → equipment_ids → expand.equipment_id → equipment_id
        let resolved: Equipment[] = []
        if (Array.isArray(ord.expand?.equipment_ids) && ord.expand.equipment_ids.length > 0) {
          resolved = ord.expand.equipment_ids
        } else if (Array.isArray(ord.equipment_ids) && ord.equipment_ids.length > 0) {
          const fetched = await Promise.all(
            ord.equipment_ids.map((eqId) => equipmentsService.getById(eqId).catch(() => null)),
          )
          resolved = fetched.filter(Boolean) as Equipment[]
        } else if (ord.expand?.equipment_id) {
          resolved = [ord.expand.equipment_id]
        } else if (ord.equipment_id) {
          const single = await equipmentsService.getById(ord.equipment_id).catch(() => null)
          if (single) resolved = [single]
        }
        setEquipments(resolved)

        // Relatório: da cópia local quando existe (é a versão mais confiável
        // offline); senão do servidor.
        let rep: ServiceReport | null = null
        if (copia?.relatorio) {
          rep = copia.relatorio as unknown as ServiceReport
        } else {
          rep = await serviceReportsService.getByServiceOrder(id)
        }
        setReport(rep)

        // Fotos: guarda as do servidor no aparelho e monta o mapa `data:` para o
        // PDF sair completo mesmo sem internet.
        if (rep) {
          const nomes: string[] = []
          if (Array.isArray(rep.photos)) nomes.push(...rep.photos)
          if (Array.isArray(rep.preparation_photos)) nomes.push(...rep.preparation_photos)
          if (Array.isArray((rep as any).equipment_sections)) {
            for (const sec of (rep as any).equipment_sections) {
              if (Array.isArray(sec?.photos)) nomes.push(...sec.photos)
            }
          }

          const mapa: Record<string, string> = {}
          for (const nome of Array.from(new Set(nomes))) {
            // Com rede, aproveita para baixar e guardar no aparelho.
            if (navigator.onLine) {
              await fotosLocais
                .guardarDoServidor(rep.id, nome, serviceReportsService.getFileUrl(rep, nome))
                .catch(() => false)
            }
            const uri = await fotosLocais.comoDataUri(`${rep.id}:${nome}`).catch(() => null)
            if (uri) mapa[nome] = uri
          }
          setFotosMapa(mapa)
        }
      } catch {
        // Falha de rede ao abrir o relatório: tenta o que está no aparelho.
        const copiaLocal = await offlineDB.lerOrdem(id).catch(() => null)
        if (copiaLocal?.ordem) {
          setOrder(copiaLocal.ordem as unknown as ServiceOrder)
          setReport((copiaLocal.relatorio as unknown as ServiceReport) || null)
          const mapa: Record<string, string> = {}
          const rep = copiaLocal.relatorio as unknown as ServiceReport
          if (rep?.id) {
            const nomes: string[] = []
            if (Array.isArray(rep.photos)) nomes.push(...rep.photos)
            if (Array.isArray(rep.preparation_photos)) nomes.push(...rep.preparation_photos)
            for (const nome of Array.from(new Set(nomes))) {
              const uri = await fotosLocais.comoDataUri(`${rep.id}:${nome}`).catch(() => null)
              if (uri) mapa[nome] = uri
            }
          }
          setFotosMapa(mapa)
        } else {
          setLoadFailed(true)
          setOrder(null)
        }
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [id])

  // Nome sugerido ao salvar em PDF e dica do iPhone (só no app instalado).
  useEffect(() => {
    const previousTitle = document.title
    if (order?.order_number) {
      document.title = `Relatório ${order.order_number}`
    }
    return () => {
      document.title = previousTitle
    }
  }, [order?.order_number])

  useEffect(() => {
    const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent)
    setShowIosPrintHint(Boolean(standalone && isIos))
  }, [])

  /**
   * Volta para a OS. Com histórico (aberto por navegação dentro do app) usa o
   * voltar do app; aberto por link direto/recarregado, cai na OS pelo id.
   * Em nenhum caso sai do app.
   */
  const handleBack = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (idx > 0) {
      navigate(-1)
    } else {
      navigate(`/servicos/${id}`, { replace: true })
    }
  }

  const reportHtml =
    order && !loading
      ? buildReportBodyHtml({
          order,
          report: report ?? undefined,
          equipments,
          cliente: order.expand?.client_id,
          fotosLocais: fotosMapa,
        })
      : ''

  return (
    <div className="rpt-page min-h-[100dvh] bg-[#0d131f] text-slate-100">
      {/* Aparência do relatório + regras de impressão (mesma folha do PDF) */}
      <style dangerouslySetInnerHTML={{ __html: REPORT_PRINT_CSS }} />

      {/* Barra de ações — topo */}
      <div
        className="rpt-no-print sticky top-0 z-30 bg-[#121926] border-b border-slate-800"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="max-w-[900px] mx-auto flex items-center justify-between gap-3 px-4 py-2.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleBack}
            className="text-slate-200 hover:text-white hover:bg-slate-800 -ml-2"
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            Voltar
          </Button>
          <Button
            onClick={() => window.print()}
            disabled={loading || !order}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 shadow-md shadow-[#81C64D]/20"
          >
            <Printer className="w-4 h-4 mr-1.5" />
            Imprimir / Salvar PDF
          </Button>
        </div>
      </div>

      {showIosPrintHint && (
        <div className="rpt-no-print max-w-[900px] mx-auto px-4 pt-3">
          <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
            No iPhone com o app instalado a janela de impressão pode não abrir. Nesse caso, use
            &quot;Compartilhar → Imprimir&quot; ou abra o relatório pelo Safari.
          </p>
        </div>
      )}

      {/* Conteúdo */}
      <div className="rpt-shell max-w-[900px] mx-auto px-3 sm:px-4 py-4 pb-28 md:pb-6">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-24 text-slate-400 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            Carregando relatório...
          </div>
        ) : !order ? (
          <div className="bg-[#121926] border border-slate-800 rounded-xl p-10 text-center">
            <p className="text-slate-300 text-sm mb-4">
              {loadFailed
                ? 'Não foi possível carregar o relatório desta ordem de serviço.'
                : 'Ordem de serviço não encontrada.'}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/servicos')}
              className="border-slate-700 bg-slate-800 text-slate-200"
            >
              <ArrowLeft className="w-4 h-4 mr-1.5" />
              Ir para Ordens de Serviço
            </Button>
          </div>
        ) : (
          <div className="rpt-card bg-white rounded-xl shadow-xl overflow-hidden">
            <div className="rpt-scope" dangerouslySetInnerHTML={{ __html: reportHtml }} />
          </div>
        )}
      </div>

      {/* Barra de ações — inferior (celular), acima da área segura do aparelho */}
      <div
        className="rpt-no-print md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#121926] border-t border-slate-800"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="flex items-center gap-2 px-4 py-2.5">
          <Button
            variant="outline"
            onClick={handleBack}
            className="flex-1 border-slate-700 bg-slate-800 text-slate-200 text-xs h-10"
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            Voltar
          </Button>
          <Button
            onClick={() => window.print()}
            disabled={loading || !order}
            className="flex-1 bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-10"
          >
            <Printer className="w-4 h-4 mr-1.5" />
            Imprimir / PDF
          </Button>
        </div>
      </div>
    </div>
  )
}
