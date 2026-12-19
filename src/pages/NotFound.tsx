/* Página de rota inexistente (404).
   Traduzida em 19/12/2026 — auditoria TELAS apontou que o app inteiro está em
   português e só esta tela aparecia em inglês ("Oops! Page not found").
   O alvo de toque também era pequeno demais: o link media 118x21 px, abaixo do
   mínimo de 44 px. Agora é um botão de 44 px de altura, como manda a R-33. */
import { useLocation, Link } from 'react-router-dom'
import { useEffect } from 'react'

const NotFound = () => {
  const location = useLocation()

  useEffect(() => {
    console.error('404: rota inexistente acessada:', location.pathname)
  }, [location.pathname])

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-100 px-4">
      <div className="text-center">
        <h1 className="text-4xl font-bold mb-4">404</h1>
        <p className="text-xl text-gray-600 mb-4">Página não encontrada</p>
        <Link
          to="/"
          className="inline-flex items-center justify-center min-h-11 px-4 rounded-lg bg-blue-600 text-white hover:bg-blue-700"
        >
          Voltar ao início
        </Link>
      </div>
    </div>
  )
}

export default NotFound
