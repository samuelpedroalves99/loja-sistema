// Tela de entrada (visual Selling): e-mail e senha. Também cria o login de quem ainda não tem
// (o gerente depois vincula a pessoa à loja pelo e-mail).
// Na etapa 5b entra o login da loja (usuário da loja + escolha Gestão/Caixa).
import { useState, type FormEvent } from 'react'
import { ArrowRight, BarChart3, Loader2, ScanLine, ShieldCheck, Store } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { mensagemErro, supabase } from '@/lib/supabase'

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
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* lado da marca */}
      <aside className="relative hidden overflow-hidden bg-[#efe6d8] lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-[#e3d3bb]/70 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 size-[28rem] rounded-full bg-white/60 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Store className="size-5" />
          </div>
          <span className="text-lg font-semibold tracking-tight">Selling</span>
        </div>
        <div className="relative max-w-md space-y-6">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight text-[#3d3630]">A loja inteira num lugar só.</h2>
          <p className="text-[#6b5f52]">Caixa rápido no balcão, estoque sempre certo e os números da loja na palma da mão.</p>
          <ul className="space-y-3 text-sm text-[#4f463c]">
            <li className="flex items-center gap-3">
              <ScanLine className="size-4 text-primary" /> Venda, troca e crédito em poucos toques
            </li>
            <li className="flex items-center gap-3">
              <BarChart3 className="size-4 text-primary" /> Resultados por dia, mês e ano
            </li>
            <li className="flex items-center gap-3">
              <ShieldCheck className="size-4 text-primary" /> Cada ação com dono e autorização
            </li>
          </ul>
        </div>
        <p className="relative text-xs text-[#8a7d6e]">© Selling</p>
      </aside>

      {/* formulário */}
      <main className="flex items-center justify-center bg-background p-6">
        <form onSubmit={enviar} className="w-full max-w-sm space-y-6">
          <div className="flex items-center gap-2 lg:hidden">
            <div className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Store className="size-5" />
            </div>
            <span className="font-semibold">Selling</span>
          </div>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">{modo === 'entrar' ? 'Entrar' : 'Criar meu login'}</h1>
            <p className="text-sm text-muted-foreground">{modo === 'entrar' ? 'Use o e-mail e a senha do seu acesso.' : 'Depois o gerente vincula você à loja.'}</p>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">E-mail</Label>
              <Input id="email" type="email" autoComplete="email" required className="h-11" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="senha">Senha</Label>
              <Input
                id="senha"
                type="password"
                autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'}
                minLength={6}
                required
                className="h-11"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
              />
            </div>
          </div>

          {erro && <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{erro}</p>}
          {aviso && <p className="rounded-lg border bg-secondary px-3 py-2 text-sm">{aviso}</p>}

          <Button type="submit" className="h-11 w-full text-[15px]" disabled={enviando}>
            {enviando ? <Loader2 className="animate-spin" /> : <ArrowRight />}
            {modo === 'entrar' ? 'Entrar' : 'Criar login'}
          </Button>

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
        </form>
      </main>
    </div>
  )
}
