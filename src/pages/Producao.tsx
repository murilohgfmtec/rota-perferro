import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import {
  producaoService,
  GRUPO_OP,
  idadeDoDado,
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
} from 'lucide-react'
import { toast } from 'sonner'

/**
 * Painel de Ordens de Produção.
 *
 * PEDIDO DO DONO (07/12/2026): "um novo painel de OP no Rota baseado no Bling,
 * porém, mais simplificado, com as OPs abertas, em execução com o nome do
 * colaborador responsável, e as finalizadas", só para administradores.
 *
 * Depois ele completou: "Precisaria verificar algumas vezes no dia o bling a
 * etapa de cada ordem de produção, para o Rota nunca ficar atrasado". Isso é
 * feito pelo cron `producao_sync` (07h, 11h, 15h, 19h), no backend — não por
 * esta tela. Aqui só se MOSTRA a idade do dado, para ninguém confiar num
 * número de ontem sem saber.
 *
 * DECISÕES QUE VALEM REGISTRO
 *  1. Três grupos, não vinte e oito. O Bling tem 28 situações nesta conta; o
 *     dono pediu "mais simplificado" e nomeou três. A tradução de situação
 *     crua → grupo fica no SERVIDOR, para a regra ser uma só e não divergir
 *     entre a tela e o calendário.
 *  2. O painel não edita nada. OP se muda no Bling; aqui é leitura. Criar
 *     escrita pela metade daria dois lugares para a mesma verdade.
 *  3. O responsável é a informação principal — é o que o dono pediu
 *     explicitamente e o que responde "quem está com isso agora".
 */
