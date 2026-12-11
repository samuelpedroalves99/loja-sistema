// Leituras do catálogo usadas nas telas do gerente (login por e-mail).
import { supabase } from './supabase'

export type Tamanho = { id: string; nome: string; ordem: number }
export type Categoria = { id: string; nome: string; sigla: string; ativo: boolean; grade: string[] } // grade = ids de tamanho
export type Cor = { id: string; nome: string; sigla: string; ativo: boolean }

export async function carregarCatalogo(empresaId: string) {
  const [t, c, g, k] = await Promise.all([
    supabase.from('tamanho').select('id, nome, ordem').eq('empresa_id', empresaId).eq('ativo', true).order('ordem'),
    supabase.from('categoria').select('id, nome, sigla, ativo').eq('empresa_id', empresaId).order('nome'),
    supabase.from('categoria_tamanho').select('categoria_id, tamanho_id').eq('empresa_id', empresaId).eq('ativo', true),
    supabase.from('cor').select('id, nome, sigla, ativo').eq('empresa_id', empresaId).order('nome'),
  ])
  const e = t.error ?? c.error ?? g.error ?? k.error
  if (e) throw e
  const tamanhos = (t.data ?? []) as Tamanho[]
  const ordem = (id: string) => tamanhos.find((x) => x.id === id)?.ordem ?? 0
  const categorias: Categoria[] = (c.data ?? []).map((cat) => ({
    ...cat,
    grade: (g.data ?? [])
      .filter((x) => x.categoria_id === cat.id)
      .map((x) => x.tamanho_id)
      .sort((a, b) => ordem(a) - ordem(b)),
  }))
  return { tamanhos, categorias, cores: (k.data ?? []) as Cor[] }
}

// Sugestão de sigla: 3 primeiras letras sem acento, maiúsculas.
export function sugerirSigla(nome: string) {
  return nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z]/g, '')
    .slice(0, 3)
    .toUpperCase()
}

// Preço e custo vigentes por produto (só gerente).
export async function precosVigentes(empresaId: string) {
  const { data, error } = await supabase.rpc('precos_com_custo', { p_empresa_id: empresaId, p_somente_vigentes: true })
  if (error) throw error
  const mapa = new Map<string, { preco: number; custo: number }>()
  for (const p of (data ?? []) as { produto_id: string; preco_venda: number; custo: number }[]) {
    mapa.set(p.produto_id, { preco: Number(p.preco_venda), custo: Number(p.custo) })
  }
  return mapa
}
