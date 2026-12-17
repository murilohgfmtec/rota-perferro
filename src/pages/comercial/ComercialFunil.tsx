import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import pb from '@/lib/pocketbase/client'
import { crmService, type EtapaFunil, type Negociacao } from '@/services/crm'
import ConsertosFunil from './ConsertosFunil'
import { consertosService, type AvisoConserto } from '@/services/consertos'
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
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  TrendingUp,
  Plus,
  Search,
  Loader2,
  ChevronRight,
  User,
  Wallet,
  AlertTriangle,
  CalendarClock,
  MoreVertical,
  Bell,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

/**
 * FUNIL — vendas e consertos na mesma tela, em duas abas (15/12/2026).
 *
 * PEDIDO DO DONO: o conserto interno "precisa ficar no funil de forma simples",
 * e ele mesmo corrigiu o desenho: "deixe essa visualização do card no funil
 * comercial mesmo, mas para vendedores e administradores e não técnicos".
 *
 * Depois (16/12/2026): "A OS de concerto também precisa ficar disponível os
 * técnicos e admin." — o técnico passou a entrar aqui para trabalhar o
 * conserto, e a aba Vendas deixa de existir para ele (não tem a área `crm`).
 */
function cor(nome: string): { dot: string; barra: string; texto: string } {
  const mapa: Record<string, { dot: string; barra: string; texto: string }> = {
    slate: { dot: 'bg-slate-400', barra: 'bg-slate-500', texto: 'text-slate-200' },
    sky: { dot: 'bg-sky-400', barra: 'bg-sky-500', texto: 'text-sky-200' },
    blue: { dot: 'bg-blue-400', barra: 'bg-blue-500', texto: 'text-blue-200' },
    indigo: { dot: 'bg-indigo-400', barra: 'bg-indigo-500', texto: 'text-indigo-200' },
    violet: { dot: 'bg-violet-400', barra: 'bg-violet-500', texto: 'text-violet-200' },
    fuchsia: { dot: 'bg-fuchsia-400', barra: 'bg-fuchsia-500', texto: 'text-fuchsia-200' },
    pink: { dot: 'bg-pink-400', barra: 'bg-pink-500', texto: 'text-pink-200' },
    amber: { dot: 'bg-amber-400', barra: 'bg-amber-500', texto: 'text-amber-200' },
    orange: { dot: 'bg-orange-400', barra: 'bg-orange-500', texto: 'text-orange-200' },
    emerald: { dot: 'bg-emerald-400', barra: 'bg-emerald-500', texto: 'text-emerald-200' },
    teal: { dot: 'bg-teal-400', barra: 'bg-teal-500', texto: 'text-teal-200' },
    cyan: { dot: 'bg-cyan-400', barra: 'bg-cyan-500', texto: 'text-cyan-200' },
  }
  return mapa[nome] || mapa.slate
}

function diasDesde(iso: string): number {
  if (!iso) return 0
  const d = new Date(iso.replace(' ', 'T'))
  if (isNaN(d.getTime())) return 0
  return Math.floor((Date.now() - d.getTime()) / 86400000)
}

function moeda(v: number): string {
  return (v || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  })
}

