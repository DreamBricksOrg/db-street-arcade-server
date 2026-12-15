// Vagas do ping-pong: 2 assentos (0 = perto da câmera, 1 = longe). Assento sem humano = IA.
// Lógica pura, testada em tests/unit/pingpong-core.test.mjs.
export function createLobby() {
  const seats = [null, null]            // { pid, name }
  const seatOf = (pid) => seats.findIndex(s => s?.pid === pid)
  return {
    seats,
    seatOf,
    /** @returns {number|null} assento ocupado (ou o que já tinha); null se lotado */
    join(pid, name = '') {
      const have = seatOf(pid)
      if (have >= 0) { seats[have].name = name || seats[have].name; return have }
      const free = seats.findIndex(s => !s)
      if (free < 0) return null
      seats[free] = { pid, name }
      return free
    },
    /** @returns {number} assento liberado (−1 se o pid não estava) */
    leave(pid) { const i = seatOf(pid); if (i >= 0) seats[i] = null; return i },
    humans: () => seats.filter(Boolean).length,
    isHuman: (seat) => Boolean(seats[seat]),
  }
}
