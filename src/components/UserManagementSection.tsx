import React, { useEffect, useState } from 'react'
import type { User, UserRole, UserPermissions } from '@/types/database'
import { usersService } from '@/services/users'
import { useAuth } from '@/contexts/AuthContext'
import { extractFieldErrors, translateAuthError } from '@/lib/pocketbase/errors'
import pb from '@/lib/pocketbase/client'

// Nome do campo em português — o erro precisa dizer o que corrigir, não "Cannot be blank".
const FIELD_LABELS: Record<string, string> = {
  name: 'Nome completo',
  email: 'E-mail de login',
  password: 'Senha',
  passwordConfirm: 'Confirmação de senha',
  role: 'Nível de acesso',
  phone: 'Telefone',
  vehicle: 'Veículo',
  active: 'Acesso ativo',
  permissions: 'Permissões',
}

// Traduz as mensagens de validação do servidor.
function translateFieldMessage(message: string): string {
  const msg = message.toLowerCase()
  if (msg.includes('blank') || msg.includes('required')) return 'não pode ficar em branco'
  if (msg.includes("don't match") || msg.includes('mismatch')) return 'não confere'
  if (msg.includes('at least') || msg.includes('min')) return 'é curto demais'
  if (msg.includes('already') || msg.includes('unique')) return 'já está em uso'
  if (msg.includes('invalid')) return 'está inválido'
  return message
}

// Monta a mensagem do erro dizendo qual campo trouxe problema.
function describeSaveError(error: unknown): string {
  const fieldErrors = extractFieldErrors(error)
  const parts = Object.entries(fieldErrors).map(
    ([field, message]) => `${FIELD_LABELS[field] ?? field}: ${translateFieldMessage(message)}`,
  )
  return parts.join(' · ')
}
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Users,
  Plus,
  Shield,
  ShieldCheck,
  Wrench,
  Sliders,
  TrendingUp,
  Check,
  X,
  Trash2,
  Pencil,
  Loader2,
  Lock,
  Unlock,
} from 'lucide-react'
import { toast } from 'sonner'

export const AREAS_CONFIG: {
  key: keyof UserPermissions
  label: string
  description: string
  actions: { key: 'view' | 'create' | 'edit' | 'delete'; label: string }[]
}[] = [
  {
    key: 'service_orders',
    label: 'Ordens de Serviço',
    description: 'Visualização, abertura de novas OS, edição e cancelamento',
    actions: [
      { key: 'view', label: 'Ver' },
      { key: 'create', label: 'Criar' },
      { key: 'edit', label: 'Editar' },
      { key: 'delete', label: 'Excluir' },
    ],
  },
  {
    key: 'clients',
    label: 'Clientes',
    description: 'Cadastro de clientes, endereços e contatos',
    actions: [
      { key: 'view', label: 'Ver' },
      { key: 'create', label: 'Cadastrar' },
      { key: 'edit', label: 'Editar' },
      { key: 'delete', label: 'Excluir' },
    ],
  },
  {
    key: 'equipments',
    label: 'Equipamentos',
    description: 'Climatizadores, QR Codes e histórico',
    actions: [
      { key: 'view', label: 'Ver' },
      { key: 'create', label: 'Cadastrar' },
      { key: 'edit', label: 'Editar' },
      { key: 'delete', label: 'Excluir' },
    ],
  },
  {
    key: 'catalog',
    label: 'Catálogo & Preços',
    description: 'Peças, produtos e serviços cadastrados',
    actions: [
      { key: 'view', label: 'Ver' },
      { key: 'create', label: 'Cadastrar' },
      { key: 'edit', label: 'Editar' },
      { key: 'delete', label: 'Excluir' },
    ],
  },
  {
    key: 'stock',
    label: 'Estoque',
    description: 'Lançamentos de entrada e movimentação de estoque',
    actions: [
      { key: 'view', label: 'Ver' },
      { key: 'create', label: 'Lançar Entrada' },
      { key: 'edit', label: 'Ajustar' },
      { key: 'delete', label: 'Excluir' },
    ],
  },
  {
    key: 'technicians',
    label: 'Técnicos de Campo',
    description: 'Gestão de veículos e equipe técnica',
    actions: [
      { key: 'view', label: 'Ver' },
      { key: 'create', label: 'Cadastrar' },
      { key: 'edit', label: 'Editar' },
      { key: 'delete', label: 'Excluir' },
    ],
  },
  // ÁREAS COMERCIAIS — faltavam na tela (relatado pelo dono em 24/11/2026:
  // "faltou atualizar com as seções comerciais"). Sem elas não havia como dar
  // ao vendedor acesso ao funil e ao orçamento por permissão individual: a tela
  // só conhecia OS, clientes, equipamentos, catálogo, estoque, técnicos e
  // configurações.
  {
    key: 'crm',
    label: 'Comercial (funil e vendas)',
    description: 'Funil de negociações, orçamentos, tarefas comerciais e parceiros',
    actions: [
      { key: 'view', label: 'Ver' },
      { key: 'create', label: 'Criar' },
      { key: 'edit', label: 'Editar' },
      { key: 'delete', label: 'Excluir' },
    ],
  },
  {
    key: 'relatorios',
    label: 'Relatórios em PDF',
    description: 'Relatório comercial e relatório de OS, com a logo da empresa',
    actions: [{ key: 'view', label: 'Gerar' }],
  },
  // CONFIGURAÇÕES SEPARADAS EM DUAS PERMISSÕES.
  //
  // PEDIDO DO DONO (26/11/2026): o vendedor tem "apenas questionário, sem
  // controle de acesso". Com uma permissão só, dar questionário obrigava a dar
  // também a lista de usuários — o vendedor poderia promover a si mesmo a
  // administrador pela tela. Agora são duas chaves: `questionnaires` (aba de
  // checklists) e `settings` (aba de usuários).
  {
    key: 'questionnaires',
    label: 'Questionários',
    description: 'Checklists de execução e de preparação da OS',
    actions: [
      { key: 'view', label: 'Acessar' },
      { key: 'create', label: 'Criar' },
      { key: 'edit', label: 'Editar' },
      { key: 'delete', label: 'Excluir' },
    ],
  },
  {
    key: 'settings',
    label: 'Controle de acesso',
    description: 'Criar usuários e definir permissões (dá poder sobre as outras áreas)',
    actions: [
      { key: 'view', label: 'Acessar' },
      { key: 'edit', label: 'Gerenciar' },
    ],
  },
]

