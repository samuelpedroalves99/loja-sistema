// Gerente: produtos, categorias e cores.
// Novo produto: categoria → descrição → cores e tamanhos (grade) → preço e custo.
// O banco gera a referência (BIQ0012), os SKUs (BIQ0012-PRE-M) e o EAN de cada peça.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { carregarCatalogo, precosVigentes, type Categoria, type Cor, type Tamanho } from '../../lib/catalogo'
import { lerReais, reais } from '../../lib/formato'
import { useSessao } from '../../lib/sessao'
import { mensagemErro, supabase } from '../../lib/supabase'
import CategoriasCores from './CategoriasCores'
import ProdutoDetalhe from './ProdutoDetalhe'

type Produto = { id: string; referencia: string; descricao: string; categoria_id: string; ativo: boolean }
type Aba = 'produtos' | 'novo' | 'categorias' | 'cores'

export default function Produtos({ onVoltar }: { onVoltar: () => void }) {
  const { atual } = useSessao()
  const empresaId = atual!.empresa_id
  const [aba, setAba] = useState<Aba>('produtos')
  const [tamanhos, setTamanhos] = useState<Tamanho[]>([])
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [cores, setCores] = useState<Cor[]>([])
  const [produtos, setProdutos] = useState<Produto[]>([])
  const [precos, setPrecos] = useState<Map<string, { preco: number; custo: number }>>(new Map())
  const [busca, setBusca] = useState('')
  const [aberto, setAberto] = useState<string | null>(null)
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    try {
      const cat = await carregarCatalogo(empresaId)
      setTamanhos(cat.tamanhos)
      setCategorias(cat.categorias)
      setCores(cat.cores)
      const { data, error } = await supabase
        .from('produto')
        .select('id, referencia, descricao, categoria_id, ativo')
        .eq('empresa_id', empresaId)
        .order('descricao')
      if (error) throw error
      setProdutos(data as Produto[])
      setPrecos(await precosVigentes(empresaId))
    } catch (e) {
      setErro(mensagemErro(e))
    }
  }, [empresaId])

  useEffect(() => {
    carregar()
  }, [carregar])

  if (aberto) {
    return (
      <ProdutoDetalhe
        produtoId={aberto}
        empresaId={empresaId}
        tamanhos={tamanhos}
        cores={cores}
        categorias={categorias}
        onVoltar={async () => {
          setAberto(null)
          await carregar()
        }}
      />
    )
  }

  const termo = busca.trim().toLowerCase()
  const lista = produtos.filter(
    (p) => !termo || p.descricao.toLowerCase().includes(termo) || p.referencia.toLowerCase().includes(termo),
  )
  const nomeCat = (id: string) => categorias.find((c) => c.id === id)?.nome ?? ''

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <strong>Produtos</strong>
          <span>{atual!.empresa_nome}</span>
        </div>
        <button className="link" onClick={onVoltar}>
          Voltar
        </button>
      </header>

      <div className="alternar abas">
        {(
          [
            ['produtos', 'Produtos'],
            ['novo', '+ Novo produto'],
            ['categorias', 'Categorias'],
            ['cores', 'Cores'],
          ] as [Aba, string][]
        ).map(([v, n]) => (
          <button key={v} className={aba === v ? 'ativo' : ''} onClick={() => setAba(v)}>
            {n}
          </button>
        ))}
      </div>
      {erro && <p className="erro">{erro}</p>}

      {aba === 'produtos' && (
        <>
          <input className="campo-busca" placeholder="Buscar por nome ou referência" value={busca} onChange={(e) => setBusca(e.target.value)} />
          {produtos.length === 0 && <p className="vazio">Nenhum produto ainda. Use "+ Novo produto".</p>}
          <section className="lista">
            {lista.map((p) => {
              const pr = precos.get(p.id)
              return (
                <button key={p.id} className={`opcao ${p.ativo ? '' : 'inativo'}`} onClick={() => setAberto(p.id)}>
                  <div className="coluna">
                    <strong>{p.descricao}</strong>
                    <span>
                      {p.referencia} · {nomeCat(p.categoria_id)}
                      {!p.ativo && ' · fora de linha'}
                    </span>
                  </div>
                  <div className="coluna direita">
                    <strong>{pr ? reais(pr.preco) : 'sem preço'}</strong>
                    {pr && <span>custo {reais(pr.custo)}</span>}
                  </div>
                </button>
              )
            })}
          </section>
        </>
      )}

      {aba === 'novo' && (
        <NovoProduto
          empresaId={empresaId}
          tamanhos={tamanhos}
          categorias={categorias.filter((c) => c.ativo)}
          cores={cores.filter((c) => c.ativo)}
          onCriado={async (id) => {
            await carregar()
            setAba('produtos')
            setAberto(id)
          }}
          irPara={setAba}
        />
      )}

      {(aba === 'categorias' || aba === 'cores') && (
        <CategoriasCores empresaId={empresaId} tipo={aba} tamanhos={tamanhos} categorias={categorias} cores={cores} onMudou={carregar} />
      )}
    </main>
  )
}

