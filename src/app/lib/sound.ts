// Notification chime. The tone is synthesised with Web Audio so the app ships
// no audio file and no extra dependency. Browsers block audio until the page
// has seen a user gesture, so the context is created lazily and resumed on the
// first interaction.

const PREFERENCE_KEY = 'delivery-studio:notification-sounds'

let context: AudioContext | null = null

export function soundEnabled(): boolean {
  try {
    return window.localStorage.getItem(PREFERENCE_KEY) !== 'off'
  } catch {
    return true
  }
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(PREFERENCE_KEY, enabled ? 'on' : 'off')
  } catch {
    /* storage can be unavailable; the toggle still works for this session */
  }
}

function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!context) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    context = new Ctor()
  }
  return context
}

/** Two short notes, played once for each new unread conversation. */
export function playNotificationSound(): void {
  if (!soundEnabled()) return
  const ctx = audioContext()
  if (!ctx) return
  if (ctx.state === 'suspended') void ctx.resume()
  const start = ctx.currentTime
  for (const [index, frequency] of [880, 1174.66].entries()) {
    const at = start + index * 0.12
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(frequency, at)
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(0.14, at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.28)
    oscillator.connect(gain).connect(ctx.destination)
    oscillator.start(at)
    oscillator.stop(at + 0.3)
  }
}

if (typeof window !== 'undefined') {
  const unlock = () => {
    const ctx = audioContext()
    if (ctx && ctx.state === 'suspended') void ctx.resume()
  }
  window.addEventListener('pointerdown', unlock, { once: true })
  window.addEventListener('keydown', unlock, { once: true })
}