/**
 * Permissões de partida por perfil.
 *
 * `custom` NÃO é papel: é o nome do preset "ajustar na mão". O papel gravado é
 * sempre `sales` — o banco recusa `custom` (era o defeito do "Nível de acesso
 * está inválido").
 */
export function defaultPermissionsForProfile(
  profile: 'admin' | 'technician' | 'os_only' | 'sales' | 'custom',
): UserPermissions {
  if (profile === 'admin') {
    const full: UserPermissions = {}
    for (const a of AREAS_CONFIG) {
      full[a.key] = { view: true, create: true, edit: true, delete: true }
    }
    return full
  }

  // TÉCNICO — tabela definida pelo dono em 26/11/2026:
  //   OS ver · Clientes ver · Equipamentos ver · Catálogo ver · Estoque ver
  //   Técnicos ver · Comercial NADA · Relatórios gerar · Configurações NADA
  // Executar a OS continua liberado: é o trabalho dele. `edit` em OS é o que
  // abrange iniciar, pausar e finalizar.
  if (profile === 'technician') {
    return {
      service_orders: { view: true, edit: true },
      clients: { view: true },
      equipments: { view: true },
      catalog: { view: true },
      stock: { view: true },
      technicians: { view: true },
      relatorios: { view: true },
      // crm, questionnaires e settings ficam de fora, de propósito.
      // Travar `questionnaires` em false (e não só omitir) é deliberado: se o
      // administrador abrir o "Personalizado" e marcar tudo, o técnico não pode
      // herdar a administração de checklist sem escolha explícita.
      questionnaires: { view: false, create: false, edit: false, delete: false },
    }
  }

  // VENDEDOR — tabela definida pelo dono em 26/11/2026:
  //   OS ver · Clientes TUDO · Equipamentos TUDO · Catálogo TUDO · Estoque ver
  //   Técnicos ver · Comercial TUDO · Relatórios gerar
  //   Configurações: APENAS questionário, sem controle de acesso
  if (profile === 'sales') {
    return {
      service_orders: { view: true },
      clients: { view: true, create: true, edit: true, delete: true },
      equipments: { view: true, create: true, edit: true, delete: true },
      catalog: { view: true, create: true, edit: true, delete: true },
      stock: { view: true },
      technicians: { view: true },
      crm: { view: true, create: true, edit: true, delete: true },
      relatorios: { view: true },
      // Só a aba de questionários. A aba de usuários fica fora — era o risco
      // de o vendedor mexer em controle de acesso.
      questionnaires: { view: true, create: true, edit: true },
    }
  }

  if (profile === 'os_only') {
    return {
      service_orders: { view: true, create: true, edit: true },
      clients: { view: true },
      equipments: { view: true },
      catalog: { view: true },
      stock: { view: true },
      technicians: { view: true },
      relatorios: { view: true },
    }
  }

  // "custom": começa enxuto e o administrador liga o que fizer sentido.
  return {
    service_orders: { view: true },
    clients: { view: true },
    relatorios: { view: true },
  }
}

