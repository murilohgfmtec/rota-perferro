import { useEffect, useState } from 'react'
import { crmService, type Disponibilidade } from '@/services/crm'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CheckCircle2, XCircle, AlertTriangle, Loader2, UserX } from 'lucide-react'

/**
 * Disponibilidade do dia, por TÉCNICO.
 *
 * Por que por técnico e não só "a hora está livre": com dois ou mais técnicos,
 * a hora pode estar tomada por um e livre no outro. O vendedor precisa saber
 * QUEM está livre para agendar uma instalação ou preventiva — foi o que o dono
 * pediu. A versão anterior contava só "existe OS nessa hora?", e dizia
 * "ocupado" quando havia vaga de verdade.
 *
 * O bloqueio por hora é só uma grade de referência: a OS é agendada por data e
 * hora, e o sistema não amarra um técnico a um único horário do dia.
 */

interface Props {
  data: string
  onEscolherHorario?: (hora: string, tecnicoId: string | null) => void
}

export default function DisponibilidadePorTecnico({ data, onEscolherHorario }: Props) {
  const [disp, setDisp] = useState<Disponibilidade | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  useEffect(() => {
    let ativo = true
    setCarregando(true)
    setErro('')
    crmService
      .disponibilidade(data)
      .then((d) => {
        if (ativo) setDisp(d)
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
  }, [data])

  if (carregando) {
    return (
      <div className="flex items-center gap-2 text-[11px] text-slate-400 py-3">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Consultando horários...
      </div>
    )
  }

  if (erro) {
    return (
      <div className="flex items-start gap-2 text-[11px] text-rose-300 py-2">
        <AlertTriangle className="w-4 h-4 shrink-0" /> {erro}
      </div>
    )
  }

  if (!disp) return null

  const dataLabel = new Date(data + 'T12:00:00').toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
  })

  const semTecnicos = disp.tecnicos.length === 0

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] text-slate-400 capitalize">{dataLabel}</div>
        <div className="flex items-center gap-2 text-[10px]">
          <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 text-[10px]">
            {disp.vagas_no_dia} vaga(s)
          </Badge>
          <Badge className="bg-slate-700/40 text-slate-300 border-slate-600 text-[10px]">
            {disp.os_no_dia} OS no dia
          </Badge>
        </div>
      </div>

      {semTecnicos ? (
        <div className="flex items-start gap-2 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Nenhum técnico ativo cadastrado. Sem técnico, a OS não aparece para ninguém e não baixa
            estoque — cadastre a equipe antes de agendar.
          </span>
        </div>
      ) : (
        <div className="space-y-1">
          {disp.grade.map((g) => (
            <div
              key={g.hora}
              className={`rounded-lg border px-2.5 py-2 ${
                g.livre ? 'bg-slate-900/40 border-slate-800' : 'bg-rose-950/20 border-rose-900/40'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-bold text-slate-200 w-11 shrink-0">
                  {g.hora}
                </span>

                {g.livre ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                )}

                <span className="flex-1 min-w-0 text-[10px]">
                  {g.livre ? (
                    <span className="text-emerald-300">
                      Livre: <strong>{g.tecnicos_livres.join(', ')}</strong>
                    </span>
                  ) : (
                    <span className="text-rose-300">Todos os técnicos ocupados</span>
                  )}
                </span>

                {g.livre && onEscolherHorario && (
                  <Button
                    size="sm"
                    onClick={() =>
                      onEscolherHorario(
                        g.hora,
                        g.por_tecnico.find((p) => p.livre)?.tecnico_id || null,
                      )
                    }
                    className="h-7 px-2 text-[10px] bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold shrink-0"
                  >
                    Agendar
                  </Button>
                )}
              </div>

              {/* Ocupados: quem está em qual OS. É o que faltava. */}
              {g.por_tecnico.some((p) => !p.livre) && (
                <div className="mt-1.5 pl-[52px] space-y-0.5">
                  {g.por_tecnico
                    .filter((p) => !p.livre)
                    .map((p) => (
                      <div key={p.tecnico_id} className="text-[10px] text-slate-400 truncate">
                        <span className="text-slate-300 font-semibold">{p.tecnico}</span>
                        {' em '}
                        <span className="font-mono text-slate-200">{p.os_numero}</span>
                        {p.cliente ? ` — ${p.cliente}` : ''}
                      </div>
                    ))}
                </div>
              )}

              {/* OS sem técnico: serviço existe, mas ninguém designado. */}
              {g.os_sem_tecnico.length > 0 && (
                <div className="mt-1.5 pl-[52px] space-y-0.5">
                  {g.os_sem_tecnico.map((st) => (
                    <div
                      key={st.os_id}
                      className="text-[10px] text-amber-300 flex items-center gap-1 truncate"
                    >
                      <UserX className="w-2.5 h-2.5 shrink-0" />
                      <span className="font-mono">{st.os_numero}</span>
                      {st.cliente ? ` — ${st.cliente}` : ''} · sem técnico
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
