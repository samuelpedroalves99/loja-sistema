// Tela do computador do caixa, depois que o vendedor entrou.
// Caixa fechado → abrir (valor em dinheiro + PIN do gerente).
// Caixa aberto  → Vender / Consultar estoque / Fechar caixa (contado + PIN).
import { useState, type FormEvent } from 'react'
import PinGerente from '../../componentes/PinGerente'
import { useCaixa } from '../../lib/caixa'
import { mensagemErro, supabaseCaixa } from '../../lib/supabase'
import EntrarOperador from './EntrarOperador'

type Modo = 'menu' | 'abrir-valor' | 'abrir-pin' | 'fechar-valor' | 'fechar-pin'

// "150,50" → 150.5 ; vazio/inválido → NaN
function lerReais(texto: string) {
  const t = texto.trim().replace(/\./g, '').replace(',', '.')
  return t === '' ? NaN : Number(t)
}
const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function TelaCaixa({ onAreaGerente }: { onAreaGerente: () => void }) {
  const { terminal, recarregar } = useCaixa()
  const [modo, setModo] = useState<Modo>('menu')
  const [valorTexto, setValorTexto] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')

  if (!terminal) return null
  if (!terminal.operador) {
    return (
      <>
        <EntrarOperador />
        <p className="rodape-caixa">
          <button className="link" onClick={onAreaGerente}>
            Área do gerente
          </button>
        </p>
      </>
    )
  }

  const t = terminal
  const op = t.operador!
  const aberto = !!t.sessao_id
  const valor = lerReais(valorTexto)

  async function trocarVendedor() {
    await supabaseCaixa.rpc('sair_operador')
    setModo('menu')
    setAviso('')
    await recarregar()
  }

  function pedirValor(e: FormEvent, proximo: Modo) {
    e.preventDefault()
    setErro('')
    if (!(valor >= 0)) {
      setErro('Informe o valor em dinheiro (pode ser 0).')
      return
    }
    setModo(proximo)
  }

  async function concluir(autorizacaoId: string) {
    setErro('')
    try {
      if (modo === 'abrir-pin') {
        const { error } = await supabaseCaixa.rpc('abrir_caixa', {
          p_caixa_id: t.caixa_id,
          p_valor_abertura: valor,
          p_autorizacao_id: autorizacaoId,
        })
        if (error) throw error
        setAviso(`Caixa aberto com ${reais(valor)}.`)
      } else {
        const { data, error } = await supabaseCaixa.rpc('fechar_caixa', {
          p_sessao_id: t.sessao_id!,
          p_dinheiro_contado: valor,
          p_autorizacao_id: autorizacaoId,
        })
        if (error) throw error
        setAviso(`Caixa fechado (sessão nº ${data}). Obrigado!`)
      }
    } catch (e) {
      setErro(mensagemErro(e))
    }
    setValorTexto('')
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
          <span>
            {op.nome} · caixa {aberto ? 'aberto' : 'fechado'}
          </span>
        </div>
        <div className="acoes-topo">
          <button className="link" onClick={trocarVendedor}>
            Trocar vendedor
          </button>
        </div>
      </header>

      {aviso && <p className="aviso">{aviso}</p>}
      {erro && <p className="erro">{erro}</p>}

      {modo === 'menu' && !aberto && (
        <section className="menu">
          <button className="bloco" onClick={() => { setValorTexto(''); setErro(''); setAviso(''); setModo('abrir-valor') }}>
            Abrir caixa
            <small>precisa do PIN do gerente</small>
          </button>
        </section>
      )}

      {modo === 'menu' && aberto && (
        <section className="menu">
          <button className="bloco" disabled>
            Vender
            <small>na próxima etapa</small>
          </button>
          <button className="bloco" disabled>
            Consultar estoque
            <small>na próxima etapa</small>
          </button>
          <button className="bloco" onClick={() => { setValorTexto(''); setErro(''); setAviso(''); setModo('fechar-valor') }}>
            Fechar caixa
            <small>precisa do PIN do gerente</small>
          </button>
        </section>
      )}

      {(modo === 'abrir-valor' || modo === 'fechar-valor') && (
        <div className="centro-baixo">
          <form className="cartao" onSubmit={(e) => pedirValor(e, modo === 'abrir-valor' ? 'abrir-pin' : 'fechar-pin')}>
            <h1>{modo === 'abrir-valor' ? 'Abrir caixa' : 'Fechar caixa'}</h1>
            <label>
              {modo === 'abrir-valor' ? 'Dinheiro na gaveta para começar (troco)' : 'Conte o dinheiro da gaveta: quanto tem?'}
              <input inputMode="decimal" autoFocus placeholder="0,00" value={valorTexto} onChange={(e) => setValorTexto(e.target.value)} />
            </label>
            {modo === 'fechar-valor' && <p className="suave">Conte só o dinheiro. Cartão e Pix o sistema já sabe.</p>}
            <button className="primario">Continuar</button>
            <button type="button" className="link" onClick={() => setModo('menu')}>
              Cancelar
            </button>
          </form>
        </div>
      )}

      {(modo === 'abrir-pin' || modo === 'fechar-pin') && (
        <div className="centro-baixo">
          <PinGerente
            cliente={supabaseCaixa}
            empresaId={t.empresa_id}
            acao={modo === 'abrir-pin' ? 'abrir_caixa' : 'fechar_caixa'}
            motivo={`${modo === 'abrir-pin' ? 'Abertura' : 'Fechamento'} do ${t.caixa_nome}: ${reais(valor)}`}
            titulo={`${modo === 'abrir-pin' ? 'Abrir' : 'Fechar'} caixa com ${reais(valor)}`}
            onAutorizado={concluir}
            onCancelar={() => setModo('menu')}
          />
        </div>
      )}
    </main>
  )
}
