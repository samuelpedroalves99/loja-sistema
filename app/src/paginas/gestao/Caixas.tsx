// Gestão › Caixas e aparelhos. Cria caixa, transforma ESTE computador no caixa
// (login de computador, sem e-mail) e desliga o computador de um caixa.
// Na etapa 5b esta tela passa a listar os aparelhos liberados da loja.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Laptop, Loader2, MonitorCheck, MonitorOff, MonitorSmartphone, Plus, Power } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCaixa } from '@/lib/caixa'
import { useSessao } from '@/lib/sessao'
import { mensagemErro, supabase } from '@/lib/supabase'
import { Mensagem, Pagina, useConfirmar } from './comum'

type Caixa = { id: string; nome: string; ativo: boolean; local_id: string }
type Terminal = { caixa_id: string; criado_em: string }
type Local = { id: string; nome: string }

export default function Caixas() {
  const { atual } = useSessao()
  const { terminal: esteComputador, ativarEsteComputador } = useCaixa()
  const empresaId = atual!.empresa_id
  const [caixas, setCaixas] = useState<Caixa[]>([])
  const [terminais, setTerminais] = useState<Terminal[]>([])
  const [locais, setLocais] = useState<Local[]>([])
  const [nome, setNome] = useState('')
  const [localId, setLocalId] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const { confirmar, dialogo } = useConfirmar()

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
    if (l.data?.length) setLocalId((x) => x || l.data[0].id)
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

  function usarEste(cx: Caixa) {
    const jaTem = terminais.some((t) => t.caixa_id === cx.id)
    confirmar(
      `Transformar este computador no ${cx.nome}?`,
      <>
        <p>Ele passa a abrir direto no caixa: as vendedoras só digitam o código. Para voltar à Gestão aqui, basta o seu PIN.</p>
        {jaTem && <p className="font-medium text-foreground">O computador que hoje é o {cx.nome} deixa de funcionar como caixa.</p>}
      </>,
      'Usar este computador',
      () => executar(() => ativarEsteComputador(cx.id)),
    )
  }

  function desligar(cx: Caixa) {
    confirmar(
      `Desligar o computador do ${cx.nome}?`,
      <p>Ele deixa de funcionar como caixa na hora, até ser ativado de novo.</p>,
      'Desligar',
      () =>
        executar(async () => {
          const { error } = await supabase.rpc('desativar_terminal', { p_caixa_id: cx.id })
          if (error) throw error
        }),
      true,
    )
  }

  const nomeLocal = (id: string) => locais.find((l) => l.id === id)?.nome ?? ''

  return (
    <Pagina titulo="Caixas e aparelhos" descricao="Cada caixa fica ligado a um computador da loja. Só o computador ativado vende por aquele caixa.">
      {dialogo}
      <Mensagem>{erro}</Mensagem>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="grid gap-4 sm:grid-cols-2">
          {caixas.length === 0 && (
            <Card className="sm:col-span-2">
              <CardContent className="py-10 text-center text-sm text-muted-foreground">Nenhum caixa ainda. Crie o primeiro ao lado.</CardContent>
            </Card>
          )}
          {caixas.map((cx) => {
            const ligado = terminais.find((t) => t.caixa_id === cx.id)
            const eEste = esteComputador?.caixa_id === cx.id
            const Icone = eEste ? MonitorCheck : ligado ? MonitorSmartphone : MonitorOff
            return (
              <Card key={cx.id}>
                <CardHeader className="flex flex-row items-start gap-3 space-y-0">
                  <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-secondary">
                    <Icone className="size-5 text-primary" />
                  </div>
                  <div className="flex-1">
                    <CardTitle className="text-base">{cx.nome}</CardTitle>
                    <CardDescription>{nomeLocal(cx.local_id)}</CardDescription>
                  </div>
                  {eEste ? (
                    <Badge>Este computador</Badge>
                  ) : ligado ? (
                    <Badge variant="secondary" className="bg-positivo/10 text-positivo">
                      Ativo
                    </Badge>
                  ) : (
                    <Badge variant="outline">Sem computador</Badge>
                  )}
                </CardHeader>
                <CardContent className="space-y-3">
                  {ligado && <p className="text-xs text-muted-foreground">Computador ativado em {new Date(ligado.criado_em).toLocaleDateString('pt-BR')}</p>}
                  <div className="flex flex-wrap gap-2">
                    {!eEste && cx.ativo && (
                      <Button variant="outline" size="sm" disabled={enviando} onClick={() => usarEste(cx)}>
                        <Laptop /> Usar este computador
                      </Button>
                    )}
                    {ligado && (
                      <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={enviando} onClick={() => desligar(cx)}>
                        <Power /> Desligar
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>

        <form onSubmit={criar}>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Plus className="size-4 text-muted-foreground" /> Novo caixa
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="nomecx">Nome</Label>
                <Input id="nomecx" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Caixa 1" />
              </div>
              {locais.length > 1 && (
                <div className="space-y-2">
                  <Label>Local (de onde sai o estoque)</Label>
                  <Select value={localId} onValueChange={setLocalId}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {locais.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <Button type="submit" className="w-full" disabled={enviando || !localId}>
                {enviando ? <Loader2 className="animate-spin" /> : <Plus />} Criar caixa
              </Button>
            </CardContent>
          </Card>
        </form>
      </div>
    </Pagina>
  )
}
