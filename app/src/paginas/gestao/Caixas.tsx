// Gestão › Caixas e aparelhos (etapa 5b).
// - Aparelhos conectados com o login da loja (registrados sozinhos desde a 6f): renomear,
//   desconectar (derruba o login da loja nele), ver último uso.
// - Horário do caixa: fora dele não entra código de vendedora nem abre venda.
// - Caixas: criar e ligar aparelhos (o aparelho passa a mostrar a opção Caixa).
//   Desde a 6c um caixa tem vários aparelhos (PC + celulares) na mesma gaveta.
// - Registro de acessos: entradas e tentativas erradas (destacadas).
// - Senha da loja: trocar com o PIN; desconecta todos os outros aparelhos.
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { AlertTriangle, Clock, KeyRound, Loader2, MonitorCheck, MonitorOff, MonitorSmartphone, Pencil, Plus, Power, ScanLine, ShieldCheck, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useLoja } from '@/lib/caixa'
import { useSessao } from '@/lib/sessao'
import { mensagemErro, supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Mensagem, Pagina, useConfirmar } from './comum'

type Caixa = { id: string; nome: string; ativo: boolean; local_id: string }
type Terminal = { caixa_id: string; aparelho_id: string | null }
type Local = { id: string; nome: string }
type Aparelho = { id: string; nome: string; ativo: boolean; ultimo_uso: string | null; criado_em: string; desligado_em: string | null }
type Acesso = { id: string; tipo: string; ok: boolean; detalhe: string | null; criado_em: string; aparelho_id: string | null; usuario_id: string | null }

const TIPOS: Record<string, string> = {
  conectou: 'Entrou com o login da loja',
  liberar_aparelho: 'Liberou aparelho',
  novo_aparelho: 'Aparelho novo conectou',
  trocar_codigo: 'Trocou código de vendedora',
  gestao: 'Entrou na Gestão',
  caixa: 'Entrou no Caixa',
  codigo_vendedor: 'Código de vendedora',
  desligar_aparelho: 'Desconectou aparelho',
  senha_loja: 'Trocou a senha da loja',
  sessao_trancada: 'Gestão trancou',
}

const quando = (d: string | null) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')

