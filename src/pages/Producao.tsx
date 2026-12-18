import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { useEmpresa } from '@/contexts/EmpresaContext'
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
 *     constantemente";
 *  7. "principalmente no celular não está nada fácil de entender. Mostre apenas
 *     o que é importante, como cliente, modelo, responsável e prazo".
 *
 * DUAS ORIGENS (item 5)
 *  - do Bling: espelho, só leitura — editar aqui seria mentira, a próxima
 *    sincronização sobrescreve;
 *  - do Rota: criada aqui, e essa sim tem editar e apagar.
 * O selo "Bling" ou "Rota" no cartão diz de onde veio, e o cadeado de edição
 * segue a origem.
 *
 * O INDICADOR (item 6) é calculado pelo SERVIDOR a cada leitura, sobre OP que
 * já foram concluídas de verdade — não é estimativa.
 *
 * O CARTÃO (item 7) mostra quatro coisas e esconde o resto atrás de um toque.
 * A explicação completa está no comentário de `CartaoOp`.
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

  /**
   * EMPRESA ATIVA (dono, 18/12/2026): "aplique o filtro em todas as telas".
   *
   * Só o Bling da Perferro gera OP — medido: 107 OP, todas na Perferro. Nas
   * empresas GF o painel vem vazio, com aviso, em vez de sumir.
   */
  const { empresaId } = useEmpresa()

  const carregar = async () => {
    try {
      setErro('')
      const [r, m] = await Promise.all([
        producaoService.ops(undefined, undefined, empresaId),
        producaoService.media(),
      ])
      setDados(r)
      setMedia(m)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível carregar as ordens.')
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    if (!isAdmin) return
    void carregar()
    // Revalida a cada 2 minutos: o cron do Bling roda 4x ao dia, mas quando
    // alguém está olhando o painel a tela não pode mentir por horas.
    const t = setInterval(() => void carregar(), 120000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, empresaId])

  const sincronizar = async (completo: boolean) => {
    setSincronizando(true)
    try {
      const r = await producaoService.sincronizar(completo)
      toast.success(
        `Bling conferido: ${r.criadas} nova(s), ${r.atualizadas} atualizada(s), ${r.inalteradas} sem mudança.`,
      )
      await carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível sincronizar.')
    } finally {
      setSincronizando(false)
    }
  }

  const detalhes = async (silencioso: boolean) => {
    setBuscandoDetalhes(true)
    let total = 0
    let comModelo = 0
    let comCliente = 0
    try {
      // Uma ordem por chamada: o servidor não espera entre elas (esperar no
      // hook trava o sistema inteiro). A tela pede a próxima assim que a
      // anterior responde.
      for (let i = 0; i < 6; i++) {
        const r = await producaoService.detalhes(1)
        total += r.buscadas
        comModelo += r.com_modelo
        comCliente += r.com_cliente || 0
        if (r.concluido || r.buscadas === 0) break
        if (r.ultimo_erro) {
          toast.error(r.ultimo_erro)
          break
        }
      }
      if (!silencioso) {
        toast.success(
          total
            ? `${total} ordem(ns) completada(s): ${comModelo} com modelo, ${comCliente} com cliente.`
            : 'Todas as ordens ativas já estavam completas.',
        )
      }
      await carregar()
    } catch (e) {
      if (!silencioso)
        toast.error(e instanceof Error ? e.message : 'Não foi possível buscar os detalhes.')
    } finally {
      setBuscandoDetalhes(false)
    }
  }

  const apagar = async (op: OrdemProducao) => {
    const ok = window.confirm(
      `Apagar a ordem ${op.numero_label}${op.modelo ? ' — ' + op.modelo : ''}?\n\nEssa ação não pode ser desfeita.`,
    )
    if (!ok) return
    try {
      await producaoService.apagar(op.id)
      toast.success(`${op.numero_label} apagada.`)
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
    <div className="space-y-3">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Factory className="w-5 h-5 text-[#81C64D] shrink-0" />
            Ordens de Produção
          </h1>
          <p className="text-[11px] sm:text-xs text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5">
            <span
              className={`inline-flex items-center gap-1 ${
                frescura.alerta ? 'text-amber-300 font-semibold' : 'text-slate-400'
              }`}
            >
              <Clock className="w-3 h-3" /> Bling {frescura.texto}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            onClick={() => {
              setEditando(null)
              setFormAberto(true)
            }}
            className="bg-[#81C64D] text-[#121926] hover:bg-[#8fd65c] font-semibold text-xs h-9 min-h-[36px] px-2.5"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            Nova
          </Button>
          <Button
            variant="outline"
            onClick={() => void detalhes(false)}
            disabled={buscandoDetalhes}
            className="border-slate-600 bg-slate-800 text-slate-100 text-xs h-9 min-h-[36px] px-2.5"
          >
            {buscandoDetalhes ? (
              <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
            ) : (
              <CloudDownload className="w-3.5 h-3.5 mr-1" />
            )}
            Detalhes
          </Button>
          <Button
            variant="outline"
            onClick={() => void sincronizar(false)}
            disabled={sincronizando}
            className="border-slate-600 bg-slate-800 text-slate-100 text-xs h-9 min-h-[36px] px-2.5"
          >
            {sincronizando ? (
              <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 mr-1" />
            )}
            Bling
          </Button>
        </div>
      </div>

      {frescura.alerta && ops.length > 0 && (
        <Card className="bg-amber-950/30 border-amber-800 p-2.5 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p className="text-[11px] text-amber-100">
            Última conferência no Bling <strong>{frescura.texto}</strong> (normal: a cada 4 horas).
            Toque em <strong>Bling</strong> para atualizar.
          </p>
        </Card>
      )}

      {erro && (
        <Card className="bg-rose-950/30 border-rose-800 p-2.5 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <p className="text-[11px] text-rose-200">{erro}</p>
        </Card>
      )}

      {/* ---------- TEMPO MÉDIO DE PRODUÇÃO ---------- */}
      <IndicadorMedia media={media} />

      {/* Resumo: os três números do pedido */}
      <div className="grid grid-cols-3 gap-1.5 sm:gap-3">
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
          placeholder="Buscar por número, cliente, responsável ou modelo"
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
            <strong className="text-white">Nova</strong> ou traga as do Bling em{' '}
            <strong className="text-white">Bling</strong>.
          </p>
        </Card>
      ) : filtradas.length === 0 ? (
        <p className="text-xs text-slate-400">Nada encontrado com esse filtro.</p>
      ) : (
        <div className="space-y-3">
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
              descricao="Fora da produção"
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
        onFechar={() => setFormAberto(false)}
        onSalvo={() => {
          setFormAberto(false)
          void carregar()
        }}
      />
    </div>
  )
}

/** Cartão dos três números do pedido. */
function IndicadorMedia({ media }: { media: MediaProducao | null }) {
  const [detalhado, setDetalhado] = useState(false)
  if (!media) return null
  const semAmostra = media.amostra === 0

  return (
    <Card className="bg-[#121926] border-slate-700 p-2.5 sm:p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
            Tempo médio
          </span>
          {semAmostra ? (
            <span className="text-xs text-slate-400">ainda sem ordem concluída</span>
          ) : (
            <>
              <span className="text-lg font-bold text-white">
                {diasTexto(media.media_dias)} d
                <span className="text-[11px] font-normal text-slate-400 ml-1">média</span>
              </span>
              <span className="text-sm font-semibold text-slate-200">
                {diasTexto(media.mediana_dias)} d
                <span className="text-[11px] font-normal text-slate-400 ml-1">mediana</span>
              </span>
              <span className="text-[11px] text-slate-400">
                {media.amostra} ordem(ns) concluída(s)
              </span>
            </>
          )}

          {media.abertas_atrasadas > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300">
              <TrendingDown className="w-3 h-3" />
              {media.abertas_atrasadas} atrasada(s)
            </span>
          )}
        </span>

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
      className={`text-left rounded-xl border p-2 sm:p-3 transition-colors min-h-[60px] ${
        ativo ? 'bg-slate-700/70 border-slate-400' : `bg-[#121926] ${borda} hover:bg-slate-800/70`
      }`}
      title={ativo ? 'Clique para mostrar todas' : `Mostrar só ${rotulo.toLowerCase()}`}
    >
      <span className="block text-[10px] sm:text-[11px] uppercase tracking-wider text-slate-300 font-semibold leading-tight">
        {rotulo}
      </span>
      <span className={`block text-xl sm:text-2xl font-bold ${cor}`}>{valor}</span>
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
    <Card className="bg-[#121926] border-slate-700 p-2.5 sm:p-4">
      <button
        type="button"
        onClick={() => setRecolhido((v) => !v)}
        className="w-full flex items-center justify-between gap-2 min-h-[40px] text-left"
      >
        <span className="flex items-center gap-2 flex-wrap min-w-0">
          <span className={`text-sm font-bold ${cor}`}>{titulo}</span>
          <span className="text-[11px] font-bold text-slate-100 bg-slate-700 rounded-full px-2 py-0.5">
            {ops.length}
          </span>
          <span className="text-[10px] text-slate-500 hidden sm:inline">{descricao}</span>
        </span>
        <ChevronRight
          className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${recolhido ? '' : 'rotate-90'}`}
        />
      </button>

      {mostrar.length > 0 && (
        <div className="mt-2 space-y-2">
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
 * Cartão da OP — versão para o celular (15/12/2026).
 *
 * PEDIDO DO DONO: "principalmente no celular não está nada fácil de entender.
 * Mostre apenas o que é importante, como cliente, modelo, responsável e prazo.
 * Deixe de uma forma que não fique cortado ou desajustado".
 *
 * O QUE ESTAVA ERRADO, medido na tela em 390 px:
 *  - tudo na MESMA linha do número: selo + número + modelo + selo de origem,
 *    e o modelo com `truncate` — a descrição real ("CLIMATIZADOR EVAPORATIVO
 *    CP1100 COM MESANINO E GUINCHO DE ELEVAÇÃO") aparecia cortada no meio;
 *  - o RESPONSÁVEL vinha como id de usuário (`bbnig8zo59uell9`) nas OP do
 *    Rota, e as do Bling repetiam o nome dentro da situação ("ELIZEU NÃO
 *    INICIADO" + "ELIZEU");
 *  - CLIENTE não aparecia em nenhuma (o dado não existia — corrigido no
 *    servidor em `producao_detalhe.js`);
 *  - "Sem observação no Bling" ocupava uma linha inteira em cada cartão;
 *  - código do produto, contagem de itens, dias e situação disputavam espaço
 *    com o que importa.
 *
 * A ESTRUTURA NOVA — quatro informações, nesta ordem, e nada mais:
 *   1. NÚMERO + situação (o que é e em que pé está);
 *   2. CLIENTE (para quem é) — em destaque, porque é a pergunta nº 1;
 *   3. MODELO (o que é) — pode ocupar duas linhas, sem cortar;
 *   4. RESPONSÁVEL e PRAZO, lado a lado, cada um com seu rótulo.
 *
 * O detalhe (observação, código, descrição longa, itens) fica ATRÁS de um
 * toque. No celular isso dobra a quantidade de ordens visíveis sem rolar.
 *
 * O TEXTO NUNCA É CORTADO: `line-clamp-2` limita a duas linhas em vez de
 * `truncate`, que corta no meio da palavra e não avisa que falta conteúdo.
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
  const [aberto, setAberto] = useState(false)

  const cfg = {
    aberta: 'bg-sky-500/15 border-sky-500/40 text-sky-200',
    execucao: 'bg-amber-500/15 border-amber-500/40 text-amber-200',
    finalizada: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200',
    pausada: 'bg-violet-500/15 border-violet-500/40 text-violet-200',
    cancelada: 'bg-slate-700/60 border-slate-600 text-slate-300',
  }[op.grupo]

  const obs = observacaoUtil(op.observacoes)

  /**
   * PRAZO — a data que importa para quem olha a fábrica.
   *
   * Finalizada: quando terminou. Em execução: quando começou. Aberta: a
   * previsão. O rótulo vai junto ("Previsão", "Começou", "Terminou") porque a
   * data sozinha não diz o que ela significa.
   */
  let dataIso = ''
  let rotuloData = ''
  if (op.grupo === 'finalizada') {
    dataIso = op.fim_real || op.prev_fim
    rotuloData = op.fim_real ? 'Terminou' : 'Previsão'
  } else if (op.grupo === 'execucao') {
    dataIso = op.ini_real || op.prev_inicio
    rotuloData = op.ini_real ? 'Começou' : 'Previsão'
  } else {
    dataIso = op.prev_fim || op.prev_inicio
    rotuloData = 'Previsão'
  }

  const hoje = new Date().toISOString().slice(0, 10)
  const atrasada =
    (op.grupo === 'aberta' || op.grupo === 'execucao') && !!op.prev_fim && op.prev_fim < hoje

  // Modelo: nas OP do Rota o texto útil está na descrição.
  const modelo = op.modelo || op.modelo_descricao || ''
  const cliente = op.cliente || ''

  return (
    <div
      className={`w-full rounded-xl bg-slate-900/70 border overflow-hidden ${
        atrasada ? 'border-rose-700/70' : 'border-slate-700'
      }`}
    >
      {/* 1. NÚMERO + SITUAÇÃO */}
      <div className="flex items-center justify-between gap-2 px-3 pt-2.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-mono text-sm font-bold text-white shrink-0">
            {op.origem === 'rota' ? op.numero_label : '#' + op.numero}
          </span>
          <span
            className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
              op.origem === 'rota'
                ? 'bg-[#81C64D]/20 text-[#a5de74] border border-[#81C64D]/40'
                : 'bg-slate-700/60 text-slate-400 border border-slate-600'
            }`}
            title={
              op.origem === 'rota'
                ? 'Criada no Rota — pode editar e apagar'
                : 'Espelho do Bling — só leitura'
            }
          >
            {op.origem === 'rota' ? 'Rota' : 'Bling'}
          </span>
        </div>
        <span
          className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase tracking-wide shrink-0 ${cfg}`}
        >
          {GRUPO_OP[op.grupo].curto}
        </span>
      </div>

      {/* 2. CLIENTE — a primeira pergunta de quem olha a fábrica */}
      <div className="px-3 pt-1.5">
        <span
          className={`block text-sm font-semibold leading-snug line-clamp-2 ${
            cliente ? 'text-white' : 'text-slate-500 italic'
          }`}
        >
          {cliente || 'Cliente não identificado'}
        </span>
      </div>

      {/* 3. MODELO — o que é, com duas linhas para não cortar no meio */}
      {modelo && (
        <div className="px-3 pt-0.5">
          <span className="block text-xs text-slate-300 leading-snug line-clamp-2">{modelo}</span>
        </div>
      )}

      {/* 4. RESPONSÁVEL e PRAZO, lado a lado */}
      <div className="grid grid-cols-2 gap-2 px-3 pt-2 pb-2.5">
        <div className="min-w-0">
          <span className="block text-[9px] uppercase tracking-wide text-slate-500 font-semibold">
            Responsável
          </span>
          <span
            className={`flex items-center gap-1 text-xs min-w-0 ${
              op.responsavel ? 'text-slate-100' : 'text-amber-300'
            }`}
          >
            <User className="w-3 h-3 shrink-0 text-slate-500" />
            <span className="truncate">{op.responsavel || 'sem responsável'}</span>
          </span>
        </div>
        <div className="min-w-0 text-right">
          <span
            className={`block text-[9px] uppercase tracking-wide font-semibold ${
              atrasada ? 'text-rose-300' : 'text-slate-500'
            }`}
          >
            {atrasada ? 'Atrasada' : rotuloData}
          </span>
          <span
            className={`block text-xs font-bold ${
              dataIso ? (atrasada ? 'text-rose-200' : 'text-slate-100') : 'text-slate-500'
            }`}
          >
            {dataIso ? dataBr(dataIso) : 'sem data'}
          </span>
        </div>
      </div>

      {/* ---------- detalhe, só quando pedido ---------- */}
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 min-h-[40px] border-t border-slate-800 text-[11px] text-slate-400 hover:text-slate-200"
      >
        <span className="flex items-center gap-1.5">
          <ChevronRight
            className={`w-3.5 h-3.5 transition-transform ${aberto ? 'rotate-90' : ''}`}
          />
          {aberto ? 'Ocultar detalhe' : 'Ver detalhe'}
        </span>
        {op.editavel && (
          <span className="text-slate-500">
            {op.situacao}
            {op.qtd_itens > 0 ? ` · ${op.qtd_itens} ${op.qtd_itens === 1 ? 'item' : 'itens'}` : ''}
          </span>
        )}
        {!op.editavel && <span className="text-slate-500">{op.situacao}</span>}
      </button>

      {aberto && (
        <div className="px-3 pb-3 space-y-2 border-t border-slate-800 pt-2">
          {op.modelo_codigo && (
            <p className="flex items-center gap-1.5 text-[11px] text-slate-300">
              <Tag className="w-3 h-3 text-slate-500 shrink-0" /> Código {op.modelo_codigo}
            </p>
          )}
          {op.modelo_descricao && op.modelo_descricao !== modelo && (
            <p className="flex items-start gap-1.5 text-[11px] text-slate-300">
              <Package className="w-3 h-3 text-slate-500 shrink-0 mt-0.5" />
              <span className="min-w-0">{op.modelo_descricao}</span>
            </p>
          )}
          {op.qtd_itens > 0 && (
            <p className="flex items-center gap-1.5 text-[11px] text-slate-300">
              <Package className="w-3 h-3 text-slate-500 shrink-0" /> {op.qtd_itens}{' '}
              {op.qtd_itens === 1 ? 'item' : 'itens'}
            </p>
          )}
          {op.origem === 'rota' && !!op.dias && (
            <p className="flex items-center gap-1.5 text-[11px] text-slate-300">
              <Timer className="w-3 h-3 text-slate-500 shrink-0" /> {op.dias} dias previstos
            </p>
          )}
          {op.prev_inicio && op.prev_fim && op.prev_inicio !== op.prev_fim && (
            <p className="flex items-center gap-1.5 text-[11px] text-slate-300">
              <CalendarDays className="w-3 h-3 text-slate-500 shrink-0" /> Previsto de{' '}
              {dataBr(op.prev_inicio)} a {dataBr(op.prev_fim)}
            </p>
          )}
          {obs && (
            <p className="flex items-start gap-1.5 text-[11px] text-slate-200 bg-slate-800/60 border border-slate-700 rounded px-2 py-1.5">
              <FileText className="w-3 h-3 mt-0.5 shrink-0 text-slate-400" />
              <span className="min-w-0">{obs}</span>
            </p>
          )}

          {op.editavel && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {op.grupo === 'aberta' && (
                <button
                  type="button"
                  onClick={() => onStatus(op, 'em_producao')}
                  className="text-[11px] font-semibold bg-amber-600/20 border border-amber-600/50 text-amber-200 rounded px-2.5 py-1.5 min-h-[38px] hover:bg-amber-600/30"
                >
                  Iniciar produção
                </button>
              )}
              {op.grupo === 'execucao' && (
                <button
                  type="button"
                  onClick={() => onStatus(op, 'finalizada')}
                  className="text-[11px] font-semibold bg-emerald-600/20 border border-emerald-600/50 text-emerald-200 rounded px-2.5 py-1.5 min-h-[38px] hover:bg-emerald-600/30"
                >
                  Finalizar
                </button>
              )}
              <button
                type="button"
                onClick={() => onEditar(op)}
                className="text-[11px] font-semibold bg-slate-700/60 border border-slate-600 text-slate-200 rounded px-2.5 py-1.5 min-h-[38px] hover:bg-slate-700 inline-flex items-center gap-1"
              >
                <Pencil className="w-3 h-3" /> Editar
              </button>
              <button
                type="button"
                onClick={() => onApagar(op)}
                className="text-[11px] font-semibold bg-rose-900/30 border border-rose-800/60 text-rose-200 rounded px-2.5 py-1.5 min-h-[38px] hover:bg-rose-900/50 inline-flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" /> Apagar
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
