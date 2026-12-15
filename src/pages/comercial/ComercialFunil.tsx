import { useEffect, useMemo, useState } from 'react'
// `React.DragEvent` é usado nos tipos do arrastar; sem a importação de tipo o
// build reclama de "Cannot find namespace 'React'".
import type React from 'react'
import { useNavigate } from 'react-router-dom'
import { crmService, type EtapaFunil, type Negociacao } from '@/services/crm'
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
  Loader2,
  AlertTriangle,
  User,
  Clock,
  Search,
  X,
  CheckCircle2,
  ArrowRight,
  FileText,
  FileSpreadsheet,
  Handshake,
  Phone,
} from 'lucide-react'
import { toast } from 'sonner'
import pb from '@/lib/pocketbase/client'

/**
 * Funil de vendas.
 *
 * Mesma ideia do funil do RD Station, mas com o que ele não tem: a negociação
 * carrega o CLIENTE do Rota e, quando ganha, pode gerar a OS direto.
 *
 * Duas decisões de tela:
 *  - No desktop é Kanban com colunas por etapa. No celular vira lista por
 *    etapa — arrastar cartão em 390 px não funciona, e a linha inteira é botão.
 *  - Mover de etapa abre um seletor; arrastar fica para quando houver mouse.
 *    Preferi o seletor porque funciona em qualquer aparelho e não exige
 *    precisão de mira.
 */

/**
 * Uma cor por etapa — 10 etapas, 10 cores.
 *
 * Antes eram 4 cores repetidas, com a ideia de que a cor significaria FASE
 * (azul = início, âmbar = meio, verde = fim). Não funciona: quatro colunas
 * verdes seguidas são indistinguíveis de relance, e o vendedor não consegue
 * dizer em que coluna está olhando a cor. O dono apontou em 24/11/2026.
 *
 * A progressão é intencional, não arco-íris:
 *   frio (cinza/azul/ciano) → aprofunda (índigo/violeta/fúcsia)
 *   → fecha (verde) → encerra (verde-água) → perdeu (rosa apagado)
 * Quanto mais perto de fechar, mais quente. Se uma etapa nova aparecer sem cor
 * conhecida, cai no azul — nunca quebra a tela.
 *
 * REGRA QUE VALE PARA O RESTO DO SISTEMA: vermelho não é cor de etapa. É a
 * cor do atraso e do erro; uma etapa vermelha pareceria problema. Por isso
 * "Perdido" usa rosa (rose), que é encerramento, não alerta.
 */
/**
 * Cores de etapa com MATIZ BEM SEPARADO.
 *
 * Aprendido na segunda reclamação do dono (24/11/2026): "azul, roxo e verde
 * ficaram praticamente a mesma cor, evite tons pouco diferentes".
 *
 * Erro que cometi antes: usei matizes VIZINHOS (azul→ciano→índigo→violeta e
 * esmeralda→verde→verde-água). Valores diferentes no banco, mancha igual no
 * olho — em ponto de 8 px não há distinção.
 *
 * Regra agora: cada etapa numa família de matiz distinta. No máximo duas
 * etapas da mesma família, e a segunda MUITO mais escura (nunca dois tons
 * próximos). Vermelho segue fora: é cor de atraso e erro no resto do sistema.
 */
