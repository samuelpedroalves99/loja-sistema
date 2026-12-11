// Gestão › categorias (com a grade de tamanhos) e cores.
// Código numérico: categoria (2 dígitos) abre a referência (010012); cor vai na peça (010012-01-M).
// Em branco, o banco dá o próximo número livre.
import { useState, type FormEvent } from 'react'
import { Loader2, Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { type Categoria, type Cor, type Tamanho } from '@/lib/catalogo'
import { mensagemErro, supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Chip, Mensagem } from './comum'

type Props = { empresaId: string; tipo: 'categorias' | 'cores'; tamanhos: Tamanho[]; categorias: Categoria[]; cores: Cor[]; onMudou: () => Promise<void> }

export default function CategoriasCores({ empresaId, tipo, tamanhos, categorias, cores, onMudou }: Props) {
  const [nome, setNome] = useState('')
  const [codigo, setCodigo] = useState('')
  const [grade, setGrade] = useState<string[]>([])
  const [editando, setEditando] = useState<Categoria | null>(null)
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const eCat = tipo === 'categorias'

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
      if (codigo && !/^\d{1,2}$/.test(codigo)) throw new Error('O código precisa ter 1 ou 2 números (ou deixe em branco).')
      if (eCat) {
        if (grade.length === 0) throw new Error('Marque pelo menos um tamanho da grade.')
        const { data, error } = await supabase.from('categoria').insert({ empresa_id: empresaId, nome: nome.trim(), codigo }).select('id').single()
        if (error) throw error
        const { error: e2 } = await supabase.rpc('definir_grade', { p_categoria_id: data.id, p_tamanho_ids: grade })
        if (e2) throw e2
      } else {
        const { error } = await supabase.from('cor').insert({ empresa_id: empresaId, nome: nome.trim(), codigo })
        if (error) throw error
      }
      setNome('')
      setCodigo('')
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

  const Codigo = ({ c }: { c: string }) => <span className="grid h-8 min-w-10 place-items-center rounded-md bg-secondary px-2 font-mono text-sm font-semibold text-primary">{c}</span>

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-3">
        <Mensagem>{erro}</Mensagem>
        <Card className="py-0">
          <div className="divide-y">
            {eCat &&
              categorias.map((c) => (
                <div key={c.id} className={cn('flex flex-wrap items-center gap-3 px-5 py-3.5', !c.ativo && 'opacity-55')}>
                  <Codigo c={c.codigo} />
                  <div className="min-w-40 flex-1">
                    <p className="font-medium">{c.nome}</p>
                    {editando?.id !== c.id && <p className="text-xs text-muted-foreground">Grade: {c.grade.map(nomeTam).join(' · ') || 'nenhuma'}</p>}
                  </div>
                  {editando?.id === c.id ? (
                    <div className="flex w-full flex-wrap items-center gap-2">
                      {tamanhos.map((t) => (
                        <Chip key={t.id} marcado={editando.grade.includes(t.id)} onClick={() => setEditando({ ...editando, grade: marcar(editando.grade, t.id) })}>
                          {t.nome}
                        </Chip>
                      ))}
                      <Button size="sm" disabled={ocupado} onClick={salvarGrade}>
                        Salvar grade
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditando(null)}>
                        Cancelar
                      </Button>
                    </div>
                  ) : (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditando({ ...c })}>
                        <Pencil /> Grade
                      </Button>
                      <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={ocupado} onClick={() => alternarAtivo('categoria', c.id, c.ativo)}>
                        {c.ativo ? 'Desativar' : 'Reativar'}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            {!eCat &&
              cores.map((c) => (
                <div key={c.id} className={cn('flex items-center gap-3 px-5 py-3', !c.ativo && 'opacity-55')}>
                  <Codigo c={c.codigo} />
                  <p className="flex-1 font-medium">{c.nome}</p>
                  <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={ocupado} onClick={() => alternarAtivo('cor', c.id, c.ativo)}>
                    {c.ativo ? 'Desativar' : 'Reativar'}
                  </Button>
                </div>
              ))}
            {(eCat ? categorias : cores).length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">Nenhuma ainda.</p>}
          </div>
        </Card>
      </div>

      <form onSubmit={criar}>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="size-4 text-muted-foreground" /> {eCat ? 'Nova categoria' : 'Nova cor'}
            </CardTitle>
            <CardDescription>O código entra no código das peças (ex.: 010012-01-M). Em branco, o sistema dá o próximo número.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-[1fr_90px] gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="nomecc">Nome</Label>
                <Input id="nomecc" value={nome} placeholder={eCat ? 'Ex.: Biquíni' : 'Ex.: Preto'} onChange={(e) => setNome(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="codcc">Código</Label>
                <Input id="codcc" inputMode="numeric" value={codigo} maxLength={2} placeholder="auto" onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} />
              </div>
            </div>
            {eCat && (
              <div className="space-y-2">
                <Label>Tamanhos desta categoria (grade)</Label>
                <div className="flex flex-wrap gap-2">
                  {tamanhos.map((t) => (
                    <Chip key={t.id} marcado={grade.includes(t.id)} onClick={() => setGrade(marcar(grade, t.id))}>
                      {t.nome}
                    </Chip>
                  ))}
                </div>
              </div>
            )}
            <Button type="submit" className="w-full" disabled={ocupado}>
              {ocupado ? <Loader2 className="animate-spin" /> : <Plus />} {eCat ? 'Criar categoria' : 'Criar cor'}
            </Button>
          </CardContent>
        </Card>
      </form>
    </div>
  )
}
