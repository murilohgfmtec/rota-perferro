import { useEffect, useState } from 'react'
import { offlineDB } from '@/lib/offline'
import { offlineSync } from '@/lib/offlineSync'
import { useAuth } from '@/contexts/AuthContext'
import { CloudOff, CloudUpload, Download, Loader2, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'

/**
 * Painel de trabalho offline do técnico.
 *
 * Mostra três coisas que o técnico precisa saber antes de sair para a rua:
 *  - quantas OS estão guardadas no aparelho (ele consegue abrir sem sinal);
 *  - se há gravação esperando envio;
 *  - se está sem internet agora.
 *
 * O download é manual de propósito: baixar consome dados do celular do técnico
 * e ele deve decidir a hora. A exceção é o envio das pendências, que acontece
 * sozinho assim que a rede volta.
 */
export default function OfflinePanel() {
  const { user, isAdmin, isTechnician } = useAuth()
  const [guardadas, setGuardadas] = useState(0)
  const [pendentes, setPendentes] = useState(0)
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  const [baixando, setBaixando] = useState(false)
  const [enviando, setEnviando] = useState(false)

  const atualizarResumo = async () => {
    try {
      const r = await offlineSync.resumo()
      setGuardadas(r.guardadas)
      setPendentes(r.pendentes)
    } catch {
      /* IndexedDB indisponível: o app segue online */
    }
  }

  useEffect(() => {
    // Ao abrir o app: atualiza o resumo E tenta enviar o que ficou pendente.
    // Não dependemos só do evento `online` do navegador, que nem sempre dispara
    // (trocar de rede, voltar do modo avião): abrir o app já é sinal de rede.
    async function iniciar() {
      await atualizarResumo()
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void enviarPendentes(true)
      }
    }
    iniciar()

    const aoMudarRede = () => {
      setOnline(navigator.onLine)
      // Rede voltou: tenta enviar o que ficou pendente, sem incomodar o usuário.
      if (navigator.onLine) {
        void enviarPendentes(true)
      }
    }
    window.addEventListener('online', aoMudarRede)
    window.addEventListener('offline', aoMudarRede)
    return () => {
      window.removeEventListener('online', aoMudarRede)
      window.removeEventListener('offline', aoMudarRede)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const enviarPendentes = async (silencioso = false) => {
    if (enviando) return
    setEnviando(true)
    try {
      const r = await offlineSync.enviarPendentes()
      await atualizarResumo()
      if (r.enviados > 0 && !silencioso) {
        toast.success(`${r.enviados} OS enviada(s) para o servidor.`)
      }
      if (r.conflitos.length > 0) {
        toast.warning(
          `${r.conflitos.length} OS alterada(s) no servidor. Suas anotações foram mantidas no aparelho — fale com o administrador antes de reenviar.`,
        )
      }
      if (r.falhas.length > 0 && !silencioso) {
        toast.error(`${r.falhas.length} OS não puderam ser enviadas. Nada foi perdido.`)
      }
    } catch {
      if (!silencioso) toast.error('Não foi possível enviar agora. Tente de novo com internet.')
    } finally {
      setEnviando(false)
    }
  }

  const baixar = async () => {
    if (!user?.id || baixando) return
    setBaixando(true)
    try {
      // O admin acompanha a equipe, mas baixa as próprias OS; o técnico baixa as dele.
      const alvo = user.id
      const r = await offlineSync.baixarMinhasOrdens(alvo)
      await atualizarResumo()
      if (r.baixadas === 0) {
        toast.info('Nenhuma OS pendente para baixar.')
      } else {
        toast.success(`${r.baixadas} OS guardada(s) no aparelho. Já pode trabalhar sem sinal.`)
      }
    } catch {
      toast.error('Não foi possível baixar. Confira a internet.')
    } finally {
      setBaixando(false)
    }
  }

  // Só faz sentido para quem executa OS.
  if (!isAdmin && !isTechnician) return null

  return (
    <div
      className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
        !online
          ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
          : pendentes > 0
            ? 'bg-sky-500/10 border-sky-500/30 text-sky-200'
            : 'bg-[#121926] border-slate-800 text-slate-300'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {!online ? (
          <CloudOff className="w-4 h-4 shrink-0" />
        ) : pendentes > 0 ? (
          <CloudUpload className="w-4 h-4 shrink-0" />
        ) : (
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#81C64D]" />
        )}
        <div className="min-w-0">
          {!online ? (
            <span>
              <strong>Sem internet.</strong> Você pode abrir as OS já guardadas
              {guardadas > 0 ? ` (${guardadas} no aparelho)` : ' — mas nenhuma foi baixada ainda'}.
            </span>
          ) : pendentes > 0 ? (
            <span>
              <strong>{pendentes} OS com anotações para enviar.</strong> Envie quando estiver com
              internet.
            </span>
          ) : (
            <span>
              {guardadas > 0 ? (
                <>
                  <strong>{guardadas} OS guardada(s) no aparelho.</strong> Prontas para abrir sem
                  sinal.
                </>
              ) : (
                <>
                  <strong>Nenhuma OS guardada.</strong> Baixe antes de sair para um local sem sinal.
                </>
              )}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {pendentes > 0 && online && (
          <Button
            size="sm"
            onClick={() => enviarPendentes()}
            disabled={enviando}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold text-[11px] h-8"
          >
            {enviando ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CloudUpload className="w-3.5 h-3.5 mr-1" />
            )}
            Enviar agora
          </Button>
        )}
        {online && (
          <Button
            size="sm"
            variant="outline"
            onClick={baixar}
            disabled={baixando}
            className="border-slate-700 bg-slate-800 text-slate-200 text-[11px] h-8"
          >
            {baixando ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5 mr-1" />
            )}
            Baixar minhas OS
          </Button>
        )}
      </div>
    </div>
  )
}
