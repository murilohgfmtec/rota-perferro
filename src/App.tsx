import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'

import Layout from './components/Layout'
import Dashboard from './pages/Dashboard'
import ServicesList from './pages/ServicesList'
import ServiceDetail from './pages/ServiceDetail'
import NewServiceOrder from './pages/NewServiceOrder'
import ExecuteService from './pages/ExecuteService'
import ClientsList from './pages/ClientsList'
import ClientDetail from './pages/ClientDetail'
import Catalog from './pages/Catalog'
import Stock from './pages/Stock'
import Technicians from './pages/Technicians'
import Settings from './pages/Settings'
import PublicEquipmentHistory from './pages/PublicEquipmentHistory'
import Login from './pages/Login'
import NotFound from './pages/NotFound'

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth()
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
  return <>{children}</>
}

const App = () => (
  <BrowserRouter>
    <TooltipProvider>
      <AuthProvider>
        <Toaster />
        <Sonner position="top-right" richColors />
        <Routes>
          {/* Public Routes without layout */}
          <Route path="/login" element={<Login />} />
          <Route path="/public/equipamento/:codeOrId" element={<PublicEquipmentHistory />} />

          {/* Protected App Routes wrapped with main layout */}
          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<Dashboard />} />
            <Route path="/servicos" element={<ServicesList />} />
            <Route path="/servicos/novo" element={<NewServiceOrder />} />
            <Route path="/servicos/:id" element={<ServiceDetail />} />
            <Route path="/servicos/:id/executar" element={<ExecuteService />} />
            <Route path="/clientes" element={<ClientsList />} />
            <Route path="/clientes/:id" element={<ClientDetail />} />
            <Route path="/equipamento/:codeOrId" element={<PublicEquipmentHistory />} />
            <Route path="/catalogo" element={<Catalog />} />
            <Route path="/estoques" element={<Stock />} />
            <Route path="/tecnicos" element={<Technicians />} />
            <Route path="/configuracoes" element={<Settings />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </AuthProvider>
    </TooltipProvider>
  </BrowserRouter>
)

export default App
