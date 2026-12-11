// Gerente: categorias (com a grade de tamanhos) e cores.
// Sigla de 3 letras entra no código do produto (BIQ0012) e do SKU (BIQ0012-PRE-M).
import { useState, type FormEvent } from 'react'
import { sugerirSigla, type Categoria, type Cor, type Tamanho } from '../../lib/catalogo'
import { mensagemErro, supabase } from '../../lib/supabase'

type Props = {
  empresaId: string
  tipo: 'categorias' | 'cores'
  tamanhos: Tamanho[]
  categorias: Categoria[]
  cores: Cor[]
  onMudou: () => Promise<void>
}

export default function CategoriasCores({ empresaId, tipo, tamanhos, categorias, cores, onMudou }: Props) {
  const [nome, setNome] = useState('')
  const [sigla, setSigla] = useState('')
  const [siglaManual, setSiglaManual] = useState(false)
  const [grade, setGrade] = useState<string[]>([])
  const [editando, setEditando] = useState<Categoria | null>(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const nomeTam = (id: string) => tamanhos.find((t) => t.id === id)?.nome ?? '?'

  async function executar(op: () => Promise<void>) {
    setErro('')
    setOcupado(true)
    try {
      await op()
      await onMudou()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setOcupado(false)
    }
  }

  function criar(e: FormEvent) {
    e.preventDefault()
    executar(async () => {
      if (!nome.trim()) throw new Error('Informe o nome.')
      if (!/^[A-Z]{3}$/.test(sigla)) throw new Error('A sigla precisa ter 3 letras.')
      if (tipo === 'categorias') {
        if (grade.length === 0) throw new Error('Marque pelo menos um tamanho da grade.')
        const { data, error } = await supabase
          .from('categoria')
          .insert({ empresa_id: empresaId, nome: nome.trim(), sigla })
          .select('id')
          .single()
        if (error) throw error
        const { error: e2 } = await supabase.rpc('definir_grade', { p_categoria_id: data.id, p_tamanho_ids: grade })
        if (e2) throw e2
      } else {
        const { error } = await supabase.from('cor').insert({ empresa_id: empresaId, nome: nome.trim(), sigla })
        if (error) throw error
      }
      setNome('')
      setSigla('')
      setSiglaManual(false)
      setGrade([])
    })
  }

  function salvarGrade() {
    if (!editando) return
    executar(async () => {
      const { error } = await supabase.rpc('definir_grade', { p_categoria_id: editando.id, p_tamanho_ids: editando.grade })
      if (error) throw error
      setEditando(null)
    })
  }

  function alternarAtivo(tabela: 'categoria' | 'cor', id: string, ativo: boolean) {
    executar(async () => {
      const { error } = await supabase.from(tabela).update({ ativo: !ativo }).eq('id', id)
      if (error) throw error
    })
  }

  const marcar = (lista: string[], id: string) =>
    (lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]).sort(
      (a, b) => (tamanhos.find((t) => t.id === a)?.ordem ?? 0) - (tamanhos.find((t) => t.id === b)?.ordem ?? 0),
    )

  return (
    <>
      {erro && <p className="erro">{erro}</p>}

      <section className="lista">
        {tipo === 'categorias' &&
          categorias.map((c) =>
            editando?.id === c.id ? (
              <div key={c.id} className="linha">
                <div>
                  <strong>{c.nome}</strong>
                  <span>Grade de tamanhos:</span>
                </div>
                <div className="acoes-linha">
                  {tamanhos.map((t) => (
                    <label key={t.id} className={`chip-check ${editando.grade.includes(t.id) ? 'marcado' : ''}`}>
                      <input type="checkbox" checked={editando.grade.includes(t.id)} onChange={() => setEditando({ ...editando, grade: marcar(editando.grade, t.id) })} />
                      {t.nome}
                    </label>
                  ))}
                  <button className="secundario" disabled={ocupado} onClick={salvarGrade}>
                    Salvar
                  </button>
                  <button className="link" onClick={() => setEditando(null)}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <div key={c.id} className={`linha ${c.ativo ? '' : 'inativo'}`}>
                <div>
                  <strong>
                    {c.nome} <span className="codigo">{c.sigla}</span>
                  </strong>
                  <span>Grade: {c.grade.map(nomeTam).join(', ') || 'nenhuma'}</span>
                </div>
                <div className="acoes-linha">
                  <button className="mini" onClick={() => setEditando({ ...c })}>
                    Mudar grade
                  </button>
                  <button className="mini" disabled={ocupado} onClick={() => alternarAtivo('categoria', c.id, c.ativo)}>
                    {c.ativo ? 'Desativar' : 'Reativar'}
                  </button>
                </div>
              </div>
            ),
          )}
        {tipo === 'cores' &&
          cores.map((c) => (
            <div key={c.id} className={`linha ${c.ativo ? '' : 'inativo'}`}>
              <div>
                <strong>
                  {c.nome} <span className="codigo">{c.sigla}</span>
                </strong>
              </div>
              <div className="acoes-linha">
                <button className="mini" disabled={ocupado} onClick={() => alternarAtivo('cor', c.id, c.ativo)}>
                  {c.ativo ? 'Desativar' : 'Reativar'}
                </button>
              </div>
            </div>
          ))}
      </section>

      <form className="cartao largo" onSubmit={criar}>
        <h1>{tipo === 'categorias' ? 'Nova categoria' : 'Nova cor'}</h1>
        <div className="duas-colunas">
          <label>
            Nome
            <input
              value={nome}
              placeholder={tipo === 'categorias' ? 'Ex.: Biquíni' : 'Ex.: Preto'}
              onChange={(e) => {
                setNome(e.target.value)
                if (!siglaManual) setSigla(sugerirSigla(e.target.value))
              }}
            />
          </label>
          <label>
            Sigla (3 letras)
            <input
              value={sigla}
              maxLength={3}
              onChange={(e) => {
                setSiglaManual(true)
                setSigla(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))
              }}
            />
          </label>
        </div>
        {tipo === 'categorias' && (
          <div>
            <p className="suave">Tamanhos desta categoria (grade):</p>
            <div className="acoes-linha">
              {tamanhos.map((t) => (
                <label key={t.id} className={`chip-check ${grade.includes(t.id) ? 'marcado' : ''}`}>
                  <input type="checkbox" checked={grade.includes(t.id)} onChange={() => setGrade(marcar(grade, t.id))} />
                  {t.nome}
                </label>
              ))}
            </div>
          </div>
        )}
        <p className="suave">A sigla aparece no código das peças e não muda depois que houver produto usando.</p>
        <button className="primario" disabled={ocupado}>
          {tipo === 'categorias' ? 'Criar categoria' : 'Criar cor'}
        </button>
      </form>
    </>
  )
}
