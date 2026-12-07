import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider, useAuth, AreaName } from '@/contexts/AuthContext'

import Layout from './components/Layout'
import Dashboard from './pages/Dashboard'
import ServicesList from './pages/ServicesList'
import ServiceDetail from './pages/ServiceDetail'
import ServiceReportPrint from './pages/ServiceReportPrint'
import NewServiceOrder from './pages/NewServiceOrder'
import ExecuteService from './pages/ExecuteService'
import ClientsList from './pages/ClientsList'
import ClientDetail from './pages/ClientDetail'
import Catalog from './pages/Catalog'
import Stock from './pages/Stock'
import Technicians from './pages/Technicians'
import Settings from './pages/Settings'
import PublicEquipmentHistory from './pages/PublicEquipmentHistory'
import Assistente from './pages/Assistente'
import ComercialAgenda from './pages/comercial/ComercialAgenda'
import ComercialAgendarOs from './pages/comercial/AgendarOs'
import ComercialFunil from './pages/comercial/ComercialFunil'
import ComercialTarefas from './pages/comercial/ComercialTarefas'
import NegociacaoDetalhe from './pages/comercial/NegociacaoDetalhe'
import OrcamentoEditor from './pages/comercial/OrcamentoEditor'
import ComercialRevendedores from './pages/comercial/ComercialRevendedores'
import RelatorioComercial from './pages/comercial/RelatorioComercial'
import Producao from './pages/Producao'
import Login from './pages/Login'
import NotFound from './pages/NotFound'

function ProtectedRoute({
  children,
  requiredArea,
  requiredAny,
  requiredEditArea,
}: {
  children: React.ReactNode
  requiredArea?: AreaName
  /** Basta ter UMA destas áreas. Usado em Configurações, que serve
   *  questionário e controle de acesso — o vendedor tem só a primeira. */
  requiredAny?: AreaName[]
  /** Exige permissão de EDITAR nesta área. Usado na execução de OS: ver não
   *  basta, é preciso poder executar. */
  requiredEditArea?: AreaName
}) {
  const { user, isLoading, canView, canEdit } = useAuth()
  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#0d131f] flex items-center justify-center text-slate-400 text-sm">
        Carregando sessão...
      </div>
    )
  }
  if (!user) {
    return <Navigate to="/login" replace />
  }
  if (requiredArea && !canView(requiredArea)) {
    return <Navigate to="/" replace />
  }
  if (requiredAny && requiredAny.length && !requiredAny.some((a) => canView(a))) {
    return <Navigate to="/" replace />
  }
  if (requiredEditArea && !canEdit(requiredEditArea)) {
    // Volta para a OS, que ele PODE ver — e não para o painel, que ele não tem.
    //
    // Erro que cometi: usei `to={-1}` tentando "voltar uma página". O React
    // Router não aceita número em `to`; a navegação não acontece e a tela fica
    // em branco dentro do layout. O caminho da OS sai do endereço atual:
    // /servicos/{id}/executar -> /servicos/{id}.
    const caminho = window.location.pathname
    const daOs = caminho.match(/^\/servicos\/([^/]+)/)
    const destino = daOs ? `/servicos/${daOs[1]}` : '/'
    return <Navigate to={destino} replace />
  }
  return <>{children}</>
}

/**
 * Ponto de entrada que respeita o perfil.
 *
 * O vendedor não tem o Painel no menu, então a raiz precisa levá-lo para a
 * Agenda Comercial — senão ele cai numa tela órfã. Para os demais, o Painel é
 * a tela certa.
 */
function InicioPorPerfil() {
  const { isSales, isLoading } = useAuth()
  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#0d131f] flex items-center justify-center text-slate-400 text-sm">
        Carregando...
      </div>
    )
  }
  if (isSales) return <Navigate to="/comercial" replace />
  return <Dashboard />
}

