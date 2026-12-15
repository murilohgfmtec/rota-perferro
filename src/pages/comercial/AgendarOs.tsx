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
  CalendarClock,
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
 *
 *  - CONFLITO DE HORÁRIO: o servidor responde 409 com o número da OS que já
 *    está no horário. A tela mostra e o vendedor decide se força.
 *  - FILA DE UM SERVIÇO POR DIA (15/12/2026): o dono pediu "apenas um serviço
 *    independente do tipo em um único dia", com instalação reservando o dia
 *    seguinte, e "nunca coloque OS nova na frente de OS já agendada". Quem
 *    decide a data é o servidor, em `os_regras.js` — a tela NÃO recalcula, só
 *    mostra a data que voltou gravada.
 */
interface ClienteOpt {
  id: string
  name: string
  document?: string
  company_name?: string
}

interface EquipOpt {
  id: string
  code: string
  brand?: string
  model?: string
}

/** Data ISO (AAAA-MM-DD) em formato brasileiro, sem fuso atrapalhando. */
function formatarData(iso?: string): string {
  if (!iso) return '—'
  return new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR')
}

function hojeIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const TIPOS = [
  { valor: 'preventive', label: 'Preventiva' },
  { valor: 'corrective', label: 'Corretiva' },
  { valor: 'installation', label: 'Instalação' },
  { valor: 'inspection', label: 'Vistoria / Laudo' },
]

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
    /**
     * A FILA PODE TER MUDADO A DATA (15/12/2026). O servidor devolve a data que
     * ficou gravada em `r.os.data` e, quando ela difere da pedida, explica em
     * `aviso_data`. Sem isso a tela diria "agendada para 16/12" com o registro
     * em 22/12 e o vendedor avisaria o cliente do dia errado.
     */
    if (r.aviso_data) {
      toast.warning(r.aviso_data, { duration: 12000 })
    } else {
      toast.success(`OS ${r.os.numero} agendada para ${formatarData(r.os.data)}.`)
    }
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
              <span className="text-slate-500">Quando:</span> {formatarData(criada.data)}
              {criada.hora ? ` às ${criada.hora}` : ' (sem horário)'}
            </p>
            {/*
              A FILA DE UM SERVIÇO POR DIA (15/12/2026).
              Quando a data pedida não estava livre, o servidor colocou a OS no
              fim da fila. Aqui fica explícito, em vez de a pessoa descobrir
              depois que o cliente foi avisado do dia errado.
            */}
            {criada.data_pedida && criada.data_pedida !== criada.data && (
              <p className="text-amber-300 flex items-start gap-1.5 pt-1">
                <CalendarClock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                Você pediu {formatarData(criada.data_pedida)}. Como já havia serviço nesse dia na
                fila, a OS entrou no próximo dia livre: {formatarData(criada.data)}.
              </p>
            )}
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
              className="border-slate-700 text-slate-200"
            >
              Agendar outra
            </Button>
            <Button
              variant="ghost"
              onClick={() => navigate('/comercial')}
              className="text-slate-300"
            >
              Voltar à agenda
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  // ---------- formulário ----------
  return (
    <div className="space-y-4 max-w-2xl">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/comercial')}
          className="text-slate-300"
        >
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <CalendarPlus className="w-5 h-5 text-[#81C64D]" />
        <h1 className="text-base font-bold text-white">Agendar OS</h1>
      </div>

      <Card className="bg-[#121926] border-slate-800 p-4 space-y-4">
        {/* cliente */}
        <div className="space-y-1.5">
          <Label className="text-xs text-slate-300">Cliente</Label>
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome ou CNPJ/CPF"
            className="bg-slate-900 border-slate-700 text-xs text-slate-200"
          />
          <Select value={clienteId} onValueChange={setClienteId}>
            <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-slate-200">
              <SelectValue placeholder="Escolha o cliente" />
            </SelectTrigger>
            <SelectContent>
              {clientes.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                  {c.document ? ` — ${c.document}` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* equipamentos */}
        {clienteId && (
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">
              Equipamento(s){' '}
              <span className="text-[10px] text-slate-500">
                {equipamentos.length} aparelho(s) do cliente
              </span>
            </Label>
            {carregandoEquip ? (
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando aparelhos...
              </div>
            ) : equipamentos.length === 0 ? (
              <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2">
                Este cliente não tem aparelho cadastrado. Cadastre o equipamento antes de agendar.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {equipamentos.map((eq) => (
                  <label
                    key={eq.id}
                    className="flex items-center gap-2 min-h-[44px] px-3 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selecionados.includes(eq.id)}
                      onChange={() => alternarEquip(eq.id)}
                      className="w-4 h-4 accent-[#81C64D]"
                    />
                    <span className="truncate">
                      {eq.code} {eq.brand ? `· ${eq.brand}` : ''} {eq.model ? `· ${eq.model}` : ''}
                    </span>
                  </label>
                ))}
              </div>
            )}
            {cliente && (
              <p className="text-[10px] text-slate-500">
                Serviço para {selecionados.length} aparelho(s) de {cliente.name}.
              </p>
            )}
          </div>
        )}

        {/* tipo + técnico */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Tipo de serviço</Label>
            <Select value={tipo} onValueChange={setTipo}>
              <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-slate-200">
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
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Técnico</Label>
            <Select value={tecnicoId} onValueChange={setTecnicoId}>
              <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-slate-200">
                <SelectValue placeholder="Sem técnico" />
              </SelectTrigger>
              <SelectContent>
                {tecnicos.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/*
              POR QUE O TÉCNICO IMPORTA NA FILA (15/12/2026): a fila é POR
              TÉCNICO. Sem técnico, a OS disputa a agenda da empresa inteira e
              vai para o fim da fila geral — que é o comportamento correto, mas
              costuma ser bem mais para a frente.
            */}
            <p className="text-[10px] text-slate-500">
              {tecnicoId
                ? 'A fila deste técnico manda: 1 serviço por dia.'
                : 'Sem técnico a OS entra na fila geral da empresa, que costuma ser mais longa.'}
            </p>
          </div>
        </div>

        {/* data + hora */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Data pretendida</Label>
            <Input
              type="date"
              value={data}
              min={hojeIso()}
              onChange={(e) => setData(e.target.value)}
              className="bg-slate-900 border-slate-700 text-xs text-slate-200"
            />
            {/*
              O QUE ESTA DATA SIGNIFICA AGORA: é o ponto de partida, não a
              garantia. Se o dia já tiver serviço na fila do técnico, o servidor
              leva a OS para o próximo dia livre — e a tela avisa com a data que
              ficou gravada.
            */}
            <p className="text-[10px] text-slate-500">
              1 serviço por dia. Se este dia já estiver ocupado, a OS vai para o próximo livre.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-slate-300">Horário (opcional)</Label>
            <Input
              type="time"
              value={hora}
              onChange={(e) => setHora(e.target.value)}
              className="bg-slate-900 border-slate-700 text-xs text-slate-200"
            />
            <p className="text-[10px] text-slate-500">Em branco, entra 08:00 (primeiro período).</p>
          </div>
        </div>

        {/* disponibilidade */}
        <DisponibilidadePorTecnico data={data} hora={hora} tecnicoId={tecnicoId} />

        {/* título / obs / valor */}
        <div className="space-y-1.5">
          <Label className="text-xs text-slate-300">Título</Label>
          <Input
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder="Serviço agendado pelo comercial"
            className="bg-slate-900 border-slate-700 text-xs text-slate-200"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-slate-300">Observações</Label>
          <Textarea
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            rows={3}
            className="bg-slate-900 border-slate-700 text-xs text-slate-200"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs text-slate-300">Valor (opcional)</Label>
          <Input
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder="0,00"
            className="bg-slate-900 border-slate-700 text-xs text-slate-200"
          />
        </div>

        {/* conflito */}
        {conflito && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
            <p className="text-[11px] text-amber-200 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              O técnico já tem a OS {conflito.os_numero} às {conflito.hora}. Confirme para agendar
              assim mesmo.
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() => enviar(true)}
                className="bg-amber-500 text-[#121926]"
              >
                Agendar assim mesmo
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setConflito(null)}
                className="text-slate-300"
              >
                Cancelar
              </Button>
            </div>
          </div>
        )}

        <Button
          onClick={() => enviar(false)}
          disabled={!podeEnviar}
          className="w-full bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold"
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
      </Card>
    </div>
  )
}
