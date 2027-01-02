import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import CamposFechamentoVenda, { useFechamentoVenda } from './CamposFechamentoVenda'
import {
  crmService,
  type DetalheNegociacao,
  type EtapaFunil,
  type Negociacao,
} from '@/services/crm'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  ChevronLeft,
  Loader2,
  Phone,
  Mail,
  MapPin,
  MessageCircle,
  StickyNote,
  CalendarPlus,
  User,
  Building2,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  ClipboardList,
  CheckSquare,
  Clock,
  TrendingUp,
  FileText,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import TarefasComerciais from '@/components/comercial/TarefasComerciais'

/**
 * Negociação: o dossiê do negócio.
 *
 * É a tela que fecha o ciclo. O vendedor chega do funil, vê tudo o que
 * aconteceu, registra o que falou com o cliente, marca tarefa, move de etapa e
 * — quando ganha — cria a OS daqui mesmo, com data e técnico.
 *
 * Duas ideias guiam o desenho:
 *  - o HISTÓRICO fica visível: quem pegou a negociação depois sabe o que já foi
 *    dito, sem perguntar para ninguém;
 *  - a OS nasce daqui, com o cliente e o aparelho já ligados — não é
 *    digitação nova em outra tela.
 */

const ICONE_TIPO: Record<string, typeof Phone> = {
  ligacao: Phone,
  email: Mail,
  visita: MapPin,
  whatsapp: MessageCircle,
  nota: StickyNote,
  etapa: ArrowRight,
  proposta: ClipboardList,
  os: ClipboardList,
}

