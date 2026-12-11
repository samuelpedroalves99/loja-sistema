// Descrição legível de SKUs (produto, cor, tamanho) para as telas do caixa.
import { supabaseCaixa } from './supabase'

export type SkuInfo = {
  id: string
  codigo_sku: string
  produto_id: string
  descricao: string
  referencia: string
  cor: string
  tamanho: string
}

const cache = new Map<string, SkuInfo>()

export async function descreverSkus(ids: string[]): Promise<Map<string, SkuInfo>> {
  const faltam = [...new Set(ids)].filter((id) => !cache.has(id))
  if (faltam.length) {
    const { data: skus, error } = await supabaseCaixa
      .from('sku')
      .select('id, codigo_sku, produto_id, cor_id, tamanho_id')
      .in('id', faltam)
    if (error) throw error
    const lista = skus ?? []
    const [p, c, t] = await Promise.all([
      supabaseCaixa.from('produto').select('id, descricao, referencia').in('id', [...new Set(lista.map((s) => s.produto_id))]),
      supabaseCaixa.from('cor').select('id, nome').in('id', [...new Set(lista.map((s) => s.cor_id))]),
      supabaseCaixa.from('tamanho').select('id, nome').in('id', [...new Set(lista.map((s) => s.tamanho_id))]),
    ])
    const e = p.error ?? c.error ?? t.error
    if (e) throw e
    for (const s of lista) {
      const prod = p.data!.find((x) => x.id === s.produto_id)
      cache.set(s.id, {
        id: s.id,
        codigo_sku: s.codigo_sku,
        produto_id: s.produto_id,
        descricao: prod?.descricao ?? '',
        referencia: prod?.referencia ?? '',
        cor: c.data!.find((x) => x.id === s.cor_id)?.nome ?? '',
        tamanho: t.data!.find((x) => x.id === s.tamanho_id)?.nome ?? '',
      })
    }
  }
  const res = new Map<string, SkuInfo>()
  for (const id of ids) {
    const info = cache.get(id)
    if (info) res.set(id, info)
  }
  return res
}
