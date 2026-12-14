// Peças visuais do caixa (etapa 5e): janela, barra de cima, blocos grandes, placar.
import type { ReactNode } from 'react'
import { ArrowLeft, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { useVoltar } from '@/lib/voltar'

// Janela por cima da tela (PIN, código, motivo, desconto...). Fechar = cancelar.
export function Janela({ titulo, descricao, children, onFechar, largura = 'sm:max-w-md' }: { titulo: ReactNode; descricao?: ReactNode; children: ReactNode; onFechar: () => void; largura?: string }) {
  useVoltar(onFechar) // voltar do celular fecha a janela
  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent
        className={cn('max-h-[calc(100dvh-1.5rem)] max-w-[calc(100%-1.5rem)] gap-5 overflow-y-auto rounded-2xl p-5 sm:p-6 [&>*]:min-w-0', largura)}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="text-xl">{titulo}</DialogTitle>
          {descricao ? <DialogDescription>{descricao}</DialogDescription> : <DialogDescription className="sr-only">Janela do caixa</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

// Barra de cima de cada tela do caixa.
export function Topo({ titulo, subtitulo, onVoltar, voltarTexto = 'Voltar', direita }: { titulo: ReactNode; subtitulo?: ReactNode; onVoltar?: () => void; voltarTexto?: string; direita?: ReactNode }) {
  useVoltar(onVoltar) // voltar do celular = botão Voltar da tela
  return (
    <header className="sticky top-0 z-10 flex items-center gap-3 border-b bg-card/95 px-4 py-3 backdrop-blur sm:px-6 print:hidden">
      {onVoltar && (
        <Button variant="ghost" size="sm" onClick={onVoltar} className="-ml-2">
          <ArrowLeft /> {voltarTexto}
        </Button>
      )}
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate font-semibold">{titulo}</p>
        {subtitulo && <p className="truncate text-xs text-muted-foreground">{subtitulo}</p>}
      </div>
      {direita}
    </header>
  )
}

// Bloco grande de ação (tela inicial, formas de pagamento).
export function Bloco({ icone: Icone, titulo, texto, onClick, destaque, desabilitado, className }: { icone: LucideIcon; titulo: string; texto?: string; onClick: () => void; destaque?: boolean; desabilitado?: boolean; className?: string }) {
  return (
    <button
      disabled={desabilitado}
      onClick={onClick}
      className={cn(
        'group flex flex-col items-start gap-3 rounded-2xl border p-5 text-left shadow-xs transition-all active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
        destaque ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/90' : 'bg-card hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md',
        className,
      )}
    >
      <div className={cn('grid size-11 place-items-center rounded-xl', destaque ? 'bg-white/15' : 'bg-secondary')}>
        <Icone className={cn('size-6', destaque ? 'text-primary-foreground' : 'text-primary')} />
      </div>
      <div>
        <p className="text-lg font-semibold">{titulo}</p>
        {texto && <p className={cn('text-sm', destaque ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{texto}</p>}
      </div>
    </button>
  )
}

// Quadro de números (Total / Pago / Falta...).
export function Placar({ itens }: { itens: { rotulo: string; valor: string; tom?: 'normal' | 'falta' | 'ok' }[] }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-3">
      {itens.map((i) => (
        <div
          key={i.rotulo}
          className={cn(
            'min-w-0 rounded-2xl border bg-card p-2.5 sm:p-4',
            i.tom === 'falta' && 'border-amber-300 bg-amber-50',
            i.tom === 'ok' && 'border-positivo/40 bg-positivo/5',
          )}
        >
          <p className="truncate text-[0.7rem] font-medium tracking-wide text-muted-foreground uppercase sm:text-xs">{i.rotulo}</p>
          <p className={cn('mt-1 truncate text-base font-semibold tabular-nums sm:text-2xl', i.tom === 'falta' && 'text-amber-900', i.tom === 'ok' && 'text-positivo')}>{i.valor}</p>
        </div>
      ))}
    </div>
  )
}

// Linha de erro/aviso.
export function Aviso({ tipo = 'erro', children }: { tipo?: 'erro' | 'ok' | 'info'; children: ReactNode }) {
  if (!children) return null
  return (
    <p
      className={cn(
        'rounded-xl border px-4 py-3 text-sm',
        tipo === 'erro' && 'border-destructive/30 bg-destructive/5 text-destructive',
        tipo === 'ok' && 'border-positivo/30 bg-positivo/5 text-positivo',
        tipo === 'info' && 'bg-secondary text-secondary-foreground',
      )}
    >
      {children}
    </p>
  )
}
