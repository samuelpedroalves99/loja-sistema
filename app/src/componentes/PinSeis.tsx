// Campo de PIN de 6 dígitos: seis casas + teclado numérico grande (funciona com teclado físico).
import { useEffect } from 'react'
import { Delete } from 'lucide-react'
import { cn } from '@/lib/utils'

export default function PinSeis({ valor, onChange, onCompleto, desabilitado }: { valor: string; onChange: (v: string) => void; onCompleto?: (v: string) => void; desabilitado?: boolean }) {
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (desabilitado) return
      const alvo = e.target as HTMLElement | null
      if (alvo && ['INPUT', 'TEXTAREA'].includes(alvo.tagName)) return
      if (/^\d$/.test(e.key)) digitar(e.key)
      else if (e.key === 'Backspace') onChange(valor.slice(0, -1))
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  })

  function digitar(d: string) {
    if (valor.length >= 6) return
    const novo = valor + d
    onChange(novo)
    if (novo.length === 6) onCompleto?.(novo)
  }

  return (
    <div className="min-w-0 space-y-5">
      <div className="mx-auto flex max-w-80 justify-center gap-1.5 sm:gap-2.5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className={cn(
              'grid aspect-square max-w-11 min-w-0 flex-1 place-items-center rounded-xl border-2 bg-card transition-colors',
              i < valor.length ? 'border-primary' : 'border-border',
              i === valor.length && !desabilitado && 'border-ring',
            )}
          >
            {i < valor.length && <span className="size-3 rounded-full bg-primary" />}
          </div>
        ))}
      </div>
      <div className="mx-auto grid max-w-64 grid-cols-3 gap-2.5">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'apagar'].map((k) =>
          k === '' ? (
            <span key="vazio" />
          ) : (
            <button
              key={k}
              type="button"
              disabled={desabilitado}
              onClick={() => (k === 'apagar' ? onChange(valor.slice(0, -1)) : digitar(k))}
              className="grid h-14 place-items-center rounded-xl bg-secondary text-xl font-semibold transition-colors hover:bg-[#e8dfd1] active:scale-95 disabled:opacity-50"
              aria-label={k === 'apagar' ? 'Apagar' : k}
            >
              {k === 'apagar' ? <Delete className="size-5" /> : k}
            </button>
          ),
        )}
      </div>
    </div>
  )
}