export default function ComercialFunil() {
  const navigate = useNavigate()
  const [etapas, setEtapas] = useState<EtapaFunil[]>([])
  const [negociacoes, setNegociacoes] = useState<Negociacao[]>([])
  const [motivos, setMotivos] = useState<Array<{ id: string; nome: string }>>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [mostrarFinalizadas, setMostrarFinalizadas] = useState(false)

  /**
   * QUEM VÊ A ABA DE VENDAS (16/12/2026).
   *
   * O técnico passou a entrar nesta tela para trabalhar o conserto. Ele não tem
   * a área comercial (`crm`), então a aba Vendas não faz sentido para ele — e a
   * tela abriria vazia, pior que não existir.
   *
   * `canView`, e não `role === 'sales'`: um papel personalizado com `crm` também
   * deve ver vendas. A regra é a permissão, não o nome do papel.
   */
  const { canView } = useAuth()
  const podeVendas = canView('crm')

  const [aba, setAba] = useState<'vendas' | 'consertos'>(podeVendas ? 'vendas' : 'consertos')

  /**
   * CONTADOR DE CONSERTOS NOVOS.
   *
   * PEDIDO DO DONO: "um contador ou alguma coisa mostrando no botão que troca a
   * tela para o funil de concertos".
   *
   * O QUE O NÚMERO É: quantos consertos estão esperando ESTA pessoa e ela ainda
   * não abriu. A conta é do servidor (`/consertos/avisos`), porque depende de
   * quem já viu o quê.
   *
   * POR QUE NÃO APARECE "0": um zero permanente vira paisagem e em uma semana
   * ninguém mais olha.
   */
  const [avisosConserto, setAvisosConserto] = useState(0)
  /**
   * A LISTA, não só o número. O contador do botão usa o total; o aviso de
   * entrada usa os itens, para dizer QUAIS estão esperando.
   */
  const [listaAvisos, setListaAvisos] = useState<AvisoConserto[]>([])
  const [papelAviso, setPapelAviso] = useState('')

  useEffect(() => {
    let ativo = true
    const buscar = () => {
      consertosService
        .avisos()
        .then((r) => {
          if (!ativo) return
          setAvisosConserto(r.total || 0)
          setListaAvisos(r.itens || [])
          setPapelAviso(r.papel || '')
        })
        .catch(() => {})
    }
    buscar()
    // 2 minutos: aviso de bancada não é tempo real.
    const t = setInterval(buscar, 120000)
    return () => {
      ativo = false
      clearInterval(t)
    }
  }, [aba])

  // modal de nova negociação
  const [novaAberta, setNovaAberta] = useState(false)
  const [clientes, setClientes] = useState<Array<{ id: string; name: string; city: string }>>([])
  const [buscaCliente, setBuscaCliente] = useState('')
  const [fTitulo, setFTitulo] = useState('')
  const [fCliente, setFCliente] = useState('')
  const [fValor, setFValor] = useState('')
  const [fTipo, setFTipo] = useState('preventiva')
  const [fContato, setFContato] = useState('')
  const [fTelefone, setFTelefone] = useState('')
  const [fDesc, setFDesc] = useState('')
  const [fRevendedor, setFRevendedor] = useState('')
  const [revendedores, setRevendedores] = useState<
    Array<{ id: string; nome: string; cidade?: string; ativo?: boolean }>
  >([])
  const [salvando, setSalvando] = useState(false)

  const [arrastandoId, setArrastandoId] = useState<string | null>(null)
  const [colunaAlvo, setColunaAlvo] = useState<string | null>(null)
  const [moverNeg, setMoverNeg] = useState<Negociacao | null>(null)
  const [moverEtapa, setMoverEtapa] = useState('')
  const [moverMotivo, setMoverMotivo] = useState('')
  const [moverTexto, setMoverTexto] = useState('')
  const [movendo, setMovendo] = useState(false)

  const carregar = () => {
    // Quem não vê vendas não precisa carregar o funil comercial: seria uma
    // chamada por carga para mostrar nada.
    if (!podeVendas) {
      setCarregando(false)
      return
    }
    setCarregando(true)
    setErro('')
    Promise.all([
      crmService.etapas(),
      crmService.negociacoes(),
      crmService.motivosPerda(),
      crmService.revendedores().catch(() => []),
    ])
      .then(([et, neg, mot, rev]) => {
        setEtapas(et)
        setNegociacoes(neg)
        setMotivos(mot)
        setRevendedores(
          (rev as Array<{ id: string; nome: string; cidade?: string; ativo?: boolean }>).filter(
            (r) => r.ativo !== false,
          ),
        )
      })
      .catch((e) => setErro(e instanceof Error ? e.message : 'Não foi possível carregar o funil.'))
      .finally(() => setCarregando(false))
  }

  useEffect(() => {
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [podeVendas])

  useEffect(() => {
    if (!novaAberta) return
    let ativo = true
    const t = setTimeout(() => {
      const termo = buscaCliente.trim()
      const filtro = termo
        ? `(name ~ "${termo.replace(/"/g, '')}" || document ~ "${termo.replace(/"/g, '')}")`
        : ''
      pb.collection('clients')
        .getList<{ id: string; name: string; city: string }>(1, 20, {
          filter: filtro,
          sort: 'name',
        })
        .then((r) => {
          if (ativo) setClientes(r.items)
        })
        .catch(() => {
          if (ativo) setClientes([])
        })
    }, 300)
    return () => {
      ativo = false
      clearTimeout(t)
    }
  }, [buscaCliente, novaAberta])

  const filtradas = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return negociacoes.filter((n) => {
      if (!mostrarFinalizadas && (n.status === 'ganha' || n.status === 'perdida')) return false
      if (!termo) return true
      return (
        (n.titulo || '').toLowerCase().includes(termo) ||
        (n.cliente || '').toLowerCase().includes(termo) ||
        (n.contato_nome || '').toLowerCase().includes(termo)
      )
    })
  }, [negociacoes, busca, mostrarFinalizadas])

  const totalEmJogo = filtradas
    .filter((n) => n.status === 'aberta')
    .reduce((s, n) => s + (n.valor || 0), 0)

  const criar = async () => {
    if (!fTitulo.trim()) return toast.error('Dê um título à negociação.')
    if (!fCliente) return toast.error('Escolha o cliente.')
    setSalvando(true)
    try {
      const r = await crmService.criarNegociacao({
        titulo: fTitulo.trim(),
        client_id: fCliente,
        valor: fValor ? Number(fValor.replace(',', '.')) : 0,
        tipo_servico: fTipo,
        contato_nome: fContato || undefined,
        contato_telefone: fTelefone || undefined,
        descricao: fDesc || undefined,
        revendedor_id: fRevendedor || undefined,
      })
      if (!r.ok) throw new Error(r.erro || 'Não foi possível criar.')
      toast.success('Negociação criada.')
      setNovaAberta(false)
      setFTitulo('')
      setFCliente('')
      setFValor('')
      setFContato('')
      setFTelefone('')
      setFDesc('')
      setFRevendedor('')
      carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível criar.')
    } finally {
      setSalvando(false)
    }
  }

  const porEtapa = (etapaId: string) => filtradas.filter((n) => n.etapa_id === etapaId)

  const abrirMover = (neg: Negociacao) => {
    setMoverNeg(neg)
    setMoverEtapa('')
    setMoverMotivo('')
    setMoverTexto('')
  }

  const confirmarMover = async () => {
    if (!moverNeg || !moverEtapa) return
    const etapa = etapas.find((e) => e.id === moverEtapa)
    if (!etapa) return
    if (etapa.eh_perdido && !moverMotivo) {
      return toast.error('Escolha o motivo da perda.')
    }
    setMovendo(true)
    try {
      const r = await crmService.moverNegociacao(moverNeg.id, moverEtapa, {
        motivo_perda_id: moverMotivo || undefined,
        motivo_perda_texto: moverTexto || undefined,
      })
      if (!r.ok) throw new Error(r.erro || 'Não foi possível mover.')
      toast.success(`Movida para ${etapa.nome}.`)
      setMoverNeg(null)
      carregar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível mover.')
    } finally {
      setMovendo(false)
    }
  }

  const soltarNaEtapa = async (negId: string, etapaId: string) => {
    const neg = negociacoes.find((n) => n.id === negId)
    if (!neg || neg.etapa_id === etapaId) return
    const etapa = etapas.find((e) => e.id === etapaId)
    if (!etapa) return
    if (etapa.eh_perdido) {
      setMoverNeg(neg)
      setMoverEtapa(etapaId)
      setMoverMotivo('')
      setMoverTexto('')
      return
    }
    try {
      await crmService.moverNegociacao(neg.id, etapaId)
      setNegociacoes((atual) =>
        atual.map((n) => (n.id === neg.id ? { ...n, etapa_id: etapaId, etapa: etapa.nome } : n)),
      )
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível mover.')
      carregar()
    }
  }

  const etapaDestino = etapas.find((e) => e.id === moverEtapa)

  /**
   * AVISO DE ENTRADA — "ao entrar um aviso de que existe avaliações para fazer
   * no admin e orçamentos criados no vendedor".
   *
   * POR QUE NÃO É UM TOAST: o toast some em 4 segundos e a pessoa pode entrar
   * olhando para outro canto. Aqui ele fica até ser dispensado ou resolvido.
   *
   * POR QUE NÃO ABRE A ABA SOZINHO: quem entra no funil pode estar no meio de
   * uma venda. Trocar de tela sem pedir é o tipo de ajuda que atrapalha.
   *
   * DISPENSAR NÃO É RESOLVER: fechar o bloco esconde o recado desta sessão; o
   * selo do botão continua contando, porque o trabalho ainda está lá.
   */
  const [avisoDispensado, setAvisoDispensado] = useState(false)

  return (
    <div className="space-y-4">
      {/*
        AVISO DE ENTRADA — aparece assim que a tela abre, já na aba Vendas.
        Para o técnico não existe aba Vendas: o recado aparece acima dos
        consertos, que é a tela dele.
      */}
      {!avisoDispensado && listaAvisos.length > 0 && (aba === 'vendas' || !podeVendas) && (
        <Card className="bg-amber-950/25 border-amber-700/50 p-2.5">
          <div className="flex items-start gap-2">
            <span className="relative shrink-0 mt-0.5">
              <Bell className="w-4 h-4 text-amber-300" />
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-[#0f1624]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-amber-100">
                {papelAviso === 'sales'
                  ? `${listaAvisos.length} orçamento(s) de conserto criado(s)`
                  : `${listaAvisos.length} avaliação(ões) de conserto esperando você`}
              </p>
              <p className="text-[10px] text-amber-200/80 mt-0.5">
                {papelAviso === 'sales'
                  ? 'O técnico terminou a avaliação. É você quem envia o valor ao cliente.'
                  : papelAviso === 'technician'
                    ? 'Estão na sua bancada esperando a avaliação.'
                    : 'Aparelhos que chegaram na bancada e ainda não foram abertos por você.'}
              </p>

              {/* até 3, com o número e o aparelho: dá para reconhecer sem abrir */}
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {listaAvisos.slice(0, 3).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setAba('consertos')}
                    className="text-[10px] font-semibold bg-[#121926]/80 border border-amber-800/50 text-amber-100 rounded px-2 py-1 min-h-[26px] hover:border-amber-600/70 max-w-full truncate"
                  >
                    {a.numero} · {a.equipamento}
                  </button>
                ))}
                {listaAvisos.length > 3 && (
                  <span className="text-[10px] text-amber-300/80 self-center">
                    +{listaAvisos.length - 3}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setAba('consertos')}
                className="mt-2 text-[11px] font-bold text-[#121926] bg-amber-400 hover:bg-amber-300 rounded-lg px-3 min-h-[34px] inline-flex items-center gap-1"
              >
                {papelAviso === 'sales' ? 'Ver orçamentos' : 'Ver avaliações'}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setAvisoDispensado(true)}
              className="text-amber-300/70 hover:text-amber-200 p-1.5 -mr-1 -mt-1 shrink-0"
              title="Esconder por agora (o selo continua contando)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </Card>
      )}

      {/* SELETOR DE ABA — só para quem vê vendas. O técnico entra direto nos
          consertos, sem botão de aba para uma tela que ele não tem. */}
      {podeVendas && (
        <div className="flex gap-1.5 p-1 rounded-xl bg-slate-900/80 border border-slate-800 w-fit">
          <button
            type="button"
            onClick={() => setAba('vendas')}
            className={`px-3 min-h-[34px] rounded-lg text-[11px] font-semibold transition-colors ${
              aba === 'vendas'
                ? 'bg-[#81C64D] text-[#121926]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Vendas
          </button>
          <button
            type="button"
            onClick={() => setAba('consertos')}
            className={`relative px-3 min-h-[34px] rounded-lg text-[11px] font-semibold transition-colors inline-flex items-center gap-1.5 ${
              aba === 'consertos'
                ? 'bg-[#81C64D] text-[#121926]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Consertos
            {/*
              O SELO. Fundo âmbar para não competir com o verde da aba ativa, e
              `aria-label` porque o número sozinho não diz nada a um leitor de tela.
            */}
            {avisosConserto > 0 && (
              <span
                aria-label={`${avisosConserto} conserto(s) novo(s)`}
                className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center ${
                  aba === 'consertos'
                    ? 'bg-[#121926] text-amber-300'
                    : 'bg-amber-400 text-[#121926]'
                }`}
              >
                {avisosConserto > 9 ? '9+' : avisosConserto}
              </span>
            )}
          </button>
        </div>
      )}

      {aba === 'consertos' || !podeVendas ? (
        <ConsertosFunil />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold text-white flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-[#81C64D]" />
                Funil de vendas
              </h1>
              <p className="text-[11px] text-slate-400">
                {filtradas.filter((n) => n.status === 'aberta').length} negociação(ões) aberta(s) ·{' '}
                <span className="text-[#81C64D] font-semibold">{moeda(totalEmJogo)}</span> em jogo
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar negociação ou cliente"
                  className="bg-slate-900 border-slate-700 text-xs text-white h-8 pl-8 w-56"
                />
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setMostrarFinalizadas((v) => !v)}
                className="border-slate-700 bg-slate-900 text-slate-300 text-[10px] h-8"
              >
                {mostrarFinalizadas ? 'Só abertas' : 'Mostrar ganhas/perdidas'}
              </Button>
              <Button
                size="sm"
                onClick={() => setNovaAberta(true)}
                className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold text-[11px] h-8"
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                Nova negociação
              </Button>
            </div>
          </div>

          {erro && (
            <Card className="bg-rose-950/30 border-rose-900/50 p-3 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-rose-200">{erro}</p>
            </Card>
          )}

          {carregando ? (
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando funil...
            </div>
          ) : (
            <>
              <div className="hidden lg:flex gap-3 overflow-x-auto pb-2">
                {etapas.map((etapa) => {
                  const lista = porEtapa(etapa.id)
                  const c = cor(etapa.cor)
                  const soma = lista.reduce((s, n) => s + (n.valor || 0), 0)
                  return (
                    <div
                      key={etapa.id}
                      onDragOver={(ev) => {
                        if (!arrastandoId) return
                        ev.preventDefault()
                        ev.dataTransfer.dropEffect = 'move'
                        if (colunaAlvo !== etapa.id) setColunaAlvo(etapa.id)
                      }}
                      onDragLeave={() => {
                        if (colunaAlvo === etapa.id) setColunaAlvo(null)
                      }}
                      onDrop={(ev) => {
                        ev.preventDefault()
                        setColunaAlvo(null)
                        const id = ev.dataTransfer.getData('text/plain') || arrastandoId
                        setArrastandoId(null)
                        if (id) void soltarNaEtapa(id, etapa.id)
                      }}
                      className={`w-[250px] shrink-0 rounded-xl border p-2 transition-colors ${
                        colunaAlvo === etapa.id
                          ? 'border-[#81C64D] bg-slate-800/60'
                          : 'border-slate-800 bg-[#0f1624]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 mb-1.5 px-0.5">
                        <span className={`w-2 h-2 rounded-full ${c.dot}`} />
                        <span className="text-[11px] font-bold text-white truncate">
                          {etapa.nome}
                        </span>
                        <span className="text-[10px] text-slate-500 ml-auto shrink-0">
                          {lista.length}
                        </span>
                      </div>
                      {soma > 0 && (
                        <p className="text-[10px] text-slate-500 px-0.5 mb-1.5">{moeda(soma)}</p>
                      )}
                      <div className="space-y-1.5 max-h-[calc(100vh-330px)] overflow-y-auto pr-0.5">
                        {lista.map((n) => (
                          <CartaoNegociacao
                            key={n.id}
                            neg={n}
                            etapa={etapa}
                            onAbrir={() => navigate(`/comercial/negociacao/${n.id}`)}
                            onMover={() => abrirMover(n)}
                            onOrcamento={() => navigate(`/comercial/negociacao/${n.id}/orcamento`)}
                            arrastavel
                            onDragStart={(ev) => {
                              setArrastandoId(n.id)
                              ev.dataTransfer.setData('text/plain', n.id)
                              ev.dataTransfer.effectAllowed = 'move'
                            }}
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

              <div className="lg:hidden space-y-3">
                {etapas.map((etapa) => {
                  const lista = porEtapa(etapa.id)
                  if (lista.length === 0) return null
                  const c = cor(etapa.cor)
                  return (
                    <Card key={etapa.id} className="bg-[#121926] border-slate-800 p-2.5">
                      <div className="flex items-center gap-1.5 mb-2">
                        <span className={`w-2 h-2 rounded-full ${c.dot}`} />
                        <span className="text-[11px] font-bold text-white">{etapa.nome}</span>
                        <span className="text-[10px] text-slate-500 ml-auto">{lista.length}</span>
                      </div>
                      <div className="space-y-1.5">
                        {lista.map((n) => (
                          <CartaoNegociacao
                            key={n.id}
                            neg={n}
                            etapa={etapa}
                            onAbrir={() => navigate(`/comercial/negociacao/${n.id}`)}
                            onMover={() => abrirMover(n)}
                            onOrcamento={() => navigate(`/comercial/negociacao/${n.id}/orcamento`)}
                          />
                        ))}
                      </div>
                    </Card>
                  )
                })}
                {filtradas.length === 0 && (
                  <p className="text-[11px] text-slate-500 py-4 text-center">
                    Nenhuma negociação. Comece registrando um chamado.
                  </p>
                )}
              </div>
            </>
          )}

          <Dialog open={novaAberta} onOpenChange={setNovaAberta}>
            <DialogContent className="bg-[#121926] border-slate-700 text-slate-100 max-w-lg max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle className="text-sm font-bold">Nova negociação</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 pt-1">
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Cliente</Label>
                  <Input
                    value={buscaCliente}
                    onChange={(e) => setBuscaCliente(e.target.value)}
                    placeholder="Buscar cliente"
                    className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
                  />
                  <Select value={fCliente} onValueChange={setFCliente}>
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
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Título</Label>
                  <Input
                    value={fTitulo}
                    onChange={(e) => setFTitulo(e.target.value)}
                    placeholder="Preventiva CP1400 Mercadão"
                    className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-slate-300">Tipo</Label>
                    <Select value={fTipo} onValueChange={setFTipo}>
                      <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="preventiva">Preventiva</SelectItem>
                        <SelectItem value="corretiva">Corretiva</SelectItem>
                        <SelectItem value="instalacao">Instalação</SelectItem>
                        <SelectItem value="laudo">Laudo</SelectItem>
                        <SelectItem value="peca">Peça</SelectItem>
                        <SelectItem value="contrato">Contrato</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-slate-300">Valor estimado</Label>
                    <Input
                      value={fValor}
                      onChange={(e) => setFValor(e.target.value)}
                      placeholder="0,00"
                      className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-slate-300">Contato</Label>
                    <Input
                      value={fContato}
                      onChange={(e) => setFContato(e.target.value)}
                      className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-slate-300">Telefone</Label>
                    <Input
                      value={fTelefone}
                      onChange={(e) => setFTelefone(e.target.value)}
                      className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9"
                    />
                  </div>
                </div>
                {revendedores.length > 0 && (
                  <div className="space-y-1.5">
                    <Label className="text-xs text-slate-300">Parceiro (opcional)</Label>
                    <Select value={fRevendedor} onValueChange={setFRevendedor}>
                      <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9">
                        <SelectValue placeholder="Nenhum" />
                      </SelectTrigger>
                      <SelectContent>
                        {revendedores.map((r) => (
                          <SelectItem key={r.id} value={r.id}>
                            {r.nome}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Observações</Label>
                  <Textarea
                    value={fDesc}
                    onChange={(e) => setFDesc(e.target.value)}
                    rows={2}
                    className="bg-slate-900 border-slate-700 text-xs text-slate-200"
                  />
                </div>
                <Button
                  onClick={() => void criar()}
                  disabled={salvando}
                  className="w-full bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold h-9"
                >
                  {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Criar negociação'}
                </Button>
              </div>
            </DialogContent>
          </Dialog>

          <Dialog open={!!moverNeg} onOpenChange={(v) => !v && setMoverNeg(null)}>
            <DialogContent className="bg-[#121926] border-slate-700 text-slate-100 max-w-md">
              <DialogHeader>
                <DialogTitle className="text-sm font-bold">Mover negociação</DialogTitle>
              </DialogHeader>
              <div className="space-y-3 pt-1">
                <p className="text-[11px] text-slate-400">{moverNeg?.titulo}</p>
                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-300">Para a etapa</Label>
                  <Select value={moverEtapa} onValueChange={setMoverEtapa}>
                    <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9">
                      <SelectValue placeholder="Escolha" />
                    </SelectTrigger>
                    <SelectContent>
                      {etapas.map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {etapaDestino?.eh_perdido && (
                  <>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-slate-300">Motivo da perda</Label>
                      <Select value={moverMotivo} onValueChange={setMoverMotivo}>
                        <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-slate-200 h-9">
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
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-slate-300">Detalhe (opcional)</Label>
                      <Textarea
                        value={moverTexto}
                        onChange={(e) => setMoverTexto(e.target.value)}
                        rows={2}
                        className="bg-slate-900 border-slate-700 text-xs text-slate-200"
                      />
                    </div>
                  </>
                )}
                {etapaDestino?.eh_ganho && (
                  <p className="text-[11px] text-emerald-300 bg-emerald-950/30 border border-emerald-900/50 rounded p-2">
                    Esta etapa marca a venda como ganha. O pedido no Bling é criado automaticamente,
                    se os itens tiverem vínculo com o catálogo.
                  </p>
                )}
                <Button
                  onClick={() => void confirmarMover()}
                  disabled={!moverEtapa || movendo}
                  className="w-full bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold h-9"
                >
                  {movendo ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Mover'}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  )
}

function CartaoNegociacao({
  neg,
  etapa,
  onAbrir,
  onMover,
  onOrcamento,
  arrastavel,
  onDragStart,
}: {
  neg: Negociacao
  etapa: EtapaFunil
  onAbrir: () => void
  onMover: () => void
  onOrcamento: () => void
  arrastavel?: boolean
  onDragStart?: (ev: React.DragEvent) => void
}) {
  const c = cor(etapa.cor)
  const diasSemContato = neg.ultima_interacao ? diasDesde(neg.ultima_interacao) : 0
  const alertaContato = diasSemContato >= (etapa.dias_alerta || 3) && neg.status === 'aberta'

  return (
    <div
      draggable={!!arrastavel}
      onDragStart={onDragStart}
      className={`rounded-lg border bg-slate-900/70 p-2.5 ${
        alertaContato ? 'border-amber-700/70' : 'border-slate-700'
      } ${arrastavel ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      <div className="flex items-start justify-between gap-1.5">
        <button type="button" onClick={onAbrir} className="text-left min-w-0 flex-1">
          {/*
            CLIENTE EM CIMA, TÍTULO EMBAIXO (dono, 17/12/2026).

            RECLAMAÇÃO: "Nas negociações, ao invés de mostrar no card o nome do
            cliente como estava fazendo antes, agora mostra o título e o contato".

            O card invertido obriga o vendedor a ler duas linhas para saber com
            quem ele está falando. No funil, o que identifica o negócio é o
            CLIENTE — o título pode ser "Visita técnica" em dez cards
            diferentes.

            O `contato_nome` fica na segunda linha só quando existe, porque é a
            pessoa com quem o vendedor fala; sem contato, ele não aparece.
            Nunca escrevo "sem cliente": se o nome faltar, cai no título, que é
            informação melhor que um aviso de ausência.
          */}
          <span className="block text-xs font-semibold text-white line-clamp-2 leading-snug">
            {neg.cliente || neg.titulo || 'sem cliente'}
          </span>
          <span className="block text-[11px] text-slate-300 truncate mt-0.5">
            {neg.contato_nome || neg.titulo}
          </span>
        </button>
        <button
          type="button"
          onClick={onMover}
          className="text-slate-500 hover:text-white p-1 -mr-1 -mt-1 shrink-0"
          title="Mover de etapa"
        >
          <MoreVertical className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-2 mt-1.5 text-[10px]">
        {neg.valor > 0 && (
          <span className="inline-flex items-center gap-0.5 text-[#81C64D] font-semibold">
            <Wallet className="w-3 h-3" />
            {moeda(neg.valor)}
          </span>
        )}
        {neg.responsavel_nome && (
          <span className="inline-flex items-center gap-0.5 text-slate-400 truncate">
            <User className="w-3 h-3" />
            {neg.responsavel_nome.split(' ')[0]}
          </span>
        )}
        {alertaContato && (
          <span className="inline-flex items-center gap-0.5 text-amber-300 ml-auto shrink-0">
            <CalendarClock className="w-3 h-3" />
            {diasSemContato}d
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 mt-2">
        <button
          type="button"
          onClick={onOrcamento}
          className="text-[10px] font-semibold bg-slate-800 border border-slate-700 text-slate-300 rounded px-2 py-1 min-h-[28px] hover:text-white"
        >
          Orçamento
        </button>
        <button
          type="button"
          onClick={onAbrir}
          className="text-[10px] font-semibold text-[#81C64D] ml-auto inline-flex items-center gap-0.5 min-h-[28px]"
        >
          Abrir <ChevronRight className="w-3 h-3" />
        </button>
      </div>
    </div>
  )
}
