// Decide qual tela mostrar.
// 1. Login da LOJA neste aparelho (cliente supabaseLoja):
//    não liberado → Liberar aparelho (gerente + PIN)
//    liberado, sem ambiente → Escolher Gestão ou Caixa
//    Gestão → layout da Gestão (gerente do PIN; tranca em 10 min)
//    Caixa → tela do caixa (vendedora pelo código)
// 2. Login PESSOAL por e-mail (admin / gerente de casa) → escolher loja → início.
// 3. Ninguém → tela de entrada (Loja ou E-mail).
import { Loader2 } from 'lucide-react'
import { configuracaoFaltando } from './lib/supabase'
import { useSessao } from './lib/sessao'
import { useLoja } from './lib/caixa'
import Login from './paginas/Login'
import EscolherEmpresa from './paginas/EscolherEmpresa'
import Inicio from './paginas/Inicio'
import TelaCaixa from './paginas/caixa/TelaCaixa'
import LiberarAparelho from './paginas/loja/LiberarAparelho'
import EscolherAmbiente from './paginas/loja/EscolherAmbiente'
import GestaoNaLoja from './paginas/loja/GestaoNaLoja'

export default function App() {
  const { carregando, sessao, atual } = useSessao()
  const loja = useLoja()

  if (configuracaoFaltando) {
    return (
      <main className="legado centro">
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
  if (carregando || loja.carregando)
    return (
      <main className="grid min-h-screen place-items-center text-sm text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
      </main>
    )

  // 1. login da loja neste aparelho
  if (loja.sessaoLoja && loja.estado) {
    if (!loja.estado.liberado) return <LiberarAparelho />
    if (loja.estado.modo === 'gestao') return <GestaoNaLoja />
    if (loja.estado.modo === 'caixa' && loja.terminal)
      return (
        <div className="legado">
          <TelaCaixa onAreaGerente={loja.sairAmbiente} />
        </div>
      )
    return <EscolherAmbiente />
  }

  // 2. login pessoal
  if (!sessao) return <Login />
  if (!atual)
    return (
      <div className="legado">
        <EscolherEmpresa />
      </div>
    )
  return <Inicio />
}
