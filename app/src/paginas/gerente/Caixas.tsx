// Gerente: caixas da loja. Cria caixa, transforma ESTE computador no caixa
// (login de computador, sem e-mail) e desliga o computador de um caixa.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useCaixa } from '../../lib/caixa'
import { useSessao } from '../../lib/sessao'
import { mensagemErro, supabase } from '../../lib/supabase'

type Caixa = { id: string; nome: string; ativo: boolean; local_id: string }
type Terminal = { caixa_id: string; criado_em: string }
type Local = { id: string; nome: string }

export default function Caixas({ onVoltar }: { onVoltar: () => void }) {
  const { atual, sair } = useSessao()
  const { terminal: esteComputador, ativarEsteComputador } = useCaixa()
  const empresaId = atual!.empresa_id
  const [caixas, setCaixas] = useState<Caixa[]>([])
  const [terminais, setTerminais] = useState<Terminal[]>([])
  const [locais, setLocais] = useState<Local[]>([])
  const [nome, setNome] = useState('')
  const [localId, setLocalId] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  const carregar = useCallback(async () => {
    const [c, t, l] = await Promise.all([
      supabase.from('caixa').select('id, nome, ativo, local_id').eq('empresa_id', empresaId).order('nome'),
      supabase.from('terminal').select('caixa_id, criado_em').eq('empresa_id', empresaId).eq('ativo', true),
      supabase.from('local').select('id, nome').eq('empresa_id', empresaId).eq('ativo', true).order('nome'),
    ])
    const e = c.error ?? t.error ?? l.error
    if (e) return setErro(mensagemErro(e))
    setCaixas(c.data as Caixa[])
    setTerminais(t.data as Terminal[])
    setLocais(l.data as Local[])
    if (l.data?.length) setLocalId((atualId) => atualId || l.data[0].id)
  }, [empresaId])

  useEffect(() => {
    carregar()
  }, [carregar])

  async function executar(acao: () => Promise<void>) {
    setErro('')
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

  function criar(e: FormEvent) {
    e.preventDefault()
    executar(async () => {
      if (!nome.trim()) throw new Error('Informe o nome do caixa (ex.: Caixa 1).')
      const { error } = await supabase.from('caixa').insert({ empresa_id: empresaId, local_id: localId, nome: nome.trim() })
      if (error) throw error
      setNome('')
    })
  }

  function usarEsteComputador(cx: Caixa) {
    const jaTem = terminais.some((t) => t.caixa_id === cx.id)
    const texto =
      `Transformar ESTE computador no ${cx.nome}?\n\n` +
      'Depois disso ele abre direto no caixa (vendedores entram com código e senha) e você sai do seu login aqui.' +
      (jaTem ? `\n\nO computador que hoje é o ${cx.nome} deixa de funcionar como caixa.` : '')
    if (!confirm(texto)) return
    executar(async () => {
      await ativarEsteComputador(cx.id)
      await sair() // não deixa o login do gerente aberto no computador da loja
    })
  }

  function desligar(cx: Caixa) {
    if (!confirm(`Desligar o computador do ${cx.nome}? Ele deixa de funcionar como caixa até ser ativado de novo.`)) return
    executar(async () => {
      const { error } = await supabase.rpc('desativar_terminal', { p_caixa_id: cx.id })
      if (error) throw error
    })
  }

  const nomeLocal = (id: string) => locais.find((l) => l.id === id)?.nome ?? ''

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <strong>Caixas</strong>
          <span>{atual!.empresa_nome}</span>
        </div>
        <button className="link" onClick={onVoltar}>
          Voltar
        </button>
      </header>

      {erro && <p className="erro">{erro}</p>}

      <section className="lista">
        {caixas.length === 0 && <p>Nenhum caixa ainda. Crie o primeiro abaixo.</p>}
        {caixas.map((cx) => {
          const ligado = terminais.find((t) => t.caixa_id === cx.id)
          const eEste = esteComputador?.caixa_id === cx.id
          return (
            <div key={cx.id} className="linha">
              <div>
                <strong>{cx.nome}</strong>
                <span>
                  {nomeLocal(cx.local_id)} ·{' '}
                  {eEste
                    ? 'é ESTE computador'
                    : ligado
                      ? `computador ativado em ${new Date(ligado.criado_em).toLocaleDateString('pt-BR')}`
                      : 'sem computador'}
                </span>
              </div>
              <div className="acoes-linha">
                {!eEste && cx.ativo && (
                  <button className="secundario" disabled={enviando} onClick={() => usarEsteComputador(cx)}>
                    Usar este computador
                  </button>
                )}
                {ligado && (
                  <button className="secundario" disabled={enviando} onClick={() => desligar(cx)}>
                    Desligar computador
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </section>

      <form className="cartao largo" onSubmit={criar}>
        <h1>Novo caixa</h1>
        <label>
          Nome
          <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Caixa 1" />
        </label>
        {locais.length > 1 && (
          <label>
            Local (de onde sai o estoque)
            <select value={localId} onChange={(e) => setLocalId(e.target.value)}>
              {locais.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nome}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="primario" disabled={enviando || !localId}>
          Criar caixa
        </button>
      </form>
    </main>
  )
}
