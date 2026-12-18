/**
 * The ring of an incoming call — made with Web Audio, so there is no sound
 * file to ship or load.
 *
 * A phone-like pattern: two short two-tone bursts, then a pause, repeated
 * until stopped. Quiet enough not to startle, clear enough to hear across a
 * room. One ring at a time: a second call while one is ringing reuses it.
 *
 * Browsers only allow sound after the person has interacted with the page.
 * In a working app session they always have; if not, resume() fails quietly
 * and the card still shows — the call is never missed for lack of sound.
 *
 *   const stop = startRing()   // returns a function that stops it
 *   Settings → Notifications → "Ring for calls" turns it off (isCallRingOn).
 */
import { isCallRingOn } from '../../../hooks/useNotifications'

let ctx = null
let timer = null
let users = 0

function burst(at) {
  // Two tones together, like a phone line: 440 Hz and 480 Hz.
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0, at)
  gain.gain.linearRampToValueAtTime(0.12, at + 0.02)
  gain.gain.setValueAtTime(0.12, at + 0.38)
  gain.gain.linearRampToValueAtTime(0, at + 0.42)
  gain.connect(ctx.destination)
  for (const f of [440, 480]) {
    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.value = f
    o.connect(gain)
    o.start(at)
    o.stop(at + 0.45)
  }
}

function ringOnce() {
  if (!ctx) return
  const t = ctx.currentTime + 0.05
  burst(t)
  burst(t + 0.6)
}

export function startRing() {
  if (!isCallRingOn()) return () => {}
  try {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return () => {}
    if (!ctx) ctx = new AC()
    ctx.resume?.().catch(() => {})
    users++
    if (!timer) {
      ringOnce()
      timer = setInterval(ringOnce, 3000)
    }
  } catch { return () => {} }
  let stopped = false
  return () => {
    if (stopped) return
    stopped = true
    users = Math.max(0, users - 1)
    if (users === 0 && timer) { clearInterval(timer); timer = null }
  }
}
