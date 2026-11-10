import pb from '@/lib/pocketbase/client'
import type { QuestionnaireTemplate, QuestionType } from '@/types/database'

export const SERVICE_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: '*', label: 'Todos os tipos de serviço' },
  { value: 'preventive', label: 'Preventiva' },
  { value: 'corrective', label: 'Corretiva' },
  { value: 'installation', label: 'Instalação' },
  { value: 'inspection', label: 'Inspeção / Laudo' },
]

export const QUESTIONNAIRE_TARGET_OPTIONS: {
  value: 'execution' | 'preparation'
  label: string
  desc: string
}[] = [
  {
    value: 'execution',
    label: 'Execução por Equipamento',
    desc: 'Respondido para cada aparelho durante o serviço (peças, fotos e parecer)',
  },
  {
    value: 'preparation',
    label: 'Preparação Obrigatória (ao Iniciar)',
    desc: 'Respondido obrigatoriamente pelo técnico antes de iniciar a OS (EPIs, local, com foto)',
  },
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
   * Resolve o questionário obrigatório de preparação (ao iniciar a OS)
   */
  async resolvePreparation(serviceType?: string | null): Promise<QuestionnaireTemplate | null> {
    try {
      const all = await this.getAll()
      const prepTemplates = all.filter((t) => t.active !== false && t.target === 'preparation')
      if (prepTemplates.length === 0) return null

      if (serviceType) {
        const specific = prepTemplates.find((t) => t.service_type === serviceType)
        if (specific && specific.questions && specific.questions.length > 0) return specific
      }
      const generic = prepTemplates.find((t) => !t.service_type || t.service_type === '*')
      if (generic && generic.questions && generic.questions.length > 0) return generic
      return prepTemplates[0]
    } catch {
      return null
    }
  },

  /**
   * Resolve o questionário de execução aplicável a um equipamento específico:
   * Prioridade:
   * 1. service_type exato E equipment_type exato
   * 2. service_type exato E equipment_type genérico ('*')
   * 3. service_type genérico ('*') E equipment_type exato
   * 4. totalmente genérico ('*')
   */
  async resolveForEquipment(
    serviceType?: string | null,
    equipmentType?: string | null,
  ): Promise<QuestionnaireTemplate | null> {
    try {
      const all = await this.getAll()
      const execTemplates = all.filter(
        (t) => t.active !== false && (!t.target || t.target === 'execution'),
      )
      if (execTemplates.length === 0) return null

      // 1. service_type exato e equipment_type exato
      if (serviceType && equipmentType) {
        const exact = execTemplates.find(
          (t) =>
            t.service_type === serviceType &&
            t.equipment_type &&
            t.equipment_type !== '*' &&
            t.equipment_type.trim().toLowerCase() === equipmentType.trim().toLowerCase(),
        )
        if (exact && exact.questions && exact.questions.length > 0) return exact
      }

      // 2. service_type exato e equipment_type genérico/vazio
      if (serviceType) {
        const serviceExact = execTemplates.find(
          (t) => t.service_type === serviceType && (!t.equipment_type || t.equipment_type === '*'),
        )
        if (serviceExact && serviceExact.questions && serviceExact.questions.length > 0)
          return serviceExact
      }

      // 3. service_type genérico e equipment_type exato
      if (equipmentType) {
        const equipExact = execTemplates.find(
          (t) =>
            (!t.service_type || t.service_type === '*') &&
            t.equipment_type &&
            t.equipment_type !== '*' &&
            t.equipment_type.trim().toLowerCase() === equipmentType.trim().toLowerCase(),
        )
        if (equipExact && equipExact.questions && equipExact.questions.length > 0) return equipExact
      }

      // 4. genérico total
      const generic = execTemplates.find(
        (t) =>
          (!t.service_type || t.service_type === '*') &&
          (!t.equipment_type || t.equipment_type === '*'),
      )
      if (generic && generic.questions && generic.questions.length > 0) return generic

      return null
    } catch {
      return null
    }
  },

  /** Mantido para compatibilidade com chamadas existentes */
  async resolveForServiceType(serviceType?: string | null): Promise<QuestionnaireTemplate | null> {
    return this.resolveForEquipment(serviceType, undefined)
  },
}
