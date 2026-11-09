import pb from '@/lib/pocketbase/client'
import type { QuestionnaireTemplate, QuestionType } from '@/types/database'

export const SERVICE_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: '*', label: 'Todas as OS (padrão geral)' },
  { value: 'preventive', label: 'Preventiva' },
  { value: 'corrective', label: 'Corretiva' },
  { value: 'installation', label: 'Instalação' },
  { value: 'inspection', label: 'Inspeção / Vistoria' },
]

export const QUESTION_TYPE_OPTIONS: { value: QuestionType; label: string }[] = [
  { value: 'check', label: 'Conforme / Irregular (check)' },
  { value: 'text', label: 'Resposta em texto' },
  { value: 'single', label: 'Escolha única' },
  { value: 'multiple', label: 'Múltipla escolha' },
  { value: 'number', label: 'Número / leitura' },
]

export const questionnaireService = {
  async getAll(): Promise<QuestionnaireTemplate[]> {
    return await pb.collection('questionnaire_templates').getFullList<QuestionnaireTemplate>({
      sort: '-updated',
    })
  },

  async create(data: Partial<QuestionnaireTemplate>): Promise<QuestionnaireTemplate> {
    return await pb.collection('questionnaire_templates').create<QuestionnaireTemplate>(data)
  },

  async update(id: string, data: Partial<QuestionnaireTemplate>): Promise<QuestionnaireTemplate> {
    return await pb.collection('questionnaire_templates').update<QuestionnaireTemplate>(id, data)
  },

  async remove(id: string): Promise<void> {
    await pb.collection('questionnaire_templates').delete(id)
  },

  /**
   * Resolve o questionário aplicável a uma OS:
   * primeiro o template ativo do service_type específico; se não houver,
   * cai para o template ativo padrão ('*'). Sem customização => null
   * (a execução usa o checklist padrão evaporativo, mantendo compatibilidade).
   */
  async resolveForServiceType(serviceType?: string | null): Promise<QuestionnaireTemplate | null> {
    try {
      const all = await this.getAll()
      const active = all.filter((t) => t.active !== false)
      if (serviceType) {
        const specific = active.find((t) => t.service_type === serviceType)
        if (specific && specific.questions && specific.questions.length > 0) return specific
      }
      const generic = active.find((t) => t.service_type === '*')
      if (generic && generic.questions && generic.questions.length > 0) return generic
      return null
    } catch {
      return null
    }
  },
}
