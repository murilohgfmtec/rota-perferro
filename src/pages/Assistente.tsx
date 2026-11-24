import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { assistenteService } from '@/services/assistente'
import { TextoComLinks } from '@/components/TextoComLinks'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'
import {
  Send,
  Loader2,
  Bot,
  Plus,
  MessageSquare,
  Wrench,
  AlertTriangle,
  Sparkles,
  StopCircle,
} from 'lucide-react'

/**
 * Tela de chat com o Assistente Rota.
 *
 * Regras que a tela respeita:
 * - o assistente fala como o USUÁRIO LOGADO (o backend manda o token da sessão),
 *   então técnico e perfil personalizado recebem só o que já podem ver no app;
 * - o assistente NÃO apaga nada: exclusão é sempre feita pelo usuário nas telas
 *   do sistema. Por isso não existe botão de apagar aqui.
 */

interface Mensagem {
  id: string
  autor: 'usuario' | 'assistente'
  texto: string
  erro?: boolean
}

const SUGESTOES_CAMPO = [
  'Quais OS estão abertas e sem técnico?',
  'O que falta para finalizar a OS de hoje?',
  'Como está o estoque do meu veículo?',
  'Quais OS estão vencidas e continuam abertas?',
]

const SUGESTOES_COMERCIAL = [
  'Quanto tenho em jogo esse mês e quantas negociações estão abertas?',
  'Quais negociações estão paradas há mais de 10 dias?',
  'Quais propostas estão enviadas esperando resposta?',
  'Quais contratos vencem nos próximos 30 dias?',
]

const NOME_FERRAMENTA: Record<string, string> = {
  list_service_orders: 'consultando ordens de serviço',
  read_service_orders: 'lendo a ordem de serviço',
  create_service_orders: 'criando ordem de serviço',
  update_service_orders: 'atualizando ordem de serviço',
  list_clients: 'consultando clientes',
  read_clients: 'lendo o cliente',
  create_clients: 'cadastrando cliente',
  update_clients: 'atualizando cliente',
  list_equipments: 'consultando equipamentos',
  read_equipments: 'lendo o equipamento',
  list_service_reports: 'consultando relatórios',
  read_service_reports: 'lendo o relatório',
  list_stock_items: 'consultando estoque',
  read_stock_items: 'lendo o estoque',
  list_catalog_items: 'consultando o catálogo',
  list_questionnaire_templates: 'consultando os questionários',
}

