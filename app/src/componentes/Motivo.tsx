// Escolha rápida do motivo (obrigatório nas autorizações do gerente).
import { useState } from 'react'

type Props = {
  titulo: string
  sugestoes: string[]
  onConfirmar: (motivo: string) => void
  onCancelar: () => void
}

export default function Motivo({ titulo, sugestoes, onConfirmar, onCancelar }: Props) {
  const [outro, setOutro] = useState('')
  return (
    <div className="cartao">
      <h1>{titulo}</h1>
      <p className="suave">Qual o motivo?</p>
      {sugestoes.map((s) => (
        <button key={s} className="opcao" onClick={() => onConfirmar(s)}>
          {s}
        </button>
      ))}
      <form
        className="linha-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (outro.trim().length >= 3) onConfirmar(outro.trim())
        }}
      >
        <input placeholder="Outro motivo…" value={outro} onChange={(e) => setOutro(e.target.value)} />
        <button className="secundario" disabled={outro.trim().length < 3}>
          OK
        </button>
      </form>
      <button className="link" onClick={onCancelar}>
        Voltar
      </button>
    </div>
  )
}
