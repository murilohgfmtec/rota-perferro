/**
 * Papéis que o BANCO aceita (select da coleção `users`).
 *
 * BUG QUE ISSO CORRIGE (24/11/2026): a tela oferecia "personalizado" e gravava
 * `role: 'custom'` — que não existe no select. O servidor recusava com
 * "Nível de acesso está inválido" e o usuário não conseguia ser criado.
 *
 * A regra certa: `role` diz o PAPEL (admin, técnico ou vendedor). O que a pessoa
 * pode ou não fazer fica em `permissions`. Não existe papel "personalizado" —
 * existe papel de vendedor com permissões ajustadas, e é isso que a tela faz
 * agora.
 */
export type UserRole = 'admin' | 'technician' | 'sales'

export interface UserAreaPermissions {
  view?: boolean
  create?: boolean
  edit?: boolean
  delete?: boolean
}

export interface UserPermissions {
  clients?: UserAreaPermissions
  equipments?: UserAreaPermissions
  catalog?: UserAreaPermissions
  stock?: UserAreaPermissions
  service_orders?: UserAreaPermissions
  technicians?: UserAreaPermissions
  settings?: UserAreaPermissions
  /** Módulo comercial: funil, negociação, tarefa, orçamento e parceiro. */
  crm?: UserAreaPermissions
  /** Relatórios em PDF (comercial e de OS). */
  relatorios?: UserAreaPermissions
  /**
   * SOMENTE OS QUESTIONÁRIOS da tela de Configurações.
   *
   * PEDIDO DO DONO (26/11/2026): o vendedor precisa "apenas questionário, sem
   * controle de acesso". Antes, `settings` era uma permissão só e dava as duas
   * abas juntas — quem via questionário via também a lista de usuários, o que é
   * um vazamento de controle de acesso.
   *
   * A regra: `settings.view` abre a tela; `settings.acesso` abre a aba
   * "Usuários & Controle de Acesso". Sem `acesso`, a aba nem aparece.
   */
  questionnaires?: UserAreaPermissions
}

export interface User {
  id: string
  email: string
  name: string
  role: UserRole
  vehicle?: string
  phone?: string
  avatar?: string
  active?: boolean
  permissions?: UserPermissions
  /**
   * EMPRESAS QUE ESTE USUÁRIO PODE USAR (18/12/2026).
   *
   * Lista de ids da coleção `empresa`. O dono pediu "prender um usuário em uma,
   * duas ou nas três empresas, parecido com o seletor de permissões".
   *
   * ⚠ VAZIO SIGNIFICA TODAS, NÃO NENHUMA. É o que mantém o comportamento de
   * hoje para todo usuário que já existe: sem restrição gravada, ele vê todas
   * as empresas ativas. Se vazio fosse "nenhuma", todo mundo perderia acesso
   * no dia em que a tela passasse a respeitar o campo.
   *
   * O ADMIN NUNCA É LIMITADO — nem por este campo. Um administrador preso numa
   * empresa não conseguiria consertar o cadastro dos outros.
   */
  empresas?: string[]
  created: string
  updated: string
}

export interface Client {
  id: string
  name: string
  company_name?: string
  document?: string
  phone?: string
  email?: string
  address?: string
  neighborhood?: string
  city?: string
  state?: string
  postal_code?: string
  notes?: string
  created?: string
  updated?: string
}

export type CatalogItemType = 'product' | 'part' | 'service'

export interface CatalogItem {
  id: string
  name: string
  type: CatalogItemType
  unit?: string
  price?: number
  cost_price?: number
  code?: string
  description?: string
  /**
   * Nomes dos arquivos de imagem do item (campo `fotos` do PocketBase, até 6,
   * JPG/PNG/WebP até 5 MB).
   *
   * O CAMPO EXISTIA NO BANCO E NÃO NA TELA (27/11/2026): o pedido do dono foi
   * "no cadastro de produtos e peças, não tem o campo de adicionar ou remover a
   * imagem do item". A coleção `catalog_items` sempre teve `fotos` — o orçamento
   * já usa `!!c.fotos` para mostrar "com foto" e a foto vai para o PDF. Só o
   * formulário do catálogo nunca deu como enviar. O tipo também não declarava o
   * campo, então o TypeScript escondia a falta.
   */
  fotos?: string[]
  especificacoes?: string
  bling_produto_id?: string
  collectionId?: string
  collectionName?: string
  created?: string
  updated?: string
}

/** Tipos de equipamentos permitidos para novos cadastros */
export const ALLOWED_EQUIPMENT_TYPES = [
  'Climatizador Portátil',
  'Climatizador de Parede',
  'Climatizador de Teto',
  'Exaustor',
] as const

export type AllowedEquipmentType = (typeof ALLOWED_EQUIPMENT_TYPES)[number]

