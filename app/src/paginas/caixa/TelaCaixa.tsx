// Tela do computador do caixa. Sem login de vendedora: o caixa é do dia.
// Caixa fechado → Abrir caixa: código de quem abre + troco (sem PIN).
// Caixa aberto  → Vender / Consultar estoque (Etapa 3e) / Fechar caixa (contado + PIN do gerente).
import { useState, type FormEvent } from 'react'
import IdentificarVendedor from '../../componentes/IdentificarVendedor'
import PinGerente from '../../componentes/PinGerente'
import { useCaixa } from '../../lib/caixa'
import { mensagemErro, supabaseCaixa } from '../../lib/supabase'

type Modo = 'menu' | 'abrir-codigo' | 'abrir-valor' | 'fechar-codigo' | 'fechar-valor' | 'fechar-pin'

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
          <button className="bloco grande" disabled>
            Vender
            <small>na próxima etapa</small>
          </button>
          <button className="bloco grande" disabled>
            Consultar estoque
            <small>na próxima etapa</small>
          </button>
          <button className="bloco" onClick={() => comecar(t.operador ? 'fechar-valor' : 'fechar-codigo')}>
            Fechar caixa
            <small>precisa do PIN do gerente</small>
          </button>
        </section>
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
            Área do gerente
          </button>
        </p>
      )}
    </main>
  )
}
