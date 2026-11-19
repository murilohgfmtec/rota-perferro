import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { crmService, type Agenda, type OsAgenda, type TarefaAgenda } from '@/services/crm'
import { CrmMonthGrid } from '@/components/comercial/CrmMonthGrid'
import DisponibilidadePorTecnico from '@/components/comercial/DisponibilidadePorTecnico'
import TarefasComerciais from '@/components/comercial/TarefasComerciais'
import { STATUS_CONFIG, STATUS_LEGEND_ORDER } from '@/lib/schedule'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Clock,
  User,
  UserX,
  CheckSquare,
  AlertTriangle,
  CalendarPlus,
} from 'lucide-react'
import { toast } from 'sonner'

/**
 * Agenda do vendedor.
 *
 * É o calendário do Rota com o que o comercial precisa: OS do dia por status,
 * tarefas e lembretes, e o atalho para consultar horário livre antes de
 * agendar. Quem vende abre esta tela de manhã, não o funil: primeiro se
 * organiza o dia, depois se toca a negociação.
 */

function toIso(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export default function ComercialAgenda() {
  const navigate = useNavigate()
  const { user, isAdmin } = useAuth()
  const hoje = useMemo(() => toIso(new Date()), [])
  const [mes, setMes] = useState<Date>(() => new Date())
  const [diaSelecionado, setDiaSelecionado] = useState<string>(hoje)
  const [agenda, setAgenda] = useState<Agenda | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string>('')

  // Busca o mês exibido, com uma semana de folga em cada lado: a grade mostra
  // dias do mês vizinho e eles precisam vir com OS.
  useEffect(() => {
    let ativo = true
    const inicio = new Date(mes.getFullYear(), mes.getMonth(), 1)
    inicio.setDate(inicio.getDate() - 7)
    const fim = new Date(mes.getFullYear(), mes.getMonth() + 1, 0)
    fim.setDate(fim.getDate() + 7)

    setCarregando(true)
    setErro('')
    crmService
      .agenda(toIso(inicio), toIso(fim))
      .then((a) => {
        if (ativo) setAgenda(a)
      })
      .catch((e: Error) => {
        if (ativo) setErro(e.message)
      })
      .finally(() => {
        if (ativo) setCarregando(false)
      })

    return () => {
      ativo = false
    }
  }, [mes])

  const os = agenda?.os || []
  const tarefas = agenda?.tarefas || []

  const osDoDia = os
    .filter((o) => o.data === diaSelecionado)
    .sort((a, b) => (a.hora || '').localeCompare(b.hora || ''))
  const tarefasDoDia = tarefas.filter((t) => (t.prazo || '').slice(0, 10) === diaSelecionado)
  const resumo = agenda?.por_dia?.[diaSelecionado]

  const nomeMes = mes.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  const diaSelecionadoLabel = new Date(diaSelecionado + 'T12:00:00').toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
  })

  const mudarMes = (delta: number) => {
    setMes((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1))
  }

  const abrirOs = (id: string) => {
    // Abre a OS no Rota: o vendedor usa a agenda para chegar na OS.
    navigate(`/servicos/${id}`)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-[#81C64D]" />
            Agenda comercial
          </h1>
          <p className="text-[11px] text-slate-400">
            Suas visitas, OS e lembretes. Use o dia para ver os horários livres antes de agendar.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="icon"
            onClick={() => mudarMes(-1)}
            className="border-slate-700 bg-slate-900 text-slate-300 h-9 w-9 min-h-[36px]"
            aria-label="Mês anterior"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <span className="text-xs font-semibold text-white capitalize min-w-[140px] text-center">
            {nomeMes}
          </span>
          <Button
            variant="outline"
            size="icon"
            onClick={() => mudarMes(1)}
            className="border-slate-700 bg-slate-900 text-slate-300 h-9 w-9 min-h-[36px]"
            aria-label="Próximo mês"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setMes(new Date())
              setDiaSelecionado(hoje)
            }}
            className="border-slate-700 bg-slate-900 text-slate-300 text-xs h-9 min-h-[36px] px-3"
          >
            Hoje
          </Button>
        </div>
      </div>

      {erro && (
        <Card className="bg-rose-950/30 border-rose-900/50 p-3 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <p className="text-[11px] text-rose-200">{erro}</p>
        </Card>
      )}

      {carregando && (
        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando agenda...
        </div>
      )}

      <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4">
        <CrmMonthGrid
          currentMonthDate={mes}
          os={os}
          tarefas={tarefas}
          todayIso={hoje}
          selectedDayIso={diaSelecionado}
          onSelectDay={setDiaSelecionado}
          onSelectOs={abrirOs}
          isAdmin={isAdmin}
        />

        <div className="mt-3 pt-3 border-t border-slate-800 flex flex-wrap items-center gap-3 text-[10px]">
          <span className="text-slate-500 font-semibold uppercase tracking-wider">Situações</span>
          {STATUS_LEGEND_ORDER.map((s) => {
            const cfg = STATUS_CONFIG[s]
            return (
              <span key={s} className="flex items-center gap-1 text-slate-400">
                <span className={`w-2 h-2 rounded-full ${cfg.dot}`} />
                {cfg.label}
              </span>
            )
          })}
          <span className="flex items-center gap-1 text-sky-300">
            <CheckSquare className="w-2.5 h-2.5" /> tarefa
          </span>
        </div>
      </Card>

      {/* Dia selecionado */}
      <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-bold text-white capitalize">{diaSelecionadoLabel}</h2>
          <div className="flex items-center gap-3 text-[10px] text-slate-400">
            {resumo && (
              <>
                <span>{resumo.total} OS</span>
                {resumo.tarefas ? <span>{resumo.tarefas} tarefa(s)</span> : null}
              </>
            )}
            <Button
              size="sm"
              onClick={() => navigate(`/comercial/agendar`)}
              className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] text-xs font-semibold h-9 min-h-[36px] px-3"
            >
              <CalendarPlus className="w-3.5 h-3.5 mr-1" />
              Agendar
            </Button>
          </div>
        </div>

        {osDoDia.length === 0 && tarefasDoDia.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            Nada agendado neste dia. Bom horário para uma visita comercial.
          </p>
        ) : (
          <div className="space-y-1.5">
            {osDoDia.map((o) => (
              <LinhaOs key={o.id} os={o} onClick={() => abrirOs(o.id)} />
            ))}
            {tarefasDoDia.map((t) => (
              <LinhaTarefa key={t.id} tarefa={t} />
            ))}
          </div>
        )}
      </Card>

      {/* Tarefas: lista completa com quem criou, e o botão de nova tarefa. */}
      <TarefasComerciais />

      {/* Disponibilidade por técnico: é o que o vendedor consulta antes de
          agendar uma instalação, preventiva ou visita. Mostra quem está livre
          em cada hora e quem está em qual OS. */}
      <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-bold text-white flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#81C64D]" />
            Quem está livre neste dia
          </h2>
          <span className="text-[10px] text-slate-500">07:00 — 19:00</span>
        </div>
        <DisponibilidadePorTecnico data={diaSelecionado} />
      </Card>
    </div>
  )
}

