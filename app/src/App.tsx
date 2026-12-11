// Decide qual tela mostrar.
// - Computador ativado como caixa → tela do caixa (vendedor entra com código e senha).
//   "Área do gerente": o login do gerente fica guardado neste PC; para entrar basta o PIN
//   (se ainda não há login, entra com e-mail e senha uma vez). "Voltar ao caixa" só tranca a área.
// - Computador comum → login por e-mail → escolher loja → início.
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { configuracaoFaltando } from './lib/supabase'
import { useSessao } from './lib/sessao'
import { useCaixa } from './lib/caixa'
import Login from './paginas/Login'
import EscolherEmpresa from './paginas/EscolherEmpresa'
import Inicio from './paginas/Inicio'
import TelaCaixa from './paginas/caixa/TelaCaixa'
import DestravarGerente from './paginas/caixa/DestravarGerente'

export default function App() {
  const { carregando, sessao, atual } = useSessao()
  const caixa = useCaixa()
  const [areaGerente, setAreaGerente] = useState(false)
  const [destravado, setDestravado] = useState(false)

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
  if (carregando || caixa.carregando)
    return (
      <main className="grid min-h-screen place-items-center text-sm text-muted-foreground">
        <Loader2 className="size-5 animate-spin" />
      </main>
    )

  if (caixa.terminal && !areaGerente) {
    return (
      <div className="legado">
        <TelaCaixa
          onAreaGerente={() => {
            setDestravado(!sessao) // sem login guardado: o próprio login por e-mail é a conferência
            setAreaGerente(true)
          }}
        />
      </div>
    )
  }

  const telaPessoa = !sessao ? (
    <Login />
  ) : !atual ? (
    <div className="legado">
      <EscolherEmpresa />
    </div>
  ) : (
    <Inicio />
  )
  if (!caixa.terminal) return telaPessoa

  // Área do gerente aberta no computador do caixa.
  const trancar = async () => {
    setAreaGerente(false)
    setDestravado(false)
    await caixa.recarregar()
  }
  if (sessao && !destravado) {
    return (
      <div className="legado">
        <DestravarGerente empresaId={caixa.terminal.empresa_id} onDestravado={() => setDestravado(true)} onCancelar={trancar} />
      </div>
    )
  }
  return (
    <>
      <div className="flex items-center justify-between gap-3 bg-[#3d3630] px-4 py-2 text-sm text-white">
        <span>
          Computador do {caixa.terminal.caixa_nome} · área do gerente
        </span>
        <button className="font-medium underline-offset-4 hover:underline" onClick={trancar}>
          Voltar ao caixa
        </button>
      </div>
      {telaPessoa}
    </>
  )
}
