// Tela de entrada: e-mail e senha. Também cria o login de quem ainda não tem
// (o gerente depois vincula a pessoa à loja pelo e-mail).
import { useState, type FormEvent } from 'react'
import { mensagemErro, supabase } from '../lib/supabase'

export default function Login() {
  const [modo, setModo] = useState<'entrar' | 'criar'>('entrar')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    setAviso('')
    setEnviando(true)
    try {
      if (modo === 'entrar') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha })
        if (error) throw error
      } else {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password: senha })
        if (error) throw error
        if (!data.session) {
          setAviso('Login criado. Abra o e-mail que enviamos e clique no link para confirmar. Depois é só entrar.')
          setModo('entrar')
        }
      }
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <main className="centro">
      <form className="cartao" onSubmit={enviar}>
        <h1>{modo === 'entrar' ? 'Entrar' : 'Criar meu login'}</h1>

        <label>
          E-mail
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Senha
          <input
            type="password"
            autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'}
            minLength={6}
            required
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
          />
        </label>

        {erro && <p className="erro">{erro}</p>}
        {aviso && <p className="aviso">{aviso}</p>}

        <button className="primario" disabled={enviando}>
          {enviando ? 'Aguarde…' : modo === 'entrar' ? 'Entrar' : 'Criar login'}
        </button>

        <button
          type="button"
          className="link"
          onClick={() => {
            setModo(modo === 'entrar' ? 'criar' : 'entrar')
            setErro('')
          }}
        >
          {modo === 'entrar' ? 'Ainda não tenho login' : 'Já tenho login'}
        </button>
      </form>
    </main>
  )
}