export default function Producao() {
  const { isAdmin } = useAuth()
  const [dados, setDados] = useState<RespostaOps | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [sincronizando, setSincronizando] = useState(false)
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

  useEffect(() => {
    if (!isAdmin) return
    void carregar()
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

  /**
   * Atualização sozinha quando o dado está velho.
   *
   * O cron do backend já confere 4x ao dia; esta chamada cobre o intervalo
   * entre duas verificações quando o administrador abre a tela. Limite de 30
   * min (e não 10) porque agora quem mantém é o cron: sincronizar a cada
   * abertura de tela gastaria cota sem informação nova.
   */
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
        (o.situacao || '').toLowerCase().includes(termo)
      )
    })
  }, [ops, busca, filtro])

  const emExecucao = filtradas.filter((o) => o.grupo === 'execucao')
  const abertas = filtradas.filter((o) => o.grupo === 'aberta')
  const finalizadas = filtradas.filter((o) => o.grupo === 'finalizada')
  const outras = filtradas.filter((o) => o.grupo === 'pausada' || o.grupo === 'cancelada')

  if (!isAdmin) {
    return (
      <Card className="bg-[#121926] border-slate-800 p-4">
        <p className="text-sm text-slate-300">
          O painel de ordens de produção é visível apenas para administradores.
        </p>
      </Card>
    )
  }

  const ultima = dados?.ultima_sincronizacao
    ? new Date(dados.ultima_sincronizacao).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'nunca'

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
          <p className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
            O que a fábrica vai fazer, o que está fazendo e quem está com cada ordem.
            <span
              className={`inline-flex items-center gap-1 ${
                frescura.alerta ? 'text-amber-300 font-semibold' : 'text-slate-500'
              }`}
              title={`Última conferência no Bling: ${ultima}. O Rota confere sozinho às 7h, 11h, 15h e 19h.`}
            >
              <Clock className="w-2.5 h-2.5" /> confere no Bling {frescura.texto}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => void sincronizar(false)}
            disabled={sincronizando}
            className="border-slate-700 bg-slate-900 text-slate-200 text-xs h-9 min-h-[36px] px-3"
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

      {/* Aviso quando a conferência automática não está acontecendo. */}
      {frescura.alerta && ops.length > 0 && (
        <Card className="bg-amber-950/30 border-amber-900/50 p-3 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p className="text-[11px] text-amber-100">
            A última conferência no Bling foi <strong>{frescura.texto}</strong> (normal: a cada 4
            horas). O que está na tela pode não ser a etapa de agora — toque em{' '}
            <strong>Verificar agora</strong>. Se persistir, o Bling pode estar sem autorização.
          </p>
        </Card>
      )}

      {erro && (
        <Card className="bg-rose-950/30 border-rose-900/50 p-3 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <p className="text-[11px] text-rose-200">{erro}</p>
        </Card>
      )}

      {/* Resumo: os três números do pedido */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <CartaoResumo
          rotulo="Abertas"
          valor={dados?.resumo.abertas ?? 0}
          cor="text-sky-300"
          borda="border-sky-500/30"
          ativo={filtro === 'aberta'}
          onClick={() => setFiltro(filtro === 'aberta' ? 'todas' : 'aberta')}
        />
        <CartaoResumo
          rotulo="Em execução"
          valor={dados?.resumo.execucao ?? 0}
          cor="text-amber-300"
          borda="border-amber-500/30"
          ativo={filtro === 'execucao'}
          onClick={() => setFiltro(filtro === 'execucao' ? 'todas' : 'execucao')}
        />
        <CartaoResumo
          rotulo="Finalizadas"
          valor={dados?.resumo.finalizadas ?? 0}
          cor="text-emerald-300"
          borda="border-emerald-500/30"
          ativo={filtro === 'finalizada'}
          onClick={() => setFiltro(filtro === 'finalizada' ? 'todas' : 'finalizada')}
        />
      </div>

      {/* Busca */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <Input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por número, cliente, responsável ou situação"
          className="pl-9 bg-slate-900 border-slate-700 text-slate-100 placeholder:text-slate-500 text-xs h-9"
        />
      </div>

      {carregando && !dados ? (
        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando ordens de produção...
        </div>
      ) : ops.length === 0 ? (
        <Card className="bg-[#121926] border-slate-800 p-4">
          <p className="text-[11px] text-slate-400">
            Nenhuma ordem de produção no espelho ainda. Toque em{' '}
            <strong className="text-slate-200">Verificar agora</strong> para trazer as ordens da
            conta.
          </p>
        </Card>
      ) : filtradas.length === 0 ? (
        <p className="text-[11px] text-slate-500">Nada encontrado com esse filtro.</p>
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
              cor="text-slate-400"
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
        ativo ? 'bg-slate-800/80 border-slate-500' : `bg-[#121926] ${borda} hover:bg-slate-900`
      }`}
      title={ativo ? 'Clique para mostrar todas' : `Mostrar só ${rotulo.toLowerCase()}`}
    >
      <span className="block text-[10px] uppercase tracking-wider text-slate-400">{rotulo}</span>
      <span className={`block text-xl font-bold ${cor}`}>{valor}</span>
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
    <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4">
      <button
        type="button"
        onClick={() => setRecolhido((v) => !v)}
        className="w-full flex items-center justify-between gap-2 min-h-[36px] text-left"
      >
        <span className="flex items-center gap-2">
          <span className={`text-xs font-bold ${cor}`}>{titulo}</span>
          <span className="text-[10px] text-slate-500">{descricao}</span>
          <span className="text-[10px] font-semibold text-slate-300 bg-slate-800 rounded-full px-1.5">
            {ops.length}
          </span>
        </span>
        <ChevronRight
          className={`w-3.5 h-3.5 text-slate-500 transition-transform ${
            recolhido ? '' : 'rotate-90'
          }`}
        />
      </button>

      {mostrar.length > 0 && (
        <div className="mt-2.5 space-y-1.5">
          {mostrar.map((o) => (
            <LinhaOp key={o.id} op={o} />
          ))}
        </div>
      )}
    </Card>
  )
}

function LinhaOp({ op }: { op: OrdemProducao }) {
  const cfg = {
    aberta: 'bg-sky-500/10 border-sky-500/30 text-sky-200',
    execucao: 'bg-amber-500/10 border-amber-500/30 text-amber-200',
    finalizada: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200',
    pausada: 'bg-violet-500/10 border-violet-500/30 text-violet-200',
    cancelada: 'bg-slate-800/60 border-slate-700 text-slate-400',
  }[op.grupo]

  const dataMostrada =
    op.grupo === 'finalizada' ? op.fim_real : op.grupo === 'execucao' ? op.ini_real : op.prev_inicio

  const labelData =
    op.grupo === 'finalizada' ? 'terminou' : op.grupo === 'execucao' ? 'começou' : 'previsto'

  return (
    <div className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-slate-900/60 border border-slate-800">
      <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${cfg}`}>
        {GRUPO_OP[op.grupo].curto}
      </span>
      <span className="font-mono text-[11px] font-bold text-slate-300 w-12 shrink-0">
        #{op.numero}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[11px] font-semibold text-white truncate">
          {op.cliente || op.situacao || 'Sem cliente na observação'}
        </span>
        <span className="block text-[10px] text-slate-400 truncate flex items-center gap-1">
          {op.responsavel ? (
            <>
              <User className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">{op.responsavel}</span>
            </>
          ) : (
            <span className="text-amber-400">sem responsável</span>
          )}
          {op.qtd_itens > 0 && (
            <span className="text-slate-500 flex items-center gap-0.5 shrink-0">
              · <Package className="w-2.5 h-2.5" /> {op.qtd_itens}
            </span>
          )}
        </span>
      </span>
      {dataMostrada && (
        <span className="text-[9px] text-slate-500 shrink-0 text-right flex items-center gap-1">
          <CalendarDays className="w-2.5 h-2.5" />
          {dataMostrada.split('-').reverse().slice(0, 2).join('/')}
          <span className="hidden sm:inline text-slate-600">({labelData})</span>
        </span>
      )}
    </div>
  )
}
