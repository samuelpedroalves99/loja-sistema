// Gerente cadastra ou troca o próprio PIN de autorização (4 a 6 números).
import { useState } from 'react'
import Teclado from '../../componentes/Teclado'
import { useSessao } from '../../lib/sessao'
import { mensagemErro, supabase } from '../../lib/supabase'

export default function MeuPin({ onVoltar }: { onVoltar: () => void }) {
  const { atual } = useSessao()
  const [primeiro, setPrimeiro] = useState<string | null>(null)
  const [valor, setValor] = useState('')
  const [erro, setErro] = useState('')
  const [ok, setOk] = useState(false)
  const [enviando, setEnviando] = useState(false)

  async function confirmar() {
    setErro('')
    if (primeiro === null) {
      setPrimeiro(valor)
      setValor('')
      return
    }
    if (valor !== primeiro) {
      setPrimeiro(null)
      setValor('')
      setErro('Os dois PINs não são iguais. Comece de novo.')
      return
    }
    setEnviando(true)
    try {
      const { error } = await supabase.rpc('definir_meu_pin', { p_empresa_id: atual!.empresa_id, p_pin: valor })
      if (error) throw error
      setOk(true)
    } catch (e) {
      setErro(mensagemErro(e))
      setPrimeiro(null)
      setValor('')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <main className="centro">
      <div className="cartao">
        {ok ? (
          <>
            <h1>PIN salvo</h1>
            <p>Use este PIN para autorizar abertura e fechamento de caixa, sangria, descontos e trocas.</p>
            <button className="primario" onClick={onVoltar}>
              Voltar
            </button>
          </>
        ) : (
          <>
            <h1>{primeiro === null ? 'Meu PIN de gerente' : 'Repita o PIN'}</h1>
            <p className="suave">De 4 a 6 números. Não conte para ninguém.</p>
            <Teclado valor={valor} onChange={setValor} onConfirmar={confirmar} tamanho={6} minimo={4} esconder desabilitado={enviando} />
            {erro && <p className="erro">{erro}</p>}
            <button className="link" onClick={onVoltar}>
              Voltar
            </button>
          </>
        )}
      </div>
    </main>
  )
}