function LinhaOs({ os, onClick }: { os: OsAgenda; onClick: () => void }) {
  const cfg = STATUS_CONFIG[os.status] || STATUS_CONFIG.open
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-[44px] text-left flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition-colors"
    >
      <span className={`w-1.5 h-8 rounded-full shrink-0 ${cfg.dot}`} />
      <span className="font-mono text-[11px] font-bold text-slate-200 w-12 shrink-0">
        {os.hora || '--:--'}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-[11px] font-semibold text-white truncate">
          {os.cliente || 'Cliente não informado'}
        </span>
        <span className="block text-[10px] text-slate-400 truncate">
          {os.numero}
          {os.sem_tecnico ? (
            <span className="text-amber-400 flex items-center gap-1">
              <UserX className="w-2.5 h-2.5" /> sem técnico
            </span>
          ) : os.tecnico ? (
            <span className="text-slate-300 flex items-center gap-1">
              <User className="w-2.5 h-2.5" />
              {os.tecnico}
            </span>
          ) : (
            ''
          )}
          {/* Quem criou: o técnico precisa saber com quem falar. */}
          {os.criado_por_nome && (
            <span className="text-slate-500"> · criada por {os.criado_por_nome}</span>
          )}
        </span>
      </span>
      <span
        className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${cfg.bg} ${cfg.border} ${cfg.color}`}
      >
        {cfg.label}
      </span>
    </button>
  )
}

function LinhaTarefa({ tarefa }: { tarefa: TarefaAgenda }) {
  return (
    <div className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg bg-sky-500/5 border border-sky-500/20">
      <CheckSquare className="w-3.5 h-3.5 text-sky-300 shrink-0" />
      <span className="flex-1 min-w-0">
        <span
          className={`block text-[11px] font-medium truncate ${
            tarefa.concluida ? 'text-slate-500 line-through' : 'text-sky-100'
          }`}
        >
          {tarefa.titulo}
        </span>
        <span className="block text-[10px] text-slate-400">
          {tarefa.tipo || 'tarefa'}
          {tarefa.concluida ? ' · concluída' : ''}
          {tarefa.criado_por_nome ? ` · por ${tarefa.criado_por_nome}` : ''}
        </span>
      </span>
      {tarefa.prazo && (
        <span className="text-[9px] text-slate-500 flex items-center gap-1 shrink-0">
          <Clock className="w-2.5 h-2.5" />
          {(tarefa.prazo || '').slice(11, 16) || 'dia todo'}
        </span>
      )}
    </div>
  )
}
