// Decide qual tela mostrar.
// - Computador ativado como caixa → tela do caixa (vendedor entra com código e senha).
//   "Área do gerente" abre o login por e-mail sem desligar o caixa; "Voltar ao caixa" sai do gerente.
// - Computador comum → login por e-mail → escolher loja → início.
import { useState } from 'react'
import { configuracaoFaltando } from './lib/supabase'
import { useSessao } from './lib/sessao'
import { useCaixa } from './lib/caixa'
import Login from './paginas/Login'
import EscolherEmpresa from './paginas/EscolherEmpresa'
import Inicio from './paginas/Inicio'
import TelaCaixa from './paginas/caixa/TelaCaixa'

export default function App() {
  const { carregando, sessao, atual, sair } = useSessao()
  const caixa = useCaixa()
  const [areaGerente, setAreaGerente] = useState(false)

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
  if (carregando || caixa.carregando) return <main className="centro">Carregando…</main>

  if (caixa.terminal && !areaGerente) {
    return <TelaCaixa onAreaGerente={() => setAreaGerente(true)} />
  }

  const telaPessoa = !sessao ? <Login /> : !atual ? <EscolherEmpresa /> : <Inicio />
  if (!caixa.terminal) return telaPessoa

  // Área do gerente aberta no computador do caixa.
  return (
    <>
      <div className="barra-caixa">
        <span>
          Computador do {caixa.terminal.caixa_nome} · área do gerente
        </span>
        <button
          className="link"
          onClick={async () => {
            if (sessao) await sair()
            setAreaGerente(false)
            await caixa.recarregar()
          }}
        >
          Voltar ao caixa
        </button>
      </div>
      {telaPessoa}
    </>
  )
}
