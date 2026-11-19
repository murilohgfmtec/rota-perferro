import { useNavigate } from 'react-router-dom'
import TarefasComerciais from '@/components/comercial/TarefasComerciais'
import { Button } from '@/components/ui/button'
import { CheckSquare, ChevronLeft, CalendarDays } from 'lucide-react'

/**
 * Tela de tarefas do comercial.
 *
 * Existe separada da agenda por um motivo prático: a agenda é do DIA (olhar o
 * calendário e os horários), esta é da LISTA (o que está atrasado, o que é de
 * hoje, o que vem). São dois jeitos de olhar o mesmo trabalho, e misturar os
 * dois numa tela só deixa a agenda poluída.
 */
export default function ComercialTarefas() {
  const navigate = useNavigate()

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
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
              <CheckSquare className="w-5 h-5 text-[#81C64D]" />
              Tarefas
            </h1>
            <p className="text-[11px] text-slate-400">
              O que ligar, visitar e cobrar. Toda a equipe vê quem criou cada tarefa.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate('/comercial')}
          className="border-slate-700 bg-slate-900 text-slate-300 text-[11px] h-8"
        >
          <CalendarDays className="w-3.5 h-3.5 mr-1" />
          Ver na agenda
        </Button>
      </div>

      <TarefasComerciais />
    </div>
  )
}
