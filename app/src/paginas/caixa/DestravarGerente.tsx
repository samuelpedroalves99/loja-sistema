// No computador do caixa, o login do gerente fica guardado; para entrar na
// área do gerente basta o PIN dele (conferir_meu_pin).
import { useState } from 'react'
import Teclado from '../../componentes/Teclado'
import { useSessao } from '../../lib/sessao'
import { mensagemErro, supabase } from '../../lib/supabase'

type Props = { empresaId: string; onDestravado: () => void; onCancelar: () => void }

export default function DestravarGerente({ empresaId, onDestravado, onCancelar }: Props) {
  const { vinculos, sair } = useSessao()
  const [pin, setPin] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const eu = vinculos.find((v) => v.empresa_id === empresaId)

  async function confirmar() {
    setErro('')
    setEnviando(true)
    try {
      const { data, error } = await supabase.rpc('conferir_meu_pin', { p_empresa_id: empresaId, p_pin: pin })
      if (error) throw error
      const res = data as { ok: boolean; mensagem?: string }
      if (res.ok) return onDestravado()
      setErro(res.mensagem ?? 'PIN não aceito.')
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setPin('')
      setEnviando(false)
    }
  }

  return (
    <main className="centro">
      <div className="cartao">
        <h1>Área do gerente</h1>
        <p>
          {eu ? <strong>{eu.nome}</strong> : 'Gerente'}, digite seu PIN.
        </p>
        <Teclado valor={pin} onChange={setPin} onConfirmar={confirmar} tamanho={6} minimo={4} esconder desabilitado={enviando} />
        {erro && <p className="erro">{erro}</p>}
        <button className="link" onClick={sair}>
          Entrar com outro e-mail
        </button>
        <button className="link" onClick={onCancelar}>
          Voltar ao caixa
        </button>
      </div>
    </main>
  )
}