export default function UserManagementSection() {
  const { user: currentUser } = useAuth()
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingUserId, setEditingUserId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Form
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  // Só aparece quando o usuário edita a PRÓPRIA conta: o servidor exige a
  // senha atual para trocar a própria senha.
  const [senhaAtual, setSenhaAtual] = useState('')
  // Papel GRAVADO no banco. Nunca 'custom': o select aceita admin, technician
  // e sales. Era isso que produzia "Nível de acesso está inválido".
  const [role, setRole] = useState<UserRole>('sales')
  // "Personalizado" é só um rótulo de tela: diz que o administrador está
  // ajustando permissão na mão. O papel continua sendo um dos três válidos.
  const [personalizado, setPersonalizado] = useState(false)
  const [phone, setPhone] = useState('')
  const [vehicle, setVehicle] = useState('')
  const [active, setActive] = useState(true)
  const [permissions, setPermissions] = useState<UserPermissions>(
    defaultPermissionsForProfile('os_only'),
  )

  /**
   * EMPRESAS QUE ESTE USUÁRIO PODE USAR (dono, 18/12/2026).
   *
   * "Prender um usuário em uma, duas ou nas três empresas, parecido como o
   * seletor de permissões."
   *
   * LISTA VAZIA = TODAS. É o estado de todo usuário que já existe, e é o que
   * mantém o comportamento atual até alguém decidir limitar. Guardar as três
   * marcadas seria diferente de "sem restrição" no dia em que uma quarta
   * empresa for criada — o usuário não veria a nova sem ninguém ter pedido.
   */
  const [empresasPermitidas, setEmpresasPermitidas] = useState<string[]>([])
  const [listaEmpresas, setListaEmpresas] = useState<
    Array<{
      id: string
      apelido?: string
      cnpj?: string
      cidade?: string
      uf?: string
      cor?: string
    }>
  >([])

  useEffect(() => {
    loadUsers()
  }, [])

  /**
   * As empresas do seletor vêm do SERVIDOR, não de uma lista fixa no código:
   * empresa nova aparece aqui sozinha. Falha de rede devolve lista vazia e o
   * bloco não é renderizado — o cadastro continua funcionando sem ele.
   */
  useEffect(() => {
    let ativo = true
    ;(async () => {
      try {
        const lista = await pb.collection('empresa').getFullList({
          sort: 'ordem',
          filter: 'ativa = true',
          requestKey: null,
        })
        if (ativo) setListaEmpresas(lista as never)
      } catch {
        if (ativo) setListaEmpresas([])
      }
    })()
    return () => {
      ativo = false
    }
  }, [])

  const loadUsers = async () => {
    try {
      setLoading(true)
      const list = await usersService.getAll()
      setUsers(list)
    } catch (err) {
      console.error(err)
      toast.error('Erro ao carregar lista de usuários.')
    } finally {
      setLoading(false)
    }
  }

  const handleOpenCreate = () => {
    setEditingUserId(null)
    setName('')
    setEmail('')
    setPassword('')
    setSenhaAtual('')
    setPhone('')
    setVehicle('')
    setActive(true)
    setRole('sales')
    setPersonalizado(false)
    setPermissions(defaultPermissionsForProfile('os_only'))
    setEmpresasPermitidas([])
    setModalOpen(true)
  }

  /**
   * Marca/desmarca uma empresa para este usuário.
   *
   * LISTA VAZIA = TODAS (ver o comentário do estado `empresasPermitidas`).
   * Por isso desmarcar a última empresa NÃO deixa a lista vazia por acidente
   * de digitação: ela volta a significar "todas", que é o padrão. O botão
   * "Liberar todas as empresas" faz isso de forma explícita, para o
   * administrador não descobrir o comportamento por acidente.
   */
  const toggleEmpresa = (id: string) => {
    setEmpresasPermitidas((atual) =>
      atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id],
    )
  }

  const handleOpenEdit = (u: User) => {
    setEditingUserId(u.id)
    setName(u.name)
    setEmail(u.email)
    setPassword('')
    setSenhaAtual('')
    setPhone(u.phone || '')
    setVehicle(u.vehicle || '')
    setActive(u.active !== false)
    setRole(u.role || 'sales')
    /**
     * ABRIR UM USUÁRIO `custom` COMO PERSONALIZADO.
     *
     * Sem esta linha, abrir um usuário personalizado deixava o cartão
     * "Personalizado" DESMARCADO — e ao salvar ele voltava para o preset do
     * papel, apagando o ajuste que o dono tinha feito.
     */
    setPersonalizado(u.role === 'custom')
    setPermissions(
      u.role === 'admin'
        ? defaultPermissionsForProfile('admin')
        : u.role === 'technician'
          ? u.permissions || defaultPermissionsForProfile('technician')
          : u.role === 'sales'
            ? u.permissions || defaultPermissionsForProfile('sales')
            : // custom e qualquer outro: o que está gravado manda
              u.permissions || defaultPermissionsForProfile('custom'),
    )
    setEmpresasPermitidas(Array.isArray(u.empresas) ? u.empresas : [])
    setModalOpen(true)
  }

  /**
   * Presets de perfil.
   *
   * `custom` é só o NOME do preset de permissões livres — o papel gravado é
   * SEMPRE um que o banco aceita (`admin`, `technician`, `sales`).
   *
   * Era aqui que nascia o bug: o preset "personalizado" gravava
   * `role: 'custom'`, o select da coleção não tem esse valor e o servidor
   * devolvia "Nível de acesso está inválido". Agora "personalizado" vira
   * `sales` (vendedor com permissões ajustadas na mão), que é o papel real
   * para quem trabalha no comercial.
   */
  const handleSelectPreset = (preset: 'admin' | 'technician' | 'sales' | 'os_only' | 'custom') => {
    if (preset === 'admin') {
      setRole('admin')
      setPermissions(defaultPermissionsForProfile('admin'))
    } else if (preset === 'technician') {
      setRole('technician')
      setPermissions(defaultPermissionsForProfile('technician'))
    } else if (preset === 'sales') {
      setRole('sales')
      setPersonalizado(false)
      setPermissions(defaultPermissionsForProfile('sales'))
    } else if (preset === 'os_only') {
      // "Só OS": papel de técnico, permissões maiores. Ele continua sendo
      // técnico no banco — muda o que pode fazer, não o papel.
      setRole('technician')
      setPersonalizado(false)
      setPermissions(defaultPermissionsForProfile('os_only'))
    } else {
      /**
       * PERSONALIZADO GRAVA `custom` — a tela decidia uma coisa e o banco
       * gravava outra.
       *
       * Aqui estava o segundo ponto que fazia "personalizado virar vendedor".
       * O comentário dizia "papel de VENDEDOR (válido no banco)" porque, antes
       * da migration 0069, `custom` não era aceito. Agora é.
       */
      setRole('custom')
      setPersonalizado(true)
      setPermissions(defaultPermissionsForProfile('custom'))
    }
  }

  const toggleAction = (
    areaKey: keyof UserPermissions,
    actionKey: 'view' | 'create' | 'edit' | 'delete',
  ) => {
    setPermissions((prev) => {
      const currentArea = prev[areaKey] || {}
      const nextVal = !currentArea[actionKey]
      const updatedArea = { ...currentArea, [actionKey]: nextVal }
      // If toggled create/edit/delete, ensure view is also on
      if (nextVal && actionKey !== 'view') {
        updatedArea.view = true
      }
      return { ...prev, [areaKey]: updatedArea }
    })
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmedEmail = email.trim()
    const trimmedName = name.trim()
    const trimmedPass = password.trim()

    if (!trimmedName) {
      toast.error('Informe o nome completo do usuário.')
      return
    }
    if (!trimmedEmail) {
      toast.error('Informe o e-mail de acesso do usuário.')
      return
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(trimmedEmail)) {
      toast.error(
        'Formato de e-mail inválido. Utilize um endereço válido (ex: usuario@empresa.com.br).',
      )
      return
    }

    // Verificação de e-mail já existente entre os usuários carregados.
    // Alguns registros vêm sem e-mail (usuário criado antes do campo ou sem permissão
    // de ver o e-mail no servidor): sem o `?? ''` a comparação estourava
    // "Cannot read properties of undefined (reading 'toLowerCase')" e travava o salvamento.
    const emailConflict = users.find((u) => {
      if (u.id === editingUserId) return false
      const otherEmail = (u.email ?? '').trim().toLowerCase()
      return otherEmail !== '' && otherEmail === trimmedEmail.toLowerCase()
    })
    if (emailConflict) {
      toast.error(
        `O e-mail "${trimmedEmail}" já está cadastrado para o usuário "${emailConflict.name || 'sem nome'}".`,
      )
      return
    }

    // Validação de senha: na criação ou se informada na edição
    if (!editingUserId) {
      if (!trimmedPass) {
        toast.error('A senha de acesso é obrigatória para o novo usuário.')
        return
      }
      if (trimmedPass.length < 8) {
        toast.error('Senha fraca ou muito curta: a senha deve conter no mínimo 8 caracteres.')
        return
      }
    } else if (trimmedPass && trimmedPass.length < 8) {
      toast.error('Senha fraca ou muito curta: a nova senha deve conter no mínimo 8 caracteres.')
      return
    }

    // Safety: check if user is editing themselves and trying to strip their admin role or deactivate
    if (editingUserId === currentUser?.id) {
      if (role !== 'admin') {
        toast.error('Você não pode remover seu próprio perfil de Administrador.')
        return
      }
      if (!active) {
        toast.error('Você não pode desativar seu próprio acesso administrativo.')
        return
      }
    }

    // TRAVA DE SEGURANÇA: o banco só aceita estes três papéis.
    //
    // O bug de 24/11/2026 ("Nível de acesso está inválido") foi a tela mandar
    // `custom`. Uma validação aqui impede que uma mudança futura na interface
    // devolva o problema: se vier algo fora da lista, salva como vendedor em
    // vez de falhar — o administrador escolheu o que a pessoa PODE, e o papel
    // é só o rótulo do vínculo.
    /**
     * `custom` ENTRA NA LISTA — e esta é a SEGUNDA vez que corrijo aqui.
     *
     * O dono relatou em 27/11/2026: "coloquei como personalizado, selecionei os
     * campos, ao finalizar ele ficou como vendedor". Esta linha era a causa:
     * qualquer papel fora de admin/technician/sales virava `sales` no momento
     * de salvar.
     *
     * Eu já tinha editado esta linha antes e o build passou — mas a edição NÃO
     * estava no arquivo. Lição: depois de corrigir, LER de volta e conferir; e
     * testar SALVANDO pelo formulário, não só conferindo o banco.
     */
    const PAPEIS_VALIDOS: UserRole[] = ['admin', 'technician', 'sales', 'custom']
    const papelFinal: UserRole = PAPEIS_VALIDOS.includes(role) ? role : 'custom'

    setSaving(true)
    try {
      if (editingUserId) {
        // Envia só o que tem valor: o servidor recusa senha em branco
        // ("Cannot be blank") e campo vazio apagaria dado bom do usuário.
        const payload: Record<string, unknown> = {
          name: trimmedName,
          email: trimmedEmail,
          role: papelFinal,
          active,
          permissions: papelFinal === 'admin' ? defaultPermissionsForProfile('admin') : permissions,
        }
        // Telefone e veículo aceitam vazio (serve para apagar o dado), então vão sempre.
        payload.phone = phone.trim()
        payload.vehicle = vehicle.trim()
        /**
         * EMPRESAS PERMITIDAS (18/12/2026).
         *
         * VAI SEMPRE, inclusive vazia: lista vazia é o que significa "todas".
         * Se só mandasse quando houvesse itens, tirar a restrição de um
         * usuário seria impossível — o servidor manteria a lista antiga e o
         * administrador acharia que liberou.
         */
        payload.empresas = empresasPermitidas
        // A senha NÃO vai no update do registro: o PocketBase exige
        // `oldPassword` em qualquer troca de senha, e enviá-la aqui fazia o
        // salvamento inteiro falhar. A troca acontece nas rotas próprias.
        await usersService.update(editingUserId, payload as Partial<User>)

        if (trimmedPass) {
          const ehMinhaConta = editingUserId === currentUser?.id
          if (ehMinhaConta) {
            if (!senhaAtual.trim()) {
              throw new Error('Informe a senha atual para trocar a sua própria senha.')
            }
            await usersService.trocarMinhaSenha(senhaAtual.trim(), trimmedPass)
          } else {
            await usersService.redefinirSenha(editingUserId, trimmedPass)
          }
        }

        toast.success(
          trimmedPass
            ? `Usuário ${name} atualizado e senha redefinida!`
            : `Usuário ${name} atualizado com sucesso!`,
        )
      } else {
        // Create
        await usersService.create({
          name: name.trim(),
          email: email.trim(),
          password: password.trim(),
          passwordConfirm: password.trim(),
          role: papelFinal,
          phone: phone.trim() || undefined,
          vehicle: vehicle.trim() || undefined,
          active,
          permissions: papelFinal === 'admin' ? defaultPermissionsForProfile('admin') : permissions,
          empresas: empresasPermitidas,
          // EMAIL VISÍVEL — é isto que faz o e-mail aparecer na lista.
          //
          // BUG (relatado pelo dono em 26/11/2026): "ao cadastrar um vendedor, o
          // email dele não está aparecendo como os outros cadastros, mas o
          // acesso funciona".
          //
          // Causa: no PocketBase, `emailVisibility = false` (padrão) faz a API
          // devolver `email: ""` na listagem — o dado existe no banco e o login
          // funciona, mas a tela mostra vazio. Os usuários antigos foram
          // corrigidos em massa pela migration 0022; os criados DEPOIS pela tela
          // nasciam com false porque o payload não mandava o campo.
          emailVisibility: true,
        })
        toast.success(`Novo usuário ${name} cadastrado com sucesso!`)
      }
      setModalOpen(false)
      await loadUsers()
    } catch (err: any) {
      console.error(err)
      const detail = describeSaveError(err)
      const friendlyMsg = translateAuthError(err, editingUserId ? 'update_user' : 'create_user')
      toast.error(detail ? `${friendlyMsg.split(':')[0]}: ${detail}` : friendlyMsg)
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (u: User) => {
    if (u.id === currentUser?.id) {
      toast.error('Você não pode desativar sua própria conta.')
      return
    }
    const nextState = u.active === false ? true : false
    try {
      await usersService.update(u.id, { active: nextState })
      toast.success(nextState ? `Usuário ${u.name} ativado.` : `Usuário ${u.name} desativado.`)
      await loadUsers()
    } catch (err) {
      toast.error('Erro ao alterar status do usuário.')
    }
  }

  const handleDelete = async (u: User) => {
    if (u.id === currentUser?.id) {
      toast.error('Você não pode excluir sua própria conta administradora.')
      return
    }

    // Safety: ensure there's at least one other active admin
    const otherAdmins = users.filter(
      (o) => o.id !== u.id && o.role === 'admin' && o.active !== false,
    )
    if (u.role === 'admin' && otherAdmins.length === 0) {
      toast.error('Operação bloqueada: o sistema precisa manter pelo menos um administrador ativo.')
      return
    }

    if (!confirm(`Excluir o login de "${u.name}" (${u.email})? Esta ação não pode ser desfeita.`)) {
      return
    }

    try {
      await usersService.delete(u.id)
      toast.success('Usuário removido com sucesso.')
      await loadUsers()
    } catch (err) {
      toast.error('Erro ao excluir usuário.')
    }
  }

  return (
    <div className="bg-[#121926] border border-slate-800 rounded-2xl p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-[#81C64D]" />
            Gestão de Usuários & Controle de Acesso
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Cadastre novos logins com perfil de Administrador, Técnico ou personalizado com
            permissões granulares por área.
          </p>
        </div>

        <Button
          onClick={handleOpenCreate}
          className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 shadow-md shadow-[#81C64D]/20 w-fit shrink-0"
        >
          <Plus className="w-4 h-4 mr-1.5" />
          Novo Usuário / Login
        </Button>
      </div>

      {/* Users List */}
      {loading ? (
        <div className="flex items-center justify-center py-8 text-slate-400 text-xs">
          <Loader2 className="w-4 h-4 animate-spin mr-2" />
          Carregando usuários...
        </div>
      ) : users.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
          Nenhum usuário cadastrado.
        </div>
      ) : (
        <div className="space-y-2">
          {users.map((u) => {
            const isSelf = u.id === currentUser?.id
            const isAdmin = u.role === 'admin'
            const isTech = u.role === 'technician'
            // VENDEDOR É UM PAPEL PRÓPRIO, não "personalizado".
            //
            // BUG (relatado pelo dono em 26/11/2026): "criei um perfil de
            // vendedor para o Regis, mas aparece como personalizado".
            //
            // A lista tinha só duas perguntas: é admin? é técnico? Qualquer
            // outro caía no rótulo roxo "Acesso Personalizado" — inclusive
            // vendedor, que é um papel válido no banco desde a criação do
            // módulo comercial. O dado estava certo (`role: 'sales'`); a tela
            // é que não conhecia o terceiro papel.
            const isVendedor = u.role === 'sales'
            // "Personalizado" só faz sentido quando NÃO é um dos três papéis.
            /**
             * `custom` é o PAPEL gravado, não "qualquer outro".
             * Derivar fazia um papel desconhecido aparecer como personalizado.
             */
            const isCustom = u.role === 'custom'
            const isActive = u.active !== false

            return (
              <div
                key={u.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 hover:border-slate-700 transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-white">{u.name}</span>
                    <span className="text-xs text-slate-400 font-mono">({u.email})</span>

                    {isAdmin ? (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#81C64D]/20 text-[#81C64D] border border-[#81C64D]/30 flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" />
                        Administrador Total
                      </span>
                    ) : isTech ? (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#314366] text-slate-200 border border-slate-700 flex items-center gap-1">
                        <Wrench className="w-3 h-3" />
                        Técnico de Campo
                      </span>
                    ) : isVendedor ? (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                        <TrendingUp className="w-3 h-3" />
                        Vendedor
                      </span>
                    ) : (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                        <Sliders className="w-3 h-3" />
                        Acesso Personalizado
                      </span>
                    )}

                    <span
                      className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-full ${
                        isActive
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {isActive ? 'ATIVO' : 'DESATIVADO'}
                    </span>

                    {isSelf && (
                      <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-300">
                        Você
                      </span>
                    )}
                  </div>

                  <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {u.phone && <span>📞 {u.phone}</span>}
                    {u.vehicle && <span>🚗 {u.vehicle}</span>}
                    {isCustom && u.permissions && (
                      <span className="text-slate-500">
                        Permissões:{' '}
                        {Object.entries(u.permissions)
                          .filter(([_, p]) => p?.view || p?.create || p?.edit)
                          .map(([key]) => {
                            const found = AREAS_CONFIG.find((a) => a.key === key)
                            return found?.label || key
                          })
                          .join(', ') || 'Nenhuma área permitida'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isSelf}
                    onClick={() => handleToggleActive(u)}
                    className="text-[11px] text-slate-300 hover:text-white h-8"
                  >
                    {isActive ? (
                      <>
                        <Lock className="w-3 h-3 mr-1 text-slate-400" />
                        Desativar
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3 h-3 mr-1 text-emerald-400" />
                        Ativar
                      </>
                    )}
                  </Button>

                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleOpenEdit(u)}
                    className="text-[11px] text-[#81C64D] hover:text-[#81C64D] h-8"
                  >
                    <Pencil className="w-3.5 h-3.5 mr-1" />
                    Editar
                  </Button>

                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={isSelf}
                    onClick={() => handleDelete(u)}
                    title={isSelf ? 'Você não pode excluir sua própria conta' : 'Excluir usuário'}
                    className="h-8 w-8 text-slate-400 hover:text-rose-400 disabled:opacity-30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Modal Form */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-2xl shadow-2xl space-y-5 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Shield className="w-4 h-4 text-[#81C64D]" />
                {editingUserId ? 'Editar Usuário & Acessos' : 'Cadastrar Novo Usuário / Login'}
              </h3>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setModalOpen(false)}
                className="h-8 w-8 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">
                    Nome Completo <span className="text-[#81C64D]">*</span>
                  </Label>
                  <Input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: João da Silva"
                    className="bg-slate-900 border-slate-700 text-xs text-white h-9"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">
                    E-mail de Login <span className="text-[#81C64D]">*</span>
                  </Label>
                  <Input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="joao@empresa.com"
                    className="bg-slate-900 border-slate-700 text-xs text-white h-9"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">
                    {editingUserId ? 'Nova Senha (opcional)' : 'Senha de Acesso *'}
                  </Label>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      editingUserId ? 'Deixe em branco p/ manter' : 'Mínimo 8 caracteres'
                    }
                    className="bg-slate-900 border-slate-700 text-xs text-white h-9"
                  />
                  <p className="text-[10px] text-slate-500">
                    {editingUserId
                      ? 'Preencha para redefinir (mín. 8 caracteres).'
                      : 'Mínimo de 8 caracteres.'}
                  </p>
                </div>

                {editingUserId === currentUser?.id && password.trim() !== '' && (
                  <div className="space-y-1">
                    <Label className="text-xs text-slate-300">
                      Sua Senha Atual <span className="text-[#81C64D]">*</span>
                    </Label>
                    <Input
                      type="password"
                      value={senhaAtual}
                      onChange={(e) => setSenhaAtual(e.target.value)}
                      placeholder="Senha que você usa hoje"
                      autoComplete="current-password"
                      className="bg-slate-900 border-slate-700 text-xs text-white h-9"
                    />
                    <p className="text-[10px] text-slate-500">
                      Obrigatória para trocar a sua própria senha.
                    </p>
                  </div>
                )}

                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Telefone / WhatsApp</Label>
                  <Input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(11) 98765-4321"
                    className="bg-slate-900 border-slate-700 text-xs text-white h-9"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Veículo / Placa</Label>
                  <Input
                    value={vehicle}
                    onChange={(e) => setVehicle(e.target.value)}
                    placeholder="Fiorino ABC-1234"
                    className="bg-slate-900 border-slate-700 text-xs text-white h-9"
                  />
                </div>
              </div>

              {/* Perfil Base / Preset */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <Label className="text-xs text-slate-300 font-semibold">
                  Nível de Acesso / Perfil Base
                </Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectPreset('admin')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      role === 'admin'
                        ? 'bg-[#81C64D]/15 border-[#81C64D] text-white'
                        : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#81C64D]" />
                        Administrador
                      </span>
                      {role === 'admin' && <Check className="w-3.5 h-3.5 text-[#81C64D]" />}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Acesso total a tudo, incluindo criação de novos logins e configurações.
                    </p>
                  </button>

                  {/* VENDEDOR: o perfil que faltava. Fica entre administrador e
                      técnico porque é o segundo papel mais amplo — vê o
                      comercial inteiro. */}
                  <button
                    type="button"
                    onClick={() => handleSelectPreset('sales')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      role === 'sales' && !personalizado
                        ? 'bg-emerald-500/15 border-emerald-500 text-white'
                        : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                        Vendedor
                      </span>
                      {role === 'sales' && !personalizado && (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Funil, orçamento, parceiros e relatório. Não executa OS nem mexe em estoque.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectPreset('technician')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      role === 'technician'
                        ? 'bg-[#314366] border-sky-400 text-white'
                        : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-sky-400" />
                        Técnico
                      </span>
                      {role === 'technician' && <Check className="w-3.5 h-3.5 text-sky-400" />}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      As OS dele, equipamentos e o estoque do veículo.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectPreset('custom')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      personalizado
                        ? 'bg-purple-500/15 border-purple-500 text-white'
                        : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold flex items-center gap-1.5">
                        <Sliders className="w-3.5 h-3.5 text-purple-400" />
                        Personalizado
                      </span>
                      {personalizado && <Check className="w-3.5 h-3.5 text-purple-400" />}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Marque na mão o que a pessoa pode em cada seção. O papel fica como Vendedor.
                    </p>
                  </button>
                </div>
              </div>

              {/* Toggles por Área (quando custom ou p/ visualização) */}
              {role !== 'admin' && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-slate-300 font-semibold">
                      Permissões Detalhadas por Área
                    </Label>
                    <span className="text-[11px] text-slate-400">
                      Selecione o que este login pode acessar
                    </span>
                  </div>

                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {AREAS_CONFIG.map((area) => {
                      const areaPerm = permissions[area.key] || {}
                      return (
                        <div
                          key={area.key}
                          className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="text-xs font-bold text-white">{area.label}</span>
                              <p className="text-[10px] text-slate-400">{area.description}</p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800/60">
                            {area.actions.map((act) => {
                              const checked = Boolean(areaPerm[act.key])
                              return (
                                <label
                                  key={act.key}
                                  className={`flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-md cursor-pointer transition-colors border ${
                                    checked
                                      ? 'bg-[#81C64D]/15 border-[#81C64D]/40 text-[#81C64D] font-semibold'
                                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleAction(area.key, act.key)}
                                    className="accent-[#81C64D] w-3 h-3"
                                  />
                                  {act.label}
                                </label>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* EMPRESAS QUE ESTE USUÁRIO PODE USAR (18/12/2026) */}
              {role !== 'admin' && listaEmpresas.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-slate-300 font-semibold">Empresas</Label>
                    <span className="text-[11px] text-slate-400">
                      {empresasPermitidas.length === 0
                        ? 'Todas'
                        : `${empresasPermitidas.length} de ${listaEmpresas.length}`}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-snug">
                    Sem nenhuma marcada, o usuário usa as três. Marcar restringe o seletor de
                    empresa dele — o administrador nunca é restringido.
                  </p>

                  <div className="space-y-1.5">
                    {listaEmpresas.map((e) => {
                      const marcada = empresasPermitidas.includes(e.id)
                      return (
                        <button
                          key={e.id}
                          type="button"
                          onClick={() => toggleEmpresa(e.id)}
                          className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors ${
                            marcada
                              ? 'bg-[#81C64D]/10 border-[#81C64D]/50'
                              : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                          }`}
                          aria-pressed={marcada}
                        >
                          <span className="pointer-events-none min-w-0">
                            <span className="block text-xs font-bold text-white truncate">
                              {e.apelido || 'Empresa'}
                            </span>
                            <span className="block text-[10px] text-slate-400 truncate">
                              {e.cnpj}
                              {e.cidade ? ` · ${e.cidade}` : ''}
                              {e.uf ? `/${e.uf}` : ''}
                            </span>
                          </span>
                          <span
                            className={`pointer-events-none shrink-0 w-4 h-4 rounded border flex items-center justify-center ${
                              marcada ? 'bg-[#81C64D] border-[#81C64D]' : 'border-slate-600'
                            }`}
                          >
                            {marcada && <Check className="w-3 h-3 text-[#111827]" />}
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  {empresasPermitidas.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setEmpresasPermitidas([])}
                      className="text-[11px] text-slate-400 hover:text-slate-200 underline"
                    >
                      Liberar todas as empresas
                    </button>
                  )}
                </div>
              )}

              {/* Status Ativo */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="accent-[#81C64D] w-4 h-4"
                  />
                  <span>Usuário com acesso ativo (pode fazer login no app)</span>
                </label>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setModalOpen(false)}
                    className="border-slate-700 bg-slate-800 text-slate-200 text-xs h-9"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    disabled={saving}
                    className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-4"
                  >
                    {saving ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-1" />
                    ) : (
                      <Check className="w-4 h-4 mr-1" />
                    )}
                    {editingUserId ? 'Salvar Alterações' : 'Criar Login'}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