const App = () => (
  <BrowserRouter>
    <TooltipProvider>
      <AuthProvider>
        {/* UM só Toaster.
            Havia DOIS montados (`Toaster` do shadcn e `Sonner` do sonner), e o
            segundo sobrescrevia a configuração do primeiro — por isso o aviso
            ficava 4 s e sem botão de fechar, mesmo com o componente ajustado.
            O de baixo (ui/sonner) é o configurado: 2 s, X e arrastar. */}
        <Sonner />
        <Routes>
          {/* Public Routes without layout */}
          <Route path="/login" element={<Login />} />
          <Route path="/public/equipamento/:codeOrId" element={<PublicEquipmentHistory />} />

          {/* Relatório da OS em tela cheia: autenticado, sem o Layout.
              Fica fora do bloco do Layout para a impressão não pegar menu/sidebar. */}
          <Route
            path="/servicos/:id/relatorio"
            element={
              <ProtectedRoute requiredArea="service_orders">
                <ServiceReportPrint />
              </ProtectedRoute>
            }
          />

          {/* Protected App Routes wrapped with main layout */}
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            {/* A RAIZ NÃO É PARA O VENDEDOR.
                Ele não tem o item "Painel & Calendário" no menu (a Agenda
                Comercial cobre). Se ele abrir "/" direto — pelo endereço, por
                um atalho salvo ou porque o login o mandou para cá — cai numa
                tela sem menu de volta. O redirecionamento resolve os três
                casos de uma vez. */}
            <Route path="/" element={<InicioPorPerfil />} />
            {/* Chat com o Assistente Rota: qualquer usuário logado. O agente age
                com o próprio acesso dele, então não precisa de área específica. */}
            <Route path="/assistente" element={<Assistente />} />

            {/* Módulo comercial (CRM). A agenda é a porta de entrada do
                vendedor: ele se organiza pelo calendário antes de tocar a
                negociação. A rota exige a área `crm`, que o papel `sales`
                tem e o técnico não. */}
            <Route
              path="/comercial"
              element={
                <ProtectedRoute requiredArea="crm">
                  <ComercialAgenda />
                </ProtectedRoute>
              }
            />
            <Route
              path="/comercial/agenda"
              element={
                <ProtectedRoute requiredArea="crm">
                  <ComercialAgenda />
                </ProtectedRoute>
              }
            />
            <Route
              path="/comercial/agendar"
              element={
                <ProtectedRoute requiredArea="crm">
                  <ComercialAgendarOs />
                </ProtectedRoute>
              }
            />
            <Route
              path="/comercial/funil"
              element={
                <ProtectedRoute requiredArea="crm">
                  <ComercialFunil />
                </ProtectedRoute>
              }
            />
            <Route
              path="/comercial/tarefas"
              element={
                <ProtectedRoute requiredArea="crm">
                  <ComercialTarefas />
                </ProtectedRoute>
              }
            />
            <Route
              path="/comercial/negociacao/:id"
              element={
                <ProtectedRoute requiredArea="crm">
                  <NegociacaoDetalhe />
                </ProtectedRoute>
              }
            />
            <Route
              path="/comercial/negociacao/:negociacaoId/orcamento"
              element={
                <ProtectedRoute requiredArea="crm">
                  <OrcamentoEditor />
                </ProtectedRoute>
              }
            />
            <Route
              path="/comercial/revendedores"
              element={
                <ProtectedRoute requiredArea="crm">
                  <ComercialRevendedores />
                </ProtectedRoute>
              }
            />
            {/* Relatório comercial em PDF. O Assistente Comercial entrega o
                link para cá: agente calcula os números, o sistema monta o
                documento com a identidade da empresa. Agente não escreve PDF. */}
            {/* Relatório em PDF — COMERCIAL e DE OS usam a mesma tela.
                O agente calcula os números, o sistema monta o documento com a
                identidade da empresa (agente não escreve PDF).

                A rota NÃO exige a área `crm`: o técnico também gera relatório
                de OS, e ele não tem acesso ao comercial. Quem protege o dado é
                a REGRA DA COLEÇÃO (`crm_relatorios`): cada usuário lê só os
                relatórios que criou, e o admin lê todos. Com exigência de
                `crm`, o técnico cairia no painel sem entender por quê. */}
            <Route path="/comercial/relatorio" element={<RelatorioComercial />} />
            {/* Endereço curto e neutro para o MESMO documento. É este que o
                assistente de Serviços entrega: "/comercial/..." soa errado para
                quem é de campo. */}
            <Route path="/relatorio" element={<RelatorioComercial />} />

            {/* PAINEL DE ORDENS DE PRODUÇÃO (07/12/2026).
                Pedido do dono: painel simples de OP do Bling, só para
                administrador. A área de permissão é `settings` porque é o que
                separa administrador de técnico/vendedor no Rota — e porque
                criar uma área nova só para isto obrigaria a mexer em todos os
                papéis existentes, sem ganho. A trava FINAL é da rota e da
                coleção, que checam `role = 'admin'`.
                A tela também esconde o menu de quem não é admin. */}
            <Route
              path="/producao"
              element={
                <ProtectedRoute requiredArea="settings">
                  <Producao />
                </ProtectedRoute>
              }
            />
            <Route
              path="/servicos"
              element={
                <ProtectedRoute requiredArea="service_orders">
                  <ServicesList />
                </ProtectedRoute>
              }
            />
            <Route
              path="/servicos/novo"
              element={
                <ProtectedRoute requiredArea="service_orders">
                  <NewServiceOrder />
                </ProtectedRoute>
              }
            />
            <Route
              path="/servicos/:id"
              element={
                <ProtectedRoute requiredArea="service_orders">
                  <ServiceDetail />
                </ProtectedRoute>
              }
            />
            {/* TELA DE EXECUÇÃO: só quem executa.
                Esconder o botão não basta se a rota continua aberta — o vendedor
                poderia chegar por link ou pelo histórico do navegador. `canEdit`
                em OS é o que separa quem executa (técnico/admin) de quem só
                acompanha (vendedor). */}
            <Route
              path="/servicos/:id/executar"
              element={
                <ProtectedRoute requiredArea="service_orders" requiredEditArea="service_orders">
                  <ExecuteService />
                </ProtectedRoute>
              }
            />
            <Route
              path="/clientes"
              element={
                <ProtectedRoute requiredArea="clients">
                  <ClientsList />
                </ProtectedRoute>
              }
            />
            <Route
              path="/clientes/:id"
              element={
                <ProtectedRoute requiredArea="clients">
                  <ClientDetail />
                </ProtectedRoute>
              }
            />
            <Route path="/equipamento/:codeOrId" element={<PublicEquipmentHistory />} />
            <Route
              path="/catalogo"
              element={
                <ProtectedRoute requiredArea="catalog">
                  <Catalog />
                </ProtectedRoute>
              }
            />
            <Route
              path="/estoques"
              element={
                <ProtectedRoute requiredArea="stock">
                  <Stock />
                </ProtectedRoute>
              }
            />
            <Route
              path="/tecnicos"
              element={
                <ProtectedRoute requiredArea="technicians">
                  <Technicians />
                </ProtectedRoute>
              }
            />
            {/* Configurações serve duas coisas: questionário e controle de
                acesso. O vendedor tem só questionário (pedido de 26/11/2026),
                então a rota aceita qualquer uma das duas áreas — e a tela
                esconde a aba que a pessoa não pode ver. */}
            <Route
              path="/configuracoes"
              element={
                <ProtectedRoute requiredAny={['settings', 'questionnaires']}>
                  <Settings />
                </ProtectedRoute>
              }
            />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </AuthProvider>
    </TooltipProvider>
  </BrowserRouter>
)

export default App
