import React, { useEffect, useState } from 'react'
import { clientsService } from '@/services/clients'
import { cnpjService } from '@/services/cnpj'
import { equipmentsService } from '@/services/equipments'
import type { Client, Equipment } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Plus,
  Search,
  Building2,
  Phone,
  Mail,
  MapPin,
  QrCode,
  Wrench,
  ChevronRight,
  ExternalLink,
  Edit,
  Trash2,
  Loader2,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { generateQRCodeSvg, getPublicEquipmentUrl } from '@/lib/qrcode'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'
import { validarCpfCnpj } from '@/lib/documento'

export default function ClientsList() {
  const navigate = useNavigate()
  const { isAdmin, canCreate } = useAuth()
  const canCreateClient = canCreate('clients')
  const [clients, setClients] = useState<Client[]>([])
  const [equipments, setEquipments] = useState<Equipment[]>([])
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('todos')
  const [loading, setLoading] = useState(true)

  // Modal / form for new client
  const [showNewModal, setShowNewModal] = useState(false)
  const [clientName, setClientName] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [document, setDocument] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [address, setAddress] = useState('')
  const [city, setCity] = useState('São Paulo')
  const [state, setState] = useState('SP')
  const [saving, setSaving] = useState(false)
  const [buscandoCnpj, setBuscandoCnpj] = useState(false)

  /**
   * BUSCA AUTOMÁTICA AO SAIR DO CAMPO — 14/12/2026.
   *
   * Pedido do dono: "aplica na tela também". Antes só funcionava pelo botão.
   * Agora, ao sair do campo CNPJ com 14 dígitos, consulta sozinho.
   *
   * CUIDADOS:
   *  - `ultimoCnpjBuscado` evita consultar duas vezes o mesmo número (blur +
   *    clique no botão, ou entrar e sair do campo de novo).
   *  - Não valida DV aqui: quem valida é o servidor, que devolve a mensagem
   *    certa. Duplicar a conta no cliente é duas chances de divergir.
   *  - Continua sem sobrescrever campo já digitado.
   */
  const [ultimoCnpjBuscado, setUltimoCnpjBuscado] = useState('')

  /**
   * BUSCA DE CNPJ NO CADASTRO — 10/12/2026.
   *
   * Puxa razao social, endereco e telefone da Receita pelo CNPJ. O hook do
   * backend (`/backend/v1/cnpj/{cnpj}`) tenta BrasilAPI e, se falhar, CNPJ.ws.
   *
   * REGRAS:
   *  - Nunca sobrescreve o que o usuario ja digitou sem avisar: so preenche
   *    campo VAZIO. Se ele digitou um endereco a mao, esse valor manda.
   *  - Falha na busca nao trava o cadastro: mostra a mensagem e segue.
   *  - O CNPJ e formatado na tela ao terminar.
   */
  const buscarCnpj = async (silencioso = false) => {
    const digitos = document.replace(/[^0-9]/g, '')
    if (digitos.length !== 14) {
      if (!silencioso) toast.error('Digite o CNPJ completo (14 números) antes de buscar.')
      return
    }
    // Ao sair do campo, não consulta de novo o mesmo CNPJ já carregado.
    if (silencioso && ultimoCnpjBuscado === digitos) return
    setUltimoCnpjBuscado(digitos)
    setBuscandoCnpj(true)
    try {
      const resultado = await cnpjService.buscar(digitos)
      if (!resultado.ok || !resultado.dados) {
        toast.error(resultado.motivo || 'Não foi possível consultar o CNPJ agora.')
        return
      }
      const d = resultado.dados!
      // Só preenche o que está vazio: o que o usuário digitou tem prioridade.
      if (!companyName.trim() && d.razao_social) setCompanyName(d.razao_social)
      if (!clientName.trim()) setClientName(d.nome_fantasia || d.razao_social)
      if (!phone.trim() && d.telefone) {
        const t = d.telefone.replace(/[^0-9]/g, '')
        setPhone(
          t.length >= 10
            ? `(${t.slice(0, 2)}) ${t.slice(2, t.length === 11 ? 7 : 6)}-${t.slice(t.length === 11 ? 7 : 6)}`
            : t,
        )
      }
      if (!email.trim() && d.email) setEmail(String(d.email).toLowerCase())
      if (!address.trim() && d.logradouro) {
        setAddress(d.numero ? `${d.logradouro}, ${d.numero}` : d.logradouro)
      }
      if (d.cidade) setCity(d.cidade)
      if (d.estado) setState(d.estado)

      toast.success(`Dados de ${d.razao_social || 'CNPJ'} carregados.`)
      if (resultado.aviso) toast.info(resultado.aviso, { duration: 6000 })
    } catch (err) {
      toast.error('Falha de rede ao consultar o CNPJ. Preencha à mão.')
    } finally {
      setBuscandoCnpj(false)
    }
  }

  const loadData = async () => {
    try {
      setLoading(true)
      const [c, eq] = await Promise.all([clientsService.getAll(), equipmentsService.getAll()])
      setClients(c)
      setEquipments(eq)
    } catch (err) {
      toast.error('Erro ao carregar clientes.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canCreateClient) {
      toast.error('Apenas administradores ou usuários autorizados podem cadastrar novos clientes.')
      return
    }
    if (!clientName.trim()) return
    const documentoValidado = validarCpfCnpj(document)
    if (!documentoValidado.valido) {
      toast.error(documentoValidado.mensagem)
      return
    }
    setSaving(true)
    try {
      await clientsService.create({
        name: clientName,
        company_name: companyName,
        document,
        phone,
        email,
        address,
        city,
        state,
      })
      toast.success('Cliente cadastrado com sucesso!')
      setShowNewModal(false)
      setClientName('')
      setCompanyName('')
      setDocument('')
      setPhone('')
      setEmail('')
      setAddress('')
      loadData()
    } catch (err) {
      toast.error('Erro ao cadastrar cliente.')
    } finally {
      setSaving(false)
    }
  }

  // Rótulo curto do tipo: "Climatizador de Parede" → "Parede".
  const typeLabel = (raw: string) =>
    raw
      .replace(/^Climatizador\s+/i, '')
      .replace(/^de\s+/i, '')
      .trim() || raw

  // Ordem de preferência no filtro; tipos fora desta lista entram no fim, para
  // nenhum equipamento cadastrado ficar sem como ser filtrado.
  const ORDEM_TIPOS = ['Parede', 'Teto', 'Portátil', 'Exaustor']

  const tiposDisponiveis = React.useMemo(() => {
    const contagem = new Map<string, number>()
    equipments.forEach((eq) => {
      const raw = (eq.type ?? '').trim()
      if (!raw) return
      contagem.set(raw, (contagem.get(raw) ?? 0) + 1)
    })
    return [...contagem.entries()]
      .map(([raw, total]) => ({ raw, label: typeLabel(raw), total }))
      .sort((a, b) => {
        const ia = ORDEM_TIPOS.indexOf(a.label)
        const ib = ORDEM_TIPOS.indexOf(b.label)
        if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
        return a.label.localeCompare(b.label, 'pt-BR')
      })
  }, [equipments])

  const equipamentosDoTipo = (clientId: string) =>
    equipments.filter(
      (eq) =>
        eq.client_id === clientId &&
        (typeFilter === 'todos' || (eq.type ?? '').trim() === typeFilter),
    )

  const filtered = clients.filter((c) => {
    const q = search.trim().toLowerCase()
    const bateBusca =
      !q ||
      c.name.toLowerCase().includes(q) ||
      (c.company_name ?? '').toLowerCase().includes(q) ||
      (c.document ?? '').toLowerCase().includes(q) ||
      (c.city ?? '').toLowerCase().includes(q)
    if (!bateBusca) return false
    if (typeFilter === 'todos') return true
    // Com filtro ativo, só aparecem clientes que tenham ao menos um equipamento do tipo.
    return equipments.some((eq) => eq.client_id === c.id && (eq.type ?? '').trim() === typeFilter)
  })

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Clientes & Equipamentos</h1>
          <p className="text-xs text-slate-400 mt-1">
            {search.trim() || typeFilter !== 'todos' ? (
              <>
                Mostrando <strong className="text-[#81C64D]">{filtered.length}</strong> de{' '}
                {clients.length} clientes
              </>
            ) : (
              <>
                <strong className="text-[#81C64D]">{clients.length}</strong>{' '}
                {clients.length === 1 ? 'cliente cadastrado' : 'clientes cadastrados'}
              </>
            )}
          </p>
        </div>{' '}
        {canCreateClient && (
          <Button
            onClick={() => setShowNewModal(true)}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 shadow-md shadow-[#81C64D]/20 w-fit"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Novo Cliente
          </Button>
        )}{' '}
      </div>

      {/* Search + filtro por tipo de equipamento */}
      <div className="bg-[#121926] border border-slate-800 rounded-xl p-3 sm:p-4 space-y-3">
        <div className="relative w-full">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Buscar por nome, razão social, CNPJ ou cidade..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-slate-900 border-slate-700 text-xs text-slate-200 placeholder:text-slate-500 h-11"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Filtrar por tipo de equipamento ({equipments.length})
            </span>
            {typeFilter !== 'todos' && (
              <button
                type="button"
                onClick={() => setTypeFilter('todos')}
                className="text-[11px] text-slate-400 hover:text-white underline underline-offset-2"
              >
                Limpar filtro
              </button>
            )}
          </div>

          {/* Quebra em linhas no celular para nenhuma opção ficar escondida; toque de 44px */}
          <div className="flex flex-wrap gap-2">
            {[
              { value: 'todos', label: 'Todos', total: equipments.length },
              ...tiposDisponiveis.map((t) => ({
                value: t.raw,
                label: t.label,
                total: t.total,
              })),
            ].map((opcao) => {
              const ativo = typeFilter === opcao.value
              return (
                <button
                  key={opcao.value}
                  type="button"
                  onClick={() => setTypeFilter(opcao.value)}
                  aria-pressed={ativo}
                  className={`shrink-0 min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold transition-all flex items-center gap-1.5 ${
                    ativo
                      ? 'bg-[#81C64D] border-[#81C64D] text-[#121926] shadow-md shadow-[#81C64D]/20'
                      : 'bg-slate-900/70 border-slate-700 text-slate-300 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  <span>{opcao.label}</span>
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                      ativo ? 'bg-[#121926]/20 text-[#121926]' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {opcao.total}
                  </span>
                </button>
              )
            })}
          </div>

          {typeFilter !== 'todos' && (
            <p className="text-[11px] text-slate-500">
              Mostrando {filtered.length} {filtered.length === 1 ? 'cliente' : 'clientes'} com
              equipamento do tipo <span className="text-[#81C64D]">{typeLabel(typeFilter)}</span>.
            </p>
          )}
        </div>
      </div>

      {/* New Client Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-lg shadow-2xl space-y-4">
            <h2 className="text-base font-bold text-white">Cadastrar Novo Cliente</h2>

            <form onSubmit={handleCreateClient} className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs text-slate-300">
                  Nome Fantasia / Identificação <span className="text-[#81C64D]">*</span>
                </Label>
                <Input
                  required
                  placeholder="Ex: Hospital Santa Clara - Unidade Jardins"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Razão Social</Label>
                  <Input
                    placeholder="Ex: Rede Hospitalar Santa Clara Ltda"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">
                    CNPJ / CPF <span className="text-[#81C64D]">*</span>
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      required
                      placeholder="Ex: 00.000.000/0001-00"
                      value={document}
                      onChange={(e) => setDocument(e.target.value)}
                      onBlur={() => {
                        if (document.replace(/[^0-9]/g, '').length === 14) void buscarCnpj(true)
                      }}
                      className="bg-slate-900 border-slate-700 text-xs text-white"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void buscarCnpj(false)}
                      disabled={buscandoCnpj || document.replace(/[^0-9]/g, '').length !== 14}
                      title="Buscar dados da empresa na Receita pelo CNPJ"
                      className="shrink-0 border-slate-700 bg-slate-900 text-xs text-[#81C64D] hover:bg-slate-800"
                    >
                      {buscandoCnpj ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Buscar'}
                    </Button>
                  </div>
                  <p className="text-[10px] text-slate-500">
                    Obrigatório e validado pelos dígitos verificadores. CNPJ preenche os dados da
                    Receita ao sair do campo; CPF é manual.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Telefone / WhatsApp</Label>
                  <Input
                    placeholder="(11) 99999-9999"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">E-mail</Label>
                  <Input
                    type="email"
                    placeholder="contato@cliente.com.br"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Endereço Completo</Label>
                <Input
                  placeholder="Av. Paulista, 1000 - Bela Vista"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Cidade</Label>
                  <Input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Estado (UF)</Label>
                  <Input
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowNewModal(false)}
                  className="text-slate-400 hover:text-white text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-5"
                >
                  {saving ? 'Cadastrando...' : 'Salvar Cliente'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Clients Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {loading ? (
          <div className="col-span-2 bg-[#121926] border border-slate-800 rounded-xl p-8 text-center text-slate-400 text-sm">
            Carregando lista de clientes...
          </div>
        ) : filtered.length === 0 ? (
          <div className="col-span-2 bg-[#121926] border border-slate-800 rounded-xl p-12 text-center text-slate-500 text-sm">
            Nenhum cliente encontrado.
          </div>
        ) : (
          filtered.map((client) => {
            // Com filtro de tipo ativo, o cartão mostra só os equipamentos daquele tipo.
            const clientEqs = equipamentosDoTipo(client.id)
            const totalNoCliente = equipments.filter((eq) => eq.client_id === client.id).length

            return (
              <div
                key={client.id}
                className="bg-[#121926] hover:bg-[#151e2e] border border-slate-800 hover:border-slate-700 rounded-2xl p-5 transition-all space-y-4 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-white leading-tight">
                        {client.name}
                      </h3>
                      {client.company_name && (
                        <p className="text-xs text-slate-400">{client.company_name}</p>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold text-[#81C64D] bg-[#81C64D]/15 px-2.5 py-1 rounded-full shrink-0">
                      {clientEqs.length} {clientEqs.length === 1 ? 'equipamento' : 'equipamentos'}
                      {typeFilter !== 'todos' && totalNoCliente > clientEqs.length && (
                        <span className="text-slate-400 font-normal"> de {totalNoCliente}</span>
                      )}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs text-slate-400 mt-3 pt-3 border-t border-slate-800/80">
                    {client.document && <div>CNPJ/CPF: {client.document}</div>}
                    <div className="flex items-center gap-1.5 truncate">
                      <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span className="truncate">
                        {client.address || 'Sem endereço'}, {client.city}/{client.state}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-slate-300">
                      {client.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-slate-500" />
                          {client.phone}
                        </span>
                      )}
                      {client.email && (
                        <span className="flex items-center gap-1 truncate">
                          <Mail className="w-3.5 h-3.5 text-slate-500" />
                          {client.email}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Equipped units list summary */}
                  {clientEqs.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-2">
                      <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                        Equipamentos Instalados:
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {clientEqs.slice(0, 4).map((eq) => (
                          <div
                            key={eq.id}
                            onClick={() => navigate(`/equipamento/${eq.id}`)}
                            className="bg-slate-900/80 hover:bg-slate-800 border border-slate-800 rounded-lg p-2 text-xs flex items-center justify-between cursor-pointer group"
                          >
                            <div className="truncate mr-2">
                              <span className="font-mono text-[#81C64D] font-bold text-[10px] block">
                                {eq.code}
                              </span>
                              <span className="text-white font-medium truncate block">
                                {eq.name}
                              </span>
                              {typeFilter !== 'todos' && (
                                <span className="text-[10px] text-slate-500 truncate block">
                                  {typeLabel((eq.type ?? '').trim()) || 'Sem tipo'}
                                </span>
                              )}
                            </div>
                            <QrCode className="w-4 h-4 text-slate-500 group-hover:text-white shrink-0" />
                          </div>
                        ))}
                      </div>
                      {clientEqs.length > 4 && (
                        <div className="text-[10px] text-slate-500 text-right">
                          + {clientEqs.length - 4} outros equipamentos
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-800">
                  {/* min-h-[40px] e largura cheia: no celular este era um link
                      de 32 px — o técnico errava o toque na lista. Agora é um
                      alvo de 40 px de ponta a ponta do cartão. */}
                  <Button
                    variant="ghost"
                    onClick={() => navigate(`/clientes/${client.id}`)}
                    className="w-full justify-center text-xs text-slate-200 hover:text-white hover:bg-slate-800/60 min-h-[40px]"
                  >
                    Ver ficha e equipamentos
                  </Button>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
