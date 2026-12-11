// Gestão › Meu PIN: o gerente cadastra ou troca o próprio PIN (6 números; os antigos de 4 ainda valem até trocar).
// Trocar exige o PIN atual (errar conta como erro e pode bloquear). Novo ≠ atual.
import { useEffect, useState, type FormEvent } from 'react'
import { CheckCircle2, KeyRound, Loader2, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useSessao } from '@/lib/sessao'
import { mensagemErro, supabase } from '@/lib/supabase'
import { Mensagem, Pagina } from './comum'

export default function MeuPin() {
  const { atual } = useSessao()
  const empresaId = atual!.empresa_id
  const [temPin, setTemPin] = useState<boolean | null>(null)
  const [pinAtual, setPinAtual] = useState('')
  const [pin, setPin] = useState('')
  const [repete, setRepete] = useState('')
  const [erro, setErro] = useState('')
  const [ok, setOk] = useState(false)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    supabase.rpc('tenho_pin', { p_empresa_id: empresaId }).then(({ data, error }) => {
      if (error) setErro(mensagemErro(error))
      else setTemPin(!!data)
    })
  }, [empresaId])

  async function salvar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    setOk(false)
    if (temPin && !/^\d{4,6}$/.test(pinAtual)) return setErro('Digite o seu PIN atual.')
    if (!/^\d{6}$/.test(pin)) return setErro('O novo PIN tem 6 números.')
    if (pin !== repete) return setErro('Os dois campos do novo PIN não são iguais.')
    if (temPin && pin === pinAtual) return setErro('O novo PIN precisa ser diferente do atual.')
    setEnviando(true)
    try {
      const { data, error } = await supabase.rpc('definir_meu_pin', { p_empresa_id: empresaId, p_pin: pin, p_pin_atual: temPin ? pinAtual : undefined })
      if (error) throw error
      const r = data as { ok: boolean; mensagem?: string }
      if (!r.ok) {
        setPinAtual('')
        return setErro(r.mensagem ?? 'PIN atual incorreto.')
      }
      setOk(true)
      setTemPin(true)
      setPinAtual('')
      setPin('')
      setRepete('')
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setEnviando(false)
    }
  }

  const campo = (id: string, valor: string, set: (v: string) => void, foco = false) => (
    <Input
      id={id}
      type="password"
      inputMode="numeric"
      autoComplete="off"
      autoFocus={foco}
      maxLength={6}
      className="h-12 text-center font-mono text-2xl tracking-[0.5em]"
      value={valor}
      onChange={(e) => set(e.target.value.replace(/\D/g, ''))}
    />
  )

  return (
    <Pagina titulo="Meu PIN" descricao="Seu PIN autoriza no caixa: fechamento, sangria, descontos acima do limite, trocas e cancelamentos." largura="max-w-3xl">
      <div className="grid gap-6 md:grid-cols-[1fr_260px]">
        <form onSubmit={salvar}>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="size-4 text-muted-foreground" /> {temPin ? 'Trocar PIN' : 'Cadastrar PIN'}
              </CardTitle>
              <CardDescription>6 números. Não conte para ninguém.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {temPin === null ? (
                <div className="grid place-items-center py-8">
                  <Loader2 className="size-5 animate-spin text-muted-foreground" />
                </div>
              ) : (
                <>
                  {temPin && (
                    <div className="space-y-2 border-b pb-4">
                      <Label htmlFor="atual">PIN atual</Label>
                      {campo('atual', pinAtual, setPinAtual, true)}
                    </div>
                  )}
                  <div className="space-y-2">
                    <Label htmlFor="pin">Novo PIN</Label>
                    {campo('pin', pin, setPin, !temPin)}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="repete">Repita o novo PIN</Label>
                    {campo('repete', repete, setRepete)}
                  </div>
                  <Mensagem>{erro}</Mensagem>
                  {ok && <Mensagem tipo="ok">PIN salvo. Já vale no caixa.</Mensagem>}
                  <Button type="submit" className="w-full" disabled={enviando || !pin || !repete || (!!temPin && !pinAtual)}>
                    {enviando ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Salvar PIN
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        </form>
        <Card className="bg-secondary/60">
          <CardContent className="space-y-3 pt-6 text-sm text-secondary-foreground">
            <ShieldCheck className="size-6 text-primary" />
            <p>O PIN fica guardado só como código embaralhado: nem o sistema sabe qual é.</p>
            <p>Para trocar, é preciso saber o PIN atual. Errou 5 vezes seguidas? O PIN trava por 15 minutos.</p>
          </CardContent>
        </Card>
      </div>
    </Pagina>
  )
}
