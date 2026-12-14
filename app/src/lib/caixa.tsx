// Estado do LOGIN DA LOJA neste aparelho (etapa 5b).
// 1. Alguém entra com o usuário da loja (ex.: shopbe) + senha  → cliente supabaseLoja.
// 2. loja_estado(token) reconhece ESTE aparelho pela chave guardada aqui. Aparelho novo é
//    registrado sozinho (6f: sem liberação do gerente) e a chave nova volta para o app guardar.
// 3. Escolhe o ambiente: Gestão (gerente + PIN, tranca em 10 min) ou Caixa (vendedora pelo
//    código). Loja com um caixa só: o aparelho já é desse caixa; com mais, escolhe na 1ª vez.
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
  token?: string | null // só quando o aparelho acabou de ser registrado
  caixas?: { id: string; nome: string }[]
  horario?: { abre: string | null; fecha: string | null }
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
  escolherCaixa: (caixaId: string) => Promise<void>
  entrarGestao: (gerenteId: string, pin: string) => Promise<Resultado>
  entrarCaixa: () => Promise<void>
  sairAmbiente: () => Promise<void>
  manterGestao: () => Promise<boolean>
  recarregar: () => Promise<void>
}

const LojaContexto = createContext<Contexto | null>(null)
const CHAVE_TOKEN = 'loja.aparelho'

// Nome do aparelho que aparece na Gestão (o gerente pode renomear): "Android · Chrome".
function descricaoAparelho() {
  const ua = navigator.userAgent
  const sistema = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Celular Android' : 'Tablet Android') : /Windows/.test(ua) ? 'PC Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Aparelho'
  const navegador = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung' : /OPR\//.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : ''
  return navegador ? `${sistema} · ${navegador}` : sistema
}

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
    // aparelho novo: gera a chave aqui e guarda antes de perguntar (duas chamadas = mesmo aparelho)
    let token = lerToken()
    if (!token) {
      token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
      guardarToken(token)
    }
    const { data, error } = await supabaseLoja.rpc('loja_estado', { p_token: token, p_nome: descricaoAparelho() })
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
    if (e.token) guardarToken(e.token)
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

  const escolherCaixa = useCallback(
    async (caixaId: string) => {
      const { error } = await supabaseLoja.rpc('escolher_caixa', { p_caixa_id: caixaId })
      if (error) throw error
      await recarregar()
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
      value={{ carregando, sessaoLoja, estado, terminal, aviso, entrarNaLoja, sairDaLoja, escolherCaixa, entrarGestao, entrarCaixa, sairAmbiente, manterGestao, recarregar }}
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
