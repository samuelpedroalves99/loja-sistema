// Som do leitor (etapa 6c): o mesmo "bip" do leitor de código de barras da loja,
// gerado no próprio aparelho (Web Audio, sem arquivo de som). Também vibra no celular.
// - bipOk():   peça entrou (bip curto e agudo)
// - bipErro(): não entrou (dois toques graves)
// O navegador só libera som depois de um toque na tela: desbloquearSom() é chamado
// no toque que abre a câmera / que inclui a peça.

let contexto: AudioContext | null = null

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctx) return null
  contexto ??= new Ctx()
  if (contexto.state === 'suspended') void contexto.resume()
  return contexto
}

export function desbloquearSom() {
  audio()
}

function tom(ctx: AudioContext, freq: number, inicio: number, duracao: number, volume = 0.18) {
  const osc = ctx.createOscillator()
  const ganho = ctx.createGain()
  osc.type = 'square'
  osc.frequency.value = freq
  const t0 = ctx.currentTime + inicio
  // ataque e soltura curtinhos para não "estalar"
  ganho.gain.setValueAtTime(0, t0)
  ganho.gain.linearRampToValueAtTime(volume, t0 + 0.005)
  ganho.gain.setValueAtTime(volume, t0 + duracao - 0.01)
  ganho.gain.linearRampToValueAtTime(0, t0 + duracao)
  osc.connect(ganho).connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + duracao + 0.02)
}

function vibrar(padrao: number | number[]) {
  try {
    navigator.vibrate?.(padrao)
  } catch {
    // aparelho sem vibração
  }
}

export function bipOk() {
  const ctx = audio()
  if (ctx) tom(ctx, 2700, 0, 0.09)
  vibrar(40)
}

export function bipErro() {
  const ctx = audio()
  if (ctx) {
    tom(ctx, 330, 0, 0.14, 0.22)
    tom(ctx, 250, 0.2, 0.22, 0.22)
  }
  vibrar([80, 60, 120])
}