export default function Caixas() {
  const { atual, modoLoja } = useSessao()
  const { estado: estadoLoja } = useLoja()
  const esteAparelho = modoLoja ? estadoLoja?.aparelho_id : undefined
  const empresaId = atual!.empresa_id
  const [caixas, setCaixas] = useState<Caixa[]>([])
  const [terminais, setTerminais] = useState<Terminal[]>([])
  const [locais, setLocais] = useState<Local[]>([])
  const [aparelhos, setAparelhos] = useState<Aparelho[]>([])
  const [acessos, setAcessos] = useState<Acesso[]>([])
  const [pessoas, setPessoas] = useState<Record<string, string>>({})
  const [nome, setNome] = useState('')
  const [localId, setLocalId] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [renomear, setRenomear] = useState<Aparelho | null>(null)
  const [novoNome, setNovoNome] = useState('')
  const [senhaAberta, setSenhaAberta] = useState(false)
  const [pin, setPin] = useState('')
  const [senha1, setSenha1] = useState('')
  const [senha2, setSenha2] = useState('')
  const [soErros, setSoErros] = useState(false)
  const [abre, setAbre] = useState('')
  const [fecha, setFecha] = useState('')
  const { confirmar, dialogo } = useConfirmar()

  const carregar = useCallback(async () => {
    const [c, t, l, a, r, p, h] = await Promise.all([
      supabase.from('caixa').select('id, nome, ativo, local_id').eq('empresa_id', empresaId).order('nome'),
      supabase.from('terminal').select('caixa_id, aparelho_id').eq('empresa_id', empresaId).eq('ativo', true),
      supabase.from('local').select('id, nome').eq('empresa_id', empresaId).eq('ativo', true).order('nome'),
      supabase.from('aparelho').select('id, nome, ativo, ultimo_uso, criado_em, desligado_em').eq('empresa_id', empresaId).order('ativo', { ascending: false }).order('nome'),
      supabase.from('acesso_registro').select('id, tipo, ok, detalhe, criado_em, aparelho_id, usuario_id').eq('empresa_id', empresaId).order('criado_em', { ascending: false }).limit(80),
      supabase.from('usuario_empresa').select('id, nome').eq('empresa_id', empresaId),
      supabase.from('empresa').select('caixa_abre, caixa_fecha').eq('id', empresaId).single(),
    ])
    const e = c.error ?? t.error ?? l.error ?? a.error ?? r.error ?? p.error ?? h.error
    if (e) return setErro(mensagemErro(e))
    setCaixas(c.data as Caixa[])
    setTerminais(t.data as Terminal[])
    setLocais(l.data as Local[])
    setAparelhos(a.data as Aparelho[])
    setAcessos(r.data as Acesso[])
    setPessoas(Object.fromEntries((p.data ?? []).map((x) => [x.id, x.nome])))
    if (l.data?.length) setLocalId((x) => x || l.data[0].id)
    setAbre(h.data?.caixa_abre?.slice(0, 5) ?? '')
    setFecha(h.data?.caixa_fecha?.slice(0, 5) ?? '')
  }, [empresaId])

  useEffect(() => {
    carregar()
  }, [carregar])

  async function executar(acao: () => Promise<void>) {
    setErro('')
    setAviso('')
    setEnviando(true)
    try {
      await acao()
      await carregar()
      return true
    } catch (e) {
      setErro(mensagemErro(e))
      return false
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

  const ligarAparelho = (cx: Caixa, aparelhoId: string) =>
    executar(async () => {
      const { error } = await supabase.rpc('vincular_caixa', { p_caixa_id: cx.id, p_aparelho_id: aparelhoId })
      if (error) throw error
    })

  function soltarAparelho(cx: Caixa, aparelhoId: string) {
    confirmar(
      `Tirar "${nomeAparelho(aparelhoId)}" do ${cx.nome}?`,
      <p>O aparelho continua conectado (Gestão), mas deixa de vender por este caixa. Se ele tinha uma venda em andamento, ela passa para o próximo aparelho do caixa que abrir a tela.</p>,
      'Tirar aparelho',
      () =>
        executar(async () => {
          const { error } = await supabase.rpc('desvincular_aparelho', { p_aparelho_id: aparelhoId })
          if (error) throw error
        }),
      true,
    )
  }

  function salvarHorario(semHorario: boolean) {
    executar(async () => {
      if (!semHorario && (!abre || !fecha)) throw new Error('Informe o horário de abrir e o de fechar.')
      const { error } = await supabase.rpc('definir_horario_caixa', {
        p_empresa_id: empresaId,
        p_abre: (semHorario ? null : abre) as string, // nulo = sem horário (o gerador de tipos não marca como opcional)
        p_fecha: (semHorario ? null : fecha) as string,
      })
      if (error) throw error
      setAviso(semHorario ? 'Caixa sem trava de horário.' : `Caixa funciona das ${abre} às ${fecha}.`)
    })
  }

  function desligar(ap: Aparelho) {
    confirmar(
      `Desconectar "${ap.nome}"?`,
      <p>Ele sai na hora e precisa entrar de novo com o usuário e a senha da loja. Se alguém de fora estiver usando, troque também a senha da loja.</p>,
      'Desconectar',
      () =>
        executar(async () => {
          const { error } = await supabase.rpc('desligar_aparelho', { p_aparelho_id: ap.id })
          if (error) throw error
        }),
      true,
    )
  }

  async function salvarNome() {
    if (!renomear) return
    const ok = await executar(async () => {
      const { error } = await supabase.rpc('renomear_aparelho', { p_aparelho_id: renomear.id, p_nome: novoNome.trim() })
      if (error) throw error
    })
    if (ok) setRenomear(null)
  }

  async function trocarSenha() {
    if (senha1 !== senha2) return setErro('As duas senhas não são iguais.')
    const ok = await executar(async () => {
      const { data, error } = await supabase.rpc('trocar_senha_loja', { p_empresa_id: empresaId, p_pin: pin, p_nova_senha: senha1 })
      if (error) throw error
      const r = data as { ok: boolean; mensagem?: string; desconectados?: number }
      if (!r.ok) throw new Error(r.mensagem ?? 'PIN incorreto.')
      setAviso(`Senha da loja trocada. ${r.desconectados ?? 0} aparelho(s) foram desconectados e precisam entrar com a senha nova.`)
    })
    setPin('')
    if (ok) {
      setSenhaAberta(false)
      setSenha1('')
      setSenha2('')
    }
  }

  const nomeLocal = (id: string) => locais.find((l) => l.id === id)?.nome ?? ''
  const nomeAparelho = (id: string | null) => aparelhos.find((a) => a.id === id)?.nome ?? ''
  const ativos = aparelhos.filter((a) => a.ativo)
  const erros24h = useMemo(() => {
    const limite = new Date(Date.now() - 86400000).toISOString()
    return acessos.filter((a) => !a.ok && a.criado_em > limite).length
  }, [acessos])
  const listaAcessos = soErros ? acessos.filter((a) => !a.ok) : acessos

  return (
    <Pagina titulo="Caixas e aparelhos" descricao="Qualquer aparelho entra com o usuário e a senha da loja; no caixa, só quem tem código de vendedora. Um caixa pode ter vários aparelhos (PC e celulares) vendendo na mesma gaveta.">
      {dialogo}
      {!senhaAberta && <Mensagem>{erro}</Mensagem>}
      <Mensagem tipo="ok">{aviso}</Mensagem>

      {erros24h > 0 && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="size-5 shrink-0" />
          <span>
            <strong>{erros24h}</strong> tentativa(s) errada(s) de PIN ou código nas últimas 24 horas. Veja o registro de acessos abaixo.
          </span>
        </div>
      )}

      {/* aparelhos */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-semibold">Aparelhos conectados</h2>
            <p className="text-sm text-muted-foreground">Aparecem sozinhos quando alguém entra com o login da loja. Não reconhece algum? Desconecte e troque a senha da loja.</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setSenhaAberta(true)}>
            <KeyRound /> Trocar senha da loja
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {ativos.length === 0 && (
            <Card className="sm:col-span-2 xl:col-span-3">
              <CardContent className="py-8 text-center text-sm text-muted-foreground">Nenhum aparelho conectado.</CardContent>
            </Card>
          )}
          {ativos.map((ap) => {
            const eEste = ap.id === esteAparelho
            const caixa = caixas.find((c) => terminais.some((t) => t.caixa_id === c.id && t.aparelho_id === ap.id))
            const Icone = !ap.ativo ? MonitorOff : eEste ? MonitorCheck : MonitorSmartphone
            return (
              <Card key={ap.id} className={cn(!ap.ativo && 'opacity-60')}>
                <CardHeader className="flex flex-row items-start gap-3 space-y-0 pb-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary">
                    <Icone className="size-5 text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <CardTitle className="truncate text-base">{ap.nome}</CardTitle>
                    <CardDescription>{ap.ativo ? `Último uso ${quando(ap.ultimo_uso)}` : `Desligado em ${quando(ap.desligado_em)}`}</CardDescription>
                  </div>
                  {eEste ? <Badge>Este aparelho</Badge> : !ap.ativo ? <Badge variant="outline">Desligado</Badge> : null}
                </CardHeader>
                <CardContent className="space-y-3">
                  {caixa && (
                    <p className="flex items-center gap-1.5 text-sm">
                      <ScanLine className="size-4 text-muted-foreground" /> {caixa.nome}
                    </p>
                  )}
                  {ap.ativo && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={enviando}
                        onClick={() => {
                          setRenomear(ap)
                          setNovoNome(ap.nome)
                        }}
                      >
                        <Pencil /> Renomear
                      </Button>
                      {!eEste && (
                        <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={enviando} onClick={() => desligar(ap)}>
                          <Power /> Desconectar
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      </section>

      {/* horário do caixa */}
      <section className="space-y-3">
        <div>
          <h2 className="font-semibold">Horário do caixa</h2>
          <p className="text-sm text-muted-foreground">Fora do horário a vendedora não entra com o código nem abre venda. A Gestão funciona sempre.</p>
        </div>
        <Card>
          <CardContent className="flex flex-wrap items-end gap-3 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="abre">Abre às</Label>
              <Input id="abre" type="time" className="h-10 w-32" value={abre} onChange={(e) => setAbre(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fecha">Fecha às</Label>
              <Input id="fecha" type="time" className="h-10 w-32" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </div>
            <Button disabled={enviando} onClick={() => salvarHorario(false)}>
              <Clock /> Salvar horário
            </Button>
            <Button variant="ghost" disabled={enviando} onClick={() => salvarHorario(true)}>
              Sem horário
            </Button>
          </CardContent>
        </Card>
      </section>

      {/* caixas */}
      <section className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          <h2 className="font-semibold">Caixas</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {caixas.length === 0 && (
              <Card className="sm:col-span-2">
                <CardContent className="py-8 text-center text-sm text-muted-foreground">Nenhum caixa ainda. Crie o primeiro ao lado.</CardContent>
              </Card>
            )}
            {caixas.map((cx) => {
              const ligados = terminais.filter((t) => t.caixa_id === cx.id && t.aparelho_id).map((t) => t.aparelho_id!)
              const livres = ativos.filter((a) => !ligados.includes(a.id))
              return (
                <Card key={cx.id}>
                  <CardHeader className="flex flex-row items-start gap-3 space-y-0 pb-3">
                    <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary">
                      <ScanLine className="size-5 text-primary" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <CardTitle className="truncate text-base">{cx.nome}</CardTitle>
                      <CardDescription>{nomeLocal(cx.local_id)}</CardDescription>
                    </div>
                    {ligados.length > 0 ? (
                      <Badge variant="secondary" className="shrink-0 bg-positivo/10 text-positivo">
                        {ligados.length} {ligados.length === 1 ? 'aparelho' : 'aparelhos'}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="shrink-0">Sem aparelho</Badge>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {ligados.length > 0 && (
                      <ul className="divide-y rounded-lg border">
                        {ligados.map((id) => (
                          <li key={id} className="flex items-center gap-2 py-1 pr-1 pl-3 text-sm">
                            <MonitorSmartphone className="size-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate">{nomeAparelho(id)}</span>
                            <Button variant="ghost" size="icon" aria-label={`Tirar ${nomeAparelho(id)} do caixa`} className="text-destructive hover:text-destructive" disabled={enviando} onClick={() => soltarAparelho(cx, id)}>
                              <X />
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">Adicionar aparelho que vende por este caixa</Label>
                      <Select value="" onValueChange={(v) => ligarAparelho(cx, v)} disabled={enviando || !cx.ativo || livres.length === 0}>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder={ativos.length === 0 ? 'Nenhum aparelho conectado' : livres.length === 0 ? 'Todos os aparelhos já estão aqui' : 'Escolher aparelho'} />
                        </SelectTrigger>
                        <SelectContent>
                          {livres.map((a) => {
                            const outro = caixas.find((c) => c.id !== cx.id && terminais.some((t) => t.caixa_id === c.id && t.aparelho_id === a.id))
                            return (
                              <SelectItem key={a.id} value={a.id}>
                                {a.nome}
                                {outro ? ` (sai do ${outro.nome})` : ''}
                              </SelectItem>
                            )
                          })}
                        </SelectContent>
                      </Select>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </div>

        <form onSubmit={criar} className="lg:pt-9">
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
      </section>

      {/* registro */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-muted-foreground" /> Registro de acessos
            </CardTitle>
            <CardDescription>Últimos 80 acessos com o login da loja.</CardDescription>
          </div>
          <Button variant={soErros ? 'default' : 'outline'} size="sm" onClick={() => setSoErros(!soErros)}>
            <AlertTriangle /> Só erros
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Quando</TableHead>
                <TableHead>O quê</TableHead>
                <TableHead>Quem</TableHead>
                <TableHead>Aparelho</TableHead>
                <TableHead className="pr-6">Resultado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {listaAcessos.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    Nada registrado.
                  </TableCell>
                </TableRow>
              )}
              {listaAcessos.map((a) => (
                <TableRow key={a.id} className={cn(!a.ok && 'bg-destructive/5')}>
                  <TableCell className="pl-6 whitespace-nowrap tabular-nums">{quando(a.criado_em)}</TableCell>
                  <TableCell>
                    {TIPOS[a.tipo] ?? a.tipo}
                    {a.detalhe && <span className="block text-xs text-muted-foreground">{a.detalhe}</span>}
                  </TableCell>
                  <TableCell>{(a.usuario_id && pessoas[a.usuario_id]) || '—'}</TableCell>
                  <TableCell>{nomeAparelho(a.aparelho_id) || '—'}</TableCell>
                  <TableCell className="pr-6">
                    {a.ok ? (
                      <Badge variant="secondary" className="bg-positivo/10 text-positivo">
                        Ok
                      </Badge>
                    ) : (
                      <Badge variant="destructive">Errou</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* renomear */}
      <Dialog open={!!renomear} onOpenChange={(o) => !o && setRenomear(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Renomear aparelho</DialogTitle>
          </DialogHeader>
          <Input autoFocus value={novoNome} onChange={(e) => setNovoNome(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenomear(null)}>
              Cancelar
            </Button>
            <Button disabled={enviando || novoNome.trim().length < 2} onClick={salvarNome}>
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* senha da loja */}
      <Dialog
        open={senhaAberta}
        onOpenChange={(o) => {
          setSenhaAberta(o)
          setErro('')
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Trocar a senha da loja</DialogTitle>
            <DialogDescription>Todos os outros aparelhos saem na hora e precisam entrar com a senha nova .</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="s1">Nova senha (8 ou mais, com letras e números)</Label>
              <Input id="s1" type="password" autoComplete="new-password" value={senha1} onChange={(e) => setSenha1(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="s2">Repita a nova senha</Label>
              <Input id="s2" type="password" autoComplete="new-password" value={senha2} onChange={(e) => setSenha2(e.target.value)} />
            </div>
            {!atual?.eh_admin && (
              <div className="space-y-2">
                <Label htmlFor="pinsl">Seu PIN</Label>
                <Input id="pinsl" type="password" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
              </div>
            )}
            <Mensagem>{erro}</Mensagem>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSenhaAberta(false)}>
              Cancelar
            </Button>
            <Button disabled={enviando || senha1.length < 8 || (!atual?.eh_admin && pin.length < 4)} onClick={trocarSenha}>
              {enviando ? <Loader2 className="animate-spin" /> : <KeyRound />} Trocar senha
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Pagina>
  )
}
