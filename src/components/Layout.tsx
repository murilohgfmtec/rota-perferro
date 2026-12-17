import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import {
  CalendarDays,
  ClipboardList,
  Users,
  Box,
  Layers,
  UserCog,
  Settings,
  LogOut,
  Wrench,
  Shield,
  Menu,
  X,
  ExternalLink,
  Sparkles,
  TrendingUp,
  Filter,
  CheckSquare,
  Building2,
  ChevronDown,
  Factory,
} from 'lucide-react'
import { useState } from 'react'
import logoPerferro from '@/assets/logos-da-perferro-silmples-verd-azul-1-ea0cb.png'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import InstallAppButton from '@/components/InstallAppButton'
import { toast } from 'sonner'
import SeletorEmpresa from '@/components/SeletorEmpresa'
import { useEmpresa } from '@/contexts/EmpresaContext'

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
   */
  const { descricao: empresaAtiva } = useEmpresa()

  // If we are on public QR code page or login page, do not render layout chrome
  if (location.pathname.startsWith('/public/') || location.pathname === '/login') {
    return <Outlet />
  }

  const handleLogout = () => {
    logout()
    navigate('/login')
    toast.info('Sessão encerrada.')
  }

  const navItems = [
    // A agenda comercial vem primeiro para quem vende: é o que organiza o dia.
    ...(canView('crm') && !isAdmin && !isTechnician
      ? [{ to: '/comercial', label: 'Agenda Comercial', icon: CalendarDays }]
      : []),
    // PAINEL & CALENDÁRIO SÓ PARA QUEM ENXERGA A OPERAÇÃO INTEIRA.
    //
    // Pedido do dono (26/11/2026): "para o perfil de vendedor, pode retirar o
    // Painel e Calendário, visto que a Agenda comercial já faz esse papel".
    // O painel mostra OS, atrasos e valor em aberto da empresa — é tela de quem
    // administra, não de quem vende. O vendedor tem a própria agenda.
    ...(!(canView('crm') && !isAdmin && !isTechnician)
      ? [{ to: '/', label: 'Painel & Calendário', icon: CalendarDays }]
      : []),
    ...(canView('crm') && isAdmin
      ? [{ to: '/comercial', label: 'Agenda Comercial', icon: TrendingUp }]
      : []),
    ...(canView('service_orders')
      ? [{ to: '/servicos', label: 'Ordens de Serviço', icon: ClipboardList }]
      : []),

    // PAINEL DE PRODUÇÃO — SÓ ADMINISTRADOR (07/12/2026).
    // O dono pediu que o acompanhamento das ordens de produção do Bling ficasse
    // visível apenas para administradores. Não basta esconder no menu: a rota
    // `/producao` exige `settings` (área de admin) e as rotas do backend e a
    // coleção `bling_ops` checam `role = 'admin'`.
    ...(isAdmin ? [{ to: '/producao', label: 'Produção', icon: Factory }] : []),
    ...(canView('clients') || canView('equipments')
      ? [{ to: '/clientes', label: 'Clientes & Equipamentos', icon: Users }]
      : []),
    ...(canView('catalog') ? [{ to: '/catalogo', label: 'Catálogo de Preços', icon: Box }] : []),
    ...(canView('stock') ? [{ to: '/estoques', label: 'Controle de Estoque', icon: Layers }] : []),
    ...(canView('technicians')
      ? [{ to: '/tecnicos', label: 'Equipe de Técnicos', icon: UserCog }]
      : []),
    // Configurações aparece para quem tem QUALQUER UMA das duas permissões:
    // controle de acesso (admin) ou questionários (vendedor). Sem isso o
    // vendedor não tinha por onde chegar aos checklists.
    ...(canView('settings') || canView('questionnaires')
      ? [{ to: '/configuracoes', label: 'Configurações', icon: Settings }]
      : []),
  ]

  // Submenu "Comercial": com 12 itens o menu não cabia numa tela de notebook
  // (1366x620) e o "Assistente" ficava escondido atrás da rolagem — foi o que
  // o dono relatou. Agrupar o comercial devolve ~120 px sem tirar acesso a
  // nada. A Agenda Comercial fica FORA do grupo: é a tela inicial do vendedor.
  const itensComerciais = [
    ...(canView('crm') ? [{ to: '/comercial/funil', label: 'Funil de Vendas', icon: Filter }] : []),
    ...(canView('crm') ? [{ to: '/comercial/tarefas', label: 'Tarefas', icon: CheckSquare }] : []),
    // "Parceiros" é o nome de negócio; a rota e a coleção seguem
    // `crm_revendedores` para não quebrar link nem dado antigo.
    ...(canView('crm')
      ? [{ to: '/comercial/revendedores', label: 'Parceiros', icon: Building2 }]
      : []),
  ]

  // Nome do agente, como o dono definiu — NÃO renomear.
  // Ele pediu só o rótulo do seletor (Campo → Serviços); trocar o nome do
  // assistente foi erro meu, revertido na 0.0.235.
  const assistenteItem = {
    to: '/assistente',
    label: isAdmin || isTechnician ? 'Assistente Rota' : 'Assistente Comercial',
    icon: Sparkles,
  }

  // Abre sozinho quando o usuário já está numa das telas do grupo.
  const noComercial = ['/comercial/funil', '/comercial/tarefas', '/comercial/revendedores'].some(
    (p) => location.pathname.startsWith(p),
  )

  return (
    <div className="flex h-[100dvh] w-full bg-[#0d131f] text-slate-100 overflow-hidden font-sans">
      {/* Sidebar Desktop - Spotify modern aesthetic */}
      {/* ESTRUTURA QUE AGUENTA CRESCER
          O menu do comercial levou a lista de 9 para 12 itens e, como o aside
          era `justify-between` sem rolagem, os últimos itens (Assistente) e o
          rodapé (Instalar aplicativo / Sair) saíram para fora da tela — sem
          acesso e sem como sair do sistema.
          Correção: três blocos com papéis fixos —
            topo   (logo + perfil)  = shrink-0, nunca encolhe;
            meio   (navegação)      = flex-1 + overflow-y-auto, rola sozinho;
            rodapé (ações)          = shrink-0, sempre visível.
          Assim, adicionar item ao menu nunca mais esconde o "Sair". */}
      <aside className="hidden md:flex flex-col w-64 border-r border-slate-800/80 bg-[#121926] p-4 select-none">
        {/* Topo compacto: com 12 itens no menu, cada 20 px contam. O bloco
            "Rota / Gestão de Campo" saiu porque repetia o que a logo já diz. */}
        <div className="space-y-3 shrink-0">
          {/* Logo & Company branding */}
          <div className="flex items-center gap-3 px-2">
            <img
              src={logoPerferro}
              alt="Perferro Climatizadores"
              className="h-10 w-auto max-w-[80%] object-contain"
            />
          </div>

          {/* ============================================================
              SELETOR DE EMPRESA
              Pedido do dono (17/12/2026): escolher de forma fácil de qual
              CNPJ será o pedido ou a OS.

              POR QUE AQUI, ACIMA DO PERFIL: é a decisão que vale para TUDO
              que o usuário fizer na sequência. Escondido no rodapé ou dentro
              de uma tela de configuração, ele usaria a empresa que ficou de
              ontem sem perceber.

              As duas GF têm o mesmo nome fantasia no cartão CNPJ
              ("CLIMATIZADORES PERFERRO"), então o seletor mostra o CNPJ e a
              UF junto do apelido — sem isso, "Perferro" na tela não informa
              se é a matriz do Paraná ou a filial de Mato Grosso.
              ============================================================ */}
          <SeletorEmpresa variante="escuro" />

          {/* Current profile indicator */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#314366] border border-slate-700 flex items-center justify-center text-xs font-bold text-white shrink-0">
                {user?.name ? user.name.slice(0, 2).toUpperCase() : 'US'}
              </div>
              <div className="overflow-hidden">
                <div className="text-xs font-semibold truncate text-white">
                  {user?.name || 'Usuário'}
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {isAdmin
                    ? 'Administrador'
                    : isTechnician
                      ? 'Técnico de Campo'
                      : 'Acesso Autorizado'}
                </div>
              </div>
            </div>
            {user?.vehicle && (
              <div className="text-[10px] text-slate-400 bg-slate-800/60 rounded px-2 py-1 truncate">
                🚗 {user.vehicle}
              </div>
            )}
          </div>
        </div>

        {/* Meio: a navegação rola sozinha. `min-h-0` é o que permite o
            overflow funcionar dentro de um flex column — sem ele o filho
            cresce e empurra tudo de novo. */}
        <nav className="flex-1 min-h-0 overflow-y-auto space-y-1 -mx-1 px-1 py-1">
          {/* Comercial: grupo recolhível, entre a agenda e as OS. */}
          {itensComerciais.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setAbrirComercial((v) => !v)}
                aria-expanded={abrirComercial || noComercial}
                className={`w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-all ${
                  noComercial
                    ? 'text-[#81C64D]'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <TrendingUp className="w-4 h-4 shrink-0" />
                <span className="flex-1 text-left">Comercial</span>
                <ChevronDown
                  className={`w-3 h-3 shrink-0 transition-transform ${
                    abrirComercial || noComercial ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {(abrirComercial || noComercial) && (
                <div className="mt-1 ml-3 pl-2 border-l border-slate-800 space-y-0.5">
                  {itensComerciais.map((sub) => {
                    const SubIcone = sub.icon
                    return (
                      <NavLink
                        key={sub.to}
                        to={sub.to}
                        className={({ isActive }) =>
                          `flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[11px] transition-colors ${
                            isActive
                              ? 'bg-[#81C64D]/15 text-[#81C64D] font-semibold'
                              : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
                          }`
                        }
                      >
                        <SubIcone className="w-3 h-3 shrink-0" />
                        <span>{sub.label}</span>
                      </NavLink>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  // py-2 em vez de py-2.5: com o menu cheio, cada item conta.
                  `flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-all ${
                    isActive
                      ? 'bg-[#81C64D] text-[#121926] font-semibold shadow-md shadow-[#81C64D]/15'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            )
          })}

          {/* Assistente: por último e sempre visível. */}
          <NavLink
            to={assistenteItem.to}
            className={({ isActive }) =>
              `flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-all ${
                isActive
                  ? 'bg-[#81C64D] text-[#121926] font-semibold shadow-md shadow-[#81C64D]/15'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`
            }
          >
            <assistenteItem.icon className="w-4 h-4 shrink-0" />
            <span>{assistenteItem.label}</span>
          </NavLink>
        </nav>

        {/* Rodapé: shrink-0 garante que "Instalar aplicativo" e "Sair"
            estejam sempre visíveis, não importa o tamanho do menu. */}
        <div className="space-y-1 pt-2 mt-1 border-t border-slate-800/80 shrink-0">
          <InstallAppButton />
          <Button
            variant="ghost"
            size="sm"
            onClick={handleLogout}
            className="w-full justify-start text-xs text-slate-400 hover:text-red-400 hover:bg-red-500/10 h-8 px-2"
          >
            <LogOut className="w-3.5 h-3.5 mr-2" />
            Sair do Sistema
          </Button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[#0d131f]">
        {/* Top Header Mobile */}
        <header
          className="md:hidden flex items-center justify-between gap-3 px-4 pb-3 bg-[#121926] border-b border-slate-800 z-20 shrink-0"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 0.75rem)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={logoPerferro}
              alt="Perferro Climatizadores"
              className="h-8 w-auto max-w-[110px] object-contain shrink-0"
            />
          </div>

          {/* No celular o seletor fica no topo, entre a logo e o menu: é
              exatamente onde o vendedor olha antes de abrir qualquer OS. Sem
              ele aqui, quem trabalha só no telefone nunca trocaria de empresa.
              `compacto` esconde o CNPJ porque em 390 px não cabe — o apelido
              já carrega a UF ("GF MT (Guaranta do Norte)"). */}
          <div className="flex-1 min-w-0 max-w-[190px]">
            <SeletorEmpresa variante="escuro" compacto />
          </div>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="text-slate-300 hover:text-white"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </Button>
        </header>

        {/* Mobile dropdown menu */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-[#121926] border-b border-slate-800 p-4 space-y-2 z-20 animate-fade-in">
            {/* Grupo "Comercial" RECOLHIDO no celular (decisão do dono,
                19/11/2026: aberto sempre "polui a tela com muitas opções").
                Tocar em "Comercial" abre Funil, Tarefas e Revendedores.
                Recolhido NÃO significa escondido: o grupo tem botão próprio e
                fica visível — o que não pode acontecer é a tela começar com 11
                itens, entre eles quatro do comercial, em cima de um menu de
                celular. */}
            {itensComerciais.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setAbrirComercialMobile((v) => !v)}
                  aria-expanded={abrirComercialMobile}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-300 hover:bg-slate-800"
                >
                  <TrendingUp className="w-4 h-4 shrink-0" />
                  <span className="flex-1 text-left">Comercial</span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform ${
                      abrirComercialMobile ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {abrirComercialMobile && (
                  <div className="border-l border-slate-800 ml-5 pl-2 space-y-1 mt-1">
                    {itensComerciais.map((sub) => {
                      const SubIcone = sub.icon
                      return (
                        <NavLink
                          key={`m-${sub.to}`}
                          to={sub.to}
                          onClick={() => setMobileMenuOpen(false)}
                          className={({ isActive }) =>
                            `flex items-center gap-3 px-2.5 py-2 rounded-lg text-[13px] ${
                              isActive
                                ? 'bg-[#81C64D]/15 text-[#81C64D] font-semibold'
                                : 'text-slate-300 hover:bg-slate-800'
                            }`
                          }
                        >
                          <SubIcone className="w-4 h-4 shrink-0" />
                          <span>{sub.label}</span>
                        </NavLink>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {navItems.map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      isActive ? 'bg-[#81C64D] text-[#121926]' : 'text-slate-300 hover:bg-slate-800'
                    }`
                  }
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </NavLink>
              )
            })}

            {/* O ASSISTENTE falta aqui se eu esquecer — foi o que o teste de
                paridade acusou (0.0.237): ao separar o assistente do array
                `navItems` para dar nome por perfil no desktop, o celular, que
                renderiza a partir desse array, ficou sem a entrada e o
                assistente virou inalcançável no telefone. */}
            <NavLink
              to={assistenteItem.to}
              onClick={() => setMobileMenuOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                  isActive ? 'bg-[#81C64D] text-[#121926]' : 'text-slate-300 hover:bg-slate-800'
                }`
              }
            >
              <assistenteItem.icon className="w-4 h-4" />
              <span>{assistenteItem.label}</span>
            </NavLink>

            <InstallAppButton compact />
            <div className="pt-2 border-t border-slate-800 flex justify-between items-center">
              <span className="text-xs text-slate-400 truncate" title={empresaAtiva}>
                {user?.name} · {empresaAtiva}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleLogout}
                className="text-red-400 text-xs"
              >
                Sair
              </Button>
            </div>
          </div>
        )}

        {/* Abriu sem internet com o acesso guardado: o técnico precisa saber que
            está offline, e que o que ele fizer será enviado quando a rede voltar. */}
        {modoOffline && (
          <div className="bg-amber-500/10 border-b border-amber-500/30 px-4 py-2 text-[11px] text-amber-200 flex items-center gap-2 shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
            <span>
              <strong>Modo offline.</strong> Sem internet: você pode abrir as OS guardadas e
              preencher. O envio acontece quando a rede voltar.
              {diasOffline > 0 && ` Acesso offline válido por ${diasOffline} dia(s).`}
            </span>
          </div>
        )}

        {/* Page Content scrollable */}
        <main
          className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)' }}
        >
          <Outlet />
        </main>
      </div>
    </div>
  )
}