export default function Assistente() {
  const { user } = useAuth()
  // DOIS ASSISTENTES, UMA TELA (decisão do dono, 19/11/2026).
  //
  // Técnico cai no de Campo, vendedor cai no Comercial, sem escolher. O seletor
  // só aparece para o admin, que precisa dos dois. O usuário não precisa saber
  // que são dois agentes diferentes — mas cada um carrega só o que sabe.
  const papel = (user?.role as string) || ''
  const podeCampo = papel === 'admin' || papel === 'technician' || !papel
  const podeComercial = papel === 'admin' || papel === 'sales'
  const [agente, setAgente] = useState<string>(
    papel === 'sales' ? 'assistente-comercial' : 'assistente-rota',
  )
  const mostrarSeletor = podeCampo && podeComercial && papel === 'admin'
  const [mensagens, setMensagens] = useState<Mensagem[]>([])
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [conversaId, setConversaId] = useState<string | null>(null)
  const [ferramentaAtual, setFerramentaAtual] = useState<string | null>(null)
  const [conversas, setConversas] = useState<Array<{ id: string; title?: string }>>([])
  const abortRef = useRef<AbortController | null>(null)
  const fimRef = useRef<HTMLDivElement | null>(null)

  // Ao abrir a tela: lista as conversas e RETOMA a última usada.
  //
  // Sem isso a conversa "sumia" ao sair e voltar — ela estava salva no
  // servidor, mas a tela abria vazia porque o estado do React não sobrevive à
  // navegação. A conversa em uso fica guardada no navegador, por usuário.
  useEffect(() => {
    let ativo = true
    const chave = `assistente:ultima:${agente}:${user?.id || 'anon'}`

    assistenteService
      .listarConversas(agente)
      .then((lista) => {
        if (!ativo) return
        setConversas(lista)
        let ultima = ''
        try {
          ultima = localStorage.getItem(chave) || ''
        } catch {
          /* modo privado sem storage */
        }
        // Retoma a última conversa que ainda existe; senão, a mais recente.
        const existe = ultima && lista.some((c) => c.id === ultima)
        const alvo = existe ? ultima : lista[0]?.id
        if (alvo) {
          assistenteService
            .historico(alvo, agente)
            .then((historico) => {
              if (!ativo || historico.length === 0) return
              setConversaId(alvo)
              setMensagens(
                historico.map((m) => ({
                  id: m.id,
                  autor: m.role === 'user' ? 'usuario' : 'assistente',
                  texto: m.content,
                })),
              )
            })
            .catch(() => {})
        }
      })
      .catch(() => setConversas([]))

    return () => {
      ativo = false
    }
    // `agente` É DEPENDÊNCIA. Faltava.
    //
    // BUG (relatado pelo dono em 19/11/2026: "o histórico não faz distinção
    // entre os assistentes"): este efeito só rodava quando mudava o usuário.
    // Ao trocar Serviços ↔ Vendas, a lista de conversas NÃO era recarregada e
    // a tela continuava mostrando as conversas do assistente anterior — a
    // coluna do lado parecia misturar os dois.
    //
    // Foi junto com a recarga sem filtro (corrigida acima): as duas coisas
    // davam a mesma impressão de histórico misturado.
  }, [user?.id, agente])

  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [mensagens, ferramentaAtual])

  const enviar = async (textoEnviado?: string) => {
    const conteudo = (textoEnviado ?? texto).trim()
    if (!conteudo || enviando) return

    const idUsuario = `u-${Date.now()}`
    const idAssistente = `a-${Date.now()}`
    setMensagens((prev) => [
      ...prev,
      { id: idUsuario, autor: 'usuario', texto: conteudo },
      { id: idAssistente, autor: 'assistente', texto: '' },
    ])
    setTexto('')
    setEnviando(true)
    setFerramentaAtual(null)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const res = await assistenteService.enviar({
        message: conteudo,
        conversationId: conversaId,
        agent: agente,
        signal: controller.signal,
        onToolCall: (nome) => setFerramentaAtual(NOME_FERRAMENTA[nome] || 'consultando dados'),
        onChunk: (_pedaco, acumulado) => {
          setFerramentaAtual(null)
          setMensagens((prev) =>
            prev.map((m) => (m.id === idAssistente ? { ...m, texto: acumulado } : m)),
          )
        },
      })
      setConversaId(res.conversation_id)
      // Lembra qual conversa está em uso, para retomar ao voltar na tela.
      try {
        localStorage.setItem(
          `assistente:ultima:${agente}:${user?.id || 'anon'}`,
          res.conversation_id,
        )
      } catch {
        /* modo privado sem storage */
      }
      setMensagens((prev) =>
        prev.map((m) => (m.id === idAssistente && !m.texto ? { ...m, texto: res.content } : m)),
      )
      // O `agente` é OBRIGATÓRIO aqui.
      //
      // BUG (relatado pelo dono em 19/11/2026): depois de enviar uma mensagem,
      // a lista recarregava sem o filtro e mostrava as conversas dos DOIS
      // assistentes na mesma coluna — o histórico de Serviços aparecia junto
      // com o de Vendas e ficava impossível saber qual era qual. A carga
      // inicial filtrava certo; só esta recarga, depois do envio, não.
      assistenteService
        .listarConversas(agente)
        .then(setConversas)
        .catch(() => {})
    } catch (err) {
      const cancelado = controller.signal.aborted
      const msg = cancelado
        ? 'Interrompido por você.'
        : err instanceof Error
          ? err.message
          : 'Não foi possível falar com o assistente.'
      if (!cancelado) toast.error(msg)
      setMensagens((prev) =>
        prev.map((m) => (m.id === idAssistente ? { ...m, texto: m.texto || msg, erro: true } : m)),
      )
    } finally {
      setEnviando(false)
      setFerramentaAtual(null)
      abortRef.current = null
    }
  }

  const interromper = () => {
    abortRef.current?.abort()
  }

  const novaConversa = () => {
    setMensagens([])
    setConversaId(null)
    // Conversa é por agente: trocar de assistente começa assunto novo.
    try {
      // Sem isto, sair e voltar reabriria a conversa antiga.
      localStorage.removeItem(`assistente:ultima:${agente}:${user?.id || 'anon'}`)
    } catch {
      /* modo privado sem storage */
    }
  }

  const abrirConversa = async (id: string) => {
    try {
      const historico = await assistenteService.historico(id, agente)
      setConversaId(id)
      try {
        localStorage.setItem(`assistente:ultima:${agente}:${user?.id || 'anon'}`, id)
      } catch {
        /* modo privado sem storage */
      }
      setMensagens(
        historico.map((m) => ({
          id: m.id,
          autor: m.role === 'user' ? 'usuario' : 'assistente',
          texto: m.content,
        })),
      )
    } catch {
      toast.error('Não foi possível abrir essa conversa.')
    }
  }

  const vazio = mensagens.length === 0

  return (
    <div className="flex flex-col h-full -m-4 sm:-m-6 lg:-m-8">
      <div className="flex flex-1 min-h-0">
        {/* Histórico — só no desktop, para não roubar espaço do celular */}
        <aside className="hidden lg:flex flex-col w-60 border-r border-slate-800 bg-[#121926] p-3 gap-2 shrink-0">
          <Button
            onClick={novaConversa}
            className="w-full bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold text-xs h-9"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Nova conversa
          </Button>
          <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold px-1 pt-2">
            Conversas
          </div>
          <div className="flex-1 overflow-y-auto space-y-1">
            {conversas.length === 0 && (
              <p className="text-[11px] text-slate-500 px-1">Nenhuma conversa ainda.</p>
            )}
            {conversas.map((c) => (
              <button
                key={c.id}
                onClick={() => abrirConversa(c.id)}
                className={`w-full text-left px-2.5 py-2 rounded-lg text-[11px] truncate transition-colors ${
                  conversaId === c.id
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
                }`}
              >
                <MessageSquare className="w-3 h-3 inline mr-1.5 shrink-0" />
                {c.title || 'Conversa'}
              </button>
            ))}
          </div>
        </aside>

        {/* Conversa */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 bg-[#121926] shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#81C64D]/15 border border-[#81C64D]/30 flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4 text-[#81C64D]" />
              </div>
              <div className="min-w-0">
                {/* Nome igual ao do seletor: se o botão diz "Serviços", o
                    título não pode dizer "Assistente Rota" — era mais um nome
                    para a mesma coisa. */}
                {/* NOME DO AGENTE preservado: "Assistente Rota" e "Assistente
                    Comercial". O dono pediu para renomear o RÓTULO do seletor
                    (Campo → Serviços), NÃO o nome do assistente. Trocar o nome
                    aqui foi erro meu e está revertido (0.0.235). */}
                <div className="text-xs font-bold text-white truncate">
                  {agente === 'assistente-comercial' ? 'Assistente Comercial' : 'Assistente Rota'}
                </div>
                <div className="text-[10px] text-slate-400 truncate">
                  Fala com o seu acesso — {user?.name || 'usuário'}
                </div>
              </div>
            </div>

            {/* Seletor só para o admin: ele precisa dos dois mundos. Técnico e
                vendedor caem direto no seu, sem escolher. */}
            {mostrarSeletor && (
              <div className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 p-0.5 shrink-0">
                {/* "Campo" e "Vendas", não "Comercial".
                    Havia um botão "Comercial" no menu lateral E este, na mesma
                    tela: dois controles com o mesmo nome e funções diferentes —
                    um abre a agenda, o outro troca de assistente. O técnico
                    leigo clica no errado. "Vendas" também diz melhor o que o
                    assistente faz. */}
                <button
                  type="button"
                  onClick={() => {
                    setAgente('assistente-rota')
                    setMensagens([])
                    setConversaId(null)
                  }}
                  className={`text-[11px] font-semibold px-2.5 min-h-[32px] rounded ${
                    agente === 'assistente-rota'
                      ? 'bg-[#81C64D] text-[#121926]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Serviços
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAgente('assistente-comercial')
                    setMensagens([])
                    setConversaId(null)
                  }}
                  className={`text-[11px] font-semibold px-2.5 min-h-[32px] rounded ${
                    agente === 'assistente-comercial'
                      ? 'bg-[#81C64D] text-[#121926]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Vendas
                </button>
              </div>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={novaConversa}
              className="lg:hidden text-slate-300 text-xs shrink-0"
            >
              <Plus className="w-4 h-4 mr-1" />
              Nova
            </Button>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            {vazio && (
              <div className="max-w-lg mx-auto pt-6 space-y-4">
                <div className="text-center space-y-1.5">
                  <Sparkles className="w-7 h-7 text-[#81C64D] mx-auto" />
                  <h2 className="text-sm font-bold text-white">Como posso ajudar?</h2>
                  <p className="text-[11px] text-slate-400">
                    Organizo ordens de serviço, confiro a agenda e o estoque, e te levo até o
                    relatório de cada atendimento.
                  </p>
                </div>
                <div className="grid gap-2">
                  {(agente === 'assistente-comercial' ? SUGESTOES_COMERCIAL : SUGESTOES_CAMPO).map(
                    (s) => (
                      <button
                        key={s}
                        onClick={() => enviar(s)}
                        className="text-left text-[11px] text-slate-300 bg-[#121926] border border-slate-800 hover:border-[#81C64D]/50 hover:text-white rounded-xl px-3 py-2.5 transition-colors"
                      >
                        {s}
                      </button>
                    ),
                  )}
                </div>
              </div>
            )}

            {mensagens.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.autor === 'usuario' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                    m.autor === 'usuario'
                      ? 'bg-[#81C64D] text-[#121926] font-medium'
                      : m.erro
                        ? 'bg-rose-950/40 border border-rose-900/60 text-rose-200'
                        : 'bg-[#121926] border border-slate-800 text-slate-200'
                  }`}
                >
                  {m.autor === 'assistente' && m.erro && (
                    <AlertTriangle className="w-3.5 h-3.5 inline mr-1.5 mb-0.5" />
                  )}
                  {/* Caminho interno vira BOTÃO, nunca texto para copiar.
                      Pedido do dono (24/11/2026): "não pode mandar um link
                      cheio de texto para copiar e colar... algo como um botão
                      escrito relatório". */}
                  <TextoComLinks texto={m.texto} />
                  {!m.texto && (
                    <span className="inline-flex items-center gap-1.5 text-slate-400">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      pensando...
                    </span>
                  )}
                </div>
              </div>
            ))}

            {ferramentaAtual && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 bg-[#121926] border border-slate-800 rounded-full px-3 py-1.5">
                  <Wrench className="w-3 h-3 animate-pulse text-[#81C64D]" />
                  {ferramentaAtual}...
                </div>
              </div>
            )}

            <div ref={fimRef} />
          </div>

          <div
            className="border-t border-slate-800 bg-[#121926] px-3 py-3 shrink-0"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.75rem)' }}
          >
            <div className="max-w-3xl mx-auto flex items-end gap-2">
              <Textarea
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    enviar()
                  }
                }}
                rows={1}
                placeholder={
                  agente === 'assistente-comercial'
                    ? 'Pergunte sobre funil, tarefas, orçamento...'
                    : 'Pergunte sobre OS, agenda, estoque...'
                }
                className="bg-slate-900 border-slate-700 text-xs text-white placeholder:text-slate-500 resize-none min-h-[40px] max-h-32"
                disabled={enviando}
              />
              {enviando ? (
                <Button
                  onClick={interromper}
                  variant="outline"
                  className="border-slate-700 bg-slate-800 text-slate-200 h-10 shrink-0"
                >
                  <StopCircle className="w-4 h-4" />
                </Button>
              ) : (
                <Button
                  onClick={() => enviar()}
                  disabled={!texto.trim()}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold h-10 shrink-0"
                >
                  <Send className="w-4 h-4" />
                </Button>
              )}
            </div>
            <p className="text-[10px] text-slate-500 text-center mt-1.5">
              O assistente age com o seu acesso. Excluir registro é sempre feito por você, nas telas
              do sistema.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
