// Leitor de código de barras pela câmera (etapa 6c).
// Abre a câmera de trás do celular em tela cheia e lê EAN-13 (etiqueta do Bip),
// EAN de fábrica, Code 128 e QR. Usa o leitor do próprio aparelho quando existe
// (Android/Chrome) e, se não, o leitor ZXing em WebAssembly (iPhone), servido
// pelo próprio app (sem CDN).
// - continuo = true: fica aberto para bipar várias peças; cada leitura chama
//   onCodigo e mostra o resultado (verde/vermelho). O mesmo código só é lido de
//   novo depois de 2 s (ou depois de outro código).
// - continuo = false: lê um código, chama onCodigo e fecha.
// O som (bip) fica com quem chama, para soar igual no leitor USB e na câmera.
import { useEffect, useRef, useState } from 'react'
import { useVoltar } from '@/lib/voltar'
import { CheckCircle2, Flashlight, FlashlightOff, Loader2, X, XCircle } from 'lucide-react'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { desbloquearSom } from '@/lib/bip'
import { cn } from '@/lib/utils'

export type ResultadoLeitura = { ok: boolean; mensagem: string }

type Detector = { detect: (fonte: HTMLVideoElement) => Promise<{ rawValue: string }[]> }

const FORMATOS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code']
const REPETIR_MS = 2000

