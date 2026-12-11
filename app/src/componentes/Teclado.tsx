// Teclado numérico grande (código, senha, PIN). Também aceita o teclado do computador.
import { useEffect } from 'react'

type Props = {
  valor: string
  onChange: (v: string) => void
  onConfirmar: () => void
  tamanho?: number          // quantos dígitos (máximo)
  minimo?: number           // mínimo para confirmar (padrão = tamanho)
  esconder?: boolean        // mostra bolinhas em vez dos números
  desabilitado?: boolean
}

export default function Teclado({ valor, onChange, onConfirmar, tamanho = 4, minimo, esconder, desabilitado }: Props) {
  const min = minimo ?? tamanho
  const pronto = valor.length >= min && !desabilitado

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (desabilitado) return
      const alvo = e.target as HTMLElement
      if (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA') return
      if (/^[0-9]$/.test(e.key) && valor.length < tamanho) onChange(valor + e.key)
      else if (e.key === 'Backspace') onChange(valor.slice(0, -1))
      else if (e.key === 'Enter' && alvo.tagName !== 'BUTTON' && valor.length >= min) onConfirmar()
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [valor, onChange, onConfirmar, tamanho, min, desabilitado])

  const casas = Array.from({ length: tamanho }, (_, i) => valor[i])

  return (
    <div className="teclado">
      <div className="visor" aria-live="polite">
        {casas.map((c, i) => (
          <span key={i} className={c ? 'cheia' : ''}>
            {c ? (esconder ? '•' : c) : ''}
          </span>
        ))}
      </div>
      <div className="teclas">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
          <button key={n} type="button" disabled={desabilitado || valor.length >= tamanho} onClick={() => onChange(valor + n)}>
            {n}
          </button>
        ))}
        <button type="button" className="apagar" disabled={desabilitado || !valor} onClick={() => onChange('')}>
          Limpar
        </button>
        <button type="button" disabled={desabilitado || valor.length >= tamanho} onClick={() => onChange(valor + '0')}>
          0
        </button>
        <button type="button" className="apagar" disabled={desabilitado || !valor} onClick={() => onChange(valor.slice(0, -1))}>
          ⌫
        </button>
      </div>
      <button type="button" className="primario" disabled={!pronto} onClick={onConfirmar}>
        Confirmar
      </button>
    </div>
  )
}
