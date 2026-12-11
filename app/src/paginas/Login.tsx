// Tela de entrada (visual Selling).
// - LOJA (padrão): usuário da loja (ex.: shopbe) + senha. Usado nos aparelhos da loja.
// - E-MAIL: admin e gerente pessoal (acesso de casa). Também cria login pessoal.
import { useState, type FormEvent } from 'react'
import { ArrowRight, Loader2, Mail, Store } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import TelaMarca from '@/componentes/TelaMarca'
import { useLoja } from '@/lib/caixa'
import { mensagemErro, supabasePessoa } from '@/lib/supabase'

export default function Login() {
  const loja = useLoja()
  const [tipo, setTipo] = useState<'loja' | 'email'>('loja')
  const [modo, setModo] = useState<'entrar' | 'criar'>('entrar')
  const [usuario, setUsuario] = useState('')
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
      // login da loja digitado na aba E-mail: entra como loja mesmo
      const emailLoja = email.trim().toLowerCase().match(/^([a-z0-9]{3,20})@lojas\.selling\.app$/)
      if (tipo === 'email' && emailLoja) {
        await loja.entrarNaLoja(emailLoja[1], senha)
      } else if (tipo === 'loja') {
        if (!/^[a-z0-9]{3,20}$/i.test(usuario.trim())) throw new Error('Digite o usuário da loja (só letras e números).')
        await loja.entrarNaLoja(usuario, senha)
      } else if (modo === 'entrar') {
        const { error } = await supabasePessoa.auth.signInWithPassword({ email: email.trim(), password: senha })
        if (error) throw error
      } else {
        const { data, error } = await supabasePessoa.auth.signUp({ email: email.trim(), password: senha })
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

  const avisoLoja = loja.aviso

  return (
    <TelaMarca>
      <form onSubmit={enviar} className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">{modo === 'criar' && tipo === 'email' ? 'Criar meu login' : 'Entrar'}</h1>
          <p className="text-sm text-muted-foreground">
            {tipo === 'loja' ? 'Use o usuário e a senha da loja.' : modo === 'entrar' ? 'Acesso pessoal por e-mail (admin e gerente de casa).' : 'Depois o gerente vincula você à loja.'}
          </p>
        </div>

        <Tabs
          value={tipo}
          onValueChange={(v) => {
            setTipo(v as 'loja' | 'email')
            setErro('')
            setModo('entrar')
          }}
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="loja">
              <Store /> Loja
            </TabsTrigger>
            <TabsTrigger value="email">
              <Mail /> E-mail
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="space-y-4">
          {tipo === 'loja' ? (
            <div className="space-y-2">
              <Label htmlFor="usuario">Usuário da loja</Label>
              <Input
                id="usuario"
                autoComplete="username"
                autoCapitalize="none"
                placeholder="ex.: shopbe"
                required
                className="h-11"
                value={usuario}
                onChange={(e) => setUsuario(e.target.value.replace(/\s/g, ''))}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="email">E-mail</Label>
              <Input id="email" type="email" autoComplete="email" required className="h-11" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="senha">Senha</Label>
            <Input
              id="senha"
              type="password"
              autoComplete={modo === 'criar' ? 'new-password' : 'current-password'}
              minLength={6}
              required
              className="h-11"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
            />
          </div>
        </div>

        {(erro || avisoLoja) && <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{erro || avisoLoja}</p>}
        {aviso && <p className="rounded-lg border bg-secondary px-3 py-2 text-sm">{aviso}</p>}

        <Button type="submit" className="h-11 w-full text-[15px]" disabled={enviando}>
          {enviando ? <Loader2 className="animate-spin" /> : <ArrowRight />}
          {modo === 'criar' && tipo === 'email' ? 'Criar login' : 'Entrar'}
        </Button>

        {tipo === 'email' && (
          <p className="text-center text-sm text-muted-foreground">
            {modo === 'entrar' ? 'Ainda não tem login?' : 'Já tem login?'}{' '}
            <button
              type="button"
              className="font-medium text-primary underline-offset-4 hover:underline"
              onClick={() => {
                setModo(modo === 'entrar' ? 'criar' : 'entrar')
                setErro('')
              }}
            >
              {modo === 'entrar' ? 'Criar agora' : 'Entrar'}
            </button>
          </p>
        )}
      </form>
    </TelaMarca>
  )
}