function NovoProduto({
  tamanhos,
  categorias,
  cores,
  onCriado,
  irPara,
}: {
  empresaId: string
  tamanhos: Tamanho[]
  categorias: Categoria[]
  cores: Cor[]
  onCriado: (id: string) => Promise<void>
  irPara: (a: Aba) => void
}) {
  const [categoriaId, setCategoriaId] = useState('')
  const [descricao, setDescricao] = useState('')
  const [corIds, setCorIds] = useState<string[]>([])
  const [tamIds, setTamIds] = useState<string[]>([])
  const [preco, setPreco] = useState('')
  const [custo, setCusto] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  if (categorias.length === 0 || cores.length === 0) {
    return (
      <div className="cartao largo">
        <h1>Antes do primeiro produto</h1>
        <p>Cadastre pelo menos uma categoria (com a grade de tamanhos) e uma cor.</p>
        <div className="acoes-linha">
          <button className="secundario" onClick={() => irPara('categorias')}>
            Cadastrar categoria
          </button>
          <button className="secundario" onClick={() => irPara('cores')}>
            Cadastrar cor
          </button>
        </div>
      </div>
    )
  }

  const categoria = categorias.find((c) => c.id === categoriaId)
  const grade = categoria ? tamanhos.filter((t) => categoria.grade.includes(t.id)) : []
  const alternar = (lista: string[], id: string) => (lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id])

  async function criar(e: FormEvent) {
    e.preventDefault()
    setErro('')
    const pv = lerReais(preco)
    const pc = lerReais(custo)
    if (!categoria) return setErro('Escolha a categoria.')
    if (!descricao.trim()) return setErro('Informe a descrição.')
    if (corIds.length === 0 || tamIds.length === 0) return setErro('Marque pelo menos uma cor e um tamanho.')
    if (preco || custo) {
      if (!(pv > 0) || !(pc >= 0)) return setErro('Preço maior que zero e custo zero ou mais (ou deixe os dois em branco).')
    }
    setOcupado(true)
    try {
      const { data: id, error } = await supabase.rpc('criar_produto', { p_categoria_id: categoria.id, p_descricao: descricao.trim() })
      if (error) throw error
      const { error: e2 } = await supabase.rpc('gerar_skus', { p_produto_id: id as string, p_cor_ids: corIds, p_tamanho_ids: tamIds })
      if (e2) throw e2
      if (preco) {
        const { error: e3 } = await supabase.rpc('definir_preco', { p_produto_id: id as string, p_preco_venda: pv, p_custo: pc })
        if (e3) throw e3
      }
      await onCriado(id as string)
    } catch (err) {
      setErro(mensagemErro(err))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <form className="cartao largo" onSubmit={criar}>
      <h1>Novo produto</h1>
      <div>
        <p className="rotulo">1. Categoria</p>
        <div className="acoes-linha">
          {categorias.map((c) => (
            <button
              type="button"
              key={c.id}
              className={`chip-check ${categoriaId === c.id ? 'marcado' : ''}`}
              onClick={() => {
                setCategoriaId(c.id)
                setTamIds(c.grade)
              }}
            >
              {c.nome}
            </button>
          ))}
        </div>
      </div>
      <label>
        2. Descrição
        <input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Biquíni cortininha" />
      </label>
      <div>
        <p className="rotulo">3. Cores</p>
        <div className="acoes-linha">
          {cores.map((c) => (
            <button type="button" key={c.id} className={`chip-check ${corIds.includes(c.id) ? 'marcado' : ''}`} onClick={() => setCorIds(alternar(corIds, c.id))}>
              {c.nome}
            </button>
          ))}
        </div>
      </div>
      {categoria && (
        <div>
          <p className="rotulo">4. Tamanhos (grade da categoria)</p>
          <div className="acoes-linha">
            {grade.map((t) => (
              <button type="button" key={t.id} className={`chip-check ${tamIds.includes(t.id) ? 'marcado' : ''}`} onClick={() => setTamIds(alternar(tamIds, t.id))}>
                {t.nome}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="duas-colunas">
        <label>
          5. Preço de venda (R$)
          <input inputMode="decimal" placeholder="129,90" value={preco} onChange={(e) => setPreco(e.target.value)} />
        </label>
        <label>
          Custo (R$) — só o gerente vê
          <input inputMode="decimal" placeholder="45,00" value={custo} onChange={(e) => setCusto(e.target.value)} />
        </label>
      </div>
      {corIds.length > 0 && tamIds.length > 0 && (
        <p className="suave">
          Serão criadas {corIds.length * tamIds.length} combinações de cor × tamanho. Sem preço, o produto fica cadastrado mas não pode ser vendido.
        </p>
      )}
      {erro && <p className="erro">{erro}</p>}
      <button className="primario" disabled={ocupado}>
        Criar produto
      </button>
    </form>
  )
}
