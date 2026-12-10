// Cliente do Supabase usado pelo app inteiro.
// Lê a URL e a chave PÚBLICA do arquivo app/.env.local (nunca vai para o Git).
import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configuracaoFaltando = !url || !chave

export const supabase = createClient<Database>(
  url || 'http://configure-o-env-local',
  chave || 'sem-chave',
)

// Traduz as mensagens de erro mais comuns do login para português.
export function mensagemErro(erro: unknown): string {
  const msg = erro instanceof Error ? erro.message : String((erro as { message?: string })?.message ?? erro)
  const traducoes: Record<string, string> = {
    'Invalid login credentials': 'E-mail ou senha incorretos.',
    'Email not confirmed': 'Confirme seu e-mail antes de entrar (veja a caixa de entrada).',
    'User already registered': 'Já existe um login com este e-mail.',
    'Password should be at least 6 characters.': 'A senha precisa ter pelo menos 6 caracteres.',
    'Failed to fetch': 'Sem conexão com o servidor. Confira a internet.',
  }
  return traducoes[msg] ?? msg
}
