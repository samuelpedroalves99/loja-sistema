// Vendedor entra no computador do caixa: código de 4 dígitos → senha de 4 dígitos.
// Primeiro acesso (ou senha resetada): cria a senha digitando duas vezes.
import { useState } from 'react'
import Teclado from '../../componentes/Teclado'
import { useCaixa } from '../../lib/caixa'
import { mensagemErro, supabaseCaixa } from '../../lib/supabase'

type Passo = 'codigo' | 'senha' | 'criar' | 'confirmar'

export default function EntrarOperador() {
  const { terminal, recarregar } = useCaixa()
  const [passo, setPasso] = useState<Passo>('codigo')
  const [codigo, setCodigo] = useState('')
  const [valor, setValor] = useState('')
  const [nova, setNova] = useState('')
  const [mensagem, setMensagem] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  function recomecar(msgErro = '') {
    setPasso('codigo')
    setCodigo('')
    setValor('')
    setNova('')
    setMensagem('')
    setErro(msgErro)
  }

  async function confirmar() {
    setErro('')
    if (passo === 'codigo') {
      setCodigo(valor)
      setValor('')
      setPasso('senha')
      return
    }
    if (passo === 'criar') {
      setNova(valor)
      setValor('')
      setPasso('confirmar')
      return
    }
    setEnviando(true)
    try {
      if (passo === 'senha') {
        const { data, error } = await supabaseCaixa.rpc('entrar_operador', { p_codigo: codigo, p_senha: valor })
        if (error) throw error
        const res = data as { ok: boolean; definir_senha?: boolean; mensagem?: string }
        if (res.definir_senha) {
          setMensagem(res.mensagem ?? 'Crie sua senha de 4 números.')
          setValor('')
          setPasso('criar')
          return
        }
        if (!res.ok) {
          recomecar(res.mensagem ?? 'Código ou senha incorretos.')
          return
        }
      } else {
        // passo 'confirmar'
        if (valor !== nova) {
          setValor('')
          setNova('')
          setPasso('criar')
          setErro('As duas senhas não são iguais. Digite de novo.')
          return
        }
        const { error } = await supabaseCaixa.rpc('criar_senha_operador', { p_codigo: codigo, p_senha: valor })
        if (error) throw error
      }
      await recarregar()
    } catch (e) {
      recomecar(mensagemErro(e))
    } finally {
      setEnviando(false)
    }
  }

  const titulos: Record<Passo, string> = {
    codigo: 'Digite seu código',
    senha: 'Digite sua senha',
    criar: 'Crie sua senha',
    confirmar: 'Repita a senha',
  }

  return (
    <main className="centro">
      <div className="cartao">
        <p className="suave">
          {terminal?.empresa_nome} · {terminal?.caixa_nome}
        </p>
        <h1>{titulos[passo]}</h1>
        {mensagem && <p className="aviso">{mensagem}</p>}
        <Teclado valor={valor} onChange={setValor} onConfirmar={confirmar} esconder={passo !== 'codigo'} desabilitado={enviando} />
        {erro && <p className="erro">{erro}</p>}
        {passo !== 'codigo' && (
          <button className="link" onClick={() => recomecar()}>
            Voltar
          </button>
        )}
      </div>
    </main>
  )
}
