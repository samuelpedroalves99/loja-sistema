// Teclado numérico grande (código da vendedora, PIN). Também aceita o teclado do computador.
import { useEffect } from 'react'
import { Delete } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Props = {
  valor: string
  onChange: (v: string) => void
  onConfirmar: (valor: string) => void
  tamanho?: number          // quantos dígitos (máximo)
  minimo?: number           // mínimo para confirmar (padrão = tamanho)
  esconder?: boolean        // mostra bolinhas em vez dos números
  desabilitado?: boolean
  automatico?: boolean      // confirma sozinho ao completar o tamanho
}

export default function Teclado({ valor, onChange, onConfirmar, tamanho = 4, minimo, esconder, desabilitado, automatico }: Props) {
  const min = minimo ?? tamanho
  const pronto = valor.length >= min && !desabilitado

  function digitar(d: string) {
    if (valor.length >= tamanho) return
    const novo = valor + d
    onChange(novo)
    if (automatico && novo.length === tamanho) onConfirmar(novo)
  }

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (desabilitado) return
      const alvo = e.target as HTMLElement
      if (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA') return
      if (/^[0-9]$/.test(e.key)) digitar(e.key)
      else if (e.key === 'Backspace') onChange(valor.slice(0, -1))
      else if (e.key === 'Enter' && alvo.tagName !== 'BUTTON' && valor.length >= min) onConfirmar(valor)
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  })

  return (
    <div className="min-w-0 space-y-5">
      {/* quadradinhos encolhem em tela estreita (6 dígitos no celular) */}
      <div className="mx-auto flex max-w-80 justify-center gap-1.5 sm:gap-2.5" aria-live="polite">
        {Array.from({ length: tamanho }, (_, i) => valor[i]).map((c, i) => (
          <div
            key={i}
            className={cn(
              'grid aspect-square max-w-12 min-w-0 flex-1 place-items-center rounded-xl border-2 bg-card text-2xl font-semibold transition-colors',
              c ? 'border-primary' : 'border-border',
              i === valor.length && !desabilitado && 'border-ring',
            )}
          >
            {c && (esconder ? <span className="size-3 rounded-full bg-primary" /> : c)}
          </div>
        ))}
      </div>
      <div className="mx-auto grid max-w-72 grid-cols-3 gap-2.5">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
          <Tecla key={n} onClick={() => digitar(n)} desabilitado={desabilitado || valor.length >= tamanho}>
            {n}
          </Tecla>
        ))}
        <Tecla onClick={() => onChange('')} desabilitado={desabilitado || !valor} fraca>
          <span className="text-sm">Limpar</span>
        </Tecla>
        <Tecla onClick={() => digitar('0')} desabilitado={desabilitado || valor.length >= tamanho}>
          0
        </Tecla>
        <Tecla onClick={() => onChange(valor.slice(0, -1))} desabilitado={desabilitado || !valor} fraca>
          <Delete className="size-5" />
        </Tecla>
      </div>
      {!automatico && (
        <Button className="h-12 w-full text-base" disabled={!pronto} onClick={() => onConfirmar(valor)}>
          Confirmar
        </Button>
      )}
    </div>
  )
}

function Tecla({ children, onClick, desabilitado, fraca }: { children: React.ReactNode; onClick: () => void; desabilitado?: boolean; fraca?: boolean }) {
  return (
    <button
      type="button"
      disabled={desabilitado}
      onClick={onClick}
      className={cn(
        'grid h-14 place-items-center rounded-xl text-xl font-semibold transition-colors active:scale-95 disabled:opacity-40',
        fraca ? 'text-muted-foreground hover:bg-secondary' : 'bg-secondary hover:bg-[#e8dfd1]',
      )}
    >
      {children}
    </button>
  )
}
