// Vendas em aberto (com peça) em qualquer aparelho deste caixa (etapa 6e).
// Aparece na tela inicial, no histórico e antes de fechar o caixa. "Entrar na venda"
// traz a venda para este aparelho para pagar ou cancelar (a vendedora da venda não muda).
import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, Clock, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { reais } from '@/lib/formato'
import { supabaseCaixa } from '@/lib/supabase'
import { cn } from '@/lib/utils'

export type VendaAberta = {
  venda_id: string
  codigo: string
  total: number
  pecas: number
  vendedor: string | null
  aparelho: string | null
  criado_em: string
  deste_aparelho: boolean
}

const ha = (iso: string) => {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000))
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.floor(min / 60)
  return h < 24 ? `há ${h} h` : `há ${Math.floor(h / 24)} dia(s)`
}

// Lê as vendas em aberto do caixa (e relê a cada 30 s enquanto ativo).
export function useVendasEmAberto(ativo = true) {
  const [lista, setLista] = useState<VendaAberta[] | null>(null)
  const carregar = useCallback(async () => {
    const { data } = await supabaseCaixa.rpc('vendas_em_aberto')
    const l = (data ?? []) as VendaAberta[]
    setLista(l)
    return l
  }, [])
  useEffect(() => {
    if (!ativo) return
    void carregar()
    const t = setInterval(() => void carregar(), 30000) // outros aparelhos podem abrir/fechar vendas
    return () => clearInterval(t)
  }, [ativo, carregar])
  return { lista, carregar }
}

export default function VendasEmAberto({ lista, onEntrar, ocupado, className }: {
  lista: VendaAberta[] | null
  onEntrar: (v: VendaAberta) => void
  ocupado?: boolean
  className?: string
}) {
  if (!lista?.length) return null
  return (
    <section className={cn('space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:p-5', className)}>
      <div>
        <p className="font-semibold text-amber-950">
          {lista.length === 1 ? '1 venda em aberto' : `${lista.length} vendas em aberto`}
        </p>
        <p className="text-sm text-amber-900/80">Tem peça bipada e ainda não foi paga. Entre na venda para pagar ou cancelar.</p>
      </div>
      <ul className="space-y-2">
        {lista.map((v) => (
          <li key={v.venda_id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {v.codigo} · <span className="tabular-nums">{reais(v.total)}</span>
              </p>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
                <span>
                  {v.vendedor ?? '—'} · {v.pecas} {v.pecas === 1 ? 'peça' : 'peças'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Smartphone className="size-3.5" /> {v.deste_aparelho ? 'este aparelho' : (v.aparelho ?? 'outro aparelho')}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-3.5" /> {ha(v.criado_em)}
                </span>
              </p>
            </div>
            <Button className="h-11 shrink-0" disabled={ocupado} onClick={() => onEntrar(v)}>
              {v.deste_aparelho ? 'Continuar' : 'Entrar na venda'} <ArrowRight />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
