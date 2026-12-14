// Tela inicial do caixa (visual novo, etapa 5e). O caixa é do dia, sem login de vendedora.
// Caixa fechado → Abrir caixa: código de quem abre + troco (sem PIN).
// Caixa aberto  → Nova venda (código da vendedora) / Troca / Vendas / Estoque / Fechar caixa.
// Venda única (5d): se o caixa tem uma venda em andamento, a tela volta direto para ela.
// 6e: a venda só nasce no banco na 1ª peça; vendas em aberto de outros aparelhos aparecem
// aqui (e no histórico e antes de fechar) com "Entrar na venda".
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { History, Loader2, LockKeyhole, LogOut, PackageSearch, RefreshCcw, ShoppingBag, Store, UserRound, Wallet } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import IdentificarVendedor from '@/componentes/IdentificarVendedor'
import PinGerente from '@/componentes/PinGerente'
import { useCaixa } from '@/lib/caixa'
import { lerReais, reais } from '@/lib/formato'
import { hintErro, mensagemErro, supabaseCaixa } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import Estoque from './Estoque'
import Historico from './Historico'
import Troca from './Troca'
import Venda from './Venda'
import { Aviso, Bloco, Janela } from './ui'
import VendasEmAberto, { useVendasEmAberto, type VendaAberta } from './VendasEmAberto'

type Modo = 'inicio' | 'entrar-codigo' | 'fechar-pendentes' | 'abrir-codigo' | 'abrir-valor' | 'fechar-codigo' | 'fechar-valor' | 'fechar-pin' | 'vender-codigo' | 'venda' | 'estoque' | 'troca' | 'historico'

