// A vendedora digita o código de 4 dígitos e confirma o nome que aparece.
// O banco passa a registrar as ações do caixa em nome dela.
import { useState } from 'react'
import Teclado from './Teclado'
import { mensagemErro, supabaseCaixa } from '../lib/supabase'

type Props = {
  titulo: string
  onIdentificado: (nome: string) => void
  onCancelar: () => void
}

export default function IdentificarVendedor({ titulo, onIdentificado, onCancelar }: Props) {
  const [codigo, setCodigo] = useState('')
  const [nome, setNome] = useState<string | null>(null)
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  async function confirmarCodigo() {
    setErro('')
    setEnviando(true)
    try {
      const { data, error } = await supabaseCaixa.rpc('identificar_vendedor', { p_codigo: codigo })
      if (error) throw error
      const res = data as { ok: boolean; nome?: string; mensagem?: string }
      if (!res.ok) {
        setErro(res.mensagem ?? 'Código não encontrado.')
        setCodigo('')
        return
      }
      setNome(res.nome!)
    } catch (e) {
      setErro(mensagemErro(e))
      setCodigo('')
    } finally {
      setEnviando(false)
    }
  }

  if (nome) {
    return (
      <div className="cartao pop">
        <p className="suave">Você é</p>
        <p className="nome-grande">{nome}?</p>
        <button className="primario" autoFocus onClick={() => onIdentificado(nome)}>
          Sim, sou eu
        </button>
        <button className="secundario" onClick={() => { setNome(null); setCodigo('') }}>
          Não, digitar de novo
        </button>
      </div>
    )
  }

  return (
    <div className="cartao">
      <h1>{titulo}</h1>
      <p className="suave">Digite seu código de vendedor.</p>
      <Teclado valor={codigo} onChange={setCodigo} onConfirmar={confirmarCodigo} desabilitado={enviando} />
      {erro && <p className="erro">{erro}</p>}
      <button className="link" onClick={onCancelar}>
        Cancelar
      </button>
    </div>
  )
}
