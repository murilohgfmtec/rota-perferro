import type { ChecklistItem, QuestionnaireTemplate, ServiceType } from '@/types/database'

/**
 * Helpers compartilhados do fluxo de Preparação (ao iniciar / revisar ao finalizar a OS).
 * Usados por ExecuteService (tela de execução) e ServiceDetail (ficha da OS).
 */

/** Questionário de Preparação padrão (usado quando o admin não cadastrou nenhum) */
export const DEFAULT_PREPARATION_TEMPLATE: Omit<QuestionnaireTemplate, 'id' | 'service_type'> = {
  name: 'Preparação Padrão e EPIs',
  target: 'preparation',
  equipment_type: '*',
  active: true,
  questions: [
    {
      id: '1',
      question: 'EPIs e EPCs adequados colocados (capacete, trava-quedas, óculos, luvas)?',
      type: 'check',
      required: true,
    },
    {
      id: '2',
      question: 'Ponto de ancoragem seguro inspecionado e linha de vida fixada?',
      type: 'check',
      required: true,
    },
    {
      id: '3',
      question: 'Área isolada e sinalizada abaixo do ponto de trabalho?',
      type: 'check',
      required: true,
    },
    {
      id: '4',
      question: 'Quadro elétrico e rede de água identificados e bloqueados?',
      type: 'check',
      required: false,
    },
  ],
}

/**
 * Monta o template de Preparação efetivo: o cadastrado pelo admin (via painel de
 * Configurações) ou o padrão. Retorna null somente se não houver template cadastrado
 * e o fallback estiver desativado.
 */
export function buildPreparationTemplate(
  resolved: QuestionnaireTemplate | null,
  serviceType?: string | null,
): QuestionnaireTemplate {
  if (resolved && resolved.questions && resolved.questions.length > 0) {
    return resolved
  }
  return {
    ...DEFAULT_PREPARATION_TEMPLATE,
    id: 'default-prep',
    service_type: serviceType || ('*' as ServiceType | '*'),
  } as QuestionnaireTemplate
}

/**
 * Nome REAL do campo JSON na collection service_reports (PocketBase).
 * O alias 'preparation_checklist' existe apenas no TypeScript e é descartado
 * pelo PocketBase — nunca envie as respostas por ele.
 */
export const PREPARATION_CHECKLIST_FIELD = 'checklist_preparation'

/** Lê o checklist de Preparação salvo no relatório (campo real + alias legado) */
export function readPreparationChecklist(
  report:
    | {
        checklist_preparation?: ChecklistItem[] | string
        preparation_checklist?: ChecklistItem[] | string
      }
    | null
    | undefined,
): ChecklistItem[] {
  if (!report) return []
  const raw = report.checklist_preparation ?? report.preparation_checklist
  if (Array.isArray(raw)) return raw
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

/** Inicializa os itens do checklist de Preparação a partir das perguntas do template */
export function initPreparationChecklist(template: QuestionnaireTemplate): ChecklistItem[] {
  return (template.questions || []).map((q) => ({
    question: q.question,
    type: q.type,
    options: q.options,
    required: q.required,
    isOk: q.type === 'check' ? true : undefined,
  }))
}

/**
 * Valida o preenchimento do questionário de Preparação.
 * Retorna lista de mensagens em português indicando o que falta (vazia = válido).
 */
export function validatePreparation(checklist: ChecklistItem[], totalPhotos: number): string[] {
  const errors: string[] = []

  checklist.forEach((item, idx) => {
    const label = `Pergunta ${idx + 1} ("${item.question}")`
    if (item.type === 'check' || !item.type) {
      // check sempre tem resposta (Conforme/Irregular)
      if (item.isOk !== true && item.isOk !== false) {
        errors.push(`${label}: responda Conforme ou Irregular.`)
      }
    } else if (item.type === 'multiple') {
      const selected = (item.answer || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      if (item.required && selected.length === 0) {
        errors.push(`${label}: selecione pelo menos uma opção.`)
      }
    } else {
      // text, single, number
      if (item.required && !(item.answer || '').trim()) {
        errors.push(`${label}: preenchimento obrigatório.`)
      }
    }
  })

  if (totalPhotos < 1) {
    errors.push('Anexe pelo menos 1 foto comprobatória da preparação (local/EPIs).')
  }

  return errors
}
