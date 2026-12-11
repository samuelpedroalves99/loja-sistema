// Gerente: entrada de mercadoria. Rascunho → escolhe o produto → digita a
// quantidade em cada cor × tamanho → finaliza (o estoque sobe e o custo médio
// é recalculado no banco). Cancelar entrada finalizada = estorno.
import Etiquetas from '../../componentes/Etiquetas'
import { useCallback, useEffect, useState } from 'react'
import { carregarCatalogo, precosVigentes, type Cor, type Tamanho } from '../../lib/catalogo'
import { lerReais, reais, reaisCampo } from '../../lib/formato'
import { useSessao } from '../../lib/sessao'
import { mensagemErro, supabase } from '../../lib/supabase'

type Entrada = { id: string; numero: number; status: string; criado_em: string; observacao: string | null; local_id: string }
type Item = { sku_id: string; quantidade: number; custo_unit: number }
type Produto = { id: string; referencia: string; descricao: string }
type Sku = { id: string; produto_id: string; codigo_sku: string; cor_id: string; tamanho_id: string; ativo: boolean }

const STATUS: Record<string, string> = { rascunho: 'em digitação', finalizada: 'finalizada', cancelada: 'cancelada' }

export default function Entradas({ onVoltar }: { onVoltar: () => void }) {
  const { atual } = useSessao()
  const empresaId = atual!.empresa_id
  const [entradas, setEntradas] = useState<Entrada[]>([])
  const [locais, setLocais] = useState<{ id: string; nome: string }[]>([])
  const [aberta, setAberta] = useState<Entrada | null>(null)
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    const [e, l] = await Promise.all([
      supabase.from('entrada').select('id, numero, status, criado_em, observacao, local_id').eq('empresa_id', empresaId).order('numero', { ascending: false }).limit(50),
      supabase.from('local').select('id, nome').eq('empresa_id', empresaId).eq('ativo', true).order('nome'),
    ])
    if (e.error) return setErro(mensagemErro(e.error))
    setEntradas(e.data as Entrada[])
    setLocais(l.data ?? [])
  }, [empresaId])

  useEffect(() => {
    carregar()
  }, [carregar])

  async function nova(localId: string) {
    setErro('')
    const { data, error } = await supabase.rpc('criar_entrada', { p_local_id: localId })
    if (error) return setErro(mensagemErro(error))
    const { data: ent } = await supabase.from('entrada').select('id, numero, status, criado_em, observacao, local_id').eq('id', data as string).single()
    setAberta(ent as Entrada)
  }

  if (aberta) {
    return (
      <EditorEntrada
        entrada={aberta}
        empresaId={empresaId}
        localNome={locais.find((l) => l.id === aberta.local_id)?.nome ?? ''}
        onVoltar={async () => {
          setAberta(null)
          await carregar()
        }}
      />
    )
  }

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <strong>Entrada de mercadoria</strong>
          <span>{atual!.empresa_nome}</span>
        </div>
        <button className="link" onClick={onVoltar}>
          Voltar
        </button>
      </header>
      {erro && <p className="erro">{erro}</p>}

      <section className="menu">
        {locais.map((l) => (
          <button key={l.id} className="bloco principal" onClick={() => nova(l.id)}>
            <span className="icone">📦</span>
            Nova entrada
            {locais.length > 1 && <small>em {l.nome}</small>}
          </button>
        ))}
      </section>

      <section className="lista">
        {entradas.map((e) => (
          <button key={e.id} className={`opcao ${e.status === 'cancelada' ? 'inativo' : ''}`} onClick={() => setAberta(e)}>
            <div className="coluna">
              <strong>Entrada nº {e.numero}</strong>
              <span>
                {new Date(e.criado_em).toLocaleDateString('pt-BR')} · {locais.find((l) => l.id === e.local_id)?.nome}
                {e.observacao ? ` · ${e.observacao}` : ''}
              </span>
            </div>
            <span className={`selo ${e.status === 'rascunho' ? 'aberto' : ''}`}>{STATUS[e.status]}</span>
          </button>
        ))}
      </section>
    </main>
  )
}

