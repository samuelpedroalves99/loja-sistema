// Escolha rápida do motivo (obrigatório nas autorizações do gerente), numa janela.
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Janela } from '@/paginas/caixa/ui'

type Props = {
  titulo: string
  sugestoes: string[]
  onConfirmar: (motivo: string) => void
  onCancelar: () => void
}

export default function Motivo({ titulo, sugestoes, onConfirmar, onCancelar }: Props) {
  const [outro, setOutro] = useState('')
  return (
    <Janela titulo={titulo} descricao="Qual o motivo?" onFechar={onCancelar}>
      <div className="grid gap-2">
        {sugestoes.map((s) => (
          <button key={s} onClick={() => onConfirmar(s)} className="flex items-center justify-between rounded-xl border bg-card px-4 py-3 text-left text-sm font-medium transition-colors hover:border-primary/40 hover:bg-secondary">
            {s}
            <ChevronRight className="size-4 text-muted-foreground" />
          </button>
        ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (outro.trim().length >= 3) onConfirmar(outro.trim())
        }}
      >
        <Input className="h-11" placeholder="Outro motivo…" value={outro} onChange={(e) => setOutro(e.target.value)} />
        <Button className="h-11" disabled={outro.trim().length < 3}>
          OK
        </Button>
      </form>
    </Janela>
  )
}
