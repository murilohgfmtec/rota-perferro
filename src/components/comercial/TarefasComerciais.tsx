import { useEffect, useMemo, useState } from 'react'
import { crmService, type TarefaCrm, type TarefaAgenda } from '@/services/crm'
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
import {
  CheckSquare,
  Plus,
  Phone,
  Mail,
  MapPin,
  MessageCircle,
  Loader2,
  User,
  AlertTriangle,
  CalendarClock,
  X,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import pb from '@/lib/pocketbase/client'

/**
 * Tarefas do comercial.
 *
 * O que o dono pediu (19/11/2026) e está aqui:
 *  - cada tarefa mostra QUEM CRIOU, para o time saber com quem falar;
 *  - ADMINISTRADOR cria tarefa para um vendedor — não só para si;
 *  - toda a equipe (vendedores e técnicos) enxerga as tarefas do período.
 */

const TIPOS = [
  { valor: 'ligacao', label: 'Ligação', icone: Phone },
  { valor: 'visita', label: 'Visita', icone: MapPin },
  { valor: 'email', label: 'E-mail', icone: Mail },
  { valor: 'whatsapp', label: 'WhatsApp', icone: MessageCircle },
  { valor: 'outro', label: 'Outro', icone: CheckSquare },
]

function hojeIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function iconeDoTipo(tipo: string) {
  const t = TIPOS.find((x) => x.valor === tipo)
  return t ? t.icone : CheckSquare
}

interface Props {
  /** Quando definido, mostra só as tarefas desta negociação. */
  negociacaoId?: string
  /** Esconde o formulário (ex.: dentro de outra tela). */
  somenteLista?: boolean
}

export default function TarefasComerciais({ negociacaoId, somenteLista }: Props) {
  const [tarefas, setTarefas] = useState<TarefaCrm[]>([])
  const [carregando, setCarregando] = useState(true)
  const [mostrarForm, setMostrarForm] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [pessoas, setPessoas] = useState<Array<{ id: string; nome: string; role: string }>>([])
  const [meuId, setMeuId] = useState('')
  const [souAdmin, setSouAdmin] = useState(false)

  const [titulo, setTitulo] = useState('')
  const [prazo, setPrazo] = useState(hojeIso() + ' 09:00')
  const [tipo, setTipo] = useState('ligacao')
  const [responsavel, setResponsavel] = useState('')
  const [obs, setObs] = useState('')

  const carregar = () => {
    setCarregando(true)
    // Janela de 60 dias atrás e 90 à frente: cobre atrasadas e o que vem.
    const de = new Date()
    de.setDate(de.getDate() - 60)
    const ate = new Date()
    ate.setDate(ate.getDate() + 90)
    crmService
      .tarefas(
        `${de.getFullYear()}-${String(de.getMonth() + 1).padStart(2, '0')}-${String(de.getDate()).padStart(2, '0')}`,
        `${ate.getFullYear()}-${String(ate.getMonth() + 1).padStart(2, '0')}-${String(ate.getDate()).padStart(2, '0')}`,
      )
      .then(setTarefas)
      .catch(() => setTarefas([]))
      .finally(() => setCarregando(false))
  }

  useEffect(() => {
    const u = pb.authStore.record as { id?: string; role?: string } | null
    setMeuId(u?.id || '')
    setSouAdmin(u?.role === 'admin')
    carregar()
    // Pessoas para o seletor: só o admin distribui tarefa.
    if (u?.role === 'admin') {
      pb.collection('users')
        .getFullList<{ id: string; name: string; role: string }>({
          filter: `active = true && (role = "sales" || role = "technician" || role = "admin")`,
          sort: 'name',
        })
        .then((l) => setPessoas(l.map((x) => ({ id: x.id, nome: x.name, role: x.role }))))
        .catch(() => setPessoas([]))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtradas = useMemo(
    () => (negociacaoId ? tarefas.filter((t) => t.negociacao_id === negociacaoId) : tarefas),
    [tarefas, negociacaoId],
  )

  const hoje = hojeIso()
  const atrasadas = filtradas.filter((t) => !t.concluida && (t.prazo || '').slice(0, 10) < hoje)
  const doDia = filtradas.filter((t) => !t.concluida && (t.prazo || '').slice(0, 10) === hoje)
  const proximas = filtradas.filter((t) => !t.concluida && (t.prazo || '').slice(0, 10) > hoje)
  const feitas = filtradas.filter((t) => t.concluida)

  const criar = async () => {
    if (!titulo.trim()) {
      toast.error('Dê um título à tarefa.')
      return
    }
    setSalvando(true)
    const r = await crmService.criarTarefa({
      titulo: titulo.trim(),
      prazo,
      tipo,
      responsavel_id: responsavel || undefined,
      negociacao_id: negociacaoId,
      observacoes: obs || undefined,
    })
    setSalvando(false)
    if (!r.ok) {
      toast.error(r.erro || 'Não foi possível criar.')
      return
    }
    toast.success('Tarefa criada.')
    setTitulo('')
    setObs('')
    setMostrarForm(false)
    carregar()
  }

  const concluir = async (id: string) => {
    const r = await crmService.concluirTarefa(id)
    if (!r.ok) {
      toast.error(r.erro || 'Não foi possível concluir.')
      return
    }
    carregar()
  }

  // Excluir tarefa: não tem desfazer, então a confirmação mostra o título —
  // evita apagar a tarefa errada da lista.
  const excluir = async (id: string, tituloTarefa: string) => {
    if (!confirm(`Apagar a tarefa "${tituloTarefa}"? Não tem como desfazer.`)) return
    const r = await crmService.excluirTarefa(id)
    if (!r.ok) {
      toast.error(r.erro || 'Não foi possível apagar.')
      return
    }
    toast.success('Tarefa apagada.')
    carregar()
  }

  return (
    <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-bold text-white flex items-center gap-1.5">
          <CheckSquare className="w-3.5 h-3.5 text-[#81C64D]" />
          Tarefas
          {filtradas.length > 0 && (
            <span className="text-[10px] font-normal text-slate-500">
              ({atrasadas.length} atrasada{atrasadas.length === 1 ? '' : 's'})
            </span>
          )}
        </h2>
        {!somenteLista && (
          <Button
            size="sm"
            onClick={() => setMostrarForm((v) => !v)}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] text-[10px] font-semibold h-7"
          >
            {mostrarForm ? <X className="w-3 h-3 mr-1" /> : <Plus className="w-3 h-3 mr-1" />}
            {mostrarForm ? 'Cancelar' : 'Nova tarefa'}
          </Button>
        )}
      </div>

      {/* ---------- formulário ---------- */}
      {mostrarForm && !somenteLista && (
        <div className="space-y-2 border border-slate-800 rounded-lg p-2.5 bg-slate-900/40">
          <div className="space-y-1">
            <Label className="text-[10px] text-slate-400">O que precisa ser feito</Label>
            <Input
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ex.: Ligar para o cliente sobre a proposta"
              className="bg-slate-900 border-slate-700 text-xs text-white h-8"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1 col-span-2">
              <Label className="text-[10px] text-slate-400">Quando</Label>
              <Input
                type="datetime-local"
                value={prazo.replace(' ', 'T')}
                onChange={(e) => setPrazo(e.target.value.replace('T', ' '))}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Tipo</Label>
              <Select value={tipo} onValueChange={setTipo}>
                <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-white h-8">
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
          </div>

          {/* Só o admin distribui tarefa para outra pessoa. */}
          {souAdmin && pessoas.length > 0 && (
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">
                Para quem (deixe vazio para você)
              </Label>
              <Select value={responsavel} onValueChange={setResponsavel}>
                <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-white h-8">
                  <SelectValue placeholder="Eu mesmo" />
                </SelectTrigger>
                <SelectContent>
                  {pessoas.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.nome}
                      {p.role === 'sales'
                        ? ' · vendedor'
                        : p.role === 'technician'
                          ? ' · técnico'
                          : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-[10px] text-slate-400">Observação (opcional)</Label>
            <Textarea
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              rows={2}
              className="bg-slate-900 border-slate-700 text-xs text-white resize-none"
            />
          </div>

          <Button
            onClick={criar}
            disabled={salvando}
            className="w-full bg-[#81C64D] hover:bg-[#72b442] text-[#121926] text-xs font-semibold h-8"
          >
            {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Criar tarefa'}
          </Button>
        </div>
      )}

      {carregando && (
        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <Loader2 className="w-3 h-3 animate-spin" /> Carregando...
        </div>
      )}

      {!carregando && filtradas.length === 0 && (
        <p className="text-[11px] text-slate-500">
          Nenhuma tarefa. Use "Nova tarefa" para lembrar de ligar ou visitar um cliente.
        </p>
      )}

      {/* ---------- listas ---------- */}
      {[
        { titulo: 'Atrasadas', lista: atrasadas, cor: 'text-rose-300' },
        { titulo: 'Hoje', lista: doDia, cor: 'text-[#81C64D]' },
        { titulo: 'Próximas', lista: proximas, cor: 'text-slate-300' },
      ].map(({ titulo: t, lista, cor }) =>
        lista.length === 0 ? null : (
          <div key={t} className="space-y-1">
            <div className={`text-[10px] font-semibold uppercase tracking-wider ${cor}`}>
              {t} ({lista.length})
            </div>
            {lista.map((tarefa) => (
              <LinhaTarefa
                key={tarefa.id}
                tarefa={tarefa}
                onConcluir={concluir}
                onExcluir={excluir}
              />
            ))}
          </div>
        ),
      )}

      {feitas.length > 0 && (
        <details className="pt-1">
          <summary className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 cursor-pointer">
            Concluídas ({feitas.length})
          </summary>
          <div className="space-y-1 mt-1.5">
            {feitas.slice(0, 10).map((tarefa) => (
              <LinhaTarefa
                key={tarefa.id}
                tarefa={tarefa}
                onConcluir={concluir}
                onExcluir={excluir}
              />
            ))}
          </div>
        </details>
      )}
    </Card>
  )
}

function LinhaTarefa({
  tarefa,
  onConcluir,
  onExcluir,
}: {
  tarefa: TarefaCrm
  onConcluir: (id: string) => void
  onExcluir?: (id: string, titulo: string) => void
}) {
  const Icone = iconeDoTipo(tarefa.tipo)
  const atrasada = !tarefa.concluida && (tarefa.prazo || '').slice(0, 10) < hojeIso()

  return (
    <div
      className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border ${
        tarefa.concluida
          ? 'bg-slate-900/30 border-slate-800/60'
          : atrasada
            ? 'bg-rose-950/20 border-rose-900/40'
            : 'bg-slate-900/60 border-slate-800'
      }`}
    >
      <button
        type="button"
        onClick={() => !tarefa.concluida && onConcluir(tarefa.id)}
        disabled={tarefa.concluida}
        aria-label={tarefa.concluida ? 'Concluída' : 'Concluir tarefa'}
        className={`w-5 h-5 rounded border shrink-0 flex items-center justify-center ${
          tarefa.concluida
            ? 'bg-emerald-500/20 border-emerald-600/50'
            : 'border-slate-600 hover:border-[#81C64D]'
        }`}
      >
        {tarefa.concluida && <CheckSquare className="w-3 h-3 text-emerald-400" />}
      </button>

      <Icone className="w-3.5 h-3.5 text-slate-500 shrink-0" />

      <div className="flex-1 min-w-0">
        <div
          className={`text-[11px] font-medium truncate ${
            tarefa.concluida ? 'text-slate-500 line-through' : 'text-white'
          }`}
        >
          {tarefa.titulo}
        </div>
        <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="flex items-center gap-1">
            <CalendarClock className="w-2.5 h-2.5" />
            {(tarefa.prazo || '').slice(8, 10)}/{(tarefa.prazo || '').slice(5, 7)}
            {(tarefa.prazo || '').slice(11, 16) ? ` ${tarefa.prazo.slice(11, 16)}` : ''}
          </span>
          {tarefa.responsavel && (
            <span className="flex items-center gap-1">
              <User className="w-2.5 h-2.5" />
              {tarefa.responsavel}
            </span>
          )}
          {/* Quem criou: pedido do dono, para o time saber com quem falar. */}
          {tarefa.criado_por_nome && (
            <Badge className="bg-slate-700/40 text-slate-300 border-slate-600 text-[9px] px-1 py-0 font-normal">
              criada por {tarefa.criado_por_nome}
            </Badge>
          )}
          {atrasada && (
            <span className="text-rose-300 flex items-center gap-0.5">
              <AlertTriangle className="w-2.5 h-2.5" /> atrasada
            </span>
          )}
        </div>
      </div>

      {/* Excluir: pedido do dono (19/11/2026). Fica no fim da linha, discreto,
          para não competir com o "concluir" — que é a ação do dia a dia. */}
      {onExcluir && (
        <button
          type="button"
          onClick={() => onExcluir(tarefa.id, tarefa.titulo)}
          title="Apagar tarefa"
          aria-label="Apagar tarefa"
          className="shrink-0 text-slate-600 hover:text-rose-400 p-1 -m-1"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      )}
    </div>
  )
}

/** Versão enxuta para dentro da agenda do dia. */
export function ListaTarefasAgenda({ tarefas }: { tarefas: TarefaAgenda[] }) {
  if (!tarefas.length) return null
  return (
    <div className="space-y-1">
      {tarefas.map((t) => (
        <div
          key={t.id}
          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-sky-500/5 border border-sky-500/20"
        >
          <CheckSquare className="w-3 h-3 text-sky-300 shrink-0" />
          <span
            className={`flex-1 text-[11px] truncate ${
              t.concluida ? 'text-slate-500 line-through' : 'text-sky-100'
            }`}
          >
            {t.titulo}
          </span>
          {t.criado_por_nome && (
            <span className="text-[9px] text-slate-500 shrink-0">por {t.criado_por_nome}</span>
          )}
        </div>
      ))}
    </div>
  )
}
