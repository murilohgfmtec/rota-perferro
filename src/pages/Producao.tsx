import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import {
  producaoService,
  GRUPO_OP,
  idadeDoDado,
  dataBr,
  observacaoUtil,
  diasTexto,
  type MediaProducao,
  type OrdemProducao,
  type RespostaOps,
} from '@/services/producao'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Factory,
  Loader2,
  RefreshCw,
  AlertTriangle,
  Search,
  User,
  CalendarDays,
  Package,
  ChevronRight,
  Clock,
  Tag,
  FileText,
  Plus,
  Pencil,
  Trash2,
  Timer,
  TrendingDown,
  CloudDownload,
} from 'lucide-react'
import { toast } from 'sonner'
import { OrdemProducaoForm } from '@/components/producao/OrdemProducaoForm'

/**
 * Painel de Ordens de Produção.
 *
 * PEDIDOS DO DONO, em ordem:
 *  1. painel simples com abertas / em execução (com responsável) / finalizadas,
 *     no calendário junto das OS, só para administrador;
 *  2. verificar algumas vezes ao dia a etapa de cada OP no Bling;
 *  3. data prevista legível (era 9 px em cinza escuro);
 *  4. mais informações: modelo, descrição e observações;
 *  5. "criar, editar ou apagar ordens de produção";
 *  6. "um contador para mostrar o tempo médio de produção ... atualizado
 *     constantemente".
 *
 * DUAS ORIGENS (item 5)
 *  - do Bling: espelho, só leitura — editar aqui seria mentira, a próxima
 *    sincronização sobrescreve;
 *  - do Rota: criada aqui, e essa sim tem editar e apagar.
 * O selo "Bling" ou "Rota" no cartão diz de onde veio, e o cadeado de edição
 * segue a origem.
 *
 * O INDICADOR (item 6) é calculado pelo SERVIDOR a cada leitura, sobre OP que
 * têm início e fim reais. O painel reconsulta a cada 2 minutos enquanto aberto.
 *
 * ⚠ LIÇÃO DE 08/12/2026: abrir esta tela NÃO chama o Bling. A versão anterior
 * disparava 12 consultas ao abrir e o servidor engasgava — o dono viu como
 * "o sistema parou". Hoje: cron 4x/dia + botão.
 */