const CORES: Record<string, { dot: string; borda: string; fundo: string }> = {
  slate: { dot: 'bg-slate-300', borda: 'border-slate-500/40', fundo: 'bg-slate-500/10' },
  blue: { dot: 'bg-blue-500', borda: 'border-blue-500/40', fundo: 'bg-blue-500/10' },
  yellow: { dot: 'bg-yellow-400', borda: 'border-yellow-500/40', fundo: 'bg-yellow-500/10' },
  orange: { dot: 'bg-orange-500', borda: 'border-orange-500/40', fundo: 'bg-orange-500/10' },
  pink: { dot: 'bg-pink-500', borda: 'border-pink-500/40', fundo: 'bg-pink-500/10' },
  purple: { dot: 'bg-purple-500', borda: 'border-purple-500/40', fundo: 'bg-purple-500/10' },
  green: { dot: 'bg-green-500', borda: 'border-green-500/40', fundo: 'bg-green-500/10' },
  cyan: { dot: 'bg-cyan-400', borda: 'border-cyan-500/40', fundo: 'bg-cyan-500/10' },
  // 2ª vez da família, em tom MUITO mais escuro.
  'green-dark': {
    dot: 'bg-green-800',
    borda: 'border-green-800/50',
    fundo: 'bg-green-900/40',
  },
  'slate-dark': {
    dot: 'bg-slate-700',
    borda: 'border-slate-700/60',
    fundo: 'bg-slate-800/50',
  },
  // Compatibilidade com relatórios e telas antigas que ainda gravem estes nomes.
  sky: { dot: 'bg-blue-500', borda: 'border-blue-500/40', fundo: 'bg-blue-500/10' },
  amber: { dot: 'bg-yellow-400', borda: 'border-yellow-500/40', fundo: 'bg-yellow-500/10' },
  emerald: { dot: 'bg-green-500', borda: 'border-green-500/40', fundo: 'bg-green-500/10' },
  teal: { dot: 'bg-cyan-400', borda: 'border-cyan-500/40', fundo: 'bg-cyan-500/10' },
  rose: { dot: 'bg-slate-700', borda: 'border-slate-700/60', fundo: 'bg-slate-800/50' },
  violet: { dot: 'bg-purple-500', borda: 'border-purple-500/40', fundo: 'bg-purple-500/10' },
  indigo: { dot: 'bg-blue-500', borda: 'border-blue-500/40', fundo: 'bg-blue-500/10' },
  fuchsia: { dot: 'bg-pink-500', borda: 'border-pink-500/40', fundo: 'bg-pink-500/10' },
}

function cor(nome: string) {
  return CORES[nome] || CORES.sky
}

