// Desconto em R$ ou % (no item ou no total da venda).
import { useState } from 'react'
import { lerReais, reais } from '../lib/formato'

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
    <form
      className="cartao"
      onSubmit={(e) => {
        e.preventDefault()
        if (valido) onAplicar(modo, v)
      }}
    >
      <h1>{titulo}</h1>
      <p className="suave">Sobre {reais(base)}</p>
      <div className="alternar">
        <button type="button" className={modo === 'percentual' ? 'ativo' : ''} onClick={() => setModo('percentual')}>
          %
        </button>
        <button type="button" className={modo === 'valor' ? 'ativo' : ''} onClick={() => setModo('valor')}>
          R$
        </button>
      </div>
      <input inputMode="decimal" autoFocus placeholder={modo === 'percentual' ? 'Ex.: 10' : 'Ex.: 15,00'} value={texto} onChange={(e) => setTexto(e.target.value)} />
      {texto && (valido ? <p>Desconto: <strong>{reais(desconto)}</strong> → fica {reais(base - desconto)}</p> : <p className="erro">Valor inválido.</p>)}
      <p className="suave">Para tirar o desconto, aplique 0.</p>
      <button className="primario" disabled={!valido || texto === ''}>
        Aplicar desconto
      </button>
      <button type="button" className="link" onClick={onCancelar}>
        Voltar
      </button>
    </form>
  )
}