export default function Producao() {
  const { isAdmin } = useAuth()
  const [dados, setDados] = useState<RespostaOps | null>(null)
  const [media, setMedia] = useState<MediaProducao | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [sincronizando, setSincronizando] = useState(false)
  const [buscandoDetalhes, setBuscandoDetalhes] = useState(false)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<'todas' | 'aberta' | 'execucao' | 'finalizada'>('todas')
  const [formAberto, setFormAberto] = useState(false)
  const [editando, setEditando] = useState<OrdemProducao | null>(null)

  const carregar = async () => {
    try {
      setErro('')
      const [ops, med] = await Promise.all([producaoService.ops(), producaoService.media()])
      setDados(ops)
      setMedia(med)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar as ordens de produção.')
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (!isAdmin) return
    void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin])

  /**
   * O indicador se mantém atualizado sem ninguém apertar nada: reconsulta a cada
   * 2 minutos enquanto a tela estiver aberta. É leitura de banco (milissegundos),
   * não vai ao Bling.
   */
  useEffect(() => {
    if (!isAdmin) return
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void carregar()
    }, 120000)
    return () => window.clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin])

  /** Uma ordem por chamada, no máximo 4 por clique — o servidor não espera. */
  const detalhes = async (silencioso = true) => {
    try {
      setBuscandoDetalhes(true)
      let total = 0
      let comModelo = 0
      for (let rodada = 0; rodada < 4; rodada++) {
        const r = await producaoService.detalhes(1)
        if (!r.buscadas) break
        total += r.buscadas
        comModelo += r.com_modelo || 0
        if (r.ultimo_erro) break
      }
      if (total > 0) {
        await carregar()
        if (!silencioso) toast.success(`${total} ordem(ns) completada(s): ${comModelo} com modelo.`)
      } else if (!silencioso) {
        toast.info('Nenhuma ordem pendente de detalhe agora.')
      }
    } catch (e) {
      if (!silencioso) toast.error(e instanceof Error ? e.message : 'Falha ao buscar detalhes.')
    } finally {
      setBuscandoDetalhes(false)
    }
  }

  const sincronizar = async (silencioso = false) => {
    try {
      setSincronizando(true)
      const r = await producaoService.sincronizar()
      await carregar()
      if (!silencioso) {
        const partes = [
          r.criadas ? `${r.criadas} nova(s)` : '',
          r.atualizadas ? `${r.atualizadas} atualizada(s)` : '',
          r.removidas ? `${r.removidas} removida(s)` : '',
        ].filter(Boolean)
        toast.success(
          partes.length
            ? `Bling sincronizado: ${partes.join(', ')}.`
            : 'Tudo já estava atualizado.',
        )
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Falha ao sincronizar.'
      setErro(msg)
      if (!silencioso) toast.error(msg)
    } finally {
      setSincronizando(false)
    }
  }

  const apagar = async (op: OrdemProducao) => {
    const confirma = window.confirm(
      `Apagar a ordem ${op.numero_label}${op.modelo ? ' — ' + op.modelo : ''}?\n\nEssa ação não pode ser desfeita.`,
    )
    if (!confirma) return
    try {
      await producaoService.apagar(op.id)
      toast.success(`Ordem ${op.numero_label} apagada.`)
      await carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível apagar.')
    }
  }

  const mudarStatus = async (op: OrdemProducao, status: string) => {
    try {
      await producaoService.editar(op.id, { status })
      toast.success(`${op.numero_label}: ${status.replace('_', ' ')}.`)
      await carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível mudar a situação.')
    }
  }

  const ops = dados?.ops || []

  const filtradas = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return ops.filter((o) => {
      if (filtro !== 'todas' && o.grupo !== filtro) return false
      if (!termo) return true
      return (
        String(o.numero_label).toLowerCase().includes(termo) ||
        (o.cliente || '').toLowerCase().includes(termo) ||
        (o.responsavel || '').toLowerCase().includes(termo) ||
        (o.situacao || '').toLowerCase().includes(termo) ||
        (o.modelo || '').toLowerCase().includes(termo) ||
        (o.modelo_codigo || '').toLowerCase().includes(termo) ||
        (o.observacoes || '').toLowerCase().includes(termo)
      )
    })
  }, [ops, busca, filtro])

  const emExecucao = filtradas.filter((o) => o.grupo === 'execucao')
  const abertas = filtradas.filter((o) => o.grupo === 'aberta')
  const finalizadas = filtradas.filter((o) => o.grupo === 'finalizada')
  const outras = filtradas.filter((o) => o.grupo === 'pausada' || o.grupo === 'cancelada')

  if (!isAdmin) {
    return (
      <Card className="bg-[#121926] border-slate-700 p-4">
        <p className="text-sm text-slate-300">
          O painel de ordens de produção é visível apenas para administradores.
        </p>
      </Card>
    )
  }

  const frescura = idadeDoDado(dados?.idade_minutos ?? null)

  return (
    <div className="space-y-4">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white flex items-center gap-2">
            <Factory className="w-5 h-5 text-[#81C64D]" />
            Ordens de Produção
          </h1>
          <p className="text-xs text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5">
            O que a fábrica vai fazer, o que está fazendo e quem está com cada ordem.
            <span
              className={`inline-flex items-center gap-1 ${
                frescura.alerta ? 'text-amber-300 font-semibold' : 'text-slate-400'
              }`}
            >
              <Clock className="w-3 h-3" /> Bling {frescura.texto}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => {
              setEditando(null)
              setFormAberto(true)
            }}
            className="bg-[#81C64D] text-[#121926] hover:bg-[#8fd65c] font-semibold text-xs h-9 min-h-[36px] px-3"
          >
            <Plus className="w-3.5 h-3.5 mr-1.5" />
            Nova ordem
          </Button>
          <Button
            variant="outline"
            onClick={() => void detalhes(false)}
            disabled={buscandoDetalhes}
            className="border-slate-600 bg-slate-800 text-slate-100 text-xs h-9 min-h-[36px] px-3"
          >
            {buscandoDetalhes ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <CloudDownload className="w-3.5 h-3.5 mr-1.5" />
            )}
            Completar detalhes
          </Button>
          <Button
            variant="outline"
            onClick={() => void sincronizar(false)}
            disabled={sincronizando}
            className="border-slate-600 bg-slate-800 text-slate-100 text-xs h-9 min-h-[36px] px-3"
          >
            {sincronizando ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            )}
            Verificar Bling
          </Button>
        </div>
      </div>

      {frescura.alerta && ops.length > 0 && (
        <Card className="bg-amber-950/30 border-amber-800 p-3 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-100">
            A última conferência no Bling foi <strong>{frescura.texto}</strong> (normal: a cada 4
            horas). Toque em <strong>Verificar Bling</strong> para atualizar agora.
          </p>
        </Card>
      )}

      {erro && (
        <Card className="bg-rose-950/30 border-rose-800 p-3 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <p className="text-xs text-rose-200">{erro}</p>
        </Card>
      )}

      {/* ---------- TEMPO MÉDIO DE PRODUÇÃO ---------- */}
      <IndicadorMedia media={media} />

      {/* Resumo: os três números do pedido */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <CartaoResumo
          rotulo="Abertas"
          valor={dados?.resumo.abertas ?? 0}
          cor="text-sky-300"
          borda="border-sky-600/50"
          ativo={filtro === 'aberta'}
          onClick={() => setFiltro(filtro === 'aberta' ? 'todas' : 'aberta')}
        />
        <CartaoResumo
          rotulo="Em execução"
          valor={dados?.resumo.execucao ?? 0}
          cor="text-amber-300"
          borda="border-amber-600/50"
          ativo={filtro === 'execucao'}
          onClick={() => setFiltro(filtro === 'execucao' ? 'todas' : 'execucao')}
        />
        <CartaoResumo
          rotulo="Finalizadas"
          valor={dados?.resumo.finalizadas ?? 0}
          cor="text-emerald-300"
          borda="border-emerald-600/50"
          ativo={filtro === 'finalizada'}
          onClick={() => setFiltro(filtro === 'finalizada' ? 'todas' : 'finalizada')}
        />
      </div>

      {/* Busca */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <Input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por número, cliente, responsável, modelo ou situação"
          className="pl-10 bg-[#1b2537] border-[#3f5677] text-slate-100 placeholder:text-slate-400 text-sm h-10"
        />
      </div>

      {carregando && !dados ? (
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando ordens de produção...
        </div>
      ) : ops.length === 0 ? (
        <Card className="bg-[#121926] border-slate-700 p-4">
          <p className="text-xs text-slate-300">
            Nenhuma ordem de produção ainda. Crie a primeira em{' '}
            <strong className="text-white">Nova ordem</strong> ou traga as do Bling em{' '}
            <strong className="text-white">Verificar Bling</strong>.
          </p>
        </Card>
      ) : filtradas.length === 0 ? (
        <p className="text-xs text-slate-400">Nada encontrado com esse filtro.</p>
      ) : (
        <div className="space-y-4">
          {emExecucao.length > 0 && (
            <SecaoGrupo
              titulo="Em execução"
              descricao="A fábrica está mexendo agora"
              cor="text-amber-300"
              ops={emExecucao}
              onEditar={(o) => {
                setEditando(o)
                setFormAberto(true)
              }}
              onApagar={apagar}
              onStatus={mudarStatus}
            />
          )}
          {abertas.length > 0 && (
            <SecaoGrupo
              titulo="Abertas"
              descricao="Ainda não começaram"
              cor="text-sky-300"
              ops={abertas}
              onEditar={(o) => {
                setEditando(o)
                setFormAberto(true)
              }}
              onApagar={apagar}
              onStatus={mudarStatus}
            />
          )}
          {finalizadas.length > 0 && (
            <SecaoGrupo
              titulo="Finalizadas"
              descricao="Concluídas"
              cor="text-emerald-300"
              ops={finalizadas}
              recolhidoInicial
              onEditar={(o) => {
                setEditando(o)
                setFormAberto(true)
              }}
              onApagar={apagar}
              onStatus={mudarStatus}
            />
          )}
          {outras.length > 0 && (
            <SecaoGrupo
              titulo="Pausadas e canceladas"
              descricao="Fora do fluxo ativo"
              cor="text-slate-300"
              ops={outras}
              recolhidoInicial
              onEditar={(o) => {
                setEditando(o)
                setFormAberto(true)
              }}
              onApagar={apagar}
              onStatus={mudarStatus}
            />
          )}
        </div>
      )}

      <OrdemProducaoForm
        aberto={formAberto}
        ordem={editando}
        onFechar={() => {
          setFormAberto(false)
          setEditando(null)
        }}
        onSalvo={() => {
          setFormAberto(false)
          setEditando(null)
          void carregar()
        }}
      />
    </div>
  )
}