export default function TelaCaixa({ onAreaGerente }: { onAreaGerente: () => void }) {
  const { terminal, recarregar } = useCaixa()
  const [modo, setModo] = useState<Modo>('inicio')
  const [valorTexto, setValorTexto] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [venda, setVenda] = useState<{ id: string | null; vendedor: string } | null>(null)
  const [entrarEm, setEntrarEm] = useState<VendaAberta | null>(null)
  const [entrando, setEntrando] = useState(false)
  const [trocaCodigo, setTrocaCodigo] = useState<string | undefined>(undefined)
  const [procurando, setProcurando] = useState(true)
  const sessaoId = terminal?.sessao_id
  const { lista: abertas, carregar: recarregarAbertas } = useVendasEmAberto(!!sessaoId && (modo === 'inicio' || modo === 'historico'))

  // Venda em andamento NESTE aparelho (6c: cada aparelho do caixa tem no máximo uma).
  const vendaEmAndamento = useCallback(async () => {
    if (!sessaoId) return null
    const { data: r } = await supabaseCaixa.rpc('minha_venda_aberta')
    const data = r as { id: string; vendedor_id: string } | null
    if (!data) return null
    const { data: p } = await supabaseCaixa.from('usuario_empresa').select('nome').eq('id', data.vendedor_id).maybeSingle()
    return { id: data.id, vendedor: p?.nome ?? '' }
  }, [sessaoId])

  useEffect(() => {
    let vivo = true
    vendaEmAndamento()
      .then((v) => {
        if (vivo && v) {
          setVenda(v)
          setModo('venda')
        }
      })
      .finally(() => vivo && setProcurando(false))
    return () => {
      vivo = false
    }
  }, [vendaEmAndamento])

  if (!terminal || procurando)
    return (
      <main className="grid min-h-screen place-items-center">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </main>
    )
  const t = terminal
  const aberto = !!t.sessao_id
  const valor = lerReais(valorTexto)

  function comecar(proximo: Modo) {
    setValorTexto('')
    setErro('')
    setAviso('')
    setModo(proximo)
  }

  async function abrir(e: FormEvent) {
    e.preventDefault()
    if (!(valor >= 0)) return setErro('Informe o valor em dinheiro (pode ser 0).')
    setErro('')
    try {
      const { error } = await supabaseCaixa.rpc('abrir_caixa', { p_caixa_id: t.caixa_id, p_valor_abertura: valor })
      if (error) throw error
      setAviso(`Caixa aberto com ${reais(valor)}. Boas vendas!`)
      setModo('inicio')
    } catch (err) {
      setErro(mensagemErro(err))
    }
    await recarregar()
  }

  // Nova venda: só abre a tela. A venda nasce no banco quando a 1ª peça entra.
  function novaVenda(nome: string) {
    setErro('')
    setVenda({ id: null, vendedor: nome })
    setModo('venda')
  }

  // Entrar numa venda em aberto (de outro aparelho do caixa): precisa de alguém identificado aqui.
  function entrar(v: VendaAberta) {
    setErro('')
    setAviso('')
    if (v.deste_aparelho) {
      setVenda({ id: v.venda_id, vendedor: v.vendedor ?? '' })
      setModo('venda')
    } else if (!t.operador) {
      setEntrarEm(v)
      setModo('entrar-codigo')
    } else void assumir(v)
  }

  async function assumir(v: VendaAberta) {
    setEntrando(true)
    try {
      const { error } = await supabaseCaixa.rpc('assumir_venda', { p_venda_id: v.venda_id })
      if (error) throw error
      setVenda({ id: v.venda_id, vendedor: v.vendedor ?? '' })
      setModo('venda')
    } catch (err) {
      setErro(mensagemErro(err))
      setModo('inicio')
      void recarregarAbertas()
    } finally {
      setEntrando(false)
      setEntrarEm(null)
    }
  }

  // Fechar caixa: antes, confere se sobrou venda em aberto em algum aparelho.
  async function comecarFechamento() {
    const l = await recarregarAbertas()
    if (l.length) {
      setErro('')
      setModo('fechar-pendentes')
    } else comecar(t.operador ? 'fechar-valor' : 'fechar-codigo')
  }

  async function fechar(autorizacaoId: string) {
    setErro('')
    try {
      const { data, error } = await supabaseCaixa.rpc('fechar_caixa', {
        p_sessao_id: t.sessao_id!,
        p_dinheiro_contado: valor,
        p_autorizacao_id: autorizacaoId,
      })
      if (error) throw error
      setAviso(`Caixa fechado (sessão nº ${data}). Até amanhã!`)
    } catch (err) {
      if (hintErro(err) === 'venda_em_andamento' && (await recarregarAbertas()).length) {
        setModo('fechar-pendentes')
        return
      }
      setErro(mensagemErro(err))
    }
    setModo('inicio')
    await recarregar()
  }

  const voltarAoInicio = async () => {
    setVenda(null)
    setModo('inicio')
    void recarregarAbertas()
    await recarregar()
  }

  if (modo === 'venda' && venda)
    return (
      <Venda
        key={venda.id ?? 'nova'}
        vendaId={venda.id}
        sessaoId={t.sessao_id!}
        vendedorNome={venda.vendedor}
        onSair={voltarAoInicio}
        onNovaVenda={() => {
          setVenda(null)
          setModo('vender-codigo')
        }}
      />
    )
  if (modo === 'estoque') return <Estoque onVoltar={() => setModo('inicio')} />
  if (modo === 'troca')
    return (
      <Troca
        codigoInicial={trocaCodigo}
        onVoltar={() => {
          setTrocaCodigo(undefined)
          setModo('inicio')
        }}
      />
    )
  if (modo === 'historico')
    return (
      <Historico
        onVoltar={() => setModo('inicio')}
        topo={<VendasEmAberto lista={abertas} onEntrar={entrar} ocupado={entrando} />}
        onTrocar={(c) => {
          setTrocaCodigo(c)
          setModo('troca')
        }}
      />
    )

  const hora = new Date().getHours()
  const saudacao = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite'

  return (
    <div className="min-h-screen bg-background">
      <header className="flex items-center gap-3 border-b bg-card px-4 py-3 sm:px-6">
        <div className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
          <Store className="size-5" />
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate font-semibold">{t.empresa_nome}</p>
          <p className="truncate text-xs text-muted-foreground">{t.caixa_nome}</p>
        </div>
        {t.operador && (
          <span className="hidden items-center gap-1.5 text-sm text-muted-foreground sm:flex">
            <UserRound className="size-4" /> {t.operador.nome}
          </span>
        )}
        <Badge variant="secondary" className={cn('px-3 py-1', aberto ? 'bg-positivo/10 text-positivo' : 'bg-muted text-muted-foreground')}>
          <span className={cn('mr-1.5 inline-block size-2 rounded-full', aberto ? 'bg-positivo' : 'bg-muted-foreground/50')} />
          {aberto ? 'Caixa aberto' : 'Caixa fechado'}
        </Badge>
        <Button variant="ghost" size="sm" onClick={onAreaGerente} title="Voltar à escolha Gestão / Caixa">
          <LogOut /> <span className="hidden sm:inline">Sair do caixa</span>
        </Button>
      </header>

      <main className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-8">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{saudacao}!</h1>
          <p className="text-muted-foreground">{aberto ? 'O que vamos fazer agora?' : 'Para vender, abra o caixa com o troco da gaveta.'}</p>
        </div>

        <Aviso tipo="ok">{aviso}</Aviso>
        {modo === 'inicio' && <Aviso>{erro}</Aviso>}

        {aberto && <VendasEmAberto lista={abertas} onEntrar={entrar} ocupado={entrando} />}

        {aberto ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Bloco icone={ShoppingBag} titulo="Nova venda" texto="Código da vendedora e bipar as peças" destaque className="min-h-44 sm:col-span-2 lg:row-span-2 [&_p:first-child]:text-2xl" onClick={() => comecar('vender-codigo')} />
            <Bloco icone={RefreshCcw} titulo="Troca" texto="Gera crédito para a cliente" onClick={() => comecar('troca')} />
            <Bloco icone={History} titulo="Vendas" texto="Histórico e comprovantes" onClick={() => comecar('historico')} />
            <Bloco icone={PackageSearch} titulo="Estoque" texto="Preço e grade da peça" onClick={() => comecar('estoque')} />
            <Bloco icone={LockKeyhole} titulo="Fechar caixa" texto="Precisa do PIN do gerente" onClick={() => void comecarFechamento()} />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Bloco icone={Wallet} titulo="Abrir caixa" texto="Informe o troco da gaveta" destaque className="min-h-44 sm:col-span-2 lg:row-span-2 [&_p:first-child]:text-2xl" onClick={() => comecar('abrir-codigo')} />
            <Bloco icone={PackageSearch} titulo="Estoque" texto="Preço e grade da peça" onClick={() => comecar('estoque')} />
            <Bloco icone={History} titulo="Vendas" texto="Histórico e comprovantes" onClick={() => comecar('historico')} />
          </div>
        )}
      </main>

      {(modo === 'vender-codigo' || modo === 'abrir-codigo' || modo === 'fechar-codigo') && (
        <IdentificarVendedor
          titulo={modo === 'vender-codigo' ? 'Quem está vendendo?' : modo === 'abrir-codigo' ? 'Quem está abrindo o caixa?' : 'Quem está fechando o caixa?'}
          onIdentificado={async (nome) => {
            if (modo === 'vender-codigo') return novaVenda(nome)
            await recarregar()
            setModo(modo === 'abrir-codigo' ? 'abrir-valor' : 'fechar-valor')
          }}
          onCancelar={() => setModo('inicio')}
        />
      )}

      {modo === 'entrar-codigo' && entrarEm && (
        <IdentificarVendedor
          titulo={`Quem vai continuar a venda ${entrarEm.codigo}?`}
          onIdentificado={async () => {
            await recarregar()
            await assumir(entrarEm)
          }}
          onCancelar={() => setModo('inicio')}
        />
      )}

      {modo === 'fechar-pendentes' && (
        <Janela titulo="Antes de fechar o caixa" descricao="Estas vendas têm peça e não foram pagas. Entre em cada uma para pagar ou cancelar; depois feche o caixa." onFechar={() => setModo('inicio')} largura="sm:max-w-xl">
          <VendasEmAberto lista={abertas} onEntrar={entrar} ocupado={entrando} className="border-0 bg-transparent p-0 [&>div:first-child]:hidden" />
          <Aviso>{erro}</Aviso>
        </Janela>
      )}

      {(modo === 'abrir-valor' || modo === 'fechar-valor') && (
        <Janela
          titulo={modo === 'abrir-valor' ? 'Abrir caixa' : 'Fechar caixa'}
          descricao={modo === 'abrir-valor' ? 'Quanto tem de dinheiro na gaveta para começar (troco)?' : 'Conte só o dinheiro da gaveta. Cartão e Pix o sistema já sabe.'}
          onFechar={() => setModo('inicio')}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              if (modo === 'abrir-valor') return abrir(e)
              e.preventDefault()
              if (!(valor >= 0)) return setErro('Informe quanto dinheiro tem na gaveta (pode ser 0).')
              setErro('')
              setModo('fechar-pin')
            }}
          >
            <div className="relative">
              <span className="absolute top-1/2 left-4 -translate-y-1/2 text-lg text-muted-foreground">R$</span>
              <Input inputMode="decimal" autoFocus placeholder="0,00" className="h-14 pl-12 text-2xl font-semibold" value={valorTexto} onChange={(e) => setValorTexto(e.target.value)} />
            </div>
            <Aviso>{erro}</Aviso>
            <Button className="h-12 w-full text-base">{modo === 'abrir-valor' ? 'Abrir caixa' : 'Continuar para o PIN'}</Button>
          </form>
        </Janela>
      )}

      {modo === 'fechar-pin' && (
        <PinGerente
          cliente={supabaseCaixa}
          empresaId={t.empresa_id}
          acao="fechar_caixa"
          motivo={`Fechamento do ${t.caixa_nome}: ${reais(valor)} contados`}
          titulo={`Fechar caixa com ${reais(valor)}`}
          onAutorizado={fechar}
          onCancelar={() => setModo('inicio')}
        />
      )}
    </div>
  )
}
