// Pede a autorização do gerente numa janela: escolhe o nome e o gerente digita o PIN.
// Devolve o autorizacao_id para a operação (fechar caixa, cancelar, desconto alto...).
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Loader2, ShieldCheck } from 'lucide-react'
import type { Database } from '../lib/database.types'
import { mensagemErro } from '../lib/supabase'
import { cn } from '@/lib/utils'
import { Aviso, Janela } from '@/paginas/caixa/ui'
import Teclado from './Teclado'

type Props = {
  cliente: SupabaseClient<Database>
  empresaId: string
  acao: string
  motivo: string
  titulo: string
  onAutorizado: (autorizacaoId: string) => void
  onCancelar: () => void
}

export default function PinGerente({ cliente, empresaId, acao, motivo, titulo, onAutorizado, onCancelar }: Props) {
  const [gerentes, setGerentes] = useState<{ id: string; nome: string }[] | null>(null)
  const [gerente, setGerente] = useState<{ id: string; nome: string } | null>(null)
  const [pin, setPin] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    cliente
      .from('usuario_empresa')
      .select('id, nome')
      .eq('empresa_id', empresaId)
      .eq('perfil', 'gerente')
      .eq('eh_admin', false)
      .eq('ativo', true)
      .order('nome')
      .then(({ data, error }) => {
        if (error) setErro(mensagemErro(error))
        const lista = data ?? []
        setGerentes(lista)
        if (lista.length === 1) setGerente(lista[0])
      })
  }, [cliente, empresaId])

  async function confirmar(valor: string) {
    if (!gerente) return
    setEnviando(true)
    setErro('')
    try {
      const { data, error } = await cliente.rpc('autorizar_com_pin', {
        p_gerente_id: gerente.id,
        p_pin: valor,
        p_acao: acao,
        p_motivo: motivo,
      })
      if (error) throw error
      const res = data as { ok: boolean; mensagem?: string; autorizacao_id?: string }
      if (!res.ok) {
        setErro(res.mensagem ?? 'PIN não aceito.')
        setPin('')
        return
      }
      onAutorizado(res.autorizacao_id!)
    } catch (e) {
      setErro(mensagemErro(e))
      setPin('')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Janela
      titulo={
        <span className="flex items-center gap-2">
          <ShieldCheck className="size-5 text-primary" /> {titulo}
        </span>
      }
      descricao={motivo ? `Motivo: ${motivo}` : undefined}
      onFechar={onCancelar}
    >
      {gerentes && gerentes.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {gerentes.map((g) => (
            <button
              key={g.id}
              onClick={() => {
                setGerente(g)
                setPin('')
                setErro('')
              }}
              className={cn(
                'rounded-full border px-4 py-2 text-sm font-medium transition-colors',
                gerente?.id === g.id ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-secondary',
              )}
            >
              {g.nome}
            </button>
          ))}
        </div>
      )}
      {gerentes?.length === 0 && <Aviso tipo="info">Nenhum gerente com PIN nesta loja.</Aviso>}
      {gerente ? (
        <>
          <p className="text-center text-sm">
            <strong>{gerente.nome}</strong>, digite seu PIN.
          </p>
          <Teclado valor={pin} onChange={setPin} onConfirmar={confirmar} tamanho={6} minimo={4} esconder desabilitado={enviando} />
        </>
      ) : (
        gerentes && gerentes.length > 1 && <p className="text-center text-sm text-muted-foreground">Qual gerente vai autorizar?</p>
      )}
      {(enviando || !gerentes) && <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />}
      <Aviso>{erro}</Aviso>
    </Janela>
  )
}
