import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useState, useEffect } from 'react'
import {
  LayoutDashboard,
  Calendar,
  ClipboardList,
  Package,
  Settings,
  LogOut,
  Menu,
  X,
  Wifi,
  WifiOff,
  TrendingUp,
  ListChecks,
  Handshake,
  FileText,
  Factory,
  Users,
  Tags,
  ChevronDown,
  ChevronRight,
  Download,
  Bot,
  Wrench,
  MessageSquare,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import { toast } from 'sonner'
import SeletorEmpresa from '@/components/SeletorEmpresa'
import { useEmpresa } from '@/contexts/EmpresaContext'
import InstallAppButton from '@/components/InstallAppButton'
export default function Layout() {
  const { user, isAdmin, isTechnician, canView, logout, modoOffline, diasOffline } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  // Grupo "Comercial" fechado por padrão: assim o menu cabe na tela e o
  // "Assistente" fica sempre visível. Abre sozinho na tela do grupo.
  const [abrirComercial, setAbrirComercial] = useState(false)
  // Estado separado para o celular: o desktop e o menu mobile são dois
  // componentes diferentes, cada um com o seu recolhimento. Compartilhar o
  // mesmo estado faria abrir num e fechar no outro sem o usuário entender.
  const [abrirComercialMobile, setAbrirComercialMobile] = useState(false)

  /**
   * EMPRESA ATIVA (dono, 17/12/2026): "escolher de quem será esse pedido ou OS".
   *
   * O seletor fica no cabeçalho e vale para a sessão inteira — não existe um
   * campo de empresa em cada formulário. É isso que evita o usuário gerar um
   * pedido no CNPJ errado por ter esquecido de trocar em alguma tela.
   *
   * ---------------------------------------------------------------------------
   * TROCAR DE EMPRESA PRECISA RECARREGAR A TELA (medido 18/12/2026).
   *
   * DEFEITO RELATADO PELO DONO, com três prints: "note que não alterou nas três
   * empresas eu continuo vendo tudo OS, OP e negociações que antes eram só da
   * perferro. Quando for analisar e comprovar precisa ter certeza e olhar o
   * resultado da tela também".
   *
   * CAUSA MEDIDA, e eu errei ao dizer antes que já filtrava: o filtro EXISTIA e
   * funcionava — trocando a empresa e RECARREGANDO a página, a lista ia para 0
   * OS (medido no Chrome em /servicos com a GF MT ativa). O que faltava era o
   * recarregamento: as telas buscam os dados num `useEffect(..., [])`, que roda
   * UMA VEZ SÓ. Trocar a empresa mudava o contexto, mas nenhuma tela pedia os
   * dados de novo — a lista da empresa anterior continuava na tela, dando a
   * impressão exata de que o filtro não existia.
   *
   * A CORREÇÃO: `key` no conteúdo. Ao mudar a empresa, o React DESMONTA e
   * REMONTA a tela inteira — e todo `useEffect` de carga roda de novo, sem eu
   * precisar mexer em cada tela (são mais de dez).
   *
   * Por que `key` e não um evento: `key` é o mecanismo do React que garante
   * remontagem. Um estado compartilhado exigiria que cada tela soubesse reagir,
   * e a primeira que esquecesse voltaria a mostrar dado da empresa errada.
   */
  const { descricao: empresaAtiva, empresaId } = useEmpresa()

  const isComercialRoute = location.pathname.startsWith('/comercial')

  /**
   * Abre o grupo Comercial quando a pessoa entra numa tela dele.
   *
   * PRECISA FICAR ANTES DO `return` condicional de /login: hook chamado
   * depois de um return só roda em alguns renders, e o React recusa (foi o
   * erro que derrubou o lint na 0.0.569).
   */
  useEffect(() => {
    if (isComercialRoute) setAbrirComercial(true)
  }, [isComercialRoute])

  // If we are on public QR code page or login page, do not render layout chrome
  if (location.pathname.startsWith('/public/') || location.pathname === '/login') {
    return <Outlet />
  }

  const handleLogout = () => {
    logout()
    navigate('/login')
    toast.success('Sessão encerrada.')
  }

  const navItems = [
    {
      label: 'Painel & Calendário',
      icon: LayoutDashboard,
      path: '/',
      show: !canView('crm') || isAdmin,
    },
    {
      label: 'Agenda Comercial',
      icon: Calendar,
      path: '/comercial',
      show: canView('crm'),
    },
  ]

  /**
   * GRUPO COMERCIAL — recolhível.
   *
   * Estes itens existiam no menu mas poluíam a tela do celular (o dono reclamou
   * que Funil/Tarefas/Parceiros ficavam inalcançáveis). O grupo recolhe no
   * desktop e o menu do celular usa a lista `navItems` abaixo, sempre aberta.
   */
  const comercialItems = [
    {
      label: 'Funil de Negociações',
      icon: TrendingUp,
      path: '/comercial/funil',
      show: canView('crm'),
    },
    {
      label: 'Tarefas Comerciais',
      icon: ListChecks,
      path: '/comercial/tarefas',
      show: canView('crm'),
    },
    { label: 'Parceiros', icon: Handshake, path: '/comercial/revendedores', show: canView('crm') },
    { label: 'Relatórios', icon: FileText, path: '/comercial/relatorio', show: true },
  ]

  const outrosItens = [
    {
      label: 'Ordens de Serviço',
      icon: ClipboardList,
      path: '/servicos',
      show: canView('service_orders'),
    },
    { label: 'Produção', icon: Factory, path: '/producao', show: isAdmin },
    { label: 'Clientes & Equipamentos', icon: Users, path: '/clientes', show: canView('clients') },
    { label: 'Catálogo de Preços', icon: Tags, path: '/catalogo', show: canView('catalog') },
    { label: 'Estoques', icon: Package, path: '/estoques', show: canView('stock') },
    { label: 'Técnicos', icon: Wrench, path: '/tecnicos', show: canView('technicians') },
    {
      label: 'Configurações',
      icon: Settings,
      path: '/configuracoes',
      show: canView('settings') || canView('questionnaires'),
    },
    {
      label: 'Assistente',
      icon: MessageSquare,
      path: '/assistente',
      show: canView('service_orders'),
    },
  ]

  const linkClass = (path: string) => {
    const ativo = path === '/' ? location.pathname === '/' : location.pathname.startsWith(path)
    return cn(
      'flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors min-h-[44px]',
      ativo
        ? 'bg-[#81C64D]/15 text-[#81C64D]'
        : 'text-slate-300 hover:bg-slate-800/60 hover:text-white',
    )
  }

  const fecharMenuMobile = () => setMobileMenuOpen(false)

  const renderMenuLateral = (onNavigate?: () => void) => (
    <div className="flex flex-col h-full">
      <div className="px-3 py-3 border-b border-slate-800 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#81C64D] flex items-center justify-center shrink-0">
            <span className="text-[#111827] font-bold text-xs">P</span>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-white leading-tight truncate">
              Climatizadores Perferro
            </p>
            <p className="text-[10px] text-slate-400 leading-tight">Rota</p>
          </div>
        </div>
        <SeletorEmpresa />
        <div className="flex items-center gap-2 px-1">
          <div className="w-6 h-6 rounded-full bg-slate-700 flex items-center justify-center shrink-0">
            <span className="text-[9px] font-bold text-slate-200">
              {(user?.name || 'PE').slice(0, 2).toUpperCase()}
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-200 leading-tight truncate">
              {user?.name || 'Usuário'}
            </p>
            <p className="text-[9px] text-slate-400 leading-tight">
              {isAdmin ? 'Administrador' : isTechnician ? 'Técnico' : 'Vendedor'}
            </p>
          </div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-0.5">
        {navItems
          .filter((i) => i.show)
          .map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className={linkClass(item.path)}
              onClick={onNavigate}
            >
              <item.icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          ))}

        {canView('crm') && (
          <div>
            <button
              type="button"
              onClick={() => setAbrirComercial((v) => !v)}
              className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800/60 hover:text-white transition-colors min-h-[44px]"
            >
              <TrendingUp className="w-4 h-4 shrink-0" />
              <span className="truncate flex-1 text-left">Comercial</span>
              {abrirComercial ? (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>
            {abrirComercial && (
              <div className="ml-3 pl-2 border-l border-slate-800 space-y-0.5 mt-0.5">
                {comercialItems
                  .filter((i) => i.show)
                  .map((item) => (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      className={linkClass(item.path)}
                      onClick={onNavigate}
                    >
                      <item.icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  ))}
              </div>
            )}
          </div>
        )}

        {outrosItens
          .filter((i) => i.show)
          .map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className={linkClass(item.path)}
              onClick={onNavigate}
            >
              <item.icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          ))}
      </nav>

      <div className="px-2 py-2 border-t border-slate-800 space-y-1">
        {/* Instalar aplicativo — é o que o dono usa no celular; existia no menu. */}
        <InstallAppButton />
        {modoOffline && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-amber-500/15 text-amber-300 text-[10px]">
            <WifiOff className="w-3 h-3 shrink-0" />
            <span>Offline · {diasOffline}d restantes</span>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/10 transition-colors min-h-[44px]"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sair do Sistema</span>
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-[#0d131f] flex">
      {/* Sidebar desktop */}
      <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-[#121926] border-r border-slate-800">
        {renderMenuLateral()}
      </aside>

      {/* Drawer celular */}
      {mobileMenuOpen && (
        <>
          <div className="fixed inset-0 bg-black/60 z-40 lg:hidden" onClick={fecharMenuMobile} />
          <aside
            className="fixed inset-y-0 left-0 w-72 max-w-[85vw] bg-[#121926] border-r border-slate-800 z-50 lg:hidden overflow-y-auto"
            style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
          >
            <button
              type="button"
              onClick={fecharMenuMobile}
              className="absolute top-2 right-2 w-11 h-11 flex items-center justify-center text-slate-300 hover:text-white"
              aria-label="Fechar menu"
            >
              <X className="w-5 h-5" />
            </button>
            {renderMenuLateral(fecharMenuMobile)}
          </aside>
        </>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {/* Header celular */}
        <header
          className="lg:hidden sticky top-0 z-30 bg-[#121926] border-b border-slate-800"
          style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
        >
          <div className="flex items-center gap-2 px-3 py-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="w-11 h-11 flex items-center justify-center text-slate-200 hover:text-white shrink-0"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex-1">
              <SeletorEmpresa compacto />
            </div>
            {modoOffline ? (
              <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <Wifi className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
          </div>
        </header>

        {/* Page Content scrollable */}
        <main
          className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)' }}
        >
          {/* `key` = empresa: trocar de empresa remonta a tela e recarrega os dados. */}
          <Outlet key={empresaId} />
        </main>
      </div>
    </div>
  )
}
