// Peças comuns das telas da Gestão: cabeçalho da página, mensagens e confirmação.
import { useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { cn } from '@/lib/utils'

export function Pagina({ titulo, descricao, acoes, children, largura = 'max-w-6xl' }: { titulo: string; descricao?: ReactNode; acoes?: ReactNode; children: ReactNode; largura?: string }) {
  return (
    <div className={cn('mx-auto w-full space-y-6 p-4 md:p-8', largura)}>
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{titulo}</h1>
          {descricao && <p className="mt-1 text-sm text-muted-foreground">{descricao}</p>}
        </div>
        {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
      </div>
      {children}
    </div>
  )
}

export function Mensagem({ tipo = 'erro', children }: { tipo?: 'erro' | 'ok' | 'info'; children: ReactNode }) {
  if (!children) return null
  const Icone = tipo === 'ok' ? CheckCircle2 : AlertCircle
  return (
    <div
      className={cn(
        'flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm',
        tipo === 'erro' && 'border-destructive/30 bg-destructive/5 text-destructive',
        tipo === 'ok' && 'border-positivo/30 bg-positivo/5 text-positivo',
        tipo === 'info' && 'bg-secondary text-secondary-foreground',
      )}
    >
      <Icone className="mt-0.5 size-4 shrink-0" />
      <div className="flex-1">{children}</div>
    </div>
  )
}

/** Confirmação bonita no lugar do confirm() do navegador. */
export function useConfirmar() {
  const [pedido, setPedido] = useState<{ titulo: string; texto: ReactNode; botao: string; perigo?: boolean; ok: () => void } | null>(null)
  const confirmar = (titulo: string, texto: ReactNode, botao: string, ok: () => void, perigo = false) => setPedido({ titulo, texto, botao, ok, perigo })
  const dialogo = (
    <AlertDialog open={!!pedido} onOpenChange={(a) => !a && setPedido(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{pedido?.titulo}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">{pedido?.texto}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Voltar</AlertDialogCancel>
          <AlertDialogAction
            className={cn(pedido?.perigo && 'bg-destructive text-white hover:bg-destructive/90')}
            onClick={() => {
              pedido?.ok()
              setPedido(null)
            }}
          >
            {pedido?.botao}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
  return { confirmar, dialogo }
}

/** Botão de marcar/desmarcar (cor, tamanho, categoria). */
export function Chip({ marcado, onClick, children, disabled }: { marcado: boolean; onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-full border px-4 text-sm font-medium transition-colors disabled:opacity-50',
        marcado ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-secondary',
      )}
    >
      {children}
    </button>
  )
}

export const iniciais =(nome: string) =>
  nome
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
