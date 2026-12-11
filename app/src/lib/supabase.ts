// Cliente do Supabase usado pelo app inteiro.
// Lê a URL e a chave PÚBLICA do arquivo app/.env.local (nunca vai para o Git).
import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configuracaoFaltando = !url || !chave

// Login de PESSOA (gerente por e-mail).
export const supabase = createClient<Database>(
  url || 'http://configure-o-env-local',
  chave || 'sem-chave',
)

// Login do COMPUTADOR DO CAIXA (anônimo). Fica guardado separado, com outra chave
// no navegador: assim o gerente pode entrar e sair no mesmo PC sem desligar o caixa.
export const supabaseCaixa = createClient<Database>(
  url || 'http://configure-o-env-local',
  chave || 'sem-chave',
  { auth: { storageKey: 'loja.caixa' } },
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
    'Anonymous sign-ins are disabled':
      'O login de computador está desligado no Supabase (Authentication → Sign In / Providers → Allow anonymous sign-ins).',
  }
  if (traducoes[msg]) return traducoes[msg]

  // Erros de regra do Postgres (vêm em inglês com o nome da regra): nunca mostrar crus.
  const codigo = (erro as { code?: string } | null)?.code
  const regra = Object.keys(REGRAS).find((r) => msg.includes(`"${r}"`))
  if (regra) return REGRAS[regra]
  if (codigo === '23505' || msg.startsWith('duplicate key')) return 'Já existe um cadastro igual a este. Use outro nome ou código.'
  if (codigo === '23503' || msg.includes('violates foreign key')) return 'Este cadastro está ligado a outro registro e não pode ser alterado assim.'
  if (codigo === '23514' || msg.includes('violates check constraint')) return 'Algum valor está fora do permitido. Confira os campos.'
  if (codigo === '23502' || msg.includes('violates not-null')) return 'Falta preencher um campo obrigatório.'
  if (codigo === '42501' || msg.includes('permission denied') || msg.includes('row-level security')) return 'Você não tem permissão para fazer isso.'
  if (/^[a-z ]+(constraint|relation|column|syntax)/i.test(msg)) return 'Não foi possível salvar. Confira os dados e tente de novo.'
  return msg
}

// Regras do banco com mensagem própria (nome da regra → texto para a tela).
const REGRAS: Record<string, string> = {
  caixa_nome_uk: 'Já existe um caixa com esse nome.',
  categoria_nome_uk: 'Já existe uma categoria com esse nome.',
  categoria_empresa_codigo_key: 'Esse código de categoria já está em uso.',
  categoria_codigo_formato: 'O código da categoria tem 2 números.',
  cor_nome_uk: 'Já existe uma cor com esse nome.',
  cor_empresa_codigo_key: 'Esse código de cor já está em uso.',
  cor_codigo_formato: 'O código da cor tem 2 ou 3 números.',
  colecao_nome_uk: 'Já existe uma coleção com esse nome.',
  fornecedor_documento_uk: 'Já existe um fornecedor com esse CPF/CNPJ.',
  cliente_cpf_uk: 'Já existe uma cliente com esse CPF.',
  usuario_empresa_codigo_key: 'Esse código de vendedor já está em uso.',
  caixa_sessao_aberta_uk: 'Este caixa já está aberto.',
  balanco_aberto_uk: 'Já existe um balanço aberto neste local.',
  terminal_caixa_ativo_idx: 'Este caixa já tem um computador ativo.',
  empresa_sigla_key: 'Essa sigla já é usada por outra loja.',
}

// Dica que o banco manda junto com o erro (ex.: 'sem_saldo', 'desconto_acima_limite').
export function hintErro(erro: unknown): string | undefined {
  return (erro as { hint?: string } | null)?.hint ?? undefined
}