function EditorEntrada({ entrada, empresaId, localNome, onVoltar }: { entrada: Entrada; empresaId: string; localNome: string; onVoltar: () => void }) {
  const [status, setStatus] = useState(entrada.status)
  const [itens, setItens] = useState<Item[]>([])
  const [produtos, setProdutos] = useState<Produto[]>([])
  const [skus, setSkus] = useState<Sku[]>([])
  const [cores, setCores] = useState<Cor[]>([])
  const [tamanhos, setTamanhos] = useState<Tamanho[]>([])
  const [custos, setCustos] = useState<Map<string, { preco: number; custo: number }>>(new Map())
  const [busca, setBusca] = useState('')
  const [produto, setProduto] = useState<Produto | null>(null)
  const [qtds, setQtds] = useState<Record<string, string>>({})
  const [custo, setCusto] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [etiquetas, setEtiquetas] = useState(false)
  const editavel = status === 'rascunho'

  const carregar = useCallback(async () => {
    const [i, p, s, cat, pr, e] = await Promise.all([
      supabase.from('entrada_item').select('sku_id, quantidade, custo_unit').eq('entrada_id', entrada.id),
      supabase.from('produto').select('id, referencia, descricao').eq('empresa_id', empresaId).eq('ativo', true).order('descricao'),
      supabase.from('sku').select('id, produto_id, codigo_sku, cor_id, tamanho_id, ativo').eq('empresa_id', empresaId),
      carregarCatalogo(empresaId),
      precosVigentes(empresaId),
      supabase.from('entrada').select('status').eq('id', entrada.id).single(),
    ])
    const er = i.error ?? p.error ?? s.error ?? e.error
    if (er) throw er
    setItens((i.data ?? []).map((x) => ({ ...x, quantidade: Number(x.quantidade), custo_unit: Number(x.custo_unit) })))
    setProdutos(p.data as Produto[])
    setSkus(s.data as Sku[])
    setCores(cat.cores)
    setTamanhos(cat.tamanhos)
    setCustos(pr)
    setStatus(e.data!.status)
  }, [entrada.id, empresaId])

  useEffect(() => {
    carregar().catch((e) => setErro(mensagemErro(e)))
  }, [carregar])

  async function executar(op: () => Promise<void>, ok = '') {
    setErro('')
    setAviso('')
    setOcupado(true)
    try {
      await op()
      await carregar()
      if (ok) setAviso(ok)
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  const sku = (id: string) => skus.find((s) => s.id === id)
  const nomeCor = (id: string) => cores.find((c) => c.id === id)?.nome ?? ''
  const nomeTam = (id: string) => tamanhos.find((t) => t.id === id)?.nome ?? ''
  const ordemTam = (id: string) => tamanhos.find((t) => t.id === id)?.ordem ?? 0
  const nomeProd = (id: string) => produtos.find((p) => p.id === id)?.descricao ?? ''

  function escolher(p: Produto) {
    setProduto(p)
    setQtds({})
    const c = custos.get(p.id)
    setCusto(c ? reaisCampo(c.custo) : '')
  }

  function adicionar() {
    if (!produto) return
    const c = lerReais(custo)
    if (!(c >= 0)) return setErro('Informe o custo de cada peça (o que você pagou).')
    const novos = Object.entries(qtds).filter(([, q]) => Number(q) > 0)
    if (novos.length === 0) return setErro('Digite a quantidade em pelo menos uma cor/tamanho.')
    executar(async () => {
      for (const [skuId, q] of novos) {
        const ja = itens.find((i) => i.sku_id === skuId)?.quantidade ?? 0
        const { error } = await supabase.rpc('salvar_item_entrada', {
          p_entrada_id: entrada.id,
          p_sku_id: skuId,
          p_quantidade: ja + Number(q),
          p_custo_unit: c,
        })
        if (error) throw error
      }
      setProduto(null)
      setBusca('')
    }, `${produto.descricao} adicionado.`)
  }

  function remover(skuId: string) {
    executar(async () => {
      const { error } = await supabase.rpc('salvar_item_entrada', { p_entrada_id: entrada.id, p_sku_id: skuId, p_quantidade: 0, p_custo_unit: 0 })
      if (error) throw error
    })
  }

  function finalizar() {
    if (!confirm('Finalizar a entrada? As peças entram no estoque agora.')) return
    executar(async () => {
      const { data, error } = await supabase.rpc('finalizar_entrada', { p_entrada_id: entrada.id })
      if (error) throw error
      const semPreco = ((data as { produtos_sem_preco?: string[] })?.produtos_sem_preco ?? []).length
      if (semPreco) setTimeout(() => setAviso(`Entrada finalizada. Atenção: ${semPreco} produto(s) sem preço — defina o preço em Produtos para poder vender.`), 0)
    }, 'Entrada finalizada. As peças já estão no estoque.')
  }

  function cancelar() {
    const motivo = prompt(status === 'rascunho' ? 'Motivo para descartar esta entrada:' : 'Motivo do cancelamento (as peças saem do estoque):')
    if (!motivo || motivo.trim().length < 3) return
    executar(async () => {
      const { error } = await supabase.rpc('cancelar_entrada', { p_entrada_id: entrada.id, p_motivo: motivo.trim() })
      if (error) throw error
    }, 'Entrada cancelada.')
  }

  const termo = busca.trim().toLowerCase()
  const encontrados = termo.length >= 2 ? produtos.filter((p) => p.descricao.toLowerCase().includes(termo) || p.referencia.toLowerCase().includes(termo)).slice(0, 8) : []
  const skusProd = produto ? skus.filter((s) => s.produto_id === produto.id && s.ativo) : []
  const coresProd = [...new Set(skusProd.map((s) => s.cor_id))]
  const tamProd = [...new Set(skusProd.map((s) => s.tamanho_id))].sort((a, b) => ordemTam(a) - ordemTam(b))
  const totalPecas = itens.reduce((s, i) => s + i.quantidade, 0)
  const totalValor = itens.reduce((s, i) => s + i.quantidade * i.custo_unit, 0)
  const itensOrdenados = [...itens].sort((a, b) => (sku(a.sku_id)?.codigo_sku ?? '').localeCompare(sku(b.sku_id)?.codigo_sku ?? ''))

  if (etiquetas)
    return (
      <Etiquetas
        empresaId={empresaId}
        pecas={itens.map((x) => ({ sku_id: x.sku_id, quantidade: x.quantidade }))}
        titulo={`Entrada nº ${entrada.numero}`}
        onVoltar={() => setEtiquetas(false)}
      />
    )

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <strong>Entrada nº {entrada.numero}</strong>
          <span>
            {localNome} · {STATUS[status]}
          </span>
        </div>
        <button className="link" onClick={onVoltar}>
          Voltar
        </button>
      </header>
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="aviso">{aviso}</p>}

      {editavel && !produto && (
        <div className="cartao largo">
          <h1>Adicionar produto</h1>
          <input autoFocus placeholder="Digite o nome ou a referência do produto" value={busca} onChange={(e) => setBusca(e.target.value)} />
          {encontrados.map((p) => (
            <button key={p.id} className="opcao" onClick={() => escolher(p)}>
              <strong>{p.descricao}</strong>
              <span>{p.referencia}</span>
            </button>
          ))}
          {termo.length >= 2 && encontrados.length === 0 && <p className="suave">Nenhum produto. Cadastre em Produtos.</p>}
        </div>
      )}

      {editavel && produto && (
        <div className="cartao largo">
          <h1>{produto.descricao}</h1>
          <p className="suave">Digite quantas peças chegaram de cada cor e tamanho.</p>
          <div className="tabela-grade">
            <table>
              <thead>
                <tr>
                  <th></th>
                  {tamProd.map((t) => (
                    <th key={t}>{nomeTam(t)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {coresProd.map((c) => (
                  <tr key={c}>
                    <th>{nomeCor(c)}</th>
                    {tamProd.map((t) => {
                      const s = skusProd.find((x) => x.cor_id === c && x.tamanho_id === t)
                      return (
                        <td key={t}>
                          {s ? (
                            <input
                              className="campo-qtd"
                              inputMode="numeric"
                              placeholder="0"
                              value={qtds[s.id] ?? ''}
                              onChange={(e) => setQtds({ ...qtds, [s.id]: e.target.value.replace(/\D/g, '') })}
                            />
                          ) : (
                            '—'
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label>
            Custo de cada peça (R$)
            <input inputMode="decimal" value={custo} onChange={(e) => setCusto(e.target.value)} />
          </label>
          <div className="acoes-linha">
            <button className="primario" disabled={ocupado} onClick={adicionar}>
              Adicionar à entrada
            </button>
            <button className="link" onClick={() => setProduto(null)}>
              Escolher outro produto
            </button>
          </div>
        </div>
      )}

      <section className="lista">
        {itensOrdenados.map((i) => {
          const s = sku(i.sku_id)
          return (
            <div key={i.sku_id} className="linha">
              <div>
                <strong>{nomeProd(s?.produto_id ?? '')}</strong>
                <span>
                  {nomeCor(s?.cor_id ?? '')} · {nomeTam(s?.tamanho_id ?? '')} · {s?.codigo_sku}
                </span>
              </div>
              <div className="acoes-linha">
                <span>
                  {i.quantidade} × {reais(i.custo_unit)}
                </span>
                {editavel && (
                  <button className="mini perigo" disabled={ocupado} onClick={() => remover(i.sku_id)}>
                    Remover
                  </button>
                )}
              </div>
            </div>
          )
        })}
        {itens.length === 0 && <p className="vazio">Nenhuma peça nesta entrada ainda.</p>}
      </section>

      {itens.length > 0 && (
        <div className="placar">
          <div>
            <span>Peças</span>
            <strong>{totalPecas}</strong>
          </div>
          <div>
            <span>Valor (custo)</span>
            <strong>{reais(totalValor)}</strong>
          </div>
          <div className={editavel ? 'destaque-falta' : 'destaque-ok'}>
            <span>Situação</span>
            <strong>{STATUS[status]}</strong>
          </div>
        </div>
      )}

      <div className="acoes-linha">
        {editavel && (
          <button className="primario" disabled={ocupado || itens.length === 0} onClick={finalizar}>
            Finalizar entrada
          </button>
        )}
        {status === 'finalizada' && (
          <button className="primario" onClick={() => setEtiquetas(true)}>
            🏷️ Imprimir etiquetas
          </button>
        )}
        {status !== 'cancelada' && (
          <button className="link perigo" disabled={ocupado} onClick={cancelar}>
            {editavel ? 'Descartar entrada' : 'Cancelar entrada (estorno)'}
          </button>
        )}
      </div>
    </main>
  )
}
