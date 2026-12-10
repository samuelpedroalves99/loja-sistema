// Decide qual tela mostrar: configuração faltando → login → escolher loja → início.
import { configuracaoFaltando } from './lib/supabase'
import { useSessao } from './lib/sessao'
import Login from './paginas/Login'
import EscolherEmpresa from './paginas/EscolherEmpresa'
import Inicio from './paginas/Inicio'

export default function App() {
  const { carregando, sessao, atual } = useSessao()

  if (configuracaoFaltando) {
    return (
      <main className="centro">
        <div className="cartao">
          <h1>Falta configurar</h1>
          <p>
            Preencha <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> no arquivo{' '}
            <code>app/.env.local</code> e reinicie o app.
          </p>
        </div>
      </main>
    )
  }
  if (carregando) return <main className="centro">Carregando…</main>
  if (!sessao) return <Login />
  if (!atual) return <EscolherEmpresa />
  return <Inicio />
}
