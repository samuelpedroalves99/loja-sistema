// Estado do COMPUTADOR DO CAIXA (terminal).
// - O PC vira caixa quando o gerente o ativa: o app entra com login anônimo
//   (cliente supabaseCaixa) e usa o convite gerado por preparar_terminal.
// - meu_terminal() diz qual empresa/caixa, se o caixa está aberto e quem está operando.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase, supabaseCaixa } from './supabase'

export type Operador = {
  id: string
  nome: string
  perfil: 'gerente' | 'vendedor'
  desconto_max_pct: number
}

export type Terminal = {
  terminal_id: string
  empresa_id: string
  empresa_nome: string
  caixa_id: string
  caixa_nome: string
  local_id: string
  sessao_id: string | null
  operador: Operador | null
}

type Contexto = {
  carregando: boolean
  terminal: Terminal | null
  recarregar: () => Promise<void>
  ativarEsteComputador: (caixaId: string) => Promise<void>
}

const CaixaContexto = createContext<Contexto | null>(null)

async function lerTerminal(): Promise<Terminal | null> {
  const { data: s } = await supabaseCaixa.auth.getSession()
  if (!s.session) return null
  const { data, error } = await supabaseCaixa.rpc('meu_terminal')
  if (error) throw error
  return (data as Terminal | null) ?? null
}

export function CaixaProvider({ children }: { children: ReactNode }) {
  const [terminal, setTerminal] = useState<Terminal | null>(null)
  const [carregando, setCarregando] = useState(true)

  const recarregar = useCallback(async () => {
    try {
      setTerminal(await lerTerminal())
    } catch {
      setTerminal(null)
    }
  }, [])

  useEffect(() => {
    recarregar().finally(() => setCarregando(false))
  }, [recarregar])

  // Chamado pelo GERENTE logado, na tela Caixas, neste mesmo computador.
  const ativarEsteComputador = useCallback(
    async (caixaId: string) => {
      // 1. gerente pede o convite (só gerente consegue)
      const { data: token, error: e1 } = await supabase.rpc('preparar_terminal', { p_caixa_id: caixaId })
      if (e1) throw e1
      // 2. o computador entra com login anônimo (reaproveita se já tinha um)
      const { data: s } = await supabaseCaixa.auth.getSession()
      if (!s.session) {
        const { error: e2 } = await supabaseCaixa.auth.signInAnonymously()
        if (e2) throw e2
      }
      // 3. o computador usa o convite e vira o caixa
      const { error: e3 } = await supabaseCaixa.rpc('ativar_terminal', { p_token: token as string })
      if (e3) throw e3
      await recarregar()
    },
    [recarregar],
  )

  return (
    <CaixaContexto.Provider value={{ carregando, terminal, recarregar, ativarEsteComputador }}>
      {children}
    </CaixaContexto.Provider>
  )
}

export function useCaixa() {
  const ctx = useContext(CaixaContexto)
  if (!ctx) throw new Error('useCaixa fora do CaixaProvider')
  return ctx
}
