import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import {
  producaoService,
  GRUPO_OP,
  idadeDoDado,
  dataBr,
  observacaoUtil,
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
} from 'lucide-react'
import { toast } from 'sonner'

/**
 * Painel de Ordens de Produção.
 *
 * PEDIDOS DO DONO (07 e 08/12/2026):
 *  1. painel simples de OP com abertas / em execução (com responsável) /
 *     finalizadas, no calendário junto das OS, só para administrador;
 *  2. "verificar algumas vezes no dia o bling a etapa de cada OP";
 *  3. "a data prevista está muito pequena e escura, difícil de ler";
 *  4. "mais informações sobre a OP, como o modelo, descrição e observações".
 *
 * SOBRE A DATA (item 3): era 9 px em cinza escuro e ficava ilegível. Agora é um
 * bloco próprio, com rótulo ("Previsão", "Começou", "Terminou") e fonte maior.
 * A data é o que diz se a OP está atrasada — escondê-la era esconder o que importa.
 *
 * SOBRE OS DADOS (item 4): a listagem do Bling não traz modelo nem observações,
 * só o detalhe, uma requisição por ordem. Eles vêm pelo cron (1 por rodada) e
 * pelo botão "Completar detalhes". Enquanto não chegam, o cartão diz "detalhe
 * ainda não buscado" em vez de fingir que a OP não tem informação.
 *
 * ⚠ LIÇÃO DE 08/12/2026 — "o sistema parou de funcionar"
 * A versão anterior pedia 12 detalhes ao abrir a tela e o backend esperava entre
 * as chamadas ao Bling com um laço bloqueante. Como o motor roda os hooks numa
 * thread só, o sistema inteiro ficava parado enquanto aquilo girava. Agora:
 *  - abrir a tela NÃO fala com o Bling (só lê o espelho);
 *  - completar detalhe é 1 ordem por requisição, no máximo 4 por clique;
 *  - nenhum hook espera: quem não pode ser lido agora fica para a próxima.
 */
