// Tela do computador do caixa. Sem login de vendedora: o caixa é do dia.
// Caixa fechado → Abrir caixa: código de quem abre + troco (sem PIN).
// Caixa aberto  → Vender (código da vendedora → venda) / vendas em espera / Consultar estoque /
//                 Fechar caixa (contado + PIN do gerente).
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import IdentificarVendedor from '../../componentes/IdentificarVendedor'
import PinGerente from '../../componentes/PinGerente'
import { useCaixa } from '../../lib/caixa'
import { mensagemErro, supabaseCaixa } from '../../lib/supabase'
import { lerReais, reais } from '../../lib/formato'
import Estoque from './Estoque'
import Venda from './Venda'
import Troca from './Troca'
import Historico from './Historico'

type Modo =
  | 'menu' | 'abrir-codigo' | 'abrir-valor' | 'fechar-codigo' | 'fechar-valor' | 'fechar-pin'
  | 'vender-codigo' | 'retomar-codigo' | 'venda' | 'estoque' | 'troca' | 'historico'

type EmEspera = { id: string; numero: number; codigo: string; total: number; vendedor_id: string; vendedor: string }

export default function TelaCaixa({ onAreaGerente }: { onAreaGerente: () => void }) {
  const { terminal, recarregar } = useCaixa()
  const [modo, setModo] = useState<Modo>('menu')
  const [valorTexto, setValorTexto] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [venda, setVenda] = useState<{ id: string; vendedor: string } | null>(null)
  const [retomar, setRetomar] = useState<EmEspera | null>(null)
  const [trocaNumero, setTrocaNumero] = useState<string | undefined>(undefined)
  const [emEspera, setEmEspera] = useState<EmEspera[]>([])
  const sessaoId = terminal?.sessao_id

  // Vendas abertas neste caixa (em espera)
  const carregarEspera = useCallback(async () => {
    if (!sessaoId) return setEmEspera([])
    const { data } = await supabaseCaixa
      .from('venda')
      .select('id, numero, codigo, total, vendedor_id')
      .eq('sessao_id', sessaoId)
      .eq('status', 'aberta')
      .order('numero')
    const lista = data ?? []
    const { data: pessoas } = await supabaseCaixa
      .from('usuario_empresa')
      .select('id, nome')
      .in('id', [...new Set(lista.map((v) => v.vendedor_id))])
    setEmEspera(lista.map((v) => ({ ...v, total: Number(v.total), vendedor: pessoas?.find((p) => p.id === v.vendedor_id)?.nome ?? '' })))
  }, [sessaoId])

  useEffect(() => {
    if (modo === 'menu') carregarEspera()
  }, [modo, carregarEspera])

  if (!terminal) return null
  const t = terminal
  const aberto = !!t.sessao_id
  const valor = lerReais(valorTexto)

  function comecar(proximo: Modo) {
    setValorTexto('')
    setErro('')
    setAviso('')
    setModo(proximo)
  }

  function validarValor(e: FormEvent) {
    e.preventDefault()
    setErro('')
    if (!(valor >= 0)) {
      setErro('Informe o valor em dinheiro (pode ser 0).')
      return false
    }
    return true
  }

  async function abrir(e: FormEvent) {
    if (!validarValor(e)) return
    try {
      const { error } = await supabaseCaixa.rpc('abrir_caixa', { p_caixa_id: t.caixa_id, p_valor_abertura: valor })
      if (error) throw error
      setAviso(`Caixa aberto com ${reais(valor)}. Boas vendas!`)
      setModo('menu')
    } catch (err) {
      setErro(mensagemErro(err))
    }
    await recarregar()
  }

  async function novaVenda(nome: string) {
    setErro('')
    try {
      const { data, error } = await supabaseCaixa.rpc('abrir_venda', { p_sessao_id: t.sessao_id! })
      if (error) throw error
      setVenda({ id: data as string, vendedor: nome })
      setModo('venda')
    } catch (err) {
      setErro(mensagemErro(err))
      setModo('menu')
    }
  }

  function abrirEmEspera(v: EmEspera) {
    if (t.operador?.id === v.vendedor_id) {
      setVenda({ id: v.id, vendedor: v.vendedor })
      setModo('venda')
    } else {
      setRetomar(v)
      setModo('retomar-codigo')
    }
  }

  async function sairDaVenda() {
    setVenda(null)
    setModo('menu')
    await recarregar()
  }

  if (modo === 'venda' && venda) {
    return (
      <Venda
        key={venda.id}
        vendaId={venda.id}
        vendedorNome={venda.vendedor}
        onSair={sairDaVenda}
        onNovaVenda={() => {
          setVenda(null)
          setModo('vender-codigo')
        }}
      />
    )
  }
  if (modo === 'estoque') return <Estoque onVoltar={() => setModo('menu')} />
  if (modo === 'troca')
    return (
      <Troca
        codigoInicial={trocaNumero}
        onVoltar={() => {
          setTrocaNumero(undefined)
          setModo('menu')
        }}
      />
    )
  if (modo === 'historico')
    return (
      <Historico
        onVoltar={() => setModo('menu')}
        onTrocar={(n) => {
          setTrocaNumero(n)
          setModo('troca')
        }}
      />
    )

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
      setErro(mensagemErro(err))
    }
    setModo('menu')
    await recarregar()
  }

  return (
    <main className="pagina">
      <header className="topo">
        <div>
          <strong>
            {t.empresa_nome} · {t.caixa_nome}
          </strong>
          <span>caixa {aberto ? 'aberto' : 'fechado'}</span>
        </div>
        <span className={`selo ${aberto ? 'aberto' : ''}`}>{aberto ? 'ABERTO' : 'FECHADO'}</span>
      </header>

      {aviso && <p className="aviso">{aviso}</p>}
      {erro && modo === 'menu' && <p className="erro">{erro}</p>}

      {modo === 'menu' && !aberto && (
        <section className="menu">
          <button className="bloco grande" onClick={() => comecar('abrir-codigo')}>
            Abrir caixa
            <small>informe o troco da gaveta</small>
          </button>
        </section>
      )}

      {modo === 'menu' && aberto && (
        <section className="menu">
          <button className="bloco grande principal" onClick={() => comecar('vender-codigo')}>
            <span className="icone">🛍️</span>
            Nova venda
          </button>
          <button className="bloco grande" onClick={() => comecar('estoque')}>
            <span className="icone">🔎</span>
            Consultar estoque
          </button>
          <button className="bloco grande" onClick={() => comecar('troca')}>
            <span className="icone">🔄</span>
            Troca
            <small>gera crédito para a cliente</small>
          </button>
          <button className="bloco grande" onClick={() => comecar('historico')}>
            <span className="icone">🧾</span>
            Vendas
            <small>histórico e comprovantes</small>
          </button>
          <button className="bloco" onClick={() => comecar(t.operador ? 'fechar-valor' : 'fechar-codigo')}>
            Fechar caixa
            <small>precisa do PIN do gerente</small>
          </button>
        </section>
      )}

      {modo === 'menu' && aberto && emEspera.length > 0 && (
        <section className="lista">
          <p className="suave">Vendas em espera — toque para continuar</p>
          {emEspera.map((v) => (
            <button key={v.id} className="opcao" onClick={() => abrirEmEspera(v)}>
              <strong>Venda {v.codigo} · {v.vendedor}</strong>
              <span>{reais(v.total)}</span>
            </button>
          ))}
        </section>
      )}

      {(modo === 'vender-codigo' || modo === 'retomar-codigo') && (
        <div className="centro-baixo">
          <IdentificarVendedor
            titulo={modo === 'vender-codigo' ? 'Quem está vendendo?' : `Continuar a venda ${retomar?.codigo}`}
            onIdentificado={async (nome) => {
              if (modo === 'vender-codigo') await novaVenda(nome)
              else if (retomar) {
                setVenda({ id: retomar.id, vendedor: retomar.vendedor })
                setModo('venda')
              }
            }}
            onCancelar={() => setModo('menu')}
          />
        </div>
      )}

      {(modo === 'abrir-codigo' || modo === 'fechar-codigo') && (
        <div className="centro-baixo">
          <IdentificarVendedor
            titulo={modo === 'abrir-codigo' ? 'Quem está abrindo o caixa?' : 'Quem está fechando o caixa?'}
            onIdentificado={async () => {
              await recarregar()
              setModo(modo === 'abrir-codigo' ? 'abrir-valor' : 'fechar-valor')
            }}
            onCancelar={() => setModo('menu')}
          />
        </div>
      )}

      {(modo === 'abrir-valor' || modo === 'fechar-valor') && (
        <div className="centro-baixo">
          <form
            className="cartao"
            onSubmit={(e) => {
              if (modo === 'abrir-valor') abrir(e)
              else if (validarValor(e)) setModo('fechar-pin')
            }}
          >
            <h1>{modo === 'abrir-valor' ? 'Abrir caixa' : 'Fechar caixa'}</h1>
            <label>
              {modo === 'abrir-valor' ? 'Dinheiro na gaveta para começar (troco)' : 'Conte o dinheiro da gaveta: quanto tem?'}
              <input inputMode="decimal" autoFocus placeholder="0,00" value={valorTexto} onChange={(e) => setValorTexto(e.target.value)} />
            </label>
            {modo === 'fechar-valor' && <p className="suave">Conte só o dinheiro. Cartão e Pix o sistema já sabe.</p>}
            {erro && <p className="erro">{erro}</p>}
            <button className="primario">{modo === 'abrir-valor' ? 'Abrir caixa' : 'Continuar'}</button>
            <button type="button" className="link" onClick={() => setModo('menu')}>
              Cancelar
            </button>
          </form>
        </div>
      )}

      {modo === 'fechar-pin' && (
        <div className="centro-baixo">
          <PinGerente
            cliente={supabaseCaixa}
            empresaId={t.empresa_id}
            acao="fechar_caixa"
            motivo={`Fechamento do ${t.caixa_nome}: ${reais(valor)} contados`}
            titulo={`Fechar caixa com ${reais(valor)}`}
            onAutorizado={fechar}
            onCancelar={() => setModo('menu')}
          />
        </div>
      )}

      {modo === 'menu' && (
        <p className="rodape">
          <button className="link" onClick={onAreaGerente}>
            Sair do caixa (ir para a Gestão)
          </button>
        </p>
      )}
    </main>
  )
}
