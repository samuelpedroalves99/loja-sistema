// Escolher Gestão (gerente + PIN de 6 dígitos) ou Caixa (vendedora pelo código).
// Loja com mais de um caixa: na 1ª vez o aparelho escolhe qual (6f).
import { useState } from 'react'
import { ArrowLeft, BarChart3, ChevronRight, Loader2, LogOut, MonitorSmartphone, ScanLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import PinSeis from '@/componentes/PinSeis'
import TelaMarca from '@/componentes/TelaMarca'
import { useLoja } from '@/lib/caixa'
import { mensagemErro } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Chip, Mensagem } from '@/paginas/gestao/comum'

export default function EscolherAmbiente() {
  const { estado, entrarGestao, entrarCaixa, escolherCaixa, sairDaLoja } = useLoja()
  const [passo, setPasso] = useState<'escolher' | 'gestao' | 'caixa'>('escolher')
  const [gerente, setGerente] = useState('')
  const [pin, setPin] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  if (!estado) return null
  const caixas = estado.caixas ?? []
  const horario = estado.horario?.abre ? ` Funciona das ${estado.horario.abre} às ${estado.horario.fecha}.` : ''

  async function executar(op: () => Promise<void>) {
    setErro('')
    setEnviando(true)
    try {
      await op()
    } catch (e) {
      setErro(mensagemErro(e))
    } finally {
      setEnviando(false)
    }
  }

  const confirmarPin = (p: string) =>
    executar(async () => {
      const r = await entrarGestao(gerente, p)
      if (!r.ok) {
        setErro(r.mensagem ?? 'PIN incorreto.')
        setPin('')
      }
    })

  const Cartao = ({ icone: Icone, titulo, texto, onClick, desligado }: { icone: typeof BarChart3; titulo: string; texto: string; onClick: () => void; desligado?: boolean }) => (
    <button
      disabled={desligado || enviando}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-4 rounded-2xl border bg-card p-5 text-left shadow-xs transition-all',
        desligado ? 'cursor-not-allowed opacity-55' : 'hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md',
      )}
    >
      <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-secondary">
        <Icone className="size-6 text-primary" />
      </div>
      <div className="flex-1">
        <p className="font-semibold">{titulo}</p>
        <p className="text-sm text-muted-foreground">{texto}</p>
      </div>
      {!desligado && <ChevronRight className="size-5 text-muted-foreground" />}
    </button>
  )

  return (
    <TelaMarca>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{estado.empresa_nome}</h1>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <MonitorSmartphone className="size-4" /> {estado.aparelho_nome}
        </p>
      </div>

      {estado.travado && <Mensagem>Muitas tentativas erradas neste aparelho. Aguarde 15 minutos.</Mensagem>}

      {passo === 'escolher' ? (
        <div className="space-y-3">
          <Cartao icone={BarChart3} titulo="Gestão" texto="Resultados, produtos, equipe. Gerente com PIN." onClick={() => setPasso('gestao')} />
          <Cartao
            icone={ScanLine}
            titulo={estado.caixa ? `Caixa · ${estado.caixa.caixa_nome}` : 'Caixa'}
            texto={caixas.length === 0 ? 'Nenhum caixa cadastrado. O gerente cria em Caixas e aparelhos.' : `Vender, trocar e consultar. Vendedora pelo código.${horario}`}
            desligado={caixas.length === 0}
            onClick={() => (estado.caixa ? executar(entrarCaixa) : setPasso('caixa'))}
          />
          <Mensagem>{erro}</Mensagem>
        </div>
      ) : passo === 'caixa' ? (
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-sm font-medium">Qual caixa este aparelho vai usar?</p>
            <p className="text-xs text-muted-foreground">O aparelho lembra da escolha. Vendas e gaveta ficam nesse caixa.</p>
            <div className="grid gap-2">
              {caixas.map((c) => (
                <Button key={c.id} variant="outline" className="h-12 justify-start text-base" disabled={enviando} onClick={() => executar(() => escolherCaixa(c.id))}>
                  <ScanLine /> {c.nome}
                </Button>
              ))}
            </div>
          </div>
          {enviando && <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />}
          <Mensagem>{erro}</Mensagem>
          <Button variant="ghost" className="w-full" onClick={() => setPasso('escolher')}>
            <ArrowLeft /> Voltar
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-sm font-medium">Quem é você?</p>
            <div className="flex flex-wrap gap-2">
              {estado.gerentes.map((g) => (
                <Chip
                  key={g.id}
                  marcado={gerente === g.id}
                  onClick={() => {
                    setGerente(g.id)
                    setPin('')
                    setErro('')
                  }}
                >
                  {g.nome}
                </Chip>
              ))}
            </div>
          </div>
          {gerente && <PinSeis valor={pin} onChange={setPin} onCompleto={confirmarPin} desabilitado={enviando || estado.travado} />}
          {enviando && <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />}
          <Mensagem>{erro}</Mensagem>
          <Button
            variant="ghost"
            className="w-full"
            onClick={() => {
              setPasso('escolher')
              setGerente('')
              setPin('')
              setErro('')
            }}
          >
            <ArrowLeft /> Voltar
          </Button>
        </div>
      )}

      <button className="mx-auto flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground" onClick={() => sairDaLoja()}>
        <LogOut className="size-4" /> Sair do login da loja
      </button>
    </TelaMarca>
  )
}
