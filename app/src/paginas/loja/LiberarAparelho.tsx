// Aparelho novo com o login da loja: um gerente dá um nome ao aparelho e libera com o PIN.
import { useState } from 'react'
import { ArrowLeft, Loader2, LogOut, MonitorSmartphone, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import PinSeis from '@/componentes/PinSeis'
import TelaMarca from '@/componentes/TelaMarca'
import { useLoja } from '@/lib/caixa'
import { mensagemErro } from '@/lib/supabase'
import { Chip, Mensagem } from '@/paginas/gestao/comum'

export default function LiberarAparelho() {
  const { estado, liberar, sairDaLoja } = useLoja()
  const [nome, setNome] = useState('')
  const [gerente, setGerente] = useState<string>('')
  const [pin, setPin] = useState('')
  const [passo, setPasso] = useState<'nome' | 'pin'>('nome')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  if (!estado) return null
  const gerentes = estado.gerentes

  async function confirmar(p: string) {
    setErro('')
    setEnviando(true)
    try {
      const r = await liberar(nome.trim(), gerente, p)
      if (!r.ok) {
        setErro(r.mensagem ?? 'Não foi possível liberar.')
        setPin('')
      }
    } catch (e) {
      setErro(mensagemErro(e))
      setPin('')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <TelaMarca>
      <div className="space-y-1.5">
        <div className="mb-3 grid size-11 place-items-center rounded-xl bg-secondary">
          <MonitorSmartphone className="size-5 text-primary" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Liberar este aparelho</h1>
        <p className="text-sm text-muted-foreground">
          Este aparelho ainda não pode usar o login da <strong className="text-foreground">{estado.empresa_nome}</strong>. Um gerente precisa liberar com o PIN dele.
        </p>
      </div>

      {estado.travado && <Mensagem>Muitas tentativas erradas. Aguarde 15 minutos.</Mensagem>}

      {passo === 'nome' ? (
        <div className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="nomeap">Nome do aparelho</Label>
            <Input id="nomeap" autoFocus className="h-11" placeholder="ex.: Caixa da frente, Celular da Ana" value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Gerente que vai liberar</Label>
            {gerentes.length === 0 ? (
              <Mensagem tipo="info">Nenhum gerente com PIN nesta loja. O gerente precisa cadastrar o PIN entrando pelo e-mail.</Mensagem>
            ) : (
              <div className="flex flex-wrap gap-2">
                {gerentes.map((g) => (
                  <Chip key={g.id} marcado={gerente === g.id} onClick={() => setGerente(g.id)}>
                    {g.nome}
                  </Chip>
                ))}
              </div>
            )}
          </div>
          <Button className="h-11 w-full" disabled={nome.trim().length < 2 || !gerente || estado.travado} onClick={() => setPasso('pin')}>
            <ShieldCheck /> Continuar para o PIN
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          <p className="text-center text-sm">
            PIN de <strong>{gerentes.find((g) => g.id === gerente)?.nome}</strong>
          </p>
          <PinSeis valor={pin} onChange={setPin} onCompleto={confirmar} desabilitado={enviando} />
          {enviando && <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />}
          <Mensagem>{erro}</Mensagem>
          <Button
            variant="ghost"
            className="w-full"
            onClick={() => {
              setPasso('nome')
              setPin('')
              setErro('')
            }}
          >
            <ArrowLeft /> Voltar
          </Button>
        </div>
      )}

      <button className="mx-auto flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground" onClick={() => sairDaLoja()}>
        <LogOut className="size-4" /> Sair do login da loja
      </button>
    </TelaMarca>
  )
}
