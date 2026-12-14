// Gestão › Equipe. Cadastra vendedora (o banco sorteia o código de 4 dígitos), gera código
// para quem ainda não tem (ex.: o próprio gerente), ajusta o desconto e DESATIVA quem saiu
// (código desativado não entra mais no caixa). Também cadastra GERENTE sem e-mail (nome + PIN de 6).
// O admin master não aparece aqui.
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { BadgePercent, KeyRound, RefreshCw, Loader2, Mail, UserPlus, UserX, UserCheck, Users } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useSessao } from '@/lib/sessao'
import { mensagemErro, supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Mensagem, Pagina, iniciais, useConfirmar } from './comum'

type Pessoa = { id: string; nome: string; perfil: string; desconto_max_pct: number; codigo_vendedor: string | null; user_id: string | null; ativo: boolean }

export default function Equipe() {
  const { atual } = useSessao()
  const empresaId = atual!.empresa_id
  const [pessoas, setPessoas] = useState<Pessoa[]>([])
  const [nome, setNome] = useState('')
  const [desconto, setDesconto] = useState('10')
  const [perfilNovo, setPerfilNovo] = useState<'vendedor' | 'gerente'>('vendedor')
  const [pinNovo, setPinNovo] = useState('')
  const [erro, setErro] = useState('')
  const [codigoNovo, setCodigoNovo] = useState<{ nome: string; codigo: string } | null>(null)
  const [editando, setEditando] = useState<Pessoa | null>(null)
  const [descEdit, setDescEdit] = useState('')
  const [enviando, setEnviando] = useState(false)
  const { confirmar, dialogo } = useConfirmar()

  const carregar = useCallback(async () => {
    const { data, error } = await supabase
      .from('usuario_empresa')
      .select('id, nome, perfil, desconto_max_pct, codigo_vendedor, user_id, ativo')
      .eq('empresa_id', empresaId)
      .eq('eh_admin', false)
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
      if (perfilNovo === 'gerente') {
        if (!/^\d{6}$/.test(pinNovo)) throw new Error('O PIN inicial do gerente tem 6 números.')
        const { data, error } = await supabase.rpc('cadastrar_gerente', { p_empresa_id: empresaId, p_nome: nome.trim(), p_pin: pinNovo })
        if (error) throw error
        setCodigoNovo({ nome: nome.trim(), codigo: (data as { codigo: string }).codigo })
        setNome('')
        setPinNovo('')
        return
      }
      if (!(pct >= 0 && pct <= 100)) throw new Error('Desconto máximo entre 0 e 100%.')
      const { data, error } = await supabase.rpc('cadastrar_vendedor', { p_empresa_id: empresaId, p_nome: nome.trim(), p_desconto_max_pct: pct })
      if (error) throw error
      setCodigoNovo({ nome: nome.trim(), codigo: (data as { codigo: string }).codigo })
      setNome('')
    })
  }

  function gerarCodigo(p: Pessoa) {
    executar(async () => {
      const { data, error } = await supabase.rpc('gerar_codigo_vendedor', { p_usuario_id: p.id })
      if (error) throw error
      setCodigoNovo({ nome: p.nome, codigo: data as string })
    })
  }

  // 6f: código vazou ou a vendedora esqueceu → sorteia outro; o antigo para na hora
  function pedirTrocarCodigo(p: Pessoa) {
    confirmar(
      `Trocar o código de ${p.nome}?`,
      <p>O código {p.codigo_vendedor ? <strong>{p.codigo_vendedor}</strong> : ''} para de funcionar na hora e o sistema sorteia um novo. Avise {p.nome} do código novo.</p>,
      'Trocar código',
      () =>
        executar(async () => {
          const { data, error } = await supabase.rpc('trocar_codigo_vendedor', { p_usuario_id: p.id })
          if (error) throw error
          setCodigoNovo({ nome: p.nome, codigo: data })
        }),
    )
  }

  function alterar(p: Pessoa, mudanca: Partial<Pick<Pessoa, 'ativo' | 'desconto_max_pct'>>) {
    return executar(async () => {
      const { error } = await supabase.rpc('alterar_usuario', {
        p_usuario_id: p.id,
        p_nome: p.nome,
        p_perfil: p.perfil,
        p_desconto_max_pct: mudanca.desconto_max_pct ?? Number(p.desconto_max_pct),
        p_ativo: mudanca.ativo ?? p.ativo,
      })
      if (error) throw error
    })
  }

  function pedirDesativar(p: Pessoa) {
    confirmar(
      `Desativar ${p.nome}?`,
      <>
        <p>O código {p.codigo_vendedor ? <strong>{p.codigo_vendedor}</strong> : ''} deixa de funcionar no caixa na hora{p.user_id ? ' e o login por e-mail perde acesso à loja' : ''}.</p>
        <p>As vendas já feitas continuam no nome dela. Dá para reativar depois.</p>
      </>,
      'Desativar',
      () => alterar(p, { ativo: false }),
      true,
    )
  }

  const ativos = pessoas.filter((p) => p.ativo)
  const inativos = pessoas.filter((p) => !p.ativo)

  return (
    <Pagina titulo="Equipe" descricao="Quem vende e quem autoriza na loja. No caixa, cada pessoa entra só com o código.">
      {dialogo}
      <Mensagem>{erro}</Mensagem>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4 text-muted-foreground" /> Pessoas ativas <Badge variant="secondary">{ativos.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="divide-y p-0">
            {ativos.map((p) => (
              <LinhaPessoa
                key={p.id}
                p={p}
                eu={p.id === atual!.id}
                enviando={enviando}
                onGerar={() => gerarCodigo(p)}
                onTrocar={() => pedirTrocarCodigo(p)}
                onDesconto={() => {
                  setEditando(p)
                  setDescEdit(String(Number(p.desconto_max_pct)))
                }}
                onDesativar={() => pedirDesativar(p)}
              />
            ))}
          </CardContent>
        </Card>

        <form onSubmit={cadastrar}>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <UserPlus className="size-4 text-muted-foreground" /> Nova pessoa
              </CardTitle>
              <CardDescription>O sistema sorteia um código de 4 números para usar no caixa.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                {(['vendedor', 'gerente'] as const).map((pf) => (
                  <Button key={pf} type="button" variant={perfilNovo === pf ? 'default' : 'outline'} onClick={() => setPerfilNovo(pf)}>
                    {pf === 'vendedor' ? 'Vendedora' : 'Gerente'}
                  </Button>
                ))}
              </div>
              <div className="space-y-2">
                <Label htmlFor="nome">Nome</Label>
                <Input id="nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Ana Souza" />
              </div>
              {perfilNovo === 'vendedor' ? (
                <div className="space-y-2">
                  <Label htmlFor="desc">Desconto máximo sem PIN (%)</Label>
                  <Input id="desc" inputMode="decimal" value={desconto} onChange={(e) => setDesconto(e.target.value)} />
                </div>
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="pinnovo">PIN inicial (6 números)</Label>
                  <Input id="pinnovo" type="password" inputMode="numeric" maxLength={6} value={pinNovo} onChange={(e) => setPinNovo(e.target.value.replace(/\D/g, ''))} />
                  <p className="text-xs text-muted-foreground">Entra na Gestão dos aparelhos da loja com este PIN. Depois troca em Meu PIN.</p>
                </div>
              )}
              <Button type="submit" className="w-full" disabled={enviando}>
                {enviando ? <Loader2 className="animate-spin" /> : <UserPlus />} Cadastrar e gerar código
              </Button>
            </CardContent>
          </Card>
        </form>
      </div>

      {inativos.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base text-muted-foreground">Desativados</CardTitle>
          </CardHeader>
          <CardContent className="divide-y p-0">
            {inativos.map((p) => (
              <div key={p.id} className="flex items-center gap-3 px-6 py-3 opacity-70">
                <Avatar className="size-9">
                  <AvatarFallback className="text-xs">{iniciais(p.nome)}</AvatarFallback>
                </Avatar>
                <p className="flex-1 text-sm font-medium">{p.nome}</p>
                <Button variant="outline" size="sm" disabled={enviando} onClick={() => alterar(p, { ativo: true })}>
                  <UserCheck /> Reativar
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* código recém-gerado */}
      <Dialog open={!!codigoNovo} onOpenChange={(a) => !a && setCodigoNovo(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Código de {codigoNovo?.nome}</DialogTitle>
            <DialogDescription>Entregue este código. No caixa, a pessoa digita o código e confirma o nome.</DialogDescription>
          </DialogHeader>
          <p className="py-4 text-center font-mono text-5xl font-semibold tracking-[0.3em] text-primary">{codigoNovo?.codigo}</p>
          <DialogFooter>
            <Button className="w-full" onClick={() => setCodigoNovo(null)}>
              Anotei
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* desconto */}
      <Dialog open={!!editando} onOpenChange={(a) => !a && setEditando(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Desconto de {editando?.nome}</DialogTitle>
            <DialogDescription>Até quanto ela dá de desconto sem pedir o PIN do gerente.</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <Input inputMode="decimal" value={descEdit} onChange={(e) => setDescEdit(e.target.value)} className="text-lg" />
            <span className="text-muted-foreground">%</span>
          </div>
          <DialogFooter>
            <Button
              className="w-full"
              disabled={enviando}
              onClick={async () => {
                const pct = Number(descEdit.replace(',', '.'))
                if (!(pct >= 0 && pct <= 100)) return setErro('Desconto máximo entre 0 e 100%.')
                await alterar(editando!, { desconto_max_pct: pct })
                setEditando(null)
              }}
            >
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Pagina>
  )
}

function LinhaPessoa({ p, eu, enviando, onGerar, onTrocar, onDesconto, onDesativar }: { p: Pessoa; eu: boolean; enviando: boolean; onGerar: () => void; onTrocar: () => void; onDesconto: () => void; onDesativar: () => void }) {
  const gerente = p.perfil === 'gerente'
  return (
    <div className="flex flex-wrap items-center gap-3 px-6 py-4">
      <Avatar className="size-10">
        <AvatarFallback className={cn('text-xs font-semibold', gerente ? 'bg-primary text-primary-foreground' : 'bg-secondary')}>{iniciais(p.nome)}</AvatarFallback>
      </Avatar>
      <div className="min-w-40 flex-1">
        <p className="flex items-center gap-2 font-medium">
          {p.nome}
          {eu && <span className="text-xs font-normal text-muted-foreground">(você)</span>}
          <Badge variant={gerente ? 'default' : 'secondary'} className="font-normal">
            {gerente ? 'Gerente' : 'Vendedora'}
          </Badge>
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <BadgePercent className="size-3.5" /> desconto até {Number(p.desconto_max_pct)}%
          </span>
          {p.user_id && (
            <span className="flex items-center gap-1">
              <Mail className="size-3.5" /> entra com e-mail
            </span>
          )}
        </p>
      </div>
      {p.codigo_vendedor ? (
        <div className="flex items-center gap-1">
          <div className="rounded-lg bg-secondary px-3 py-1.5 text-center">
            <p className="text-[10px] text-muted-foreground uppercase">código</p>
            <p className="font-mono text-base font-semibold tracking-widest">{p.codigo_vendedor}</p>
          </div>
          <Button variant="ghost" size="icon" title="Trocar código" disabled={enviando} onClick={onTrocar}>
            <RefreshCw />
          </Button>
        </div>
      ) : (
        <Button variant="outline" size="sm" disabled={enviando} onClick={onGerar}>
          <KeyRound /> Gerar código
        </Button>
      )}
      <div className="flex gap-1">
        {!gerente && (
          <Button variant="ghost" size="sm" onClick={onDesconto}>
            <BadgePercent /> Desconto
          </Button>
        )}
        {!eu && (
          <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={enviando} onClick={onDesativar}>
            <UserX /> Desativar
          </Button>
        )}
      </div>
    </div>
  )
}