function moeda(v: number) {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function dataHora(iso: string) {
  if (!iso) return 'sem data'
  const d = new Date(iso.replace(' ', 'T'))
  if (isNaN(d.getTime())) return 'sem data'
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function corEtapa(nome: string) {
  const mapa: Record<string, string> = {
    sky: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    slate: 'bg-slate-700/40 text-slate-300 border-slate-600',
  }
  return mapa[nome] || mapa.sky
}

export default function NegociacaoDetalhe() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [dados, setDados] = useState<DetalheNegociacao | null>(null)
  const [etapas, setEtapas] = useState<EtapaFunil[]>([])
  const [motivos, setMotivos] = useState<Array<{ id: string; nome: string }>>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  const [nota, setNota] = useState('')
  const [tipoNota, setTipoNota] = useState('ligacao')
  const [salvandoNota, setSalvandoNota] = useState(false)
  const [notaIncerta, setNotaIncerta] = useState('')
  const notaEmCurso = useRef(false)

  const [moverAberto, setMoverAberto] = useState(false)
  const [moverEtapa, setMoverEtapa] = useState('')
  const [moverMotivo, setMoverMotivo] = useState('')
  const [moverTexto, setMoverTexto] = useState('')
  const [movendo, setMovendo] = useState(false)
  const [movimentoIncerto, setMovimentoIncerto] = useState<{ id: string; aviso: string }>()
  const movimentoEmCurso = useRef(false)
  const observacaoVenda = useRef<AbortController | null>(null)
  const etapaDestino = etapas.find((e) => e.id === moverEtapa)
  const fecharVenda = moverAberto && !!etapaDestino?.eh_ganho && dados?.negociacao.status !== 'ganha'
  const fechamento = useFechamentoVenda(fecharVenda ? id : undefined)

  const carregar = useCallback(
    (comIndicador = true) => {
      if (!id) return
      if (comIndicador) setCarregando(true)
      setErro('')
      Promise.all([
        crmService.detalheNegociacao(id),
        crmService.etapas(),
        crmService.motivosPerda(),
      ])
        .then(([d, et, mot]) => {
          setDados(d)
          setEtapas(et)
          setMotivos(mot)
        })
        .catch((e: Error) => {
          if (comIndicador) setErro(e.message)
          else toast.warning('A alteração foi confirmada. Não foi possível atualizar os detalhes.')
        })
        .finally(() => {
          if (comIndicador) setCarregando(false)
        })
    },
    [id],
  )

  useEffect(() => {
    const observacao = new AbortController()
    observacaoVenda.current = observacao
    carregar()
    return () => observacao.abort()
  }, [carregar])

  const registrar = async () => {
    if (!nota.trim() || !id || notaEmCurso.current || notaIncerta === id) return
    notaEmCurso.current = true
    setSalvandoNota(true)
    const r = await crmService.registrarInteracao(id, nota.trim(), tipoNota).finally(() => {
      notaEmCurso.current = false
      setSalvandoNota(false)
    })
    if (!r.ok) {
      if (r.incerto) setNotaIncerta(id)
      toast.error(r.erro || 'Não foi possível registrar.')
      return
    }
    setNota('')
    toast.success('Registrado no histórico.')
    carregar()
  }

  const excluirNegociacao = async () => {
    if (!id || !dados) return
    const aviso = dados.os
      ? `Esta negociação gerou a OS ${dados.os.numero}. Apagar a negociação deixaria a OS sem origem — o sistema vai recusar. Continuar?`
      : `Apagar a negociação "${dados.negociacao.titulo}"? O histórico, as tarefas e os orçamentos dela vão junto. Não tem como desfazer.`
    if (!confirm(aviso)) return

    const r = await crmService.excluirNegociacao(id)
    if (!r.ok) {
      if (r.osLigada) {
        toast.error(
          `Não dá para apagar: ela gerou a OS ${r.osNumero || ''}. Cancele a OS primeiro.`,
        )
      } else {
        toast.error(r.erro || 'Não foi possível apagar.')
      }
      return
    }
    toast.success('Negociação apagada.')
    navigate('/comercial/funil')
  }

  const mover = async () => {
    if (!id || !moverEtapa || movimentoEmCurso.current || movimentoIncerto?.id === id) return
    if (fecharVenda && !fechamento.pronto) return
    movimentoEmCurso.current = true
    const observacao = observacaoVenda.current?.signal
    setMovendo(true)
    try {
      const r = await crmService.moverNegociacao(id, moverEtapa, {
        motivo_perda_id: moverMotivo || undefined,
        motivo_perda_texto: moverTexto || undefined,
        ...(fecharVenda ? { fechamento: fechamento.envio } : {}),
      }, observacao)
      if (observacao?.aborted) return
      if (!r.ok) {
        const aviso = r.erro || 'Não foi possível mover.'
        if (r.incerto) setMovimentoIncerto({ id, aviso })
        toast.error(aviso)
        return
      }
      setMoverAberto(false)
      setMoverEtapa('')
      setMoverMotivo('')
      setMoverTexto('')
      if (fecharVenda && etapaDestino) {
        const pedido = r.confirmacao
        setDados((atual) => atual?.negociacao.id === id ? {
          ...atual,
          etapa: etapaDestino,
          negociacao: {
            ...atual.negociacao,
            etapa: etapaDestino.nome,
            etapa_id: etapaDestino.id,
            status: 'ganha',
            pedido_bling: pedido?.pedido_bling || atual.negociacao.pedido_bling,
            pedido_bling_status: pedido?.pedido_estado === 'atencao' ? 'indeterminado' : 'envio',
          },
        } : atual)
        toast.success('Venda realizada.')
        void Promise.resolve(r.envioBling).then(() => {
          if (!observacao?.aborted) carregar(false)
        })
      } else {
        toast.success('Etapa atualizada.')
        carregar(false)
      }
    } finally {
      movimentoEmCurso.current = false
      setMovendo(false)
    }
  }

  if (carregando) {
    return (
      <div className="flex items-center gap-2 text-[11px] text-slate-400 py-8">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Abrindo negociação...
      </div>
    )
  }

  if (erro || !dados) {
    return (
      <div className="space-y-3">
        <Button
          variant="ghost"
          onClick={() => navigate('/comercial/funil')}
          className="text-slate-400 text-xs h-8"
        >
          <ChevronLeft className="w-4 h-4 mr-1" /> Voltar ao funil
        </Button>
        <Card className="bg-rose-950/30 border-rose-900/50 p-3 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <p className="text-[11px] text-rose-200">{erro || 'Negociação não encontrada.'}</p>
        </Card>
      </div>
    )
  }

  const n = dados.negociacao
  const podeCriarOs = n.status === 'ganha' || dados.etapa.eh_ganho
  const osDoMesmoCliente = dados.equipamentos

  return (
    <div className="space-y-4">
      {/* ---------- cabeçalho ---------- */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/comercial/funil')}
            className="text-slate-400 h-8 w-8 shrink-0"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-white truncate">{n.titulo}</h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-400">
              <button
                type="button"
                onClick={() => navigate(`/clientes/${dados.cliente.id}`)}
                className="flex items-center gap-1 hover:text-[#81C64D] truncate"
              >
                <Building2 className="w-3 h-3" />
                {dados.cliente.nome || 'cliente não informado'}
              </button>
              {dados.cliente.cidade && <span>· {dados.cliente.cidade}</span>}
              {n.criado_por_nome && <span>· criada por {n.criado_por_nome}</span>}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge className={`text-[10px] border ${corEtapa(dados.etapa.cor)}`}>
            {dados.etapa.nome}
          </Badge>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setMoverAberto(true)}
            className="border-slate-700 bg-slate-900 text-slate-300 text-[11px] h-8"
          >
            <ArrowRight className="w-3.5 h-3.5 mr-1" />
            Mover etapa
          </Button>
          {/* Excluir negociação: pedido do dono (19/11/2026). O servidor recusa
              quando existe OS ligada — OS é serviço real e não pode ficar sem
              origem. */}
          <Button
            size="sm"
            variant="ghost"
            onClick={excluirNegociacao}
            title="Apagar negociação"
            aria-label="Apagar negociação"
            className="text-slate-500 hover:text-rose-400 h-8 w-8 p-0"
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {dados.aviso && (
        <Card className="bg-amber-950/20 border-amber-900/40 p-2.5">
          <p className="text-[11px] text-amber-200">{dados.aviso}</p>
        </Card>
      )}

      <div className="grid gap-3 lg:grid-cols-3">
        {/* ---------- coluna principal ---------- */}
        <div className="lg:col-span-2 space-y-3">
          {/* resumo */}
          <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider">Valor</div>
                <div className="text-sm font-bold text-[#81C64D]">{moeda(n.valor)}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider">Status</div>
                <div className="text-[11px] font-semibold text-white capitalize">{n.status}</div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider">
                  Responsável
                </div>
                <div className="text-[11px] text-white truncate flex items-center gap-1">
                  <User className="w-3 h-3 text-slate-500" />
                  {n.responsavel || '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 uppercase tracking-wider">
                  Último contato
                </div>
                <div className="text-[11px] text-white flex items-center gap-1">
                  <Clock className="w-3 h-3 text-slate-500" />
                  {dataHora(n.ultima_interacao)}
                </div>
              </div>
            </div>

            {n.status === 'ganha' && (
              <p className="mt-2.5 pt-2.5 border-t border-slate-800 text-[11px] text-slate-300">
                {n.pedido_bling
                  ? `Pedido Bling nº ${n.pedido_bling}`
                  : n.pedido_bling_status === 'indeterminado' || n.pedido_bling_status === 'erro'
                    ? `Confira na conta do Bling da negociação se já existe um pedido com a referência “Venda Rota ${n.id}”.`
                    : 'Pedido Bling aguardando confirmação.'}
              </p>
            )}

            {(n.contato_nome || n.contato_telefone) && (
              <div className="mt-2.5 pt-2.5 border-t border-slate-800 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-300">
                {n.contato_nome && (
                  <span className="flex items-center gap-1">
                    <User className="w-3 h-3 text-slate-500" />
                    {n.contato_nome}
                  </span>
                )}
                {n.contato_telefone && (
                  <a
                    href={`tel:${n.contato_telefone}`}
                    className="flex items-center gap-1 hover:text-[#81C64D]"
                  >
                    <Phone className="w-3 h-3 text-slate-500" />
                    {n.contato_telefone}
                  </a>
                )}
              </div>
            )}

            {n.descricao && (
              <p className="mt-2.5 pt-2.5 border-t border-slate-800 text-[11px] text-slate-300 whitespace-pre-wrap">
                {n.descricao}
              </p>
            )}

            {n.status === 'perdida' && n.motivo_perda && (
              <div className="mt-2.5 pt-2.5 border-t border-slate-800 text-[11px] text-rose-300">
                Perdida por: <strong>{n.motivo_perda}</strong>
                {n.motivo_perda_texto ? ` — ${n.motivo_perda_texto}` : ''}
              </div>
            )}

            {/* Duas ações que fecham o ciclo: orçamento e OS. */}
            <div className="mt-3 pt-3 border-t border-slate-800 grid gap-2 sm:grid-cols-2">
              <Button
                variant="outline"
                onClick={() => navigate(`/comercial/negociacao/${n.id}/orcamento`)}
                className="border-slate-700 bg-slate-900 text-slate-200 font-semibold h-9"
              >
                <FileText className="w-4 h-4 mr-1.5" />
                Orçamento em PDF
              </Button>
              {podeCriarOs && !dados.os ? (
                <Button
                  onClick={() =>
                    navigate(`/comercial/agendar?cliente=${dados.cliente.id}&negociacao=${n.id}`)
                  }
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold h-9"
                >
                  <CalendarPlus className="w-4 h-4 mr-1.5" />
                  Criar OS
                </Button>
              ) : (
                <div className="flex items-center justify-center text-[10px] text-slate-500 border border-dashed border-slate-800 rounded-lg h-9">
                  {dados.os ? 'OS já criada' : 'Criar OS ao ganhar'}
                </div>
              )}
            </div>

            {dados.os && (
              <div className="mt-3 pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
                <div className="text-[11px]">
                  <span className="text-slate-500">OS ligada:</span>{' '}
                  <button
                    type="button"
                    onClick={() => navigate(`/servicos/${dados.os!.id}`)}
                    className="font-mono font-bold text-[#81C64D] hover:underline"
                  >
                    {dados.os.numero}
                  </button>
                  <span className="text-slate-400">
                    {' '}
                    · {dados.os.data}
                    {dados.os.hora ? ` ${dados.os.hora}` : ''}
                  </span>
                </div>
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              </div>
            )}
          </Card>

          {/* registrar interação */}
          <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4 space-y-2">
            <h2 className="text-xs font-bold text-white">Registrar o que aconteceu</h2>
            <div className="flex gap-1.5 flex-wrap">
              {[
                { v: 'ligacao', l: 'Ligação', i: Phone },
                { v: 'whatsapp', l: 'WhatsApp', i: MessageCircle },
                { v: 'email', l: 'E-mail', i: Mail },
                { v: 'visita', l: 'Visita', i: MapPin },
                { v: 'nota', l: 'Nota', i: StickyNote },
              ].map(({ v, l, i: Icone }) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setTipoNota(v)}
                  className={`flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded border transition-colors ${
                    tipoNota === v
                      ? 'bg-[#81C64D]/15 border-[#81C64D]/50 text-[#81C64D]'
                      : 'border-slate-700 text-slate-400 hover:text-white'
                  }`}
                >
                  <Icone className="w-3 h-3" />
                  {l}
                </button>
              ))}
            </div>
            <Textarea
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              rows={2}
              placeholder="Ex.: Falei com o síndico, ele quer a proposta até sexta."
              className="bg-slate-900 border-slate-700 text-xs text-white resize-none"
            />
            <Button
              onClick={registrar}
              disabled={!nota.trim() || salvandoNota || notaIncerta === id}
              className="w-full bg-slate-800 hover:bg-slate-700 text-white text-xs h-8"
            >
              {salvandoNota ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Registrar'}
            </Button>
          </Card>

          {/* histórico */}
          <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4">
            <h2 className="text-xs font-bold text-white mb-2.5">
              Histórico ({dados.interacoes.length})
            </h2>
            {dados.interacoes.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Nada registrado ainda. O primeiro contato vale uma linha aqui.
              </p>
            ) : (
              <div className="space-y-2">
                {dados.interacoes.map((i) => {
                  const Icone = ICONE_TIPO[i.tipo] || StickyNote
                  const ehEtapa = i.tipo === 'etapa'
                  return (
                    <div key={i.id} className="flex gap-2">
                      <div
                        className={`w-6 h-6 rounded-full shrink-0 flex items-center justify-center ${
                          ehEtapa
                            ? 'bg-violet-500/15 text-violet-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        <Icone className="w-3 h-3" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-[11px] ${
                            ehEtapa ? 'text-violet-200' : 'text-slate-200'
                          } whitespace-pre-wrap`}
                        >
                          {i.texto}
                        </p>
                        <p className="text-[9px] text-slate-500">
                          {i.autor_nome || 'sistema'}
                          {i.when ? ` · ${dataHora(i.when)}` : ''}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        </div>

        {/* ---------- coluna lateral ---------- */}
        <div className="space-y-3">
          {/* cliente */}
          <Card className="bg-[#121926] border-slate-800 p-3">
            <h2 className="text-xs font-bold text-white mb-2 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-slate-500" />
              Cliente
            </h2>
            <div className="space-y-1 text-[11px] text-slate-300">
              <p className="font-semibold text-white">{dados.cliente.nome || '—'}</p>
              {dados.cliente.documento && (
                <p className="text-slate-400">CNPJ/CPF: {dados.cliente.documento}</p>
              )}
              {dados.cliente.cidade && <p className="text-slate-400">{dados.cliente.cidade}</p>}
              {dados.cliente.telefone && (
                <a
                  href={`tel:${dados.cliente.telefone}`}
                  className="flex items-center gap-1 text-slate-300 hover:text-[#81C64D]"
                >
                  <Phone className="w-3 h-3" /> {dados.cliente.telefone}
                </a>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/clientes/${dados.cliente.id}`)}
              className="w-full mt-2 border-slate-700 bg-slate-900 text-slate-300 text-[10px] h-7"
            >
              Ver cadastro completo
            </Button>
          </Card>

          {/* equipamentos */}
          <Card className="bg-[#121926] border-slate-800 p-3">
            <h2 className="text-xs font-bold text-white mb-2">
              Aparelhos do cliente ({osDoMesmoCliente.length})
            </h2>
            {osDoMesmoCliente.length === 0 ? (
              <p className="text-[10px] text-amber-300">
                Sem aparelho cadastrado — comum, o cadastro veio do sistema antigo. Cadastre no
                cliente para agilizar a OS.
              </p>
            ) : (
              <div className="space-y-1 max-h-52 overflow-y-auto">
                {osDoMesmoCliente.map((eq) => (
                  <div
                    key={eq.id}
                    className="px-2 py-1 rounded bg-slate-900/60 border border-slate-800"
                  >
                    <div className="text-[10px] font-mono font-bold text-slate-200">{eq.code}</div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {[eq.type, eq.location_area].filter(Boolean).join(' · ') || eq.name}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* tarefas desta negociação */}
          <TarefasComerciais negociacaoId={n.id} />
        </div>
      </div>

      {/* ---------- modal de mover ---------- */}
      <Dialog open={moverAberto} onOpenChange={setMoverAberto}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto bg-[#121926] border-slate-800 text-white max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">Mover negociação</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-[11px] text-slate-400">Mover para</Label>
              <Select value={moverEtapa} onValueChange={setMoverEtapa}>
                <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-white h-9">
                  <SelectValue placeholder="Escolha a etapa" />
                </SelectTrigger>
                <SelectContent>
                  {etapas
                    .filter((e) => e.id !== dados.etapa.id)
                    .map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.nome}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            {etapaDestino?.eh_perdido && (
              <div className="space-y-2 rounded-lg border border-rose-800/50 bg-rose-950/20 p-2.5">
                <Label className="text-[11px] text-rose-200">
                  Por que foi perdida? (obrigatório)
                </Label>
                <Select value={moverMotivo} onValueChange={setMoverMotivo}>
                  <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-white h-9">
                    <SelectValue placeholder="Escolha o motivo" />
                  </SelectTrigger>
                  <SelectContent>
                    {motivos.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={moverTexto}
                  onChange={(e) => setMoverTexto(e.target.value)}
                  placeholder="Detalhe (opcional)"
                  className="bg-slate-900 border-slate-700 text-xs text-white h-8"
                />
              </div>
            )}

            {fecharVenda && (
              <CamposFechamentoVenda fechamento={fechamento} ocupado={movendo} grupo="venda-detalhe" />
            )}
            <Button
              onClick={mover}
              disabled={!moverEtapa || movendo || movimentoIncerto?.id === id ||
                (etapaDestino?.eh_perdido && !moverMotivo) || (fecharVenda && !fechamento.pronto)}
              className="w-full bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold h-9"
            >
              {movendo ? (
                <><Loader2 className="mr-2 w-4 h-4 animate-spin" /> {fecharVenda ? 'Confirmando venda…' : 'Movendo…'}</>
              ) : fecharVenda ? 'Confirmar venda' : 'Mover'}
            </Button>
            {movimentoIncerto?.id === id && movimentoIncerto && (
              <p role="status" className="text-xs text-amber-300">
                {movimentoIncerto.aviso}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
