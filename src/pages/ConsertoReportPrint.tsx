import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Loader2, Printer } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { consertosService, type Conserto } from '@/services/consertos'
import { buildConsertoReportHtml } from '@/lib/consertoReport'
import { REPORT_PRINT_CSS } from '@/lib/reportStyles'
import { Button } from '@/components/ui/button'
import { mensagemErro } from '@/lib/pocketbase/errors'

/**
 * RELATÓRIO DE CONSERTO EM TELA CHEIA, DENTRO DO APP (16/12/2026).
 *
 * POR QUE UMA ROTA E NÃO UMA JANELA: o relatório de campo nasceu abrindo
 * `window.open('', '_blank')`. No celular essa janela nasce sem histórico e sem
 * botão de fechar e, com o app instalado (PWA), sem barra — a pessoa fica presa.
 * Esta tela é uma rota normal: "Voltar" é navegação do app e "Imprimir" é o
 * `window.print()`, que abre a impressão do próprio aparelho (e no celular tem
 * "Salvar como PDF").
 *
 * POR QUE FORA DO <Layout>: é documento. Menu lateral e barra de navegação não
 * podem aparecer nem na tela nem no papel.
 *
 * FOTOS: viram `data:` URI antes de imprimir. Sem isso o PDF sai com quadrados
 * vazios quando a impressão acontece antes de a rede carregar as imagens — e
 * este papel é entregue ao cliente na hora.
 *
 * EMITENTE (18/12/2026): o cabeçalho escrevia "Perferro Climatizadores" fixo.
 * Num conserto aberto pela GF, o papel ia para a mão do cliente com o CNPJ da
 * outra empresa. Agora a empresa vem do próprio conserto (`empresa_id`) e o
 * documento é montado com o nome e o CNPJ dela.
 */
