import { useEffect, useState } from 'react'
import { Download, Share, Smartphone, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { isStandalone } from '@/lib/pwa'
import { toast } from 'sonner'

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const DISMISS_KEY = 'rota.pwa.install-dismissed'

/**
 * Botão "Instalar aplicativo".
 * - Android/Chrome: usa o convite nativo do navegador.
 * - iPhone/iPad: o Safari não tem convite automático, então mostra o passo a passo
 *   (Compartilhar → Adicionar à Tela de Início).
 * - Some quando o app já está instalado ou quando a pessoa dispensa.
 */
export default function InstallAppButton({ compact = false }: { compact?: boolean }) {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [showIosHelp, setShowIosHelp] = useState(false)

  useEffect(() => {
    setInstalled(isStandalone())
    try {
      setDismissed(window.localStorage.getItem(DISMISS_KEY) === '1')
    } catch {
      /* localStorage bloqueado: segue mostrando o botão */
    }

    const onPrompt = (event: Event) => {
      event.preventDefault()
      setPromptEvent(event as InstallPromptEvent)
    }
    const onInstalled = () => {
      setInstalled(true)
      setPromptEvent(null)
      toast.success('Aplicativo instalado! Procure o ícone na tela do celular.')
    }

    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (installed || dismissed) return null

  const isIos = /iPad|iPhone|iPod/.test(window.navigator.userAgent)

  const handleDismiss = () => {
    setDismissed(true)
    try {
      window.localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      /* ignora */
    }
  }

  const handleClick = async () => {
    if (promptEvent) {
      await promptEvent.prompt()
      const choice = await promptEvent.userChoice
      if (choice.outcome === 'dismissed') setPromptEvent(null)
      return
    }
    // Sem convite disponível: no iPhone mostra o passo a passo; nos outros, orienta.
    setShowIosHelp(true)
  }

  return (
    <div className={compact ? 'space-y-2' : 'space-y-2'}>
      <Button
        onClick={handleClick}
        variant="outline"
        size={compact ? 'sm' : 'sm'}
        className="w-full justify-start border-[#81C64D]/40 bg-[#81C64D]/10 text-[#b6e38c] hover:bg-[#81C64D]/20 hover:text-white h-9 text-xs"
      >
        <Download className="w-4 h-4 mr-2" />
        Instalar aplicativo
      </Button>
      <button
        type="button"
        onClick={handleDismiss}
        className="w-full text-[10px] text-slate-500 hover:text-slate-300"
      >
        Não mostrar novamente
      </button>

      {showIosHelp && (
        <div className="rounded-xl border border-slate-700 bg-slate-900/95 p-3 text-[11px] text-slate-300 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <span className="font-semibold text-white flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5" /> Como instalar
            </span>
            <button type="button" onClick={() => setShowIosHelp(false)} aria-label="Fechar">
              <X className="w-3.5 h-3.5 text-slate-400" />
            </button>
          </div>
          {isIos ? (
            <ol className="list-decimal pl-4 space-y-1">
              <li>
                Toque em <Share className="inline w-3 h-3" /> <b>Compartilhar</b> no Safari.
              </li>
              <li>
                Escolha <b>Adicionar à Tela de Início</b>.
              </li>
              <li>
                Confirme em <b>Adicionar</b>.
              </li>
            </ol>
          ) : (
            <p>
              Abra este endereço no navegador do celular e use o menu <b>Instalar aplicativo</b> /{' '}
              <b>Adicionar à tela inicial</b>.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
