// Sessão do app: quem está logado e em qual empresa está trabalhando.
// - O login vem do Supabase Auth.
// - Os vínculos vêm de usuario_empresa (o banco só devolve os do próprio usuário... e
//   dos colegas da mesma empresa; por isso filtramos pelo user_id).
// - A empresa escolhida fica guardada no navegador para não perguntar toda vez.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabasePessoa as supabase } from './supabase'

export type Vinculo = {
  id: string               // usuario_empresa.id
  empresa_id: string
  empresa_nome: string
  nome: string             // nome do usuário nesta empresa
  perfil: 'gerente' | 'vendedor'
  desconto_max_pct: number
  eh_admin?: boolean
}

type Contexto = {
  modoLoja?: boolean       // Gestão aberta num aparelho da loja (login da loja + PIN)
  carregando: boolean
  sessao: Session | null
  vinculos: Vinculo[]
  atual: Vinculo | null
  escolherEmpresa: (empresaId: string | null) => void
  recarregarVinculos: () => Promise<void>
  sair: () => Promise<void>
}

export const SessaoContexto = createContext<Contexto | null>(null)
const CHAVE_EMPRESA = 'loja.empresa_id'

export function SessaoProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null)
  const [vinculos, setVinculos] = useState<Vinculo[]>([])
  const [empresaId, setEmpresaId] = useState<string | null>(() => localStorage.getItem(CHAVE_EMPRESA))
  const [carregando, setCarregando] = useState(true)

  const carregarVinculos = useCallback(async (s: Session | null) => {
    if (!s) {
      setVinculos([])
      return
    }
    // login da loja não é login de pessoa: desfaz (a loja entra pela aba Loja)
    if (s.user.email?.endsWith('@lojas.selling.app')) {
      setVinculos([])
      await supabase.auth.signOut({ scope: 'local' })
      return
    }
    // admin master: garante a linha dele em todas as lojas antes de listar
    await supabase.rpc('admin_sincronizar').then(
      () => undefined,
      () => undefined,
    )
    const { data, error } = await supabase
      .from('usuario_empresa')
      .select('id, empresa_id, nome, perfil, desconto_max_pct, eh_admin, empresa!inner(nome, ativo)')
      .eq('user_id', s.user.id)
      .eq('ativo', true)
      .eq('empresa.ativo', true)
      .order('nome', { referencedTable: 'empresa' })
    if (error) throw error
    setVinculos(
      (data ?? []).map((v) => ({
        id: v.id,
        empresa_id: v.empresa_id,
        empresa_nome: v.empresa.nome,
        nome: v.nome,
        perfil: v.perfil as Vinculo['perfil'],
        desconto_max_pct: Number(v.desconto_max_pct),
        eh_admin: v.eh_admin,
      })),
    )
  }, [])

  useEffect(() => {
    let ativo = true
    supabase.auth.getSession().then(async ({ data }) => {
      if (!ativo) return
      setSessao(data.session)
      try {
        await carregarVinculos(data.session)
      } finally {
        if (ativo) setCarregando(false)
      }
    })
    const { data: assinatura } = supabase.auth.onAuthStateChange((evento, s) => {
      setSessao(s)
      // Recarrega os vínculos só quando muda quem está logado (não a cada renovação de token).
      if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT') {
        // fora do callback, como o Supabase recomenda
        setTimeout(() => {
          carregarVinculos(s).catch(() => setVinculos([]))
        }, 0)
      }
    })
    return () => {
      ativo = false
      assinatura.subscription.unsubscribe()
    }
  }, [carregarVinculos])

  const escolherEmpresa = useCallback((id: string | null) => {
    if (id) localStorage.setItem(CHAVE_EMPRESA, id)
    else localStorage.removeItem(CHAVE_EMPRESA)
    setEmpresaId(id)
  }, [])

  const sair = useCallback(async () => {
    localStorage.removeItem(CHAVE_EMPRESA)
    setEmpresaId(null)
    await supabase.auth.signOut()
  }, [])

  // Empresa atual: a escolhida (se ainda vinculada) ou, se só houver uma, ela.
  const atual =
    vinculos.find((v) => v.empresa_id === empresaId) ?? (vinculos.length === 1 ? vinculos[0] : null)

  return (
    <SessaoContexto.Provider
      value={{
        carregando,
        sessao,
        vinculos,
        atual,
        escolherEmpresa,
        recarregarVinculos: () => carregarVinculos(sessao),
        sair,
      }}
    >
      {children}
    </SessaoContexto.Provider>
  )
}

export function useSessao() {
  const ctx = useContext(SessaoContexto)
  if (!ctx) throw new Error('useSessao fora do SessaoProvider')
  return ctx
}