export interface Equipment {
  id: string
  code: string
  name: string
  type?: string
  brand?: string
  model?: string
  serial_number?: string
  capacity_btu?: string
  location_area?: string
  client_id: string
  installation_date?: string
  notes?: string
  created?: string
  updated?: string
  expand?: {
    client_id?: Client
  }
}

export type StockType = 'team' | 'technician'

export interface StockItem {
  id: string
  catalog_item_id: string
  stock_type: StockType
  team_name?: string
  technician_id?: string
  quantity: number
  min_quantity?: number
  location_notes?: string
  created?: string
  updated?: string
  expand?: {
    catalog_item_id?: CatalogItem
    technician_id?: User
  }
}

export type ServiceOrderStatus =
  | 'open'
  | 'in_progress'
  | 'finished'
  | 'canceled'
  | 'delayed'
  | 'paused'
export type ServiceType = 'preventive' | 'corrective' | 'installation' | 'inspection' | 'preventiva'
export type ServicePriority = 'low' | 'medium' | 'high' | 'urgent'

export interface ServiceOrder {
  id: string
  order_number: string
  title: string
  service_type: ServiceType
  status: ServiceOrderStatus
  client_id: string
  /** Empresa (CNPJ) dona desta OS — 18/12/2026, usado no filtro por empresa ativa. */
  empresa_id?: string
  equipment_id?: string
  equipment_ids?: string[]
  technician_id?: string
  scheduled_date: string // YYYY-MM-DD
  scheduled_time?: string
  priority?: ServicePriority
  description?: string
  notes?: string
  total_value?: number
  created?: string
  updated?: string
  expand?: {
    client_id?: Client
    equipment_id?: Equipment
    equipment_ids?: Equipment[]
    technician_id?: User
  }
}

// Tipos de resposta do questionário personalizado criado no painel de Configurações
export type QuestionType = 'check' | 'text' | 'single' | 'multiple' | 'number'

export interface ChecklistItem {
  question: string
  // Compatibilidade com registros legados ou formatos alternativos
  item?: string
  answer?: string
  notes?: string
  isOk?: boolean
  status?: 'conforme' | 'nao_conforme' | 'na' | string
  // Preenchidos quando a pergunta vem do questionário personalizado (painel de Configurações)
  type?: QuestionType
  options?: string[]
  required?: boolean
}

export interface QuestionnaireQuestion {
  id?: string
  question: string
  type: QuestionType
  options?: string[]
  required?: boolean
}

export type QuestionnaireTarget = 'execution' | 'preparation'

// Template de questionário por tipo de serviço e/ou equipamento ou preparação
export interface QuestionnaireTemplate {
  id: string
  name: string
  target?: QuestionnaireTarget // 'execution' (padrão) ou 'preparation'
  service_type?: string // '*' ou 'preventive' | 'corrective' | 'installation' | 'report'
  equipment_type?: string // '*' ou 'Climatizador Portátil' | 'Climatizador de Parede' | 'Climatizador de Teto' | 'Exaustor'
  active?: boolean
  questions?: QuestionnaireQuestion[]
  created_by?: string
  created?: string
  updated?: string
  expand?: {
    created_by?: User
  }
}

export interface UsedItem {
  catalogItemId?: string
  name: string
  quantity: number
  unit?: string
  price?: number
  deductedFromStock?: boolean
  equipment_id?: string
  equipment_name?: string
  equipment_code?: string
}

export interface EquipmentReportSection {
  equipment_id: string
  equipment_code?: string
  equipment_name?: string
  equipment_type?: string
  location_area?: string
  technical_summary?: string
  observations?: string
  items_used?: UsedItem[]
  photos?: string[] // nomes dos arquivos salvos ou vinculados a este equipamento
  checklist_data?: ChecklistItem[] // checklist/questionário respondido para este aparelho
  questionnaire_name?: string // nome do template aplicado
}

export interface ServiceReport {
  id: string
  service_order_id: string
  technician_id?: string
  started_at?: string
  completed_at?: string
  checklist_data?: ChecklistItem[] // legado/geral
  /** Campo REAL da collection service_reports (PocketBase) — use sempre este ao salvar */
  checklist_preparation?: ChecklistItem[]
  /** alias legado no TS (não existe na collection, PocketBase descarta) */
  preparation_checklist?: ChecklistItem[]
  preparation_photos?: string[] // fotos do questionário de preparação
  items_used?: UsedItem[]
  technical_summary?: string // legado/geral
  customer_name?: string
  customer_document?: string
  customer_signature?: string
  photos?: string[]
  rating?: number
  equipment_sections?: EquipmentReportSection[] | any
  created?: string
  updated?: string
  expand?: {
    service_order_id?: ServiceOrder
    technician_id?: User
  }
}