// Cria o detector uma vez: nativo se o aparelho lê EAN-13; senão o ZXing (carregado só agora).
let detectorPronto: Promise<Detector> | null = null
function criarDetector(): Promise<Detector> {
  detectorPronto ??= (async () => {
    type Classe = { new (o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> }
    const Nativo = (globalThis as unknown as { BarcodeDetector?: Classe }).BarcodeDetector
    if (Nativo) {
      try {
        const suportados = await Nativo.getSupportedFormats()
        if (suportados.includes('ean_13')) return new Nativo({ formats: FORMATOS.filter((f) => suportados.includes(f)) })
      } catch {
        // cai no ZXing
      }
    }
    const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill')
    prepareZXingModule({
      overrides: { locateFile: (caminho: string, prefixo: string) => (caminho.endsWith('.wasm') ? wasmUrl : prefixo + caminho) },
    })
    return new BarcodeDetector({ formats: FORMATOS as never }) as unknown as Detector
  })()
  detectorPronto.catch(() => (detectorPronto = null))
  return detectorPronto
}

function mensagemCamera(err: unknown) {
  const nome = (err as { name?: string })?.name
  if (!window.isSecureContext) return 'A câmera só funciona no endereço seguro do Bip (https).'
  if (nome === 'NotAllowedError' || nome === 'SecurityError')
    return 'O acesso à câmera foi negado. Libere a câmera para este site nas configurações do navegador e tente de novo.'
  if (nome === 'NotFoundError' || nome === 'OverconstrainedError') return 'Não encontrei câmera neste aparelho.'
  if (nome === 'NotReadableError') return 'A câmera está sendo usada por outro aplicativo. Feche-o e tente de novo.'
  return 'Não consegui abrir a câmera.'
}

export default function LeitorCamera({
  titulo,
  continuo = false,
  onCodigo,
  onFechar,
}: {
  titulo: string
  continuo?: boolean
  onCodigo: (codigo: string) => Promise<ResultadoLeitura | void> | ResultadoLeitura | void
  onFechar: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [estado, setEstado] = useState<'abrindo' | 'lendo' | 'erro'>('abrindo')
  const [erro, setErro] = useState('')
  const [resultado, setResultado] = useState<ResultadoLeitura | null>(null)
  const [processando, setProcessando] = useState(false)
  const [lidos, setLidos] = useState(0)
  const [lanterna, setLanterna] = useState<boolean | null>(null) // null = aparelho sem lanterna
  const trilha = useRef<MediaStreamTrack | null>(null)
  const callback = useRef(onCodigo)
  const fechar = useRef(onFechar)
  useEffect(() => {
    callback.current = onCodigo
    fechar.current = onFechar
  })
  useVoltar(onFechar) // voltar do celular fecha a câmera

  useEffect(() => {
    desbloquearSom()
    let vivo = true
    let stream: MediaStream | null = null
    let timer = 0
    let ultimo = { codigo: '', quando: 0 }
    let ocupado = false

    async function iniciar() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'NotFoundError' })
        const [s, detector] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          }),
          criarDetector(),
        ])
        stream = s
        if (!vivo) return s.getTracks().forEach((t) => t.stop())
        const v = video.current!
        v.srcObject = s
        await v.play().catch(() => {})
        const t = s.getVideoTracks()[0]
        trilha.current = t
        const caps = (t.getCapabilities?.() ?? {}) as { torch?: boolean }
        if (caps.torch) setLanterna(false)
        setEstado('lendo')

        const ler = async () => {
          if (!vivo) return
          if (!ocupado && v.readyState >= 2) {
            try {
              const achados = await detector.detect(v)
              const codigo = achados.map((a) => a.rawValue.trim()).find(Boolean)
              const agora = Date.now()
              if (codigo && !(codigo === ultimo.codigo && agora - ultimo.quando < REPETIR_MS)) {
                ultimo = { codigo, quando: agora }
                ocupado = true
                setProcessando(true)
                try {
                  const r = await callback.current(codigo)
                  if (!vivo) return
                  if (!continuo) return fechar.current()
                  if (r) {
                    setResultado(r)
                    if (r.ok) setLidos((n) => n + 1)
                  }
                  ultimo = { codigo, quando: Date.now() }
                } finally {
                  ocupado = false
                  if (vivo) setProcessando(false)
                }
              }
            } catch {
              // quadro ruim: tenta no próximo
            }
          }
          timer = window.setTimeout(ler, 120)
        }
        void ler()
      } catch (err) {
        if (!vivo) return
        setErro(mensagemCamera(err))
        setEstado('erro')
      }
    }
    void iniciar()

    return () => {
      vivo = false
      window.clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
      trilha.current = null
    }
  }, [continuo])

  // Esc fecha (no PC com webcam)
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && fechar.current()
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [])

  async function alternarLanterna() {
    const t = trilha.current
    if (!t || lanterna == null) return
    try {
      await t.applyConstraints({ advanced: [{ torch: !lanterna } as MediaTrackConstraintSet] })
      setLanterna(!lanterna)
    } catch {
      setLanterna(null)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label={titulo}>
      <video ref={video} className="absolute inset-0 size-full object-cover" playsInline muted />

      {/* moldura: onde apontar */}
      {estado === 'lendo' && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className={cn('relative h-40 w-[82%] max-w-md rounded-2xl border-2 shadow-[0_0_0_100vmax_rgba(0,0,0,0.45)] transition-colors', processando ? 'border-amber-300' : resultado?.ok === false ? 'border-red-400' : 'border-white/90')}>
            <div className="absolute inset-x-4 top-1/2 h-0.5 -translate-y-1/2 animate-pulse bg-red-500/80" />
          </div>
        </div>
      )}

      {/* barra de cima */}
      <div className="relative z-10 flex items-center gap-2 bg-gradient-to-b from-black/70 to-transparent px-4 pt-[max(env(safe-area-inset-top),0.75rem)] pb-6">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{titulo}</p>
          <p className="truncate text-xs text-white/70">{continuo ? (lidos ? `${lidos} ${lidos === 1 ? 'peça' : 'peças'} nesta leitura` : 'Aponte para o código de barras da etiqueta') : 'Aponte para o código de barras'}</p>
        </div>
        {lanterna != null && (
          <button type="button" onClick={alternarLanterna} aria-label={lanterna ? 'Desligar lanterna' : 'Ligar lanterna'} className="grid size-11 place-items-center rounded-full bg-white/15 active:bg-white/25">
            {lanterna ? <FlashlightOff className="size-5" /> : <Flashlight className="size-5" />}
          </button>
        )}
        <button type="button" onClick={() => fechar.current()} aria-label="Fechar câmera" className="grid size-11 place-items-center rounded-full bg-white/15 active:bg-white/25">
          <X className="size-6" />
        </button>
      </div>

      <div className="flex-1" />

      {/* rodapé: resultado da última leitura */}
      <div className="relative z-10 space-y-3 bg-gradient-to-t from-black/80 to-transparent px-4 pt-10 pb-[max(env(safe-area-inset-bottom),1rem)]">
        {estado === 'abrindo' && (
          <p className="flex items-center justify-center gap-2 text-sm text-white/80">
            <Loader2 className="size-4 animate-spin" /> Abrindo a câmera…
          </p>
        )}
        {estado === 'erro' && <p className="rounded-xl bg-red-600/90 px-4 py-3 text-sm">{erro}</p>}
        {processando && (
          <p className="flex items-center justify-center gap-2 text-sm text-white/80">
            <Loader2 className="size-4 animate-spin" /> Conferindo…
          </p>
        )}
        {!processando && resultado && (
          <p className={cn('flex items-start gap-2 rounded-xl px-4 py-3 text-sm font-medium', resultado.ok ? 'bg-emerald-600/90' : 'bg-red-600/90')}>
            {resultado.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <XCircle className="mt-0.5 size-4 shrink-0" />}
            <span className="min-w-0 break-words">{resultado.mensagem}</span>
          </p>
        )}
        <button type="button" onClick={() => fechar.current()} className="h-12 w-full rounded-xl bg-white text-base font-semibold text-black active:bg-white/80">
          {continuo && lidos > 0 ? 'Pronto' : 'Fechar'}
        </button>
      </div>
    </div>
  )
}