export default function Producao() {
  const { isAdmin } = useAuth()
  const [dados, setDados] = useState<RespostaOps | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [sincronizando, setSincronizando] = useState(false)
  const [buscandoDetalhes, setBuscandoDetalhes] = useState(false)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<'todas' | 'aberta' | 'execucao' | 'finalizada'>('todas')

  const carregar = async () => {
    try {
      setCarregando(true)
      setErro('')
      const r = await producaoService.ops()
      setDados(r)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar as ordens de produção.')
    } finally {
      setCarregando(false)
    }
  }

  /**
   * Completa modelo/observação de UMA ordem por chamada, no máximo 4 por clique.
   *
   * Por que não pedir lote grande: a primeira versão pedia 12 de uma vez e o
   * servidor inteiro engasgava. Aqui cada requisição é curta e a próxima só sai
   * quando a anterior volta — o intervalo é o próprio tempo de ida ao Bling,
   * que já respeita o limite de 3 por segundo da conta.
   */
  const detalhes = async (silencioso = true) => {
    try {
      setBuscandoDetalhes(true)
      let total = 0
      let comModelo = 0
      let comObs = 0
      for (let rodada = 0; rodada < 4; rodada++) {
        const r = await producaoService.detalhes(1)
        if (!r.buscadas) break
        total += r.buscadas
        comModelo += r.com_modelo || 0
        comObs += r.com_observacao || 0
        if (r.ultimo_erro) break
      }
      if (total > 0) {
        await carregar()
        if (!silencioso) {
          toast.success(
            `${total} ordem(ns) completada(s): ${comModelo} com modelo, ${comObs} com observação.`,
          )
        }
      } else if (!silencioso) {
        toast.info('Nenhuma ordem pendente de detalhe agora.')
      }
    } catch (e) {
      if (!silencioso) toast.error(e instanceof Error ? e.message : 'Falha ao buscar detalhes.')
    } finally {
      setBuscandoDetalhes(false)
    }
  }

  /** Ao abrir: só lê o espelho. Nenhuma chamada ao Bling. */
  useEffect(() => {
    if (!isAdmin) return
    void carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin])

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
            : 'Tudo já estava atualizado no Bling.',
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

  // Dado velho (> 30 min) atualiza sozinho ao abrir. O cron cobre o resto.
  useEffect(() => {
    if (!isAdmin || !dados?.ultima_sincronizacao) return
    const idade = dados.idade_minutos
    if (idade !== null && idade !== undefined && idade > 30 && !sincronizando) {
      void sincronizar(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados?.ultima_sincronizacao, isAdmin])

  const ops = dados?.ops || []

  const filtradas = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return ops.filter((o) => {
      if (filtro !== 'todas' && o.grupo !== filtro) return false
      if (!termo) return true
      return (
        String(o.numero).includes(termo) ||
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
  const ultima = dados?.ultima_sincronizacao
    ? new Date(dados.ultima_sincronizacao).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'nunca'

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
              title={`Última conferência no Bling: ${ultima}. O Rota confere sozinho às 7h, 11h, 15h e 19h.`}
            >
              <Clock className="w-3 h-3" /> confere no Bling {frescura.texto}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => void detalhes(false)}
            disabled={buscandoDetalhes}
            className="border-slate-600 bg-slate-800 text-slate-100 text-xs h-9 min-h-[36px] px-3"
          >
            {buscandoDetalhes ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <FileText className="w-3.5 h-3.5 mr-1.5" />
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
            Verificar agora
          </Button>
        </div>
      </div>

      {frescura.alerta && ops.length > 0 && (
        <Card className="bg-amber-950/30 border-amber-800 p-3 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-100">
            A última conferência no Bling foi <strong>{frescura.texto}</strong> (normal: a cada 4
            horas). O que está na tela pode não ser a etapa de agora — toque em{' '}
            <strong>Verificar agora</strong>. Se persistir, o Bling pode estar sem autorização.
          </p>
        </Card>
      )}

      {erro && (
        <Card className="bg-rose-950/30 border-rose-800 p-3 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <p className="text-xs text-rose-200">{erro}</p>
        </Card>
      )}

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
            Nenhuma ordem de produção no espelho ainda. Toque em{' '}
            <strong className="text-white">Verificar agora</strong> para trazer as ordens da conta.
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
            />
          )}
          {abertas.length > 0 && (
            <SecaoGrupo
              titulo="Abertas"
              descricao="Ainda não começaram"
              cor="text-sky-300"
              ops={abertas}
            />
          )}
          {finalizadas.length > 0 && (
            <SecaoGrupo
              titulo="Finalizadas"
              descricao="Concluídas"
              cor="text-emerald-300"
              ops={finalizadas}
              recolhidoInicial
            />
          )}
          {outras.length > 0 && (
            <SecaoGrupo
              titulo="Pausadas e canceladas"
              descricao="Fora do fluxo ativo"
              cor="text-slate-300"
              ops={outras}
              recolhidoInicial
            />
          )}
        </div>
      )}
    </div>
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
}: {
  titulo: string
  descricao: string
  cor: string
  ops: OrdemProducao[]
  recolhidoInicial?: boolean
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
            <CartaoOp key={o.id} op={o} />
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
 * A data saiu do canto apagado e virou bloco à direita, com rótulo: era 9 px em
 * cinza-escuro e o dono não conseguia ler.
 */
function CartaoOp({ op }: { op: OrdemProducao }) {
  const cfg = {
    aberta: 'bg-sky-500/15 border-sky-500/40 text-sky-200',
    execucao: 'bg-amber-500/15 border-amber-500/40 text-amber-200',
    finalizada: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200',
    pausada: 'bg-violet-500/15 border-violet-500/40 text-violet-200',
    cancelada: 'bg-slate-700/60 border-slate-600 text-slate-300',
  }[op.grupo]

  const obs = observacaoUtil(op.observacoes)
  const temDetalhe = !!op.detalhe_em

  // Data com rótulo: o mesmo número significa coisas diferentes conforme a
  // etapa, e sem o rótulo o leitor não sabe se é previsão ou fato.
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

  // Atrasada: ainda aberta/em execução e o prazo previsto já passou.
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
        {/* Etapa + número */}
        <span
          className={`text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 mt-0.5 uppercase tracking-wide ${cfg}`}
        >
          {GRUPO_OP[op.grupo].curto}
        </span>
        <span className="font-mono text-sm font-bold text-white shrink-0 mt-0.5">#{op.numero}</span>

        <span className="flex-1 min-w-0">
          {/* O que é: modelo quando existe, senão a situação */}
          <span className="block text-sm font-semibold text-white truncate">
            {op.modelo || op.cliente || op.situacao || 'Sem descrição no Bling'}
          </span>

          {/* Cliente, quando o modelo já ocupou a linha de cima */}
          {op.cliente && op.modelo && (
            <span className="block text-xs text-slate-300 truncate mt-0.5">{op.cliente}</span>
          )}

          {/* Linha de contexto: responsável, código, itens */}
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
            <span className="text-slate-400">{op.situacao}</span>
          </span>

          {/* Descrição do item, quando o Bling tem */}
          {op.modelo_descricao && (
            <span className="block text-xs text-slate-300 mt-1">{op.modelo_descricao}</span>
          )}

          {/* Observação — é aqui que mora o detalhe real ("boca reduzida") */}
          {obs && (
            <span className="flex items-start gap-1.5 mt-1.5 text-xs text-slate-200 bg-slate-800/60 border border-slate-700 rounded px-2 py-1.5">
              <FileText className="w-3 h-3 mt-0.5 shrink-0 text-slate-400" />
              <span className="min-w-0">{obs}</span>
            </span>
          )}
          {!obs && temDetalhe && (
            <span className="block text-[11px] text-slate-500 mt-1">Sem observação no Bling</span>
          )}
          {!temDetalhe && (
            <span className="block text-[11px] text-slate-500 mt-1">
              Detalhe ainda não buscado — toque em Completar detalhes
            </span>
          )}
        </span>

        {/* Data: bloco legível, com rótulo */}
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
