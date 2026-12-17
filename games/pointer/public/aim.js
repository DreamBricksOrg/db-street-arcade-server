// Ponteiro por giroscópio (estilo Magic Remote): ângulos reais do celular → posição na tela.
// Pura (sem DOM) para testar em Node. O ponteiro segue para onde a PONTA do celular aponta,
// então girar o pulso (gamma) não mexe nele.

const rad = (d) => (d * Math.PI) / 180
const deg = (r) => (r * 180) / Math.PI
export const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180

/** Direção da ponta do celular: yaw = rumo (° a partir do norte, horário), pitch = elevação (°). */
export function pointing(alpha, beta) {
  const a = rad(alpha), b = rad(beta)
  const px = -Math.sin(a) * Math.cos(b), py = Math.cos(a) * Math.cos(b), pz = Math.sin(b)
  return { yaw: deg(Math.atan2(px, py)), pitch: deg(Math.asin(pz)) }
}

/**
 * @param widthDeg graus de giro para cruzar a largura da tela (a mesma escala vale na vertical)
 * @param smoothing 0 = sem suavizar; ~0.5 tira o tremor da mão sem atrasar
 */
export function createCursor({ widthDeg = 50, smoothing = 0.5 } = {}) {
  let ref = null, x = null, y = null
  return {
    /** A direção atual vira o centro da tela e o ponteiro vai para lá na hora (sem deslizar). */
    recenter() { ref = null; x = y = null },
    /** @returns {{x:number,y:number}} em pixels dentro de w×h */
    update(alpha, beta, w, h) {
      const p = pointing(alpha, beta)
      ref ??= p
      const ppd = w / widthDeg
      const tx = Math.min(w, Math.max(0, w / 2 + wrap180(p.yaw - ref.yaw) * ppd))
      const ty = Math.min(h, Math.max(0, h / 2 - (p.pitch - ref.pitch) * ppd))
      x = x === null ? tx : x + (1 - smoothing) * (tx - x)
      y = y === null ? ty : y + (1 - smoothing) * (ty - y)
      return { x, y }
    },
  }
}
