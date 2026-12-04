// games/tetris/public/core.js
// Regras do Tetris, sem DOM nem rede (testável em Node): peças, rotação com
// "chutes" na parede, gravidade, linhas, pontos e linhas de lixo.
export const COLS = 10
export const ROWS = 20

// Cada peça: células da rotação 0 numa grade 4×4 (x, y). As outras rotações vêm de girar.
export const SHAPES = {
  I: [[0, 1], [1, 1], [2, 1], [3, 1]],
  O: [[1, 0], [2, 0], [1, 1], [2, 1]],
  T: [[1, 0], [0, 1], [1, 1], [2, 1]],
  S: [[1, 0], [2, 0], [0, 1], [1, 1]],
  Z: [[0, 0], [1, 0], [1, 1], [2, 1]],
  J: [[0, 0], [0, 1], [1, 1], [2, 1]],
  L: [[2, 0], [0, 1], [1, 1], [2, 1]],
}
export const TYPES = Object.keys(SHAPES)

/** Células (x, y) da peça na rotação `rot` (0–3), na grade 4×4. */
export function cellsOf(type, rot) {
  let cells = SHAPES[type]
  if (type === 'O') return cells
  const size = type === 'I' ? 4 : 3
  for (let r = 0; r < ((rot % 4) + 4) % 4; r++) {
    cells = cells.map(([x, y]) => [size - 1 - y, x]) // 90° no sentido horário
  }
  return cells
}

export const createBoard = () => Array.from({ length: ROWS }, () => Array(COLS).fill(0))

/** Sacola de 7: todas as peças saem antes de repetir. */
function nextFromBag(state) {
  if (!state.bag.length) {
    state.bag = [...TYPES]
    for (let i = state.bag.length - 1; i > 0; i--) {
      const j = Math.floor(state.rng() * (i + 1));
      [state.bag[i], state.bag[j]] = [state.bag[j], state.bag[i]]
    }
  }
  return state.bag.pop()
}

export function createGame({ startLevel = 1, rng = Math.random } = {}) {
  const state = {
    board: createBoard(), piece: null, next: null, bag: [], rng,
    score: 0, lines: 0, startLevel: Math.max(1, startLevel), over: false,
    fall: 0, lock: 0, // acumuladores de tempo (s)
  }
  state.next = nextFromBag(state)
  spawn(state)
  return state
}

export const levelOf = (s) => s.startLevel + Math.floor(s.lines / 10)
/** Segundos por linha de queda. */
export const gravity = (s) => Math.max(0.05, 0.9 * Math.pow(0.82, levelOf(s) - 1))

export function collides(board, type, rot, x, y) {
  for (const [cx, cy] of cellsOf(type, rot)) {
    const bx = x + cx, by = y + cy
    if (bx < 0 || bx >= COLS || by >= ROWS) return true
    if (by >= 0 && board[by][bx]) return true
  }
  return false
}

export function spawn(s) {
  const type = s.next
  s.next = nextFromBag(s)
  s.piece = { type, rot: 0, x: 3, y: type === 'I' ? -1 : 0 }
  s.fall = 0; s.lock = 0
  if (collides(s.board, type, 0, s.piece.x, s.piece.y)) { s.over = true; s.piece = null }
}

export function move(s, dx) {
  const p = s.piece
  if (!p || s.over || collides(s.board, p.type, p.rot, p.x + dx, p.y)) return false
  p.x += dx; s.lock = 0
  return true
}

/** dir = +1 horário, -1 anti-horário. Tenta empurrar a peça da parede/chão. */
export function rotate(s, dir = 1) {
  const p = s.piece
  if (!p || s.over || p.type === 'O') return false
  const rot = (p.rot + dir + 4) % 4
  for (const [kx, ky] of [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1]]) {
    if (!collides(s.board, p.type, rot, p.x + kx, p.y + ky)) {
      p.rot = rot; p.x += kx; p.y += ky; s.lock = 0
      return true
    }
  }
  return false
}

/** Desce uma linha. Devolve false se a peça já está no chão. */
export function stepDown(s) {
  const p = s.piece
  if (!p || s.over || collides(s.board, p.type, p.rot, p.x, p.y + 1)) return false
  p.y++; s.fall = 0
  return true
}

const LINE_POINTS = [0, 100, 300, 500, 800]

/** Trava a peça no tabuleiro, limpa linhas e chama a próxima. @returns {{cleared:number}} */
export function lockPiece(s) {
  const p = s.piece
  if (!p) return { cleared: 0 }
  for (const [cx, cy] of cellsOf(p.type, p.rot)) {
    const by = p.y + cy
    if (by < 0) { s.over = true; s.piece = null; return { cleared: 0 } }
    s.board[by][p.x + cx] = p.type
  }
  const kept = s.board.filter(row => row.some(c => !c))
  const cleared = ROWS - kept.length
  if (cleared) {
    s.score += LINE_POINTS[cleared] * levelOf(s)
    s.lines += cleared
    s.board = [...Array.from({ length: cleared }, () => Array(COLS).fill(0)), ...kept]
  }
  spawn(s)
  return { cleared }
}

export function hardDrop(s) {
  let rows = 0
  while (stepDown(s)) rows++
  s.score += rows * 2
  const r = lockPiece(s)
  return { rows, ...r }
}

/** Queda por tempo (e trava depois de uma folga). @returns {{locked:boolean, cleared:number}} */
export function tick(s, dt, soft = false) {
  const out = { locked: false, cleared: 0 }
  if (s.over || !s.piece) return out
  s.fall += dt
  const every = soft ? Math.min(0.04, gravity(s)) : gravity(s)
  while (s.fall >= every && s.piece) {
    s.fall -= every
    if (stepDown(s)) { if (soft) s.score += 1 }
    else break
  }
  const p = s.piece
  if (p && collides(s.board, p.type, p.rot, p.x, p.y + 1)) {
    s.lock += dt
    if (s.lock >= 0.5 || soft) {
      const r = lockPiece(s)
      out.locked = true; out.cleared = r.cleared
    }
  } else s.lock = 0
  return out
}

/** Linhas de lixo (um buraco) que entram por baixo. */
export function addGarbage(s, n) {
  if (s.over || n <= 0) return
  for (let i = 0; i < n; i++) {
    const hole = Math.floor(s.rng() * COLS)
    if (s.board[0].some(Boolean)) { s.over = true; s.piece = null; return }
    s.board.shift()
    s.board.push(Array.from({ length: COLS }, (_, c) => (c === hole ? 0 : 'X')))
  }
  const p = s.piece
  if (p && collides(s.board, p.type, p.rot, p.x, p.y)) p.y--
}

/** Linha de lixo enviada para cada limpeza (1 linha = 0, 2 = 1, 3 = 2, 4 = 4). */
export const garbageFor = (cleared) => (cleared >= 4 ? 4 : Math.max(0, cleared - 1))