export default function ConsertoReportPrint() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [conserto, setConserto] = useState<Conserto | null>(null)
  const [fotos, setFotos] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState('')
  // iPhone com o app instalado: o window.print() pode não abrir a impressão.
  const [dicaIos, setDicaIos] = useState(false)

  /**
   * DADOS DA EMPRESA QUE EMITE O PAPEL.
   *
   * Guardo o objeto inteiro (e não só o nome) porque o cabeçalho usa nome,
   * CNPJ e a linha de endereço — e o CNPJ é o que de fato distingue as três
   * empresas, que têm o mesmo nome fantasia.
   */
  const [emitente, setEmitente] = useState<
    { nome?: string; cnpj?: string; linha2?: string; telefone?: string } | undefined
  >(undefined)

  useEffect(() => {
    async function carregar() {
      if (!id) return
      setLoading(true)
      setErro('')
      try {
        /**
         * LEITURA PELA ROTA DO SERVIDOR, não pela coleção.
         * A coleção esconde as etapas finais do vendedor e limita o técnico às
         * ordens dele. Quem já pode abrir o cartão na tela pode imprimir o
         * relatório dele — a rota aplica a mesma regra e devolve pronto.
         */
        const r = await consertosService.lista()
        const achado = (r.itens || []).find((c) => c.id === id) || null
        if (!achado) {
          setErro('Esta ordem de conserto não existe mais ou você não tem acesso a ela.')
          setConserto(null)
          return
        }
        setConserto(achado)

        /**
         * EMPRESA DO CONSERTO → DADOS DO CABEÇALHO.
         *
         * Leio o cadastro da empresa para o papel sair com o CNPJ certo. É
         * consulta simples e opcional: se falhar, o documento ainda é montado
         * (sem o CNPJ), porque um relatório sem CNPJ é melhor que nenhum
         * relatório na mão do cliente.
         */
        try {
          const empId = achado.empresa_id || ''
          if (empId) {
            const e = await pb.collection('empresa').getOne<{
              razao_social?: string
              nome_fantasia?: string
              apelido?: string
              cnpj?: string
              cidade?: string
              uf?: string
              telefone?: string
            }>(empId, { requestKey: null })
            const cidadeUf = [e.cidade, e.uf].filter(Boolean).join('/')
            setEmitente({
              nome: e.nome_fantasia || e.razao_social || e.apelido || '',
              cnpj: e.cnpj || '',
              linha2: cidadeUf,
              telefone: e.telefone || '',
            })
          }
        } catch {
          /* sem a empresa: o relatório sai, só sem o CNPJ */
        }

        /**
         * FOTOS EM data: URI.
         *
         * `fetch` + FileReader, e não a URL direto no <img>: assim a imagem já
         * está embutida no documento quando a impressão abre. Se uma foto
         * falhar, ela simplesmente não entra — melhor que ícone quebrado no
         * papel entregue ao cliente.
         */
        const mapa: Record<string, string> = {}
        const baixar = async (arquivo: string, campo: 'fotos_antes' | 'fotos_depois') => {
          try {
            const url = `${pb.baseURL}/api/files/consertos/${achado.id}/${arquivo}`
            const resp = await fetch(url, { headers: { Authorization: pb.authStore.token } })
            if (!resp.ok) return
            const blob = await resp.blob()
            const uri = await new Promise<string>((resolve, reject) => {
              const leitor = new FileReader()
              leitor.onload = () => resolve(String(leitor.result || ''))
              leitor.onerror = () => reject(new Error('falha ao ler a foto'))
              leitor.readAsDataURL(blob)
            })
            if (uri) mapa[arquivo] = uri
          } catch {
            /* foto fora do documento, resto do relatório intacto */
          }
        }
        await Promise.all([
          ...(achado.fotos_antes || []).map((a) => baixar(a, 'fotos_antes')),
          ...(achado.fotos_depois || []).map((a) => baixar(a, 'fotos_depois')),
        ])
        setFotos(mapa)
      } catch (e) {
        setErro(mensagemErro(e, 'Não foi possível carregar o relatório desta ordem.'))
      } finally {
        setLoading(false)
      }
    }
    void carregar()
  }, [id])

  // Nome sugerido ao salvar em PDF (o navegador usa document.title).
  useEffect(() => {
    const anterior = document.title
    if (conserto?.numero) document.title = `Conserto ${conserto.numero}`
    return () => {
      document.title = anterior
    }
  }, [conserto?.numero])

  useEffect(() => {
    const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent)
    setDicaIos(Boolean(standalone && isIos))
  }, [])

  /** Volta para o funil. Aberto por link direto, não há histórico para voltar. */
  const voltar = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
    if (idx > 0) navigate(-1)
    else navigate('/comercial/funil', { replace: true })
  }

  const html =
    conserto && !loading
      ? buildConsertoReportHtml({
          conserto,
          fotos,
          emitente,
          urlFoto: (arquivo, campo) => consertosService.urlFoto(conserto, campo, arquivo),
        })
      : ''

  return (
    <div className="rpt-page min-h-[100dvh] bg-[#0d131f] text-slate-100">
      {/* Mesma folha do relatório de campo: a marca sai igual nos dois */}
      <style dangerouslySetInnerHTML={{ __html: REPORT_PRINT_CSS }} />

      <div
        className="rpt-no-print sticky top-0 z-30 bg-[#121926] border-b border-slate-800"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="max-w-[900px] mx-auto flex items-center justify-between gap-3 px-4 py-2.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={voltar}
            className="text-slate-200 hover:text-white hover:bg-slate-800 -ml-2"
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            Voltar
          </Button>
          <Button
            onClick={() => window.print()}
            disabled={loading || !conserto}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 shadow-md shadow-[#81C64D]/20"
          >
            <Printer className="w-4 h-4 mr-1.5" />
            Imprimir / Salvar PDF
          </Button>
        </div>
      </div>

      {dicaIos && (
        <div className="rpt-no-print max-w-[900px] mx-auto px-4 pt-3">
          <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
            No iPhone com o app instalado a janela de impressão pode não abrir. Nesse caso, use
            &quot;Compartilhar → Imprimir&quot; ou abra o relatório pelo Safari.
          </p>
        </div>
      )}

      <div className="rpt-shell max-w-[900px] mx-auto px-3 sm:px-4 py-4 pb-28 md:pb-6">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-24 text-slate-400 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            Preparando o relatório...
          </div>
        ) : !conserto ? (
          <div className="bg-[#121926] border border-slate-800 rounded-xl p-10 text-center">
            <p className="text-slate-300 text-sm mb-4">
              {erro || 'Ordem de conserto não encontrada.'}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/comercial/funil')}
              className="border-slate-700 bg-slate-800 text-slate-200"
            >
              <ArrowLeft className="w-4 h-4 mr-1.5" />
              Ir para o funil
            </Button>
          </div>
        ) : (
          <div className="rpt-card bg-white rounded-xl shadow-xl overflow-hidden">
            <div className="rpt-scope" dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        )}
      </div>

      <div
        className="rpt-no-print md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#121926] border-t border-slate-800"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="flex items-center gap-2 px-4 py-2.5">
          <Button
            variant="outline"
            onClick={voltar}
            className="flex-1 border-slate-700 bg-slate-800 text-slate-200 text-xs h-10"
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" />
            Voltar
          </Button>
          <Button
            onClick={() => window.print()}
            disabled={loading || !conserto}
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
