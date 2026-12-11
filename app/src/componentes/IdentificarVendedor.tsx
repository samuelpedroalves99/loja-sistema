// A vendedora digita o código de 4 dígitos e confirma o nome que aparece.
// O banco passa a registrar as ações do caixa em nome dela. Aparece numa janela.
import { useState } from 'react'
import { Loader2, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Teclado from './Teclado'
import { mensagemErro, supabaseCaixa } from '../lib/supabase'
import { Aviso, Janela } from '@/paginas/caixa/ui'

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

  async function confirmarCodigo(cod = codigo) {
    if (cod.length < 4) return
    setErro('')
    setEnviando(true)
    try {
      const { data, error } = await supabaseCaixa.rpc('identificar_vendedor', { p_codigo: cod })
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
      <Janela titulo="Confirme quem é você" onFechar={onCancelar}>
        <div className="flex flex-col items-center gap-3 py-2">
          <div className="grid size-16 place-items-center rounded-full bg-secondary">
            <UserRound className="size-8 text-primary" />
          </div>
          <p className="text-center text-3xl font-semibold tracking-tight">{nome}</p>
        </div>
        <div className="grid gap-2">
          <Button className="h-12 text-base" autoFocus onClick={() => onIdentificado(nome)}>
            Sim, sou eu
          </Button>
          <Button
            variant="outline"
            className="h-11"
            onClick={() => {
              setNome(null)
              setCodigo('')
            }}
          >
            Não, digitar de novo
          </Button>
        </div>
      </Janela>
    )
  }

  return (
    <Janela titulo={titulo} descricao="Digite seu código de vendedora (4 números)." onFechar={onCancelar}>
      <Teclado
        valor={codigo}
        onChange={setCodigo}
        onConfirmar={confirmarCodigo}
        desabilitado={enviando}
        automatico
      />
      {enviando && <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />}
      <Aviso>{erro}</Aviso>
    </Janela>
  )
}