function diasParado(iso: string): number {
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
  /**
   * REVENDEDOR NA NEGOCIAÇÃO (pedido do dono, 07/12/2026).
   *
   * O parceiro é definido no primeiro contato, não na hora do orçamento —
   * antes só dava para escolher dentro do orçamento, quando o negócio já
   * estava no funil. Aqui ele entra desde a criação.
   */
  const [fRevendedor, setFRevendedor] = useState('')
  const [revendedores, setRevendedores] = useState<
    Array<{ id: string; nome: string; cidade?: string; ativo?: boolean }>
  >([])
  const [salvando, setSalvando] = useState(false)

  // modal de mover
  // ---------- arrastar e soltar ----------
  //
  // PEDIDO DO DONO (19/11/2026): mover a negociação arrastando com o mouse,
  // não só pelo botão. Uso o drag-and-drop nativo do navegador porque:
  //  - não exige biblioteca extra (o bundle já é grande);
  //  - funciona no desktop, que é onde há mouse;
  //  - no celular o botão "Mover" continua sendo o caminho — arrastar com o
  //    dedo em coluna que rola na horizontal briga com o gesto de rolagem.
  const [arrastandoId, setArrastandoId] = useState<string | null>(null)
  const [colunaAlvo, setColunaAlvo] = useState<string | null>(null)
  const [moverNeg, setMoverNeg] = useState<Negociacao | null>(null)
  const [moverEtapa, setMoverEtapa] = useState('')
  const [moverMotivo, setMoverMotivo] = useState('')
  const [moverTexto, setMoverTexto] = useState('')
  const [movendo, setMovendo] = useState(false)

  const carregar = () => {
    setCarregando(true)
    setErro('')
    Promise.all([
      crmService.etapas(),
      crmService.negociacoes(),
      crmService.motivosPerda(),
      // Revendedores: falha aqui não pode derrubar o funil (parceiro é opcional).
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
      .catch((e: Error) => setErro(e.message))
      .finally(() => setCarregando(false))
  }

  useEffect(() => {
    carregar()
  }, [])

  // busca de cliente no modal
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
      if (!mostrarFinalizadas && n.status !== 'aberta') return false
      if (!termo) return true
      return (
        n.titulo.toLowerCase().includes(termo) ||
        n.cliente.toLowerCase().includes(termo) ||
        (n.contato_nome || '').toLowerCase().includes(termo)
      )
    })
  }, [negociacoes, busca, mostrarFinalizadas])

  const porEtapa = (etapaId: string) => filtradas.filter((n) => n.etapa_id === etapaId)

  const totalEmJogo = filtradas
    .filter((n) => n.status === 'aberta')
    .reduce((s, n) => s + (n.valor || 0), 0)

  const criar = async () => {
    if (!fTitulo.trim()) {
      toast.error('Dê um título à negociação.')
      return
    }
    if (!fCliente) {
      toast.error('Escolha o cliente.')
      return
    }
    setSalvando(true)
    const r = await crmService.criarNegociacao({
      titulo: fTitulo.trim(),
      client_id: fCliente,
      valor: fValor ? Number(fValor.replace(',', '.')) : undefined,
      tipo_servico: fTipo,
      contato_nome: fContato || undefined,
      contato_telefone: fTelefone || undefined,
      descricao: fDesc || undefined,
      revendedor_id: fRevendedor || undefined,
    })
    setSalvando(false)
    if (!r.ok) {
      toast.error(r.erro || 'Não foi possível criar.')
      return
    }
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
  }

  const confirmarMover = async () => {
    if (!moverNeg || !moverEtapa) return
    setMovendo(true)
    const r = await crmService.moverNegociacao(moverNeg.id, moverEtapa, {
      motivo_perda_id: moverMotivo || undefined,
      motivo_perda_texto: moverTexto || undefined,
    })
    setMovendo(false)
    if (!r.ok) {
      toast.error(r.erro || 'Não foi possível mover.')
      return
    }
    toast.success('Negociação movida.')
    setMoverNeg(null)
    setMoverEtapa('')
    setMoverMotivo('')
    setMoverTexto('')
    carregar()
  }

  const etapaDestino = etapas.find((e) => e.id === moverEtapa)

  /** Soltou o cartão numa coluna: abre o mesmo fluxo do botão "Mover". */
  const soltarNaEtapa = async (negId: string, etapaId: string) => {
    setArrastandoId(null)
    setColunaAlvo(null)
    const neg = negociacoes.find((n) => n.id === negId)
    if (!neg || neg.etapa_id === etapaId) return
    const etapa = etapas.find((e) => e.id === etapaId)
    if (!etapa) return

    // Perder exige motivo: nesse caso abre o modal em vez de mover direto,
    // senão o arrasto burlaria a regra do motivo de perda.
    if (etapa.eh_perdido) {
      setMoverNeg(neg)
      setMoverEtapa(etapaId)
      return
    }

    // Movimento otimista: o cartão muda de coluna na hora. Se o servidor
    // recusar, a lista recarrega e ele volta para o lugar certo.
    setNegociacoes((atual) =>
      atual.map((n) => (n.id === negId ? { ...n, etapa_id: etapaId, etapa: etapa.nome } : n)),
    )
    const r = await crmService.moverNegociacao(neg.id, etapaId)
    if (!r.ok) {
      toast.error(r.erro || 'Não foi possível mover.')
      carregar()
      return
    }
    toast.success(`${neg.titulo} → ${etapa.nome}`)
    carregar()
  }

  return (
    <div className="space-y-4">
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
          {/* ---------- Kanban (desktop) ---------- */}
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
                    const id = ev.dataTransfer.getData('text/plain') || arrastandoId
                    if (id) void soltarNaEtapa(id, etapa.id)
                  }}
                  className={`w-[260px] shrink-0 flex flex-col rounded-xl border transition-colors ${
                    colunaAlvo === etapa.id
                      ? 'border-[#81C64D] bg-[#16261a] ring-1 ring-[#81C64D]/40'
                      : 'border-slate-800 bg-[#0f1624]'
                  }`}
                >
                  <div className="px-3 py-2 border-b border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${c.dot}`} />
                      <span className="text-[11px] font-bold text-white truncate">
                        {etapa.nome}
                      </span>
                      <span className="text-[10px] text-slate-500 ml-auto shrink-0">
                        {lista.length}
                      </span>
                    </div>
                    {soma > 0 && (
                      <div className="text-[10px] text-slate-400 mt-0.5">{moeda(soma)}</div>
                    )}
                  </div>
                  <div className="p-2 space-y-2 flex-1 min-h-[120px] max-h-[62vh] overflow-y-auto">
                    {lista.length === 0 && (
                      <p className="text-[10px] text-slate-600 px-1 py-2">Vazio</p>
                    )}
                    {lista.map((n) => (
                      <CartaoNegociacao
                        key={n.id}
                        neg={n}
                        etapa={etapa}
                        arrastando={arrastandoId === n.id}
                        onArrastarInicio={(ev) => {
                          // text/plain é o que o navegador entrega no drop e
                          // funciona mesmo com a página mudando.
                          ev.dataTransfer.setData('text/plain', n.id)
                          ev.dataTransfer.effectAllowed = 'move'
                          setArrastandoId(n.id)
                        }}
                        onArrastarFim={() => {
                          setArrastandoId(null)
                          setColunaAlvo(null)
                        }}
                        onAbrir={() => navigate(`/comercial/negociacao/${n.id}`)}
                        onMover={() => {
                          setMoverNeg(n)
                          setMoverEtapa('')
                        }}
                        onOrcamento={() => navigate(`/comercial/negociacao/${n.id}/orcamento`)}
                      />
                    ))}
                  </div>
                </div>
              )
            })}
          </div>

          {/* ---------- Lista por etapa (celular) ---------- */}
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
                        onMover={() => {
                          setMoverNeg(n)
                          setMoverEtapa('')
                        }}
                        // No celular o atalho de orçamento também é necessário:
                        // o vendedor em campo é quem mais monta orçamento. Antes
                        // o cartão mobile não recebia esta ação e o botão sumia.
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

      {/* ---------- modal: nova negociação ---------- */}
      <Dialog open={novaAberta} onOpenChange={setNovaAberta}>
        <DialogContent className="bg-[#121926] border-slate-800 text-white max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">Nova negociação</DialogTitle>
          </DialogHeader>
          <div className="space-y-2.5">
            <div className="space-y-1">
              <Label className="text-[11px] text-slate-400">O que está sendo vendido</Label>
              <Input
                value={fTitulo}
                onChange={(e) => setFTitulo(e.target.value)}
                placeholder="Ex.: Preventiva semestral 3 aparelhos"
                className="bg-slate-900 border-slate-700 text-xs text-white h-9"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] text-slate-400">Cliente</Label>
              <Input
                value={buscaCliente}
                onChange={(e) => setBuscaCliente(e.target.value)}
                placeholder="Buscar por nome ou CNPJ"
                className="bg-slate-900 border-slate-700 text-xs text-white h-9"
              />
              <Select value={fCliente} onValueChange={setFCliente}>
                <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-white h-9">
                  <SelectValue placeholder="Escolha o cliente" />
                </SelectTrigger>
                <SelectContent>
                  {clientes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                      {c.city ? ` — ${c.city}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px] text-slate-400">Valor estimado</Label>
                <Input
                  value={fValor}
                  onChange={(e) => setFValor(e.target.value)}
                  placeholder="0,00"
                  className="bg-slate-900 border-slate-700 text-xs text-white h-9"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-slate-400">Tipo</Label>
                <Select value={fTipo} onValueChange={setFTipo}>
                  <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-white h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="preventiva">Preventiva</SelectItem>
                    <SelectItem value="corretiva">Corretiva</SelectItem>
                    <SelectItem value="instalacao">Instalação</SelectItem>
                    <SelectItem value="laudo">Visita / laudo</SelectItem>
                    <SelectItem value="peca">Peça</SelectItem>
                    <SelectItem value="contrato">Contrato</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/*
              REVENDEDOR / PARCEIRO (pedido do dono, 07/12/2026).
              Opcional, com "Venda direta" como padrão: a maioria dos negócios
              não passa por parceiro, e obrigar a escolher faria o vendedor
              marcar qualquer coisa só para sair da tela.
              A lista vem do cadastro de Parceiros, já sem os inativos.
            */}
            <div className="space-y-1">
              <Label className="text-[11px] text-slate-400">Revendedor / parceiro</Label>
              <Select
                value={fRevendedor || 'direto'}
                onValueChange={(v) => setFRevendedor(v === 'direto' ? '' : v)}
              >
                <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-white h-9">
                  <SelectValue placeholder="Venda direta" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="direto">Venda direta (sem parceiro)</SelectItem>
                  {revendedores.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.nome}
                      {r.cidade ? ` — ${r.cidade}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {revendedores.length === 0 && (
                <p className="text-[10px] text-slate-500">
                  Nenhum parceiro ativo cadastrado em Comercial › Parceiros.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px] text-slate-400">Contato</Label>
                <Input
                  value={fContato}
                  onChange={(e) => setFContato(e.target.value)}
                  placeholder="Quem atende"
                  className="bg-slate-900 border-slate-700 text-xs text-white h-9"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] text-slate-400">Telefone</Label>
                <Input
                  value={fTelefone}
                  onChange={(e) => setFTelefone(e.target.value)}
                  placeholder="(44) 99999-9999"
                  className="bg-slate-900 border-slate-700 text-xs text-white h-9"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] text-slate-400">Observação</Label>
              <Textarea
                value={fDesc}
                onChange={(e) => setFDesc(e.target.value)}
                rows={2}
                className="bg-slate-900 border-slate-700 text-xs text-white resize-none"
              />
            </div>

            <Button
              onClick={criar}
              disabled={salvando}
              className="w-full bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold h-9"
            >
              {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Criar negociação'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ---------- modal: mover de etapa ---------- */}
      <Dialog open={!!moverNeg} onOpenChange={(v) => !v && setMoverNeg(null)}>
        <DialogContent className="bg-[#121926] border-slate-800 text-white max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm">Mover negociação</DialogTitle>
          </DialogHeader>
          {moverNeg && (
            <div className="space-y-3">
              <div className="text-[11px] text-slate-300">
                <p className="font-semibold">{moverNeg.titulo}</p>
                <p className="text-slate-500">
                  {moverNeg.cliente} · etapa atual: {moverNeg.etapa}
                </p>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] text-slate-400">Mover para</Label>
                <Select value={moverEtapa} onValueChange={setMoverEtapa}>
                  <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-white h-9">
                    <SelectValue placeholder="Escolha a etapa" />
                  </SelectTrigger>
                  <SelectContent>
                    {etapas
                      .filter((e) => e.id !== moverNeg.etapa_id)
                      .map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.nome}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Perder exige motivo — o relatório depende disso. */}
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

              {etapaDestino?.eh_ganho && (
                <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-2.5 py-2 flex items-start gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  Ao ganhar, você poderá criar a OS direto da negociação.
                </div>
              )}

              <Button
                onClick={confirmarMover}
                disabled={!moverEtapa || movendo}
                className="w-full bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold h-9"
              >
                {movendo ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Mover'}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CartaoNegociacao({
  neg,
  etapa,
  onAbrir,
  onMover,
  onOrcamento,
  arrastando,
  onArrastarInicio,
  onArrastarFim,
}: {
  neg: Negociacao
  etapa: EtapaFunil
  onAbrir: () => void
  onMover: () => void
  onOrcamento?: () => void
  /** Arrastar com o mouse: o pedido do dono em 19/11/2026. */
  arrastando?: boolean
  onArrastarInicio?: (ev: React.DragEvent) => void
  onArrastarFim?: () => void
}) {
  /**
   * DIAS DESDE QUE O ORÇAMENTO FOI GERADO (dono, 15/12/2026).
   *
   * O QUE EXISTIA: o cartão mostrava "12 dias sem contato" quando passava do
   * `dias_alerta` da etapa. Duas coisas estavam erradas:
   *   1. O número era fixo da etapa (12), não a idade real do orçamento — o
   *      cartão dizia "12 dias" no 13º, no 40º, sempre 12.
   *   2. Só APARECIA depois do limite. Antes disso o vendedor não tinha pista
   *      nenhuma de há quanto tempo o orçamento estava parado.
   *
   * AGORA: conta os dias desde a CRIAÇÃO do orçamento, aparece sempre, e a cor
   * muda por tempo:
   *   - até 30 dias: âmbar (atenção)
   *   - 31 dias ou mais: vermelho (esfriou — ligar hoje)
   *
   * O que conta é a data do ORÇAMENTO (`proposta_criada_em`), não a última
   * interação: o dono quer saber a idade do documento na mão do cliente.
   * Enquanto a rota não devolve essa data, cai para a última interação — que é
   * o mais próximo que existe hoje.
   */
  const dias = diasParado(neg.proposta_criada_em || neg.ultima_interacao || neg.updated)
  const diasVermelho = dias >= 31
  const c = cor(etapa.cor)

  return (
    <div
      // draggable no cartão inteiro: segurar em qualquer parte dele arrasta.
      // O cursor "grab" avisa que é arrastável, sem precisar explicar.
      draggable={!!onArrastarInicio}
      onDragStart={onArrastarInicio}
      onDragEnd={onArrastarFim}
      className={`rounded-lg border bg-slate-900/70 p-2 space-y-1.5 ${
        diasVermelho && neg.status === 'aberta' ? 'border-rose-600/60' : 'border-slate-800'
      } ${arrastando ? 'opacity-40' : ''} ${
        onArrastarInicio ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
    >
      {/* O cartão INTEIRO é um botão de abrir. A borda esquerda verde e o
          "Abrir negociação" embaixo são a pista visual: antes o cartão só
          mostrava "Mover etapa", e quem chegava no funil não descobria que
          era ali que se abria a negociação — e portanto não achava o
          orçamento. */}
      <button
        type="button"
        onClick={onAbrir}
        className="w-full text-left border-l-2 border-l-[#81C64D] pl-1.5 -ml-0.5 hover:bg-slate-800/40 rounded-r transition-colors"
        title="Abrir a negociação"
      >
        <div className="text-[11px] font-semibold text-white leading-tight line-clamp-2">
          {neg.titulo}
        </div>
        <div className="text-[10px] text-slate-400 truncate">{neg.cliente || 'sem cliente'}</div>
        {/*
          CONTATO DO ORÇAMENTO (dono, 15/12/2026).

          Aparece só quando foi PREENCHIDO no orçamento — a regra do dono vale
          aqui também: sem dado, nada é mostrado. É o nome e o telefone de quem
          atende do lado do cliente, que muitas vezes não é o dono do
          estabelecimento. Serve para o vendedor ligar sem abrir o documento.
        */}
        {neg.contato_nome || neg.contato_telefone ? (
          <div
            className="text-[9px] text-sky-300/90 flex items-center gap-1 truncate"
            title={[neg.contato_nome, neg.contato_telefone].filter(Boolean).join(' · ') || ''}
          >
            <Phone className="w-2.5 h-2.5 shrink-0" />
            <span className="truncate">
              {[neg.contato_nome, neg.contato_telefone].filter(Boolean).join(' · ')}
            </span>
          </div>
        ) : null}
        {/*
          LINHA DO PARCEIRO E DO RESPONSÁVEL (pedido do dono, 07/12/2026).

          "Precisa mostrar o nome do revendedor quando tiver também junto com o
          usuário que criou a negociação, para ajudar na visualização sem
          precisar abrir o orçamento."

          O parceiro fica AO LADO do responsável, não numa linha solta acima:
          são as duas pessoas do negócio — quem cuida e por quem passa. Antes o
          cartão mostrava só "Regis" e, quando havia parceiro, ele ficava numa
          linha extra que empurrava o valor para baixo, sem relação visual com
          o resto.

          O NOME VEM DO CARTÃO MESMO QUE ESTEJA SÓ NO ORÇAMENTO: a rota resolve
          o fallback (ver crm_negociacoes.js). Quem olha o funil não precisa
          abrir nada.
        */}
        <div className="flex items-center justify-between gap-1 mt-1">
          <span className="text-[11px] font-bold text-[#81C64D]">{moeda(neg.valor)}</span>
          <div className="flex items-center gap-1.5 min-w-0">
            {neg.revendedor && (
              <span
                className="text-[9px] text-violet-300 flex items-center gap-0.5 truncate"
                title={`Revendedor: ${neg.revendedor}`}
              >
                <Handshake className="w-2.5 h-2.5 shrink-0" />
                {neg.revendedor.split(' ')[0]}
              </span>
            )}
            {neg.responsavel && (
              <span
                className="text-[9px] text-slate-500 flex items-center gap-0.5 truncate"
                title={`Responsável: ${neg.responsavel}`}
              >
                <User className="w-2.5 h-2.5 shrink-0" />
                {neg.responsavel.split(' ')[0]}
              </span>
            )}
          </div>
        </div>
        {/*
          CONTADOR DE DIAS — SEMPRE VISÍVEL (ver `dias` acima).
          Âmbar até 30 dias, vermelho a partir de 31. Só cartão ABERTO conta:
          ganho ou perdido já saiu do trabalho do vendedor, e um alerta ali é
          ruído.
        */}
        {dias > 0 && neg.status === 'aberta' && (
          <div
            className={`text-[9px] flex items-center gap-1 pt-0.5 ${
              diasVermelho ? 'text-rose-300 font-semibold' : 'text-amber-300'
            }`}
            title={
              'Orçamento gerado há ' +
              dias +
              (dias === 1 ? ' dia' : ' dias') +
              (diasVermelho ? ' — mais de 30 dias: ligar hoje.' : '.')
            }
          >
            <Clock className="w-2.5 h-2.5" />
            {dias} {dias === 1 ? 'dia' : 'dias'} desde o orçamento
          </div>
        )}
      </button>

      {/* Duas ações explícitas. "Abrir" leva ao dossiê (histórico, tarefas,
          orçamento e OS); "Mover etapa" muda de coluna. Antes havia só a
          segunda, e a primeira ficava invisível. */}
      {/* Alvos de toque: 36px de altura minima.
          O teste de celular mediu estes botoes em 24 px no telefone — metade do
          que o dedo acerta sem errar. Sao as acoes principais do cartao, e o
          vendedor opera isso em pe, com o celular numa mao. */}
      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          onClick={onAbrir}
          className="flex items-center justify-center gap-1 text-[10px] font-semibold rounded py-1.5 min-h-[36px] bg-[#81C64D] text-[#121926] hover:bg-[#72b442]"
        >
          <FileText className="w-3 h-3" />
          Abrir
        </button>
        <button
          type="button"
          onClick={onMover}
          className={`flex items-center justify-center gap-1 text-[10px] font-semibold rounded py-1.5 min-h-[36px] border ${c.borda} ${c.fundo} text-slate-300 hover:text-white`}
        >
          <ArrowRight className="w-3 h-3" />
          Mover
        </button>
      </div>

      {/* Atalho direto ao orçamento: é a ação mais usada na venda, e antes
          exigia abrir a negociação para descobrir o botão. */}
      {onOrcamento && (
        <button
          type="button"
          onClick={onOrcamento}
          className="w-full flex items-center justify-center gap-1 text-[10px] font-semibold rounded py-1.5 min-h-[36px] border border-slate-700 text-slate-300 hover:text-[#81C64D] hover:border-[#81C64D]/40"
        >
          <FileSpreadsheet className="w-3 h-3" />
          Orçamento
        </button>
      )}
    </div>
  )
}
