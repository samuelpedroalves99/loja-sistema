// Layout das telas de entrada: painel da marca (areia) à esquerda e o conteúdo à direita.
import type { ReactNode } from 'react'
import { BarChart3, ScanLine, ShieldCheck, Store } from 'lucide-react'
import { cn } from '@/lib/utils'

export default function TelaMarca({ children, largura = 'max-w-sm' }: { children: ReactNode; largura?: string }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-[#efe6d8] lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-[#e3d3bb]/70 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 size-[28rem] rounded-full bg-white/60 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Store className="size-5" />
          </div>
          <span className="text-lg font-semibold tracking-tight">Bip</span>
        </div>
        <div className="relative max-w-md space-y-6">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight text-[#3d3630]">Seu negócio num bip.</h2>
          <p className="text-[#6b5f52]">Caixa rápido no balcão, estoque sempre certo e os números da loja na palma da mão.</p>
          <ul className="space-y-3 text-sm text-[#4f463c]">
            <li className="flex items-center gap-3">
              <ScanLine className="size-4 text-primary" /> Venda, troca e crédito em poucos toques
            </li>
            <li className="flex items-center gap-3">
              <BarChart3 className="size-4 text-primary" /> Resultados por dia, mês e ano
            </li>
            <li className="flex items-center gap-3">
              <ShieldCheck className="size-4 text-primary" /> Equipe entra com código; gerente com PIN
            </li>
          </ul>
        </div>
        <p className="relative text-xs text-[#8a7d6e]">© Bip</p>
      </aside>
      <main className="flex items-center justify-center bg-background p-6">
        <div className={cn('w-full space-y-6', largura)}>
          <div className="flex items-center gap-2 lg:hidden">
            <div className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Store className="size-5" />
            </div>
            <div className="leading-tight">
              <p className="font-semibold">Bip</p>
              <p className="text-xs text-muted-foreground">Seu negócio num bip.</p>
            </div>
          </div>
          {children}
        </div>
      </main>
    </div>
  )
}
