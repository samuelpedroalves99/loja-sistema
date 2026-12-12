// Fotos dos produtos (etapa 6d): uma foto por produto × cor, no bucket público "produtos".
// - enviarFoto: reduz a imagem no próprio aparelho (lado maior 1000 px, WebP/JPEG),
//   envia para o Storage e registra no banco (definir_foto_produto, só gerente).
// - fotosDosProdutos: mapa "produto_id:cor_id" → link da foto, para as telas.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { supabaseCaixa } from './supabase'

type Cliente = SupabaseClient<Database>

const BUCKET = 'produtos'
const LADO_MAX = 1000

export const chaveFoto = (produtoId: string, corId: string) => `${produtoId}:${corId}`

export function linkFoto(caminho: string) {
  return supabaseCaixa.storage.from(BUCKET).getPublicUrl(caminho).data.publicUrl
}

// Lê todas as fotos ativas visíveis para quem está logado (RLS filtra a loja).
export async function fotosDosProdutos(cliente: Cliente, produtoIds?: string[]) {
  let q = cliente.from('produto_foto').select('produto_id, cor_id, caminho').eq('ativo', true)
  if (produtoIds) q = q.in('produto_id', produtoIds)
  const { data, error } = await q
  if (error) throw error
  const mapa = new Map<string, string>()
  for (const f of data ?? []) mapa.set(chaveFoto(f.produto_id, f.cor_id), linkFoto(f.caminho))
  return mapa
}

async function reduzir(arquivo: File): Promise<{ blob: Blob; ext: string }> {
  const bmp = await createImageBitmap(arquivo)
  const escala = Math.min(1, LADO_MAX / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * escala)
  canvas.height = Math.round(bmp.height * escala)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  const gerar = (tipo: string) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, tipo, 0.82))
  const webp = await gerar('image/webp')
  if (webp && webp.type === 'image/webp') return { blob: webp, ext: 'webp' }
  const jpg = await gerar('image/jpeg') // Safari antigo não gera WebP
  if (!jpg) throw new Error('Não consegui ler esta imagem. Tente outra foto.')
  return { blob: jpg, ext: 'jpg' }
}

export async function enviarFoto(cliente: Cliente, empresaId: string, produtoId: string, corId: string, arquivo: File) {
  if (!arquivo.type.startsWith('image/')) throw new Error('Escolha um arquivo de imagem (foto).')
  const { blob, ext } = await reduzir(arquivo)
  const caminho = `${empresaId}/${produtoId}/${corId}-${Date.now()}.${ext}`
  const { error: e1 } = await cliente.storage.from(BUCKET).upload(caminho, blob, { contentType: blob.type, cacheControl: '31536000' })
  if (e1) throw e1
  const { error: e2 } = await cliente.rpc('definir_foto_produto', { p_produto_id: produtoId, p_cor_id: corId, p_caminho: caminho })
  if (e2) throw e2
}

export async function tirarFoto(cliente: Cliente, produtoId: string, corId: string) {
  const { error } = await cliente.rpc('remover_foto_produto', { p_produto_id: produtoId, p_cor_id: corId })
  if (error) throw error
}
