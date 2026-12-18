import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useEmpresa } from '@/contexts/EmpresaContext'
import { useAuth } from '@/contexts/AuthContext'
import pb from '@/lib/pocketbase/client'
import {
  consertosService,
  ETAPAS_CONSERTO,
  COR_ETAPA_CONSERTO,
  diasDesde,
  type AvisoConserto,
  type Conserto,
  type EtapaConserto,
} from '@/services/consertos'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Wrench,
  Plus,
  Search,
  Loader2,
  User,
  Clock,
  Wallet,
  Camera,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  PackageCheck,
  Bell,
  ChevronRight,
  Trash2,
  FileText,
} from 'lucide-react'
import { toast } from 'sonner'
import { mensagemErro } from '@/lib/pocketbase/errors'

/**
 * FUNIL DE CONSERTO — bancada de eletrônica (15/12/2026).
 *
 * Desenho do dono, que definiu o fluxo: o técnico recebe o aparelho, avalia e
 * passa o valor; o vendedor envia ao cliente e marca aprovado ou recusado; o
 * técnico conserta ou descarta; o aparelho é entregue.
 *
 * MUDANÇAS DE 16/12/2026:
 *  - "A OS de concerto também precisa ficar disponível os técnicos e admin" —
 *    o técnico passou a entrar aqui e trabalha as ordens dele.
 *  - "Não tem como apagar também a OS de concerto criada" — botão de excluir,
 *    em dois toques, só para admin.
 *  - "todos os erros precisam estar em português" — nada de mensagem crua do
 *    servidor indo para a tela; tudo passa por `mensagemErro`.
 *  - "O relatório de OS de consertos não vira PDF igual o relatório de OS de
 *    campo" — botão "Relatório em PDF", abrindo a rota de impressão.
 *
 * "NOVO" É POR PESSOA: abrir o cartão marca como visto só para quem abriu. É
 * por isso que a ciência vive numa tabela (`conserto_ciencia`) e não num campo
 * do conserto — senão o primeiro vendedor a olhar apagaria o aviso do outro.
 */
