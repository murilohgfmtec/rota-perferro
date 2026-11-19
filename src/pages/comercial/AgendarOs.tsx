import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { crmService, type OsAgendada } from '@/services/crm'
import DisponibilidadePorTecnico from '@/components/comercial/DisponibilidadePorTecnico'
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
  CalendarPlus,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ChevronLeft,
  UserX,
} from 'lucide-react'
import { toast } from 'sonner'

/**
 * Agendamento pelo vendedor.
 *
 * O caminho é o que ele faz na vida real: escolhe o cliente, confere os
 * aparelhos, olha quem está livre no dia, e só então marca. A validação é do
 * servidor — a tela só mostra o resultado.
 *
 * Regras que aparecem aqui e que não existiam no Rota:
 *  - o equipamento tem de ser do cliente escolhido;
 *  - a OS precisa de pelo menos 1 aparelho;
 *  - conflito de horário do mesmo técnico é avisado e pode ser confirmado.
 */

interface ClienteOpt {
  id: string
  name: string
  city: string
  document: string
}

interface EquipOpt {
  id: string
  code: string
  name: string
  type: string
  location_area: string
}

const TIPOS = [
  { valor: 'preventive', label: 'Manutenção preventiva' },
  { valor: 'corrective', label: 'Manutenção corretiva' },
  { valor: 'installation', label: 'Instalação' },
  { valor: 'inspection', label: 'Visita técnica / laudo' },
]

function hojeIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function AgendarOs() {
  const navigate = useNavigate()
  const [params] = useSearchParams()

  const [busca, setBusca] = useState('')
  const [clientes, setClientes] = useState<ClienteOpt[]>([])
  const [clienteId, setClienteId] = useState(params.get('cliente') || '')
  const [equipamentos, setEquipamentos] = useState<EquipOpt[]>([])
  const [selecionados, setSelecionados] = useState<string[]>([])
  const [tecnicos, setTecnicos] = useState<Array<{ id: string; nome: string }>>([])
  const [tecnicoId, setTecnicoId] = useState('')
  const [data, setData] = useState(hojeIso())
  const [hora, setHora] = useState('')
  const [tipo, setTipo] = useState('preventive')
  const [titulo, setTitulo] = useState('')
  const [observacoes, setObservacoes] = useState('')
  const [valor, setValor] = useState('')
  const [carregandoEquip, setCarregandoEquip] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [conflito, setConflito] = useState<{ os_numero: string; hora: string } | null>(null)
  const [criada, setCriada] = useState<OsAgendada | null>(null)

  const negociacaoId = params.get('negociacao') || undefined

  // Clientes: busca por nome ou documento, com teto de 20.
  useEffect(() => {
    let ativo = true
    const t = setTimeout(() => {
      const termo = busca.trim()
      const filtro = termo
        ? `(name ~ "${termo.replace(/"/g, '')}" || document ~ "${termo.replace(/"/g, '')}" || company_name ~ "${termo.replace(/"/g, '')}")`
        : ''
      pb.collection('clients')
        .getList<ClienteOpt>(1, 20, { filter: filtro, sort: 'name' })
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
  }, [busca])

  // Técnicos ativos.
  useEffect(() => {
    crmService
      .tecnicos()
      .then(setTecnicos)
      .catch(() => setTecnicos([]))
  }, [])

  // Equipamentos do cliente escolhido.
  useEffect(() => {
    if (!clienteId) {
      setEquipamentos([])
      setSelecionados([])
      return
    }
    let ativo = true
    setCarregandoEquip(true)
    pb.collection('equipments')
      .getFullList<EquipOpt>({
        filter: `client_id = "${clienteId}"`,
        sort: 'code',
      })
      .then((lista) => {
        if (!ativo) return
        setEquipamentos(lista)
        setSelecionados([])
      })
      .catch(() => {
        if (ativo) setEquipamentos([])
      })
      .finally(() => {
        if (ativo) setCarregandoEquip(false)
      })
    return () => {
      ativo = false
    }
  }, [clienteId])

  const cliente = useMemo(() => clientes.find((c) => c.id === clienteId), [clientes, clienteId])

  const podeEnviar = clienteId && selecionados.length > 0 && data && tipo && !enviando

  const alternarEquip = (id: string) => {
    setSelecionados((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }

  const enviar = async (forcar = false) => {
    if (!podeEnviar) return
    setEnviando(true)
    setConflito(null)
    if (!forcar) setCriada(null)

    const r = await crmService.agendar({
      client_id: clienteId,
      equipment_ids: selecionados,
      scheduled_date: data,
      scheduled_time: hora || undefined,
      technician_id: tecnicoId || undefined,
      service_type: tipo,
      title: titulo || undefined,
      description: observacoes || undefined,
      valor: valor ? Number(valor.replace(',', '.')) : undefined,
      negociacao_id: negociacaoId,
      forcar,
    })

    setEnviando(false)

    if (!r.ok) {
      if (r.conflito) {
        setConflito({ os_numero: r.conflito.os_numero, hora: r.conflito.hora })
      } else {
        toast.error(r.erro)
      }
      return
    }

    setCriada(r.os)
    toast.success(`OS ${r.os.numero} agendada.`)
  }

  // ---------- confirmada ----------
  if (criada) {
    return (
      <div className="space-y-4 max-w-xl">
        <Card className="bg-[#121926] border-emerald-700/40 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            <h1 className="text-base font-bold text-white">OS {criada.numero} agendada</h1>
          </div>
          <div className="text-[11px] text-slate-300 space-y-1">
            <p>
              <span className="text-slate-500">Cliente:</span> {criada.cliente}
            </p>
            <p>
              <span className="text-slate-500">Equipamento(s):</span>{' '}
              {criada.equipamentos.join(', ')}
            </p>
            <p>
              <span className="text-slate-500">Quando:</span>{' '}
              {new Date(criada.data + 'T12:00:00').toLocaleDateString('pt-BR')}
              {criada.hora ? ` às ${criada.hora}` : ' (sem horário)'}
            </p>
            {!tecnicoId && (
              <p className="text-amber-300 flex items-start gap-1.5 pt-1">
                <UserX className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                Sem técnico: a OS não aparece na lista de ninguém e não baixa estoque até alguém
                assumir.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              onClick={() => navigate(`/servicos/${criada.id}`)}
              className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold"
            >
              Abrir a OS
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setCriada(null)
                setSelecionados([])
                setHora('')
                setTitulo('')
                setObservacoes('')
                setValor('')
              }}
              className="border-slate-700 bg-slate-900 text-slate-300"
            >
              Agendar outra
            </Button>
            <Button
              variant="ghost"
              onClick={() => navigate('/comercial')}
              className="text-slate-400"
            >
              Voltar à agenda
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => navigate('/comercial')}
          className="text-slate-400 h-8 w-8"
          aria-label="Voltar"
        >
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <div>
          <h1 className="text-lg font-bold text-white flex items-center gap-2">
            <CalendarPlus className="w-5 h-5 text-[#81C64D]" />
            Agendar serviço
          </h1>
          <p className="text-[11px] text-slate-400">
            Escolha o cliente, confira o aparelho e veja quem está livre antes de marcar.
          </p>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {/* ---------- cliente e equipamento ---------- */}
        <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4 space-y-3">
          <h2 className="text-xs font-bold text-white">Cliente e aparelho</h2>

          <div className="space-y-1">
            <Label className="text-[11px] text-slate-400">Buscar cliente</Label>
            <Input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Nome, CNPJ ou nome fantasia"
              className="bg-slate-900 border-slate-700 text-xs text-white h-9"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] text-slate-400">Cliente</Label>
            <Select value={clienteId} onValueChange={setClienteId}>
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

          {clienteId && (
            <div className="space-y-1.5">
              <Label className="text-[11px] text-slate-400">
                Aparelho(s) que recebem o serviço
              </Label>
              {carregandoEquip ? (
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <Loader2 className="w-3 h-3 animate-spin" /> Carregando...
                </div>
              ) : equipamentos.length === 0 ? (
                <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-2 space-y-1.5">
                  <p className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    Este cliente não tem aparelho cadastrado — comum, o cadastro veio do sistema
                    antigo incompleto.
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigate(`/clientes/${clienteId}`)}
                    className="border-amber-500/40 text-amber-200 text-xs h-9 min-h-[36px] px-3"
                  >
                    Cadastrar o aparelho no cliente
                  </Button>
                </div>
              ) : (
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {equipamentos.map((eq) => {
                    const marcado = selecionados.includes(eq.id)
                    return (
                      <button
                        key={eq.id}
                        type="button"
                        onClick={() => alternarEquip(eq.id)}
                        role="checkbox"
                        aria-checked={marcado}
                        className={`w-full min-h-[44px] text-left px-2.5 py-2 rounded-lg border transition-colors ${
                          marcado
                            ? 'bg-[#81C64D]/15 border-[#81C64D]/50'
                            : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 pointer-events-none">
                          <span
                            className={`w-3.5 h-3.5 rounded border shrink-0 flex items-center justify-center ${
                              marcado ? 'bg-[#81C64D] border-[#81C64D]' : 'border-slate-600'
                            }`}
                          >
                            {marcado && <CheckCircle2 className="w-2.5 h-2.5 text-[#121926]" />}
                          </span>
                          <span className="flex-1 min-w-0">
                            <span className="block text-[11px] font-semibold text-white truncate">
                              {eq.code} · {eq.name}
                            </span>
                            <span className="block text-[10px] text-slate-400 truncate">
                              {[eq.type, eq.location_area].filter(Boolean).join(' · ') ||
                                'sem detalhe'}
                            </span>
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </Card>

        {/* ---------- quando e quem ---------- */}
        <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4 space-y-3">
          <h2 className="text-xs font-bold text-white">Quando e quem</h2>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-[11px] text-slate-400">Data</Label>
              <Input
                type="date"
                value={data}
                onChange={(e) => setData(e.target.value)}
                className="bg-slate-900 border-slate-700 text-xs text-white h-9"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-slate-400">Horário</Label>
              <Input
                type="time"
                value={hora}
                onChange={(e) => setHora(e.target.value)}
                className="bg-slate-900 border-slate-700 text-xs text-white h-9"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] text-slate-400">Técnico</Label>
            <Select value={tecnicoId} onValueChange={setTecnicoId}>
              <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-white h-9">
                <SelectValue placeholder="Escolha o técnico" />
              </SelectTrigger>
              <SelectContent>
                {tecnicos.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!tecnicoId && (
              <p className="text-[10px] text-amber-400 flex items-start gap-1 pt-0.5">
                <UserX className="w-3 h-3 shrink-0 mt-0.5" />
                Sem técnico a OS não aparece para ninguém e não baixa estoque.
              </p>
            )}
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] text-slate-400">Tipo de serviço</Label>
            <Select value={tipo} onValueChange={setTipo}>
              <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-white h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIPOS.map((t) => (
                  <SelectItem key={t.valor} value={t.valor}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-[11px] text-slate-400">Título (opcional)</Label>
              <Input
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ex.: Preventiva semestral"
                className="bg-slate-900 border-slate-700 text-xs text-white h-9"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-slate-400">Valor (opcional)</Label>
              <Input
                value={valor}
                onChange={(e) => setValor(e.target.value)}
                placeholder="0,00"
                className="bg-slate-900 border-slate-700 text-xs text-white h-9"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] text-slate-400">Observações para o técnico</Label>
            <Textarea
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              rows={2}
              placeholder="O que o técnico precisa saber antes de ir"
              className="bg-slate-900 border-slate-700 text-xs text-white resize-none"
            />
          </div>

          {conflito && (
            <div className="rounded-lg border border-rose-800/60 bg-rose-950/30 px-2.5 py-2 space-y-2">
              <p className="text-[11px] text-rose-200 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                O técnico escolhido já tem a OS <strong>{conflito.os_numero}</strong> às{' '}
                {conflito.hora}. Agendar assim mesmo?
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => enviar(true)}
                  disabled={enviando}
                  className="bg-rose-600 hover:bg-rose-500 text-white text-xs h-9 min-h-[36px] px-3"
                >
                  Sim, agendar no mesmo horário
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setConflito(null)}
                  className="text-slate-400 text-xs h-9 min-h-[36px] px-3"
                >
                  Escolher outro horário
                </Button>
              </div>
            </div>
          )}

          <Button
            onClick={() => enviar(false)}
            disabled={!podeEnviar}
            className="w-full bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold h-10"
          >
            {enviando ? (
              <>
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Agendando...
              </>
            ) : (
              <>
                <CalendarPlus className="w-4 h-4 mr-1.5" /> Agendar OS
              </>
            )}
          </Button>
          {!podeEnviar && !enviando && (
            <p className="text-[10px] text-slate-500 text-center">
              Preencha cliente, aparelho, data e tipo de serviço.
            </p>
          )}
        </Card>
      </div>

      {/* ---------- quem está livre ---------- */}
      {data && (
        <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-bold text-white">Quem está livre neste dia</h2>
            <span className="text-[10px] text-slate-500">toque em Agendar para usar o horário</span>
          </div>
          <DisponibilidadePorTecnico
            data={data}
            onEscolherHorario={(h, tecnicoDoHorario) => {
              setHora(h)
              if (tecnicoDoHorario && !tecnicoId) setTecnicoId(tecnicoDoHorario)
              toast.info(`Horário ${h} selecionado.`)
            }}
          />
        </Card>
      )}
    </div>
  )
}
