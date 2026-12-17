// Lógica pura do controle por giroscópio (sem DOM, testável em Node).
//   - createAimer: ângulos do aparelho → ponteiro −1…1 relativo à calibração
//   - createSwingDetector: aceleração → batida { p: força 0…1, d: lado −1…1 }
//
// Empunhadura (igual ao gyro-cursor-demo): celular deitado, tela para cima, ponta de cima
// apontada para a tela, como um Wii Remote.
//   x (giro, alpha): varrer para a direita → +1      y (tom, beta): ponta sobe → −1 (y positivo = baixo)
//   r (rolagem, gamma): inclinar o pulso para a direita → +1

export const HALF_RANGE_DEG = 25   // graus do centro até a borda; menor = mais sensível
export const ROLL_RANGE_DEG = 60

const clamp = (v, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, v))
const round2 = (n) => Math.round(n * 100) / 100
/** Diferença angular normalizada para [−180, 180] (não salta ao cruzar 359°→0°). */
export const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180

export function createAimer({ halfRange = HALF_RANGE_DEG, rollRange = ROLL_RANGE_DEG, smoothing = 0.35 } = {}) {
  let zero = null
  let sx = 0, sy = 0, sr = 0
  return {
    get calibrated() { return zero !== null },
    /** A pose atual vira o centro. */
    calibrate(o) { zero = { alpha: o.alpha, beta: o.beta, gamma: o.gamma }; sx = sy = sr = 0 },
    /** @returns {{x:number,y:number,r:number}|null} null até calibrar */
    update(o) {
      if (!zero) return null
      const tx = clamp(-wrap(o.alpha - zero.alpha) / halfRange)
      const ty = clamp(-wrap(o.beta - zero.beta) / halfRange)
      const tr = clamp(wrap(o.gamma - zero.gamma) / rollRange)
      // passa-baixa: tira o tremor da mão sem atraso perceptível
      sx += smoothing * (tx - sx); sy += smoothing * (ty - sy); sr += smoothing * (tr - sr)
      return { x: round2(sx), y: round2(sy), r: round2(sr) }
    },
  }
}

/** Aceleração linear a partir de accelerationIncludingGravity (aparelhos sem `acceleration`). */
export function createGravityFilter(k = 0.9) {
  let g = null
  return (a) => {
    g = g ? { x: k * g.x + (1 - k) * a.x, y: k * g.y + (1 - k) * a.y, z: k * g.z + (1 - k) * a.z } : { ...a }
    return { x: a.x - g.x, y: a.y - g.y, z: a.z - g.z }
  }
}

/**
 * Uma batida = pico de aceleração linear acima do limiar. Abre quando passa de `threshold`,
 * acompanha o pico e fecha em `windowMs` (ou quando a aceleração cai à metade do pico).
 * Tremor de mão fica abaixo de ~3 m/s²; uma batida de raquete passa de 15.
 * @returns {(a:{x:number,y:number,z:number}, t:number) => ({p:number,d:number}|null)}
 */
export function createSwingDetector({ threshold = 14, maxPower = 40, windowMs = 90, gapMs = 250 } = {}) {
  let open = null          // { t0, peak, ax }
  let lastEmit = -Infinity
  return (a, t) => {
    const mag = Math.hypot(a.x, a.y, a.z)
    if (!open) {
      if (mag > threshold && t - lastEmit >= gapMs) open = { t0: t, peak: mag, ax: a.x }
      return null
    }
    if (mag > open.peak) { open.peak = mag; open.ax = a.x }
    if (t - open.t0 < windowMs && mag > open.peak * 0.5) return null
    const { peak, ax } = open
    open = null
    lastEmit = t
    return {
      p: round2(clamp(0.2 + (0.8 * (peak - threshold)) / (maxPower - threshold), 0, 1)),
      d: round2(clamp(ax / peak)),   // + = aceleração para a direita do celular
    }
  }
}
