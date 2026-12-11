// Desconto em R$ ou % (no item ou no total da venda), numa janela.
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { lerReais, reais } from '../lib/formato'
import { cn } from '@/lib/utils'
import { Janela } from '@/paginas/caixa/ui'

type Props = {
  titulo: string
  base: number                     // valor sobre o qual o desconto incide
  onAplicar: (modo: 'valor' | 'percentual', valor: number) => void
  onCancelar: () => void
}

export default function Desconto({ titulo, base, onAplicar, onCancelar }: Props) {
  const [modo, setModo] = useState<'valor' | 'percentual'>('percentual')
  const [texto, setTexto] = useState('')
  const v = lerReais(texto)
  const valido = v >= 0 && (modo === 'percentual' ? v <= 100 : v <= base)
  const desconto = !valido ? 0 : modo === 'percentual' ? Math.round(base * v) / 100 : v

  return (
    <Janela titulo={titulo} descricao={`Sobre ${reais(base)}. Para tirar o desconto, aplique 0.`} onFechar={onCancelar}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (valido) onAplicar(modo, v)
        }}
      >
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1">
          {(['percentual', 'valor'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setModo(m)}
              className={cn('rounded-lg py-2 text-sm font-semibold transition-colors', modo === m ? 'bg-card shadow-xs' : 'text-muted-foreground')}
            >
              {m === 'percentual' ? '%' : 'R$'}
            </button>
          ))}
        </div>
        <Input
          inputMode="decimal"
          autoFocus
          className="h-14 text-center text-2xl font-semibold"
          placeholder={modo === 'percentual' ? 'Ex.: 10' : 'Ex.: 15,00'}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        {texto &&
          (valido ? (
            <p className="text-center text-sm">
              Desconto de <strong>{reais(desconto)}</strong> → fica <strong>{reais(base - desconto)}</strong>
            </p>
          ) : (
            <p className="text-center text-sm text-destructive">Valor inválido.</p>
          ))}
        <Button className="h-12 w-full text-base" disabled={!valido || texto === ''}>
          Aplicar desconto
        </Button>
      </form>
    </Janela>
  )
}
