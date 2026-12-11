// Consulta de estoque no caixa: busca por nome, referência, código ou EAN.
// Mostra cada produto com preço e a grade cor × tamanho com o saldo da loja.
import { useState, type FormEvent } from 'react'
import { Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCaixa } from '@/lib/caixa'
import { reais } from '@/lib/formato'
import { mensagemErro, supabaseCaixa } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Aviso, Topo } from './ui'

type Linha = {
  sku_id: string
  referencia: string
  descricao: string
  cor: string
  tamanho: string
  saldo: number
  local_id: string
  local: string
}
type Produto = {
  referencia: string
  descricao: string
  preco: number | null
  outrosLocais: number
  cores: { cor: string; tamanhos: { tamanho: string; saldo: number }[] }[]
}

export default function Estoque({ onVoltar }: { onVoltar: () => void }) {
  const { terminal } = useCaixa()
  const [busca, setBusca] = useState('')
  const [produtos, setProdutos] = useState<Produto[] | null>(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function buscar(e: FormEvent) {
    e.preventDefault()
    const termo = busca.trim().replace(/[,()%*]/g, ' ').trim()
    if (termo.length < 2) return setErro('Digite pelo menos 2 letras ou números.')
    setErro('')
    setOcupado(true)
    try {
      const { data, error } = await supabaseCaixa
        .from('estoque_consulta')
        .select('sku_id, referencia, descricao, cor, tamanho, saldo, local_id, local')
        .or(`descricao.ilike.%${termo}%,referencia.ilike.%${termo}%,codigo_sku.ilike.%${termo}%,ean.eq.${termo}`)
        .limit(500)
      if (error) throw error
      const linhas = (data ?? []) as Linha[]

      // preço vigente por produto (sku → produto → preco_vigente)
      const skuIds = [...new Set(linhas.map((l) => l.sku_id))]
      const precoPorRef = new Map<string, number>()
      if (skuIds.length) {
        const { data: sk } = await supabaseCaixa.from('sku').select('id, produto_id').in('id', skuIds)
        const prodIds = [...new Set((sk ?? []).map((s) => s.produto_id))]
        const { data: pr } = await supabaseCaixa.from('preco_vigente').select('produto_id, preco_venda').in('produto_id', prodIds)
        for (const l of linhas) {
          const pid = sk?.find((s) => s.id === l.sku_id)?.produto_id
          const p = pr?.find((x) => x.produto_id === pid)
          if (p) precoPorRef.set(l.referencia, Number(p.preco_venda))
        }
      }

      const mapa = new Map<string, Produto>()
      for (const l of linhas) {
        let p = mapa.get(l.referencia)
        if (!p) {
          p = { referencia: l.referencia, descricao: l.descricao, preco: precoPorRef.get(l.referencia) ?? null, outrosLocais: 0, cores: [] }
          mapa.set(l.referencia, p)
        }
        if (l.local_id !== terminal?.local_id) {
          p.outrosLocais += Number(l.saldo)
          continue
        }
        let c = p.cores.find((x) => x.cor === l.cor)
        if (!c) p.cores.push((c = { cor: l.cor, tamanhos: [] }))
        c.tamanhos.push({ tamanho: l.tamanho, saldo: Number(l.saldo) })
      }
      setProdutos([...mapa.values()].sort((a, b) => a.descricao.localeCompare(b.descricao)))
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <Topo titulo="Consultar estoque" subtitulo={`${terminal?.caixa_nome ?? ''} · saldo desta loja`} onVoltar={onVoltar} />
      <main className="mx-auto w-full max-w-4xl space-y-5 p-4 sm:p-6">
        <form className="flex gap-2" onSubmit={buscar}>
          <div className="relative flex-1">
            <Search className="absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input autoFocus className="h-14 rounded-xl pl-12 text-lg" placeholder="Nome, referência ou código (pode bipar)" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <Button className="h-14 px-6 text-base" disabled={ocupado}>
            {ocupado ? <Loader2 className="animate-spin" /> : <Search />} Buscar
          </Button>
        </form>
        <Aviso>{erro}</Aviso>
        {produtos?.length === 0 && <Aviso tipo="info">Nada encontrado.</Aviso>}

        <div className="space-y-3">
          {produtos?.map((p) => (
            <div key={p.referencia} className="space-y-4 rounded-2xl border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{p.descricao}</p>
                  <p className="text-sm text-muted-foreground">Ref. {p.referencia}</p>
                </div>
                <p className={cn('text-xl font-semibold tabular-nums', p.preco == null && 'text-base text-destructive')}>{p.preco != null ? reais(p.preco) : 'sem preço'}</p>
              </div>
              {p.cores.length === 0 && <p className="text-sm text-muted-foreground">Sem saldo nesta loja.</p>}
              {p.cores.map((c) => (
                <div key={c.cor} className="flex flex-wrap items-center gap-2">
                  <span className="w-28 shrink-0 text-sm font-medium">{c.cor}</span>
                  {c.tamanhos.map((t) => (
                    <span
                      key={t.tamanho}
                      className={cn(
                        'inline-flex min-w-16 items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-sm',
                        t.saldo > 0 ? 'bg-card' : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {t.tamanho}
                      <b className={cn('tabular-nums', t.saldo > 0 ? 'text-positivo' : '')}>{t.saldo}</b>
                    </span>
                  ))}
                </div>
              ))}
              {p.outrosLocais > 0 && <p className="text-xs text-muted-foreground">+ {p.outrosLocais} em outros locais</p>}
            </div>
          ))}
        </div>
      </main>
    </div>
  )
}
