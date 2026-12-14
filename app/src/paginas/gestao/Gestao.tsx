// Ambiente de Gestão (gerente): menu lateral fixo + conteúdo no meio.
// Todas as telas da Gestão já estão no visual novo (etapa 5a+); o caixa ganha o visual na 5e.
import { useState, type ComponentType } from 'react'
import {
  ChevronsUpDown,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorSmartphone,
  PackageSearch,
  Settings,
  Store,
  Truck,
  Users,
} from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { useVoltar } from '@/lib/voltar'
import { useSessao } from '@/lib/sessao'
import Painel from './Painel'
import Produtos from './Produtos'
import Entradas from './Entradas'
import Equipe from './Equipe'
import Caixas from './Caixas'
import MeuPin from './MeuPin'

export type TelaGestao = 'painel' | 'produtos' | 'entradas' | 'equipe' | 'caixas' | 'pin'

type ItemMenu = { tela: TelaGestao | null; nome: string; icone: ComponentType<{ className?: string }> }
const GRUPOS: { titulo: string; itens: ItemMenu[] }[] = [
  { titulo: 'Resultados', itens: [{ tela: 'painel', nome: 'Painel', icone: LayoutDashboard }] },
  {
    titulo: 'Loja',
    itens: [
      { tela: 'produtos', nome: 'Produtos e preços', icone: PackageSearch },
      { tela: 'entradas', nome: 'Entrada de mercadoria', icone: Truck },
    ],
  },
  {
    titulo: 'Equipe e acesso',
    itens: [
      { tela: 'equipe', nome: 'Equipe', icone: Users },
      { tela: 'caixas', nome: 'Caixas e aparelhos', icone: MonitorSmartphone },
      { tela: 'pin', nome: 'Meu PIN', icone: KeyRound },
      { tela: null, nome: 'Configurações', icone: Settings },
    ],
  },
]

const iniciais = (nome: string) =>
  nome
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')

export default function Gestao() {
  const { atual, sessao, vinculos, escolherEmpresa, sair, modoLoja } = useSessao()
  const [tela, setTela] = useState<TelaGestao>('painel')
  const [menuAberto, setMenuAberto] = useState(false)
  // voltar do celular: fecha o menu; fora do Painel, volta para o Painel; no Painel, 2 toques saem
  useVoltar(menuAberto ? () => setMenuAberto(false) : tela !== 'painel' ? () => setTela('painel') : null)
  if (!atual) return null

  const ir = (t: TelaGestao) => {
    setTela(t)
    setMenuAberto(false)
  }

  const menu = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
          <Store className="size-5" />
        </div>
        <div className="leading-tight">
          <p className="text-[15px] font-semibold tracking-tight">Bip</p>
          <p className="text-xs text-muted-foreground">{atual.empresa_nome}</p>
        </div>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
        {GRUPOS.map((g) => (
          <div key={g.titulo}>
            <p className="px-2 pb-1.5 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">{g.titulo}</p>
            <ul className="space-y-0.5">
              {g.itens.map((i) => {
                const ativo = i.tela === tela
                return (
                  <li key={i.nome}>
                    <button
                      disabled={!i.tela}
                      onClick={() => i.tela && ir(i.tela)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors',
                        ativo ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent/60',
                        !i.tela && 'cursor-not-allowed opacity-45 hover:bg-transparent',
                      )}
                    >
                      <i.icone className={cn('size-[18px]', ativo ? 'text-primary' : 'text-muted-foreground')} />
                      <span className="flex-1 text-left">{i.nome}</span>
                      {!i.tela && <span className="text-[10px] text-muted-foreground">em breve</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-sidebar-accent/60">
              <Avatar className="size-9">
                <AvatarFallback className="bg-secondary text-xs font-semibold text-secondary-foreground">{iniciais(atual.nome)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-sm font-medium">{atual.nome}</p>
                <p className="truncate text-xs text-muted-foreground">{modoLoja ? 'Gestão neste aparelho' : atual.eh_admin ? 'Admin master' : sessao?.user.email}</p>
              </div>
              <ChevronsUpDown className="size-4 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-60">
            <DropdownMenuLabel className="text-xs text-muted-foreground">{atual.eh_admin ? 'Admin' : 'Gerente'} · {atual.empresa_nome}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {vinculos.length > 1 && (
              <DropdownMenuItem onClick={() => escolherEmpresa(null)}>
                <Store /> Trocar de loja
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => ir('pin')}>
              <KeyRound /> Meu PIN
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={sair}>
              <LogOut /> {modoLoja ? 'Trancar a Gestão' : 'Sair'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen bg-background">
      {/* menu fixo (telas largas) */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-sidebar-border bg-sidebar lg:block">{menu}</aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* barra de cima no celular/tablet */}
        <header className="flex items-center gap-3 border-b bg-card px-4 py-3 lg:hidden">
          <Sheet open={menuAberto} onOpenChange={setMenuAberto}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Abrir menu">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 bg-sidebar p-0">
              <SheetTitle className="sr-only">Menu</SheetTitle>
              {menu}
            </SheetContent>
          </Sheet>
          <p className="font-semibold">Bip</p>
          <p className="text-sm text-muted-foreground">· {atual.empresa_nome}</p>
        </header>

        <main className="flex-1">
          {tela === 'painel' && <Painel empresaId={atual.empresa_id} onIr={ir} />}
          {tela === 'equipe' && <Equipe />}
          {tela === 'caixas' && <Caixas />}
          {tela === 'pin' && <MeuPin />}
          {tela === 'produtos' && <Produtos />}
          {tela === 'entradas' && <Entradas />}
        </main>
      </div>
    </div>
  )
}
