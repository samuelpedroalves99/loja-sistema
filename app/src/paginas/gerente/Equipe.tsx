// Gerente: equipe da loja. Cadastra vendedor (o banco sorteia o código de 4 dígitos),
// gera código para quem ainda não tem (ex.: o próprio gerente) e reseta senha esquecida.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useSessao } from '../../lib/sessao'
import { mensagemErro, supabase } from '../../lib/supabase'

type Pessoa = {
  id: string
  nome: string
  perfil: string
  desconto_max_pct: number
  codigo_vendedor: string | null
  user_id: string | null
  ativo: boolean
}

export default function Equipe({ onVoltar }: { onVoltar: () => void }) {
  const { atual } = useSessao()
  const empresaId = atual!.empresa_id
  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [nome, setNome] = useState('')
  const [desconto, setDesconto] = useState('10')
  const [erro, setErro] = useState('')
  const [destaque, setDestaque] = useState<{ nome: string; codigo: string } | null>(null)
  const [aviso, setAviso] = useState('')
  const [enviando, setEnviando] = useState(false)

  const carregar = useCallback(async () => {
    const { data, error } = await supabase
      .from('usuario_empresa')
      .select('id, nome, perfil, desconto_max_pct, codigo_vendedor, user_id, ativo')
      .eq('empresa_id', empresaId)
      .order('ativo', { ascending: false })
      .order('nome')
    if (error) setErro(mensagemErro(error))
    else setPessoas(data as Pessoa[])
  }, [empresaId])

  useEffect(() => {
    carregar()
  }, [carregar])

  async function executar(acao: () => Promise<void>) {
    setErro('')
    setAviso('')
    setDestaque(null)
    setEnviando(true)
    try {
      await acao()
      await carregar()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setEnviando(false)
    }
  }

  function cadastrar(e: FormEvent) {
    e.preventDefault()
    const pct = Number(desconto.replace(',', '.'))
    executar(async () => {
      if (!nome.trim()) throw new Error('Informe o nome.')
      if (!(pct >= 0 && pct <= 100)) throw new Error('Desconto máximo entre 0 e 100%.')
      const { data, error } = await supabase.rpc('cadastrar_vendedor', {
        p_empresa_id: empresaId,
        p_nome: nome.trim(),
        p_desconto_max_pct: pct,
      })
      if (error) throw error
      setDestaque({ nome: nome.trim(), codigo: (data as { codigo: string }).codigo })
      setNome('')
    })
  }

  function gerarCodigo(p: Pessoa) {
    executar(async () => {
      const { data, error } = await supabase.rpc('gerar_codigo_vendedor', { p_usuario_id: p.id })
      if (error) throw error
      setDestaque({ nome: p.nome, codigo: data as string })
    })
  }

  function resetar(p: Pessoa) {
    if (!confirm(`Resetar a senha de ${p.nome}? No próximo acesso ela cria uma senha nova.`)) return
    executar(async () => {
      const { error } = await supabase.rpc('resetar_senha_vendedor', { p_usuario_id: p.id })
      if (error) throw error
      setAviso(`Senha de ${p.nome} resetada. No caixa, ela digita o código e cria uma senha nova.`)
    })
  }

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <strong>Equipe</strong>
          <span>{atual!.empresa_nome}</span>
        </div>
        <button className="link" onClick={onVoltar}>
          Voltar
        </button>
      </header>

      {destaque && (
        <div className="cartao destaque">
          <p>Código de <strong>{destaque.nome}</strong>:</p>
          <p className="codigo-grande">{destaque.codigo}</p>
          <p className="suave">
            Entregue este código. No computador do caixa, a pessoa digita o código e cria a própria senha de 4 números.
          </p>
        </div>
      )}
      {aviso && <p className="aviso">{aviso}</p>}
      {erro && <p className="erro">{erro}</p>}

      <form className="cartao largo" onSubmit={cadastrar}>
        <h1>Cadastrar vendedor</h1>
        <label>
          Nome
          <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Ana Souza" />
        </label>
        <label>
          Desconto máximo sem PIN (%)
          <input inputMode="decimal" value={desconto} onChange={(e) => setDesconto(e.target.value)} />
        </label>
        <button className="primario" disabled={enviando}>
          Cadastrar e gerar código
        </button>
      </form>

      <section className="lista">
        {pessoas.map((p) => (
          <div key={p.id} className={`linha ${p.ativo ? '' : 'inativo'}`}>
            <div>
              <strong>{p.nome}</strong>
              <span>
                {p.perfil === 'gerente' ? 'Gerente' : 'Vendedor'} · desconto até {Number(p.desconto_max_pct)}%
                {p.user_id ? ' · entra com e-mail' : ''}
                {!p.ativo ? ' · inativo' : ''}
              </span>
            </div>
            <div className="acoes-linha">
              {p.codigo_vendedor ? (
                <>
                  <span className="codigo">código {p.codigo_vendedor}</span>
                  {p.ativo && (
                    <button className="secundario" disabled={enviando} onClick={() => resetar(p)}>
                      Resetar senha
                    </button>
                  )}
                </>
              ) : (
                p.ativo && (
                  <button className="secundario" disabled={enviando} onClick={() => gerarCodigo(p)}>
                    Gerar código
                  </button>
                )
              )}
            </div>
          </div>
        ))}
      </section>
    </main>
  )
}