/**
 * Indicador de tempo médio de produção.
 *
 * Mostra a MÉDIA e a MEDIANA porque elas contam histórias diferentes: com 3
 * ordens, uma de 19 dias joga a média para cima, e é a mediana que responde
 * "quanto costuma levar". O dono reconhece o número da mediana — foi a leitura
 * que ele fez na análise de 07/12 ("mediana real 2 dias").
 */
function IndicadorMedia({ media }: { media: MediaProducao | null }) {
  const [detalhado, setDetalhado] = useState(false)

  if (!media) {
    return (
      <Card className="bg-[#121926] border-slate-700 p-3">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" /> Calculando tempo de produção...
        </div>
      </Card>
    )
  }

  const semAmostra = media.amostra === 0

  return (
    <Card className="bg-[#121926] border-slate-700 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-300 font-semibold">
            <Timer className="w-3.5 h-3.5 text-[#81C64D]" />
            Tempo médio de produção
          </span>

          {semAmostra ? (
            <span className="text-xs text-slate-400">Sem ordem concluída ainda para medir</span>
          ) : (
            <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-2xl font-bold text-white">
                {diasTexto(media.media_dias)}
                <span className="text-xs font-normal text-slate-300 ml-1">dias (média)</span>
              </span>
              <span className="text-sm font-semibold text-[#81C64D]">
                {diasTexto(media.mediana_dias)}
                <span className="text-[11px] font-normal text-slate-400 ml-1">mediana</span>
              </span>
              <span className="text-[11px] text-slate-400">
                {media.amostra} ordem(ns) concluída(s)
              </span>
            </span>
          )}

          {media.abertas_atrasadas > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300">
              <TrendingDown className="w-3 h-3" />
              {media.abertas_atrasadas} atrasada(s)
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setDetalhado((v) => !v)}
          className="text-[11px] text-slate-400 hover:text-white min-h-[28px] px-1"
        >
          {detalhado ? 'ocultar detalhe' : 'ver por responsável'}
        </button>
      </div>

      {detalhado && !semAmostra && (
        <div className="mt-2.5 pt-2.5 border-t border-slate-700 space-y-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-300">
            <span>
              Rota: <strong className="text-white">{diasTexto(media.rota.media_dias)} d</strong> (
              {media.rota.amostra})
            </span>
            <span>
              Bling: <strong className="text-white">{diasTexto(media.bling.media_dias)} d</strong> (
              {media.bling.amostra})
            </span>
          </div>
          {media.por_responsavel.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {media.por_responsavel.map((r) => (
                <span
                  key={r.nome}
                  className="text-[11px] bg-slate-800/70 border border-slate-700 rounded px-2 py-1"
                >
                  <span className="block text-slate-300 truncate" title={r.nome}>
                    {r.nome}
                  </span>
                  <span className="text-white font-semibold">{diasTexto(r.media)} d</span>
                  <span className="text-slate-500"> · {r.qtd}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}

function CartaoResumo({
  rotulo,
  valor,
  cor,
  borda,
  ativo,
  onClick,
}: {
  rotulo: string
  valor: number
  cor: string
  borda: string
  ativo: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left rounded-xl border p-2.5 sm:p-3 transition-colors min-h-[64px] ${
        ativo ? 'bg-slate-700/70 border-slate-400' : `bg-[#121926] ${borda} hover:bg-slate-800/70`
      }`}
      title={ativo ? 'Clique para mostrar todas' : `Mostrar só ${rotulo.toLowerCase()}`}
    >
      <span className="block text-[11px] uppercase tracking-wider text-slate-300 font-semibold">
        {rotulo}
      </span>
      <span className={`block text-2xl font-bold ${cor}`}>{valor}</span>
    </button>
  )
}

function SecaoGrupo({
  titulo,
  descricao,
  cor,
  ops,
  recolhidoInicial = false,
  onEditar,
  onApagar,
  onStatus,
}: {
  titulo: string
  descricao: string
  cor: string
  ops: OrdemProducao[]
  recolhidoInicial?: boolean
  onEditar: (o: OrdemProducao) => void
  onApagar: (o: OrdemProducao) => void
  onStatus: (o: OrdemProducao, s: string) => void
}) {
  const [recolhido, setRecolhido] = useState(recolhidoInicial)
  const mostrar = recolhido ? [] : ops

  return (
    <Card className="bg-[#121926] border-slate-700 p-3 sm:p-4">
      <button
        type="button"
        onClick={() => setRecolhido((v) => !v)}
        className="w-full flex items-center justify-between gap-2 min-h-[36px] text-left"
      >
        <span className="flex items-center gap-2 flex-wrap">
          <span className={`text-sm font-bold ${cor}`}>{titulo}</span>
          <span className="text-[11px] text-slate-400">{descricao}</span>
          <span className="text-[11px] font-bold text-slate-100 bg-slate-700 rounded-full px-2 py-0.5">
            {ops.length}
          </span>
        </span>
        <ChevronRight
          className={`w-4 h-4 text-slate-400 transition-transform ${recolhido ? '' : 'rotate-90'}`}
        />
      </button>

      {mostrar.length > 0 && (
        <div className="mt-2.5 space-y-2">
          {mostrar.map((o) => (
            <CartaoOp
              key={o.id}
              op={o}
              onEditar={onEditar}
              onApagar={onApagar}
              onStatus={onStatus}
            />
          ))}
        </div>
      )}
    </Card>
  )
}

/**
 * Cartão da OP.
 *
 * A ORDEM DE LEITURA é a das perguntas que se faz na fábrica:
 *   1. qual é a ordem e em que etapa está (número + selo);
 *   2. o que é — modelo, e a observação quando existe;
 *   3. quem está com ela;
 *   4. quando (data, com rótulo que diz se é previsão, início ou fim).
 *
 * O SELO DA ORIGEM ("Bling" ou "Rota") existe porque as duas convivem aqui e a
 * ação possível é diferente: a do Rota abre edição, a do Bling é só leitura.
 * Sem esse selo, o botão de editar parecia quebrado nas ordens do Bling.
 */
function CartaoOp({
  op,
  onEditar,
  onApagar,
  onStatus,
}: {
  op: OrdemProducao
  onEditar: (o: OrdemProducao) => void
  onApagar: (o: OrdemProducao) => void
  onStatus: (o: OrdemProducao, s: string) => void
}) {
  const cfg = {
    aberta: 'bg-sky-500/15 border-sky-500/40 text-sky-200',
    execucao: 'bg-amber-500/15 border-amber-500/40 text-amber-200',
    finalizada: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200',
    pausada: 'bg-violet-500/15 border-violet-500/40 text-violet-200',
    cancelada: 'bg-slate-700/60 border-slate-600 text-slate-300',
  }[op.grupo]

  const obs = observacaoUtil(op.observacoes)
  const temDetalhe = !!op.detalhe_em

  let dataIso = ''
  let rotuloData = ''
  if (op.grupo === 'finalizada') {
    dataIso = op.fim_real || op.prev_fim
    rotuloData = op.fim_real ? 'Terminou' : 'Previsão'
  } else if (op.grupo === 'execucao') {
    dataIso = op.ini_real || op.prev_inicio
    rotuloData = op.ini_real ? 'Começou' : 'Previsão'
  } else {
    dataIso = op.prev_inicio || op.prev_fim
    rotuloData = 'Previsão'
  }

  const hoje = new Date().toISOString().slice(0, 10)
  const atrasada =
    (op.grupo === 'aberta' || op.grupo === 'execucao') && !!op.prev_fim && op.prev_fim < hoje

  return (
    <div
      className={`w-full rounded-lg bg-slate-900/70 border px-3 py-2.5 ${
        atrasada ? 'border-rose-700/70' : 'border-slate-700'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={`text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 mt-0.5 uppercase tracking-wide ${cfg}`}
        >
          {GRUPO_OP[op.grupo].curto}
        </span>
        <span className="font-mono text-sm font-bold text-white shrink-0 mt-0.5">
          {op.origem === 'rota' ? op.numero_label : '#' + op.numero}
        </span>

        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5 flex-wrap">
            <span className="text-sm font-semibold text-white truncate max-w-full">
              {op.modelo || op.cliente || op.situacao || 'Sem descrição'}
            </span>
            <span
              className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                op.origem === 'rota'
                  ? 'bg-[#81C64D]/20 text-[#a5de74] border border-[#81C64D]/40'
                  : 'bg-slate-700/70 text-slate-300 border border-slate-600'
              }`}
              title={
                op.origem === 'rota'
                  ? 'Criada no Rota — pode editar e apagar'
                  : 'Espelho do Bling — só leitura; a etapa muda no Bling'
              }
            >
              {op.origem === 'rota' ? 'Rota' : 'Bling'}
            </span>
          </span>

          {op.cliente && op.modelo && (
            <span className="block text-xs text-slate-300 truncate mt-0.5">{op.cliente}</span>
          )}

          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1 text-xs">
            {op.responsavel ? (
              <span className="inline-flex items-center gap-1 text-slate-200">
                <User className="w-3 h-3 text-slate-400" />
                {op.responsavel}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-amber-300">
                <User className="w-3 h-3" /> sem responsável
              </span>
            )}
            {op.modelo_codigo && (
              <span className="inline-flex items-center gap-1 text-slate-300">
                <Tag className="w-3 h-3 text-slate-400" />
                {op.modelo_codigo}
              </span>
            )}
            {op.qtd_itens > 0 && (
              <span className="inline-flex items-center gap-1 text-slate-300">
                <Package className="w-3 h-3 text-slate-400" />
                {op.qtd_itens} {op.qtd_itens === 1 ? 'item' : 'itens'}
              </span>
            )}
            {op.origem === 'rota' && !!op.dias && (
              <span className="inline-flex items-center gap-1 text-slate-400">
                <Timer className="w-3 h-3" />
                {op.dias} dias
              </span>
            )}
            <span className="text-slate-400">{op.situacao}</span>
          </span>

          {op.modelo_descricao && (
            <span className="block text-xs text-slate-300 mt-1">{op.modelo_descricao}</span>
          )}

          {obs && (
            <span className="flex items-start gap-1.5 mt-1.5 text-xs text-slate-200 bg-slate-800/60 border border-slate-700 rounded px-2 py-1.5">
              <FileText className="w-3 h-3 mt-0.5 shrink-0 text-slate-400" />
              <span className="min-w-0">{obs}</span>
            </span>
          )}
          {!obs && temDetalhe && op.origem === 'bling' && (
            <span className="block text-[11px] text-slate-500 mt-1">Sem observação no Bling</span>
          )}
          {!temDetalhe && op.origem === 'bling' && (
            <span className="block text-[11px] text-slate-500 mt-1">
              Detalhe ainda não buscado — toque em Completar detalhes
            </span>
          )}

          {/* Ações — só nas OP do Rota */}
          {op.editavel && (
            <span className="flex flex-wrap items-center gap-1.5 mt-2">
              {op.grupo === 'aberta' && (
                <button
                  type="button"
                  onClick={() => onStatus(op, 'em_producao')}
                  className="text-[11px] font-semibold bg-amber-600/20 border border-amber-600/50 text-amber-200 rounded px-2 py-1 min-h-[30px] hover:bg-amber-600/30"
                >
                  Iniciar produção
                </button>
              )}
              {op.grupo === 'execucao' && (
                <button
                  type="button"
                  onClick={() => onStatus(op, 'finalizada')}
                  className="text-[11px] font-semibold bg-emerald-600/20 border border-emerald-600/50 text-emerald-200 rounded px-2 py-1 min-h-[30px] hover:bg-emerald-600/30"
                >
                  Finalizar
                </button>
              )}
              <button
                type="button"
                onClick={() => onEditar(op)}
                className="text-[11px] font-semibold bg-slate-700/60 border border-slate-600 text-slate-200 rounded px-2 py-1 min-h-[30px] hover:bg-slate-700 inline-flex items-center gap-1"
              >
                <Pencil className="w-3 h-3" /> Editar
              </button>
              <button
                type="button"
                onClick={() => onApagar(op)}
                className="text-[11px] font-semibold bg-rose-900/30 border border-rose-800/60 text-rose-200 rounded px-2 py-1 min-h-[30px] hover:bg-rose-900/50 inline-flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" /> Apagar
              </button>
            </span>
          )}
        </span>

        {dataIso && (
          <span className="shrink-0 text-right">
            <span
              className={`flex items-center justify-end gap-1 text-[10px] uppercase tracking-wide font-semibold ${
                atrasada ? 'text-rose-300' : 'text-slate-400'
              }`}
            >
              <CalendarDays className="w-3 h-3" />
              {rotuloData}
            </span>
            <span
              className={`block text-sm font-bold ${atrasada ? 'text-rose-200' : 'text-white'}`}
            >
              {dataBr(dataIso)}
            </span>
            {atrasada && (
              <span className="block text-[10px] text-rose-300 font-semibold">atrasada</span>
            )}
          </span>
        )}
      </div>
    </div>
  )
}