export default function ConsertosFunil() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const ehAdmin = user?.role === 'admin'
  /**
   * O TÉCNICO PASSOU A TRABALHAR AQUI (16/12/2026).
   * Ele vê só as ordens em que é o responsável (filtro no servidor) e continua
   * sem as etapas de encerramento, que são decisão administrativa.
   */
  const ehTecnico = user?.role === 'technician'
  /** Só o admin decide o encerramento (concerto_finalizado / sem_concerto). */
  const podeVerEtapasFinais = ehAdmin

  const [itens, setItens] = useState<Conserto[]>([])
  const [avisos, setAvisos] = useState<AvisoConserto[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')

  const [novaAberta, setNovaAberta] = useState(false)
  const [aberto, setAberto] = useState<Conserto | null>(null)

  /**
   * EMPRESA ATIVA (dono, 18/12/2026): "aplique o filtro em todas as telas".
   * O servidor filtra; a tela só informa qual.
   */
  const { empresaId } = useEmpresa()

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    try {
      const [r, a] = await Promise.all([
        consertosService.lista(empresaId),
        consertosService.avisos(empresaId),
      ])
      setItens(r.itens || [])
      setAvisos(a.itens || [])
    } catch (e) {
      setErro(mensagemErro(e, 'Não foi possível carregar os consertos.'))
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  /**
   * ABRIR O CARTÃO MARCA COMO VISTO — e o aviso sai da lista na hora.
   *
   * Faço a remoção local ANTES da resposta do servidor: o contador precisa
   * responder ao clique, não à rede. Se a chamada falhar, o item volta na
   * próxima carga — e o número continua certo no servidor.
   */
  const abrir = (c: Conserto) => {
    setAberto(c)
    setAvisos((atual) => atual.filter((a) => a.id !== c.id))
    void consertosService.marcarVisto(c.id, c.status)
  }

  const colunas = useMemo(
    () => ETAPAS_CONSERTO.filter((e) => e.visivel_para === 'todos' || podeVerEtapasFinais),
    [podeVerEtapasFinais],
  )

  const filtrados = useMemo(() => {
    const t = busca.trim().toLowerCase()
    if (!t) return itens
    return itens.filter(
      (c) =>
        (c.numero || '').toLowerCase().includes(t) ||
        (c.cliente || '').toLowerCase().includes(t) ||
        (c.equipamento || '').toLowerCase().includes(t) ||
        (c.marca_modelo || '').toLowerCase().includes(t) ||
        (c.tecnico || '').toLowerCase().includes(t),
    )
  }, [itens, busca])

  const porEtapa = (chave: EtapaConserto) => filtrados.filter((c) => c.status === chave)
  const idsNovos = useMemo(() => new Set(avisos.map((a) => a.id)), [avisos])

  const emBancada = filtrados.filter(
    (c) => c.status !== 'concerto_finalizado' && c.status !== 'sem_concerto',
  ).length

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Wrench className="w-4 h-4 text-[#81C64D] shrink-0" />
            Consertos
          </h2>
          <p className="text-[11px] text-slate-400">
            {ehTecnico && !ehAdmin
              ? `${emBancada} aparelho(s) na bancada com você`
              : `${emBancada} aparelho(s) na bancada`}
            {podeVerEtapasFinais ? ' · você vê também as etapas de encerramento' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Cliente, aparelho ou nº"
              className="bg-slate-900 border-slate-700 text-xs text-white h-8 pl-8 w-40 sm:w-56"
            />
          </div>
          <Button
            size="sm"
            onClick={() => setNovaAberta(true)}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold text-[11px] h-8"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            Nova ordem
          </Button>
        </div>
      </div>

      {erro && (
        <Card className="bg-rose-950/30 border-rose-900/50 p-2.5 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <p className="text-[11px] text-rose-200">{erro}</p>
        </Card>
      )}

      {/* ---------- PAINEL DE AVISOS ---------- */}
      {avisos.length > 0 && !carregando && (
        <PainelAvisos
          avisos={avisos}
          papel={ehAdmin ? 'admin' : ehTecnico ? 'technician' : 'sales'}
          onAbrir={(id) => {
            const c = itens.find((x) => x.id === id)
            if (c) abrir(c)
          }}
        />
      )}

      {carregando ? (
        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando consertos...
        </div>
      ) : (
        <>
          <div className="hidden lg:flex gap-3 overflow-x-auto pb-2">
            {colunas.map((etapa) => {
              const lista = porEtapa(etapa.chave)
              const cor = COR_ETAPA_CONSERTO[etapa.cor]
              return (
                <div key={etapa.chave} className="w-[260px] shrink-0">
                  <div className="flex items-center gap-1.5 mb-1.5 px-0.5">
                    <span className={`w-2 h-2 rounded-full ${cor.dot}`} />
                    <span className="text-[11px] font-bold text-white">{etapa.nome}</span>
                    <span className="text-[10px] text-slate-500 ml-auto">{lista.length}</span>
                  </div>
                  <div className="space-y-1.5 max-h-[calc(100vh-360px)] overflow-y-auto pr-0.5">
                    {lista.map((c) => (
                      <CartaoConserto
                        key={c.id}
                        conserto={c}
                        novo={idsNovos.has(c.id)}
                        onAbrir={() => abrir(c)}
                      />
                    ))}
                    {lista.length === 0 && (
                      <p className="text-[10px] text-slate-600 px-2 py-3 border border-dashed border-slate-800 rounded-lg text-center">
                        vazio
                      </p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="lg:hidden space-y-2.5">
            {colunas.map((etapa) => {
              const lista = porEtapa(etapa.chave)
              if (lista.length === 0) return null
              const cor = COR_ETAPA_CONSERTO[etapa.cor]
              return (
                <Card key={etapa.chave} className="bg-[#121926] border-slate-800 p-2.5">
                  <div className="flex items-center gap-1.5 mb-2">
                    <span className={`w-2 h-2 rounded-full ${cor.dot}`} />
                    <span className="text-[11px] font-bold text-white">{etapa.nome}</span>
                    <span className="text-[10px] text-slate-500 ml-auto">{lista.length}</span>
                  </div>
                  <div className="space-y-1.5">
                    {lista.map((c) => (
                      <CartaoConserto
                        key={c.id}
                        conserto={c}
                        novo={idsNovos.has(c.id)}
                        onAbrir={() => abrir(c)}
                      />
                    ))}
                  </div>
                </Card>
              )
            })}
            {filtrados.length === 0 && (
              <p className="text-[11px] text-slate-500 py-4 text-center">
                Nenhum conserto. Abra a primeira ordem em <strong>Nova ordem</strong>.
              </p>
            )}
          </div>
        </>
      )}

      {novaAberta && (
        <ModalNovaOrdem
          onFechar={() => setNovaAberta(false)}
          onSalvo={() => {
            setNovaAberta(false)
            void carregar()
          }}
        />
      )}

      {aberto && (
        <ModalConserto
          conserto={aberto}
          podeVerEtapasFinais={podeVerEtapasFinais}
          /**
           * RELATÓRIO EM PDF (16/12/2026).
           *
           * Pedido do dono: "O relatório de OS de consertos não vira PDF igual o
           * relatório de OS de campo." O botão abre a rota de impressão em tela
           * cheia — o mesmo caminho do relatório de campo, que imprime pelo
           * próprio aparelho (no celular há "Salvar como PDF").
           *
           * Fecho o modal antes de navegar: dois documentos abertos ao mesmo
           * tempo confundem, e ao voltar o funil precisa estar limpo.
           */
          onRelatorio={() => {
            const alvo = aberto.id
            setAberto(null)
            navigate(`/comercial/conserto/${alvo}/relatorio`)
          }}
          onFechar={() => setAberto(null)}
          onSalvo={() => {
            setAberto(null)
            void carregar()
          }}
        />
      )}
    </div>
  )
}

/**
 * PAINEL DE AVISOS — o recado explícito no topo da aba.
 *
 * O contador do botão diz "tem 2". Este painel diz QUAIS e O QUE FAZER — porque
 * um número sozinho obriga a procurar o cartão no meio de dez colunas.
 *
 * TEXTO POR PAPEL (16/12/2026): antes era um boolean `ehAdmin`, que deixou de
 * servir quando o técnico entrou no funil — ele veria "orçamentos prontos para
 * enviar", que é a tarefa do vendedor.
 */
function PainelAvisos({
  avisos,
  papel,
  onAbrir,
}: {
  avisos: AvisoConserto[]
  papel: 'admin' | 'sales' | 'technician'
  onAbrir: (id: string) => void
}) {
  const [expandido, setExpandido] = useState(true)
  const n = avisos.length

  return (
    <Card className="bg-amber-950/25 border-amber-700/50 p-2.5">
      <button
        type="button"
        onClick={() => setExpandido((v) => !v)}
        className="w-full flex items-center gap-2 min-h-[36px] text-left"
      >
        <span className="relative shrink-0">
          <Bell className="w-4 h-4 text-amber-300" />
          <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-[#121926]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-bold text-amber-100">
            {papel === 'sales'
              ? `${n} orçamento${n > 1 ? 's' : ''} pronto${n > 1 ? 's' : ''} para enviar`
              : `${n} aparelho${n > 1 ? 's' : ''} para avaliar`}
          </span>
          <span className="block text-[10px] text-amber-200/80">
            {papel === 'sales'
              ? 'O técnico terminou a avaliação e espera você'
              : papel === 'technician'
                ? 'Estão na sua bancada esperando a avaliação'
                : 'Chegaram na bancada e você ainda não abriu'}
          </span>
        </span>
        <ChevronRight
          className={`w-4 h-4 text-amber-300 transition-transform shrink-0 ${expandido ? 'rotate-90' : ''}`}
        />
      </button>

      {expandido && (
        <div className="mt-2 space-y-1.5">
          {avisos.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => onAbrir(a.id)}
              className="w-full text-left rounded-lg bg-[#121926]/80 border border-amber-800/40 px-2.5 py-2 hover:border-amber-600/60 transition-colors min-h-[44px]"
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-bold text-white shrink-0">
                  {a.numero}
                </span>
                {a.valor > 0 && (
                  <span className="text-[10px] font-semibold text-[#81C64D] shrink-0">
                    {moeda(a.valor)}
                  </span>
                )}
                <span className="text-[10px] text-amber-300 ml-auto shrink-0">
                  {a.avaliado_em
                    ? `avaliado em ${br(a.avaliado_em)}`
                    : a.entrada_em
                      ? `entrou em ${br(a.entrada_em)}`
                      : ''}
                </span>
              </div>
              <p className="text-[11px] text-slate-200 truncate mt-0.5">
                {a.equipamento}
                {a.cliente ? ` · ${a.cliente}` : ''}
              </p>
            </button>
          ))}
        </div>
      )}
    </Card>
  )
}

/**
 * CARTÃO — quatro informações e a marca de "novo".
 *
 * O que se pergunta ao olhar para a bancada: qual aparelho é, de quem, com quem
 * está e há quanto tempo. "NOVO" é um ponto âmbar no canto e borda âmbar.
 */
function CartaoConserto({
  conserto: c,
  novo,
  onAbrir,
}: {
  conserto: Conserto
  novo?: boolean
  onAbrir: () => void
}) {
  const etapa = ETAPAS_CONSERTO.find((e) => e.chave === c.status)
  const cor = COR_ETAPA_CONSERTO[etapa?.cor || 'sky']
  const dias = diasDesde(c.entrada_em)
  const parado = dias >= 7 && c.status !== 'concerto_finalizado' && c.status !== 'sem_concerto'

  const borda = novo ? 'border-amber-500/60' : parado ? 'border-rose-700/70' : 'border-slate-700'

  return (
    <button
      type="button"
      onClick={onAbrir}
      className={`relative w-full text-left rounded-xl bg-slate-900/70 border overflow-hidden ${borda} hover:border-slate-500 transition-colors`}
    >
      {novo && (
        <span
          className="absolute top-2 right-2 w-2 h-2 rounded-full bg-amber-400"
          title="Novo para você"
        />
      )}

      <div className="flex items-center justify-between gap-2 px-3 pt-2.5">
        <span className="font-mono text-xs font-bold text-white shrink-0">{c.numero}</span>
        <span
          className={`text-[9px] font-bold px-1.5 py-0.5 rounded border uppercase tracking-wide shrink-0 ${cor.chip} ${novo ? 'mr-3' : ''}`}
        >
          {etapa?.nome || c.status}
        </span>
      </div>

      <div className="px-3 pt-1.5">
        <span className="block text-sm font-semibold text-white leading-snug line-clamp-2">
          {c.equipamento}
          {c.marca_modelo ? ` — ${c.marca_modelo}` : ''}
        </span>
      </div>

      <div className="px-3 pt-0.5">
        <span className="block text-xs text-slate-300 line-clamp-1">
          {c.cliente || 'cliente não informado'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 px-3 pt-2 pb-2.5">
        <div className="min-w-0">
          <span className="block text-[9px] uppercase tracking-wide text-slate-500 font-semibold">
            Técnico
          </span>
          <span
            className={`flex items-center gap-1 text-xs min-w-0 ${
              c.tecnico ? 'text-slate-100' : 'text-amber-300'
            }`}
          >
            <User className="w-3 h-3 shrink-0 text-slate-500" />
            <span className="truncate">{c.tecnico || 'sem técnico'}</span>
          </span>
        </div>
        <div className="min-w-0 text-right">
          <span
            className={`block text-[9px] uppercase tracking-wide font-semibold ${
              parado ? 'text-rose-300' : 'text-slate-500'
            }`}
          >
            {parado ? 'Parado' : 'Na bancada'}
          </span>
          <span
            className={`block text-xs font-bold ${parado ? 'text-rose-200' : 'text-slate-100'}`}
          >
            {dias === 0 ? 'hoje' : `${dias} dia${dias > 1 ? 's' : ''}`}
          </span>
        </div>
      </div>

      {c.valor > 0 && (
        <div className="px-3 pb-2.5 -mt-1">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#81C64D]">
            <Wallet className="w-3 h-3" /> {moeda(c.valor)}
          </span>
        </div>
      )}
    </button>
  )
}

/** Abertura da ordem — o que o vendedor preenche, conforme o pedido do dono. */
function ModalNovaOrdem({ onFechar, onSalvo }: { onFechar: () => void; onSalvo: () => void }) {
  const { user } = useAuth()
  const [clientes, setClientes] = useState<Array<{ id: string; name: string }>>([])
  const [buscaCliente, setBuscaCliente] = useState('')
  const [clientId, setClientId] = useState('')
  const [clienteNome, setClienteNome] = useState('')
  const [clienteTelefone, setClienteTelefone] = useState('')
  const [equipamento, setEquipamento] = useState('')
  const [marcaModelo, setMarcaModelo] = useState('')
  const [serie, setSerie] = useState('')
  const [problema, setProblema] = useState('')
  const [tecnicos, setTecnicos] = useState<Array<{ id: string; name: string; role?: string }>>([])
  const [tecnicoId, setTecnicoId] = useState('')
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    let ativo = true
    const t = setTimeout(() => {
      pb.collection('clients')
        .getList(1, 20, {
          filter: buscaCliente ? `name ~ "${buscaCliente.replace(/"/g, '')}"` : '',
          sort: 'name',
        })
        .then((r) => {
          if (ativo) setClientes(r.items as Array<{ id: string; name: string }>)
        })
        .catch(() => {
          if (ativo) setClientes([])
        })
    }, 300)
    return () => {
      ativo = false
      clearTimeout(t)
    }
  }, [buscaCliente])

  /**
   * TÉCNICOS **E ADMINISTRADORES** (16/12/2026).
   *
   * PEDIDO DO DONO: "A OS de concerto também precisa ficar disponível os
   * técnicos e admin".
   *
   * Faltava o `?incluir_admin=1`: sem ele a rota devolve só técnico de campo e
   * o administrador — que na Perferro também abre ordem de bancada — não podia
   * ser escolhido. É o mesmo parâmetro que o seletor da OS de campo usa desde a
   * 0.0.521.
   */
  useEffect(() => {
    fetch(
      `${import.meta.env.VITE_POCKETBASE_URL || ''}/backend/v1/equipe/tecnicos?incluir_admin=1`,
      {
        headers: { Authorization: pb.authStore.token },
      },
    )
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => {
        const lista = (d.items || []) as Array<{ id: string; name: string; role?: string }>
        setTecnicos(lista)
        /**
         * QUEM ABRE FICA RESPONSÁVEL — mas só se for um dos que podem executar.
         * O técnico que recebe o aparelho na mão não deveria se escolher na
         * lista. Já o vendedor que abre não é técnico: pré-selecionar ele faria
         * a ordem nascer atribuída a quem não conserta.
         */
        if (user?.id && lista.some((t) => t.id === user.id)) setTecnicoId(user.id)
      })
      .catch(() => setTecnicos([]))
  }, [user?.id])

  const salvar = async () => {
    if (!clientId) return toast.error('Escolha o cliente.')
    if (!equipamento.trim()) return toast.error('Diga qual é o equipamento.')
    setSalvando(true)
    try {
      const tecnico = tecnicos.find((t) => t.id === tecnicoId)
      await consertosService.criar({
        client_id: clientId,
        cliente_nome: clienteNome || undefined,
        cliente_telefone: clienteTelefone || undefined,
        equipamento: equipamento.trim(),
        marca_modelo: marcaModelo || undefined,
        numero_serie: serie || undefined,
        problema_cliente: problema || undefined,
        tecnico_id: tecnicoId || undefined,
        tecnico_nome: tecnico?.name || undefined,
      })
      toast.success('Ordem de conserto aberta. Já está na avaliação do técnico.')
      onSalvo()
    } catch (e) {
      toast.error(mensagemErro(e, 'Não foi possível abrir a ordem.'))
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
      <div className="w-full max-w-lg bg-[#121926] border border-slate-700 rounded-xl p-4 space-y-3 my-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Wrench className="w-4 h-4 text-[#81C64D]" /> Nova ordem de conserto
          </h3>
          <button onClick={onFechar} className="text-slate-400 hover:text-white p-1">
            <XCircle className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-slate-300">Cliente</Label>
          <Input
            value={buscaCliente}
            onChange={(e) => setBuscaCliente(e.target.value)}
            placeholder="Buscar cliente por nome"
            className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
          />
          <Select
            value={clientId}
            onValueChange={(v) => {
              setClientId(v)
              setClienteNome(clientes.find((c) => c.id === v)?.name || '')
            }}
          >
            <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9">
              <SelectValue placeholder="Escolha o cliente" />
            </SelectTrigger>
            <SelectContent>
              {clientes.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Telefone do cliente</Label>
            <Input
              value={clienteTelefone}
              onChange={(e) => setClienteTelefone(e.target.value)}
              placeholder="(44) 99999-9999"
              className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Técnico responsável</Label>
            <Select value={tecnicoId} onValueChange={setTecnicoId}>
              <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9">
                <SelectValue placeholder="Escolher" />
              </SelectTrigger>
              <SelectContent>
                {tecnicos.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                    {t.role === 'admin' ? ' (admin)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-slate-300">
            Equipamento <span className="text-[#81C64D]">*</span>
          </Label>
          <Input
            value={equipamento}
            onChange={(e) => setEquipamento(e.target.value)}
            placeholder="Inversor, motor, bomba..."
            className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Marca / modelo</Label>
            <Input
              value={marcaModelo}
              onChange={(e) => setMarcaModelo(e.target.value)}
              className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Nº de série</Label>
            <Input
              value={serie}
              onChange={(e) => setSerie(e.target.value)}
              className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label className="text-xs text-slate-300">Problema relatado pelo cliente</Label>
          <Textarea
            value={problema}
            onChange={(e) => setProblema(e.target.value)}
            rows={3}
            placeholder="O que o cliente disse que acontece com o aparelho"
            className="bg-slate-900 border-slate-700 text-xs text-slate-200"
          />
        </div>

        <div className="flex gap-2 pt-1">
          <Button
            onClick={() => void salvar()}
            disabled={salvando}
            className="flex-1 bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold text-xs h-10"
          >
            {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Abrir ordem'}
          </Button>
          <Button
            variant="outline"
            onClick={onFechar}
            className="border-slate-700 text-slate-300 text-xs h-10"
          >
            Cancelar
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * DETALHE DA ORDEM — onde o técnico preenche a avaliação e o vendedor decide.
 *
 * `podeVerEtapasFinais` e não `ehAdmin`: a pergunta que o componente faz é
 * "esta pessoa decide o encerramento?", não "esta pessoa é admin?".
 */
function ModalConserto({
  conserto: c,
  podeVerEtapasFinais,
  onRelatorio,
  onFechar,
  onSalvo,
}: {
  conserto: Conserto
  /**
   * Antes era `ehAdmin`. Passou a ser `podeVerEtapasFinais` porque a pergunta
   * que o componente realmente faz é "esta pessoa decide o encerramento?", e não
   * "esta pessoa é admin?" — quem decide o encerramento é o admin, mas quem abre
   * o modal pode ser técnico ou vendedor.
   */
  podeVerEtapasFinais: boolean
  /** Abre o relatório em PDF (rota de impressão em tela cheia). */
  onRelatorio: () => void
  onFechar: () => void
  onSalvo: () => void
}) {
  const [relato, setRelato] = useState(c.relato_recebimento || '')
  const [diagnostico, setDiagnostico] = useState(c.diagnostico || '')
  const [servicos, setServicos] = useState(c.servicos_realizados || '')
  const [pecas, setPecas] = useState(c.pecas_utilizadas || '')
  const [valor, setValor] = useState(c.valor ? String(c.valor) : '')
  const [motivo, setMotivo] = useState(c.motivo_sem_concerto || '')
  const [salvando, setSalvando] = useState(false)
  const [mostrarSemConcerto, setMostrarSemConcerto] = useState(false)

  const [antes, setAntes] = useState<File[]>([])
  const [depois, setDepois] = useState<File[]>([])
  const inputAntes = useRef<HTMLInputElement>(null)
  const inputDepois = useRef<HTMLInputElement>(null)

  const etapa = ETAPAS_CONSERTO.find((e) => e.chave === c.status)
  const cor = COR_ETAPA_CONSERTO[etapa?.cor || 'sky']

  /**
   * EXCLUSÃO EM DOIS TOQUES (16/12/2026).
   *
   * RELATO DO DONO: "Não tem como apagar também a OS de concerto criada."
   *
   * NÃO EXISTIA botão — a regra do servidor já permitia (`deleteRule` admin),
   * mas nenhuma tela chamava.
   *
   * POR QUE CONFIRMAR EM DOIS PASSOS e não um `confirm()` do navegador: o
   * `confirm` nativo trava a página e, no celular, é fácil tocar em "OK" sem
   * ler. Aqui o primeiro toque troca o botão por um bloco com o número da ordem
   * e a consequência escrita; o segundo executa.
   *
   * ⚠ APAGAR É PERMANENTE — não há lixeira.
   */
  const [confirmandoApagar, setConfirmandoApagar] = useState(false)
  const [apagando, setApagando] = useState(false)

  const apagar = async () => {
    setApagando(true)
    try {
      await consertosService.apagar(c.id)
      toast.success(`${c.numero} apagada.`)
      onSalvo()
    } catch (e) {
      /**
       * AO FALHAR, MOSTRA O MOTIVO EM PORTUGUÊS.
       *
       * Antes o erro subia cru do servidor ("Failed to delete record. Make sure
       * that the record is not part of a required relation reference.") e a
       * pessoa não sabia o que fazer. Agora `mensagemErro` traduz, e a lista é
       * recarregada para a tela refletir o estado real.
       */
      toast.error(mensagemErro(e, 'Não foi possível apagar esta ordem.'), { duration: 7000 })
      onSalvo()
    } finally {
      setApagando(false)
    }
  }

  const salvarCampos = async (silencioso = false): Promise<boolean> => {
    setSalvando(true)
    try {
      const dados: Record<string, unknown> = {
        relato_recebimento: relato,
        diagnostico,
        servicos_realizados: servicos,
        pecas_utilizadas: pecas,
        valor: valor ? Number(valor.replace(',', '.')) : 0,
      }
      if (motivo && podeVerEtapasFinais) dados.motivo_sem_concerto = motivo

      if (antes.length || depois.length) {
        const fd = new FormData()
        for (const [k, v] of Object.entries(dados)) fd.append(k, String(v ?? ''))
        for (const nome of c.fotos_antes || []) fd.append('fotos_antes', nome)
        for (const f of antes) fd.append('fotos_antes', f)
        for (const nome of c.fotos_depois || []) fd.append('fotos_depois', nome)
        for (const f of depois) fd.append('fotos_depois', f)
        await pb.collection('consertos').update(c.id, fd)
      } else {
        await pb.collection('consertos').update(c.id, dados)
      }
      if (!silencioso) toast.success('Conserto salvo.')
      return true
    } catch (e) {
      toast.error(mensagemErro(e, 'Não foi possível salvar.'))
      return false
    } finally {
      setSalvando(false)
    }
  }

  const mover = async (status: EtapaConserto, extras?: Record<string, unknown>) => {
    const ok = await salvarCampos(true)
    if (!ok) return
    setSalvando(true)
    try {
      await consertosService.mover(c.id, status, extras)
      toast.success(`Etapa: ${ETAPAS_CONSERTO.find((e) => e.chave === status)?.nome}`)
      onSalvo()
    } catch (e) {
      toast.error(mensagemErro(e, 'Não foi possível mudar a etapa.'))
    } finally {
      setSalvando(false)
    }
  }

  const campo = (
    rotulo: string,
    valorTxt: string,
    set: (v: string) => void,
    linhas = 2,
    dica?: string,
  ) => (
    <div className="space-y-1">
      <Label className="text-[11px] text-slate-300">{rotulo}</Label>
      <Textarea
        value={valorTxt}
        onChange={(e) => set(e.target.value)}
        rows={linhas}
        placeholder={dica}
        className="bg-slate-900 border-slate-700 text-xs text-slate-200"
      />
    </div>
  )

  const galeria = (
    campoNome: 'fotos_antes' | 'fotos_depois',
    rotulo: string,
    arquivos: string[],
  ) => (
    <div className="space-y-1">
      <Label className="text-[11px] text-slate-300 flex items-center gap-1">
        <Camera className="w-3 h-3" /> {rotulo}
      </Label>
      {arquivos.length > 0 && (
        <div className="flex gap-1.5 flex-wrap">
          {arquivos.map((a) => (
            <a
              key={a}
              href={consertosService.urlFoto(c, campoNome, a)}
              target="_blank"
              rel="noreferrer"
              className="w-16 h-16 rounded-lg overflow-hidden border border-slate-700 shrink-0"
            >
              <img
                src={consertosService.urlFoto(c, campoNome, a)}
                alt=""
                className="w-full h-full object-cover"
              />
            </a>
          ))}
        </div>
      )}
      <input
        ref={campoNome === 'fotos_antes' ? inputAntes : inputDepois}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(ev) => {
          const fs = Array.from(ev.target.files || [])
          if (campoNome === 'fotos_antes') setAntes(fs)
          else setDepois(fs)
        }}
      />
      <button
        type="button"
        onClick={() => (campoNome === 'fotos_antes' ? inputAntes : inputDepois).current?.click()}
        className="text-[11px] min-h-[36px] px-2.5 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white"
      >
        + Anexar
        {campoNome === 'fotos_antes' && antes.length > 0 ? ` (${antes.length})` : ''}
        {campoNome === 'fotos_depois' && depois.length > 0 ? ` (${depois.length})` : ''}
      </button>
    </div>
  )

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center p-2 sm:p-3 overflow-y-auto">
      <div className="w-full max-w-2xl bg-[#121926] border border-slate-700 rounded-xl my-2 sm:my-4">
        <div className="flex items-start justify-between gap-2 p-3 border-b border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-mono text-sm font-bold text-white">{c.numero}</span>
              <span
                className={`text-[9px] font-bold px-1.5 py-0.5 rounded border uppercase tracking-wide ${cor.chip}`}
              >
                {etapa?.nome}
              </span>
            </div>
            <p className="text-sm font-semibold text-white mt-1 line-clamp-2">
              {c.equipamento}
              {c.marca_modelo ? ` — ${c.marca_modelo}` : ''}
            </p>
            <p className="text-[11px] text-slate-400">
              {c.cliente}
              {c.cliente_telefone ? ` · ${c.cliente_telefone}` : ''}
            </p>
            {c.numero_serie && (
              <p className="text-[10px] text-slate-500">Nº de série {c.numero_serie}</p>
            )}
          </div>
          <button onClick={onFechar} className="text-slate-400 hover:text-white p-1 shrink-0">
            <XCircle className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 space-y-3">
          {c.problema_cliente && (
            <div className="rounded-lg bg-slate-800/60 border border-slate-700 p-2.5">
              <p className="text-[10px] uppercase tracking-wide text-slate-400 font-semibold mb-0.5">
                O cliente relatou
              </p>
              <p className="text-xs text-slate-200">{c.problema_cliente}</p>
            </div>
          )}

          {campo(
            'Relato do técnico — como a peça chegou',
            relato,
            setRelato,
            2,
            'Estado do aparelho no recebimento: marcas, sinais, o que foi encontrado',
          )}
          {campo('Problema identificado', diagnostico, setDiagnostico, 2, 'O que está com defeito')}
          {campo('Serviços realizados', servicos, setServicos, 2, 'O que foi feito no conserto')}
          {campo('Peças utilizadas', pecas, setPecas, 2, 'Peças trocadas ou aplicadas')}

          <div className="space-y-1">
            <Label className="text-[11px] text-slate-300">Valor total do conserto</Label>
            <Input
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder="0,00"
              inputMode="decimal"
              className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
            />
            <p className="text-[10px] text-slate-500">
              É este valor que o vendedor envia ao cliente. Sem ele, a avaliação não finaliza.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {galeria('fotos_antes', 'Fotos — antes', c.fotos_antes || [])}
            {galeria('fotos_depois', 'Fotos — depois', c.fotos_depois || [])}
          </div>

          {podeVerEtapasFinais &&
            (mostrarSemConcerto || c.status === 'sem_concerto' || c.motivo_sem_concerto) && (
              <div className="space-y-1">
                <Label className="text-[11px] text-slate-300">Motivo de não ter conserto</Label>
                <Input
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Peça inexistente, custo maior que o aparelho..."
                  className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
                />
                <p className="text-[10px] text-slate-500">É o que o vendedor diz ao cliente.</p>
              </div>
            )}
        </div>

        <div className="p-3 border-t border-slate-800 space-y-2">
          {/*
            RELATÓRIO — acima do salvar porque é o que a pessoa mais quer depois
            de fechar a ordem: o papel para o cliente. Disponível em qualquer
            etapa: mesmo "sem conserto" precisa de documento, e é ele que
            registra o motivo.
          */}
          <Button
            onClick={onRelatorio}
            className="w-full bg-[#314366] hover:bg-[#3d527d] text-white text-xs h-10 font-semibold"
          >
            <FileText className="w-4 h-4 mr-1.5" /> Relatório em PDF
          </Button>

          <Button
            onClick={() => void salvarCampos()}
            disabled={salvando}
            variant="outline"
            className="w-full border-slate-700 text-slate-200 text-xs h-10"
          >
            {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Salvar sem mudar de etapa'}
          </Button>

          <div className="flex flex-wrap gap-2">
            {c.status === 'em_avaliacao' && (
              <Button
                onClick={() => void mover('avaliacao_finalizada')}
                disabled={salvando}
                className="flex-1 bg-amber-500 hover:bg-amber-400 text-[#121926] font-semibold text-xs h-10"
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5" /> Finalizar avaliação
              </Button>
            )}

            {c.status === 'avaliacao_finalizada' && (
              <>
                <Button
                  onClick={() => void mover('pronto_retirada')}
                  disabled={salvando}
                  className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs h-10"
                >
                  <PackageCheck className="w-4 h-4 mr-1.5" /> Cliente aprovou — consertar
                </Button>
                {podeVerEtapasFinais && (
                  <Button
                    onClick={() => setMostrarSemConcerto(true)}
                    disabled={salvando}
                    variant="outline"
                    className="border-rose-800 text-rose-200 text-xs h-10"
                  >
                    Recusado
                  </Button>
                )}
              </>
            )}

            {podeVerEtapasFinais && c.status === 'pronto_retirada' && (
              <Button
                onClick={() => void mover('concerto_finalizado')}
                disabled={salvando}
                className="flex-1 bg-slate-600 hover:bg-slate-500 text-white font-semibold text-xs h-10"
              >
                <PackageCheck className="w-4 h-4 mr-1.5" /> Entregue ao cliente
              </Button>
            )}

            {podeVerEtapasFinais && c.status !== 'sem_concerto' && mostrarSemConcerto && (
              <Button
                onClick={() => void mover('sem_concerto', { motivo_sem_concerto: motivo })}
                disabled={salvando || !motivo.trim()}
                className="flex-1 bg-rose-700 hover:bg-rose-600 text-white font-semibold text-xs h-10"
              >
                <XCircle className="w-4 h-4 mr-1.5" /> Confirmar sem conserto
              </Button>
            )}
            {podeVerEtapasFinais && c.status !== 'sem_concerto' && !mostrarSemConcerto && (
              <Button
                onClick={() => setMostrarSemConcerto(true)}
                disabled={salvando}
                variant="outline"
                className="border-slate-700 text-slate-400 text-xs h-10"
              >
                Sem conserto
              </Button>
            )}
          </div>

          {c.status === 'avaliacao_finalizada' && (
            <p className="text-[10px] text-slate-500 text-center">
              <Clock className="w-3 h-3 inline mr-1" />
              Avaliado em {br(c.avaliado_em)} · parado há {diasDesde(c.avaliado_em || c.entrada_em)}{' '}
              dia(s)
            </p>
          )}

          {/* EXCLUIR — só admin. Fica separado do fluxo normal, embaixo, para
              não ser tocado por engano no meio de uma avaliação. */}
          {podeVerEtapasFinais && (
            <div className="pt-2 border-t border-slate-800/70">
              {!confirmandoApagar ? (
                <button
                  type="button"
                  onClick={() => setConfirmandoApagar(true)}
                  disabled={salvando || apagando}
                  className="text-[11px] text-rose-300 hover:text-rose-200 inline-flex items-center gap-1 min-h-[36px] px-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Apagar esta ordem
                </button>
              ) : (
                <div className="rounded-lg border border-rose-800/60 bg-rose-950/30 p-2.5 space-y-2">
                  <p className="text-[11px] text-rose-100 font-semibold">
                    Apagar {c.numero} — {c.equipamento}?
                  </p>
                  <p className="text-[10px] text-rose-200/80">
                    Não dá para desfazer: a ordem e as fotos somem do sistema. Se o aparelho só saiu
                    da bancada, use “Entregue ao cliente” em vez de apagar.
                  </p>
                  <div className="flex gap-2">
                    <Button
                      onClick={() => void apagar()}
                      disabled={apagando}
                      className="flex-1 bg-rose-700 hover:bg-rose-600 text-white text-xs h-9 font-semibold"
                    >
                      {apagando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Sim, apagar'}
                    </Button>
                    <Button
                      onClick={() => setConfirmandoApagar(false)}
                      disabled={apagando}
                      variant="outline"
                      className="flex-1 border-slate-700 text-slate-300 text-xs h-9"
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function moeda(v: number): string {
  return (v || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 2,
  })
}

/** Data ISO em dd/mm — para caber no painel de avisos. */
function br(iso: string): string {
  if (!iso || iso.length < 10) return '—'
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
}
