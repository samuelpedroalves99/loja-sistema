// Estado do LOGIN DA LOJA neste aparelho (etapa 5b).
// 1. Alguém entra com o usuário da loja (ex.: shopbe) + senha  → cliente supabaseLoja.
// 2. loja_estado(token) diz se ESTE aparelho está liberado (o token fica só aqui, em localStorage).
//    Não liberado → um gerente libera com nome + PIN (liberar_aparelho devolve o token).
// 3. Liberado → escolhe o ambiente: Gestão (gerente + PIN, tranca em 10 min) ou Caixa
//    (se o aparelho estiver ligado a um caixa; vendedora pelo código).
// useCaixa() continua servindo as telas do caixa (terminal = meu_terminal()).
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { emailDaLoja, hintErro, mensagemErro, supabaseLoja, usarClienteDaLoja } from './supabase'

export type Operador = { id: string; nome: string; perfil: 'gerente' | 'vendedor'; desconto_max_pct: number }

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

export type Pessoa = { id: string; nome: string }

export type EstadoLoja = {
  liberado: boolean
  empresa_id: string
  empresa_nome: string
  aparelho_id?: string
  aparelho_nome?: string
  modo?: 'gestao' | 'caixa' | null
  gestao_ate?: string | null
  gerente?: Pessoa | null
  caixa?: { caixa_id: string; caixa_nome: string } | null
  travado: boolean
  gerentes: Pessoa[]
  aparelhos?: { id: string; nome: string; ultimo_uso: string | null }[] // só quando não liberado (reconectar)
}

type Resultado = { ok: boolean; mensagem?: string }

type Contexto = {
  carregando: boolean
  sessaoLoja: Session | null
  estado: EstadoLoja | null
  terminal: Terminal | null
  aviso: string
  entrarNaLoja: (usuario: string, senha: string) => Promise<void>
  sairDaLoja: (aviso?: string) => Promise<void>
  liberar: (nome: string, gerenteId: string, pin: string, aparelhoId?: string) => Promise<Resultado>
  entrarGestao: (gerenteId: string, pin: string) => Promise<Resultado>
  entrarCaixa: () => Promise<void>
  sairAmbiente: () => Promise<void>
  manterGestao: () => Promise<boolean>
  recarregar: () => Promise<void>
}

const LojaContexto = createContext<Contexto | null>(null)
const CHAVE_TOKEN = 'loja.aparelho'

// Chave do aparelho: guardada no localStorage e, de reserva, num cookie do próprio site (6e).
// Se o navegador apagar uma das duas, a outra devolve. Também pede ao navegador para não
// apagar os dados do Bip quando o celular estiver sem espaço.
function lerToken() {
  const local = localStorage.getItem(CHAVE_TOKEN)
  const cookie = document.cookie.match(/(?:^|; )bip_aparelho=([0-9a-f]+)/)?.[1] ?? null
  const token = local ?? cookie
  if (token && (!local || !cookie)) guardarToken(token)
  return token
}
function guardarToken(token: string) {
  localStorage.setItem(CHAVE_TOKEN, token)
  const seguro = location.protocol === 'https:' ? '; secure' : ''
  document.cookie = `bip_aparelho=${token}; max-age=${400 * 24 * 3600}; path=/; samesite=strict${seguro}`
  void navigator.storage?.persist?.().catch(() => false)
}

export function CaixaProvider({ children }: { children: ReactNode }) {
  const [sessaoLoja, setSessaoLoja] = useState<Session | null>(null)
  const [estado, setEstado] = useState<EstadoLoja | null>(null)
  const [terminal, setTerminal] = useState<Terminal | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [aviso, setAviso] = useState('')

  const sairDaLoja = useCallback(async (msg = '') => {
    usarClienteDaLoja(false)
    setEstado(null)
    setTerminal(null)
    setAviso(msg)
    await supabaseLoja.auth.signOut({ scope: 'local' })
    setSessaoLoja(null)
  }, [])

  const recarregar = useCallback(async () => {
    const { data: s } = await supabaseLoja.auth.getSession()
    setSessaoLoja(s.session)
    if (!s.session) {
      usarClienteDaLoja(false)
      setEstado(null)
      setTerminal(null)
      return
    }
    const { data, error } = await supabaseLoja.rpc('loja_estado', { p_token: lerToken() ?? '' })
    if (error) {
      // sessão derrubada (senha da loja trocada, aparelho desligado) ou login que não é de loja
      await sairDaLoja(
        hintErro(error) === 'sessao_invalida' || /JWT|session/i.test(error.message)
          ? 'A senha da loja mudou ou a sessão caiu. Entre de novo.'
          : mensagemErro(error),
      )
      return
    }
    const e = data as unknown as EstadoLoja
    setEstado(e)
    usarClienteDaLoja(e.liberado && e.modo === 'gestao')
    if (e.liberado && e.modo === 'caixa') {
      const { data: t } = await supabaseLoja.rpc('meu_terminal')
      setTerminal((t as Terminal | null) ?? null)
    } else {
      setTerminal(null)
    }
  }, [sairDaLoja])

  useEffect(() => {
    recarregar()
      .catch(() => undefined)
      .finally(() => setCarregando(false))
  }, [recarregar])

  const entrarNaLoja = useCallback(
    async (usuario: string, senha: string) => {
      setAviso('')
      const { error } = await supabaseLoja.auth.signInWithPassword({ email: emailDaLoja(usuario), password: senha })
      if (error) throw error
      await recarregar()
    },
    [recarregar],
  )

  const liberar = useCallback(
    async (nome: string, gerenteId: string, pin: string, aparelhoId?: string) => {
      const { data, error } = await supabaseLoja.rpc('liberar_aparelho', { p_nome: nome, p_gerente_id: gerenteId, p_pin: pin, p_aparelho_id: aparelhoId })
      if (error) throw error
      const r = data as { ok: boolean; mensagem?: string; token?: string }
      if (r.ok && r.token) {
        guardarToken(r.token)
        await recarregar()
      }
      return r
    },
    [recarregar],
  )

  const entrarGestao = useCallback(
    async (gerenteId: string, pin: string) => {
      const { data, error } = await supabaseLoja.rpc('entrar_gestao', { p_gerente_id: gerenteId, p_pin: pin })
      if (error) throw error
      const r = data as Resultado
      if (r.ok) await recarregar()
      return r
    },
    [recarregar],
  )

  const entrarCaixa = useCallback(async () => {
    const { error } = await supabaseLoja.rpc('entrar_caixa')
    if (error) throw error
    await recarregar()
  }, [recarregar])

  const sairAmbiente = useCallback(async () => {
    usarClienteDaLoja(false)
    await supabaseLoja.rpc('sair_ambiente')
    await recarregar()
  }, [recarregar])

  const manterGestao = useCallback(async () => {
    const { data } = await supabaseLoja.rpc('manter_gestao')
    const ok = !!(data as { ok?: boolean } | null)?.ok
    if (!ok) await recarregar()
    return ok
  }, [recarregar])

  return (
    <LojaContexto.Provider
      value={{ carregando, sessaoLoja, estado, terminal, aviso, entrarNaLoja, sairDaLoja, liberar, entrarGestao, entrarCaixa, sairAmbiente, manterGestao, recarregar }}
    >
      {children}
    </LojaContexto.Provider>
  )
}

export function useLoja() {
  const ctx = useContext(LojaContexto)
  if (!ctx) throw new Error('useLoja fora do CaixaProvider')
  return ctx
}

// Telas do caixa: terminal atual e recarregar.
export function useCaixa() {
  const { terminal, recarregar } = useLoja()
  return { terminal, recarregar }
}
