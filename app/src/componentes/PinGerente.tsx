// Pede a autorização do gerente: escolhe o nome na lista e o gerente digita o PIN.
// Devolve o autorizacao_id para a operação (abrir/fechar caixa, etc.).
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../lib/database.types'
import { mensagemErro } from '../lib/supabase'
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
  const [gerentes, setGerentes] = useState<{ id: string; nome: string }[]>([])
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

  async function confirmar() {
    if (!gerente) return
    setEnviando(true)
    setErro('')
    try {
      const { data, error } = await cliente.rpc('autorizar_com_pin', {
        p_gerente_id: gerente.id,
        p_pin: pin,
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
    <div className="cartao">
      <h1>{titulo}</h1>
      {!gerente ? (
        <>
          <p>Qual gerente vai autorizar?</p>
          {gerentes.map((g) => (
            <button key={g.id} className="opcao" onClick={() => setGerente(g)}>
              {g.nome}
            </button>
          ))}
          {gerentes.length === 0 && !erro && <p>Carregando…</p>}
        </>
      ) : (
        <>
          <p>
            <strong>{gerente.nome}</strong>, digite seu PIN.
            {gerentes.length > 1 && (
              <button className="link" onClick={() => { setGerente(null); setPin(''); setErro('') }}>
                trocar gerente
              </button>
            )}
          </p>
          <Teclado valor={pin} onChange={setPin} onConfirmar={confirmar} tamanho={6} minimo={4} esconder desabilitado={enviando} />
        </>
      )}
      {erro && <p className="erro">{erro}</p>}
      <button className="link" onClick={onCancelar}>
        Cancelar
      </button>
    </div>
  )
}
