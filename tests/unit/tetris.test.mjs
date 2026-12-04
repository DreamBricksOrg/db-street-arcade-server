import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COLS, ROWS, createGame, move, rotate, hardDrop, lockPiece, tick, addGarbage, garbageFor, cellsOf, levelOf, gravity, collides,
} from '../../games/tetris/public/core.js'

const seeded = () => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647 } }

test('sacola de 7: as 7 peças saem antes de repetir', () => {
  const g = createGame({ rng: seeded() })
  const seen = [g.piece.type, g.next]
  for (let i = 0; i < 5; i++) { hardDrop(g); seen.push(g.next) }
  assert.equal(new Set(seen.slice(0, 7)).size, 7)
})

test('toda peça tem 4 células e gira 4 vezes de volta ao começo', () => {
  for (const t of ['I', 'O', 'T', 'S', 'Z', 'J', 'L']) {
    assert.equal(cellsOf(t, 0).length, 4)
    assert.deepEqual(cellsOf(t, 4), cellsOf(t, 0), t)
  }
})

test('mover para na parede e girar empurra a peça para dentro', () => {
  const g = createGame({ rng: seeded() })
  g.piece = { type: 'I', rot: 0, x: 3, y: 5 }
  for (let i = 0; i < 20; i++) move(g, -1)
  assert.equal(collides(g.board, 'I', g.piece.rot, g.piece.x, g.piece.y), false)
  assert.equal(rotate(g, 1), true)
  assert.equal(collides(g.board, 'I', g.piece.rot, g.piece.x, g.piece.y), false)
})

test('queda direta trava no chão, soma 2 pontos por linha e chama a próxima', () => {
  const g = createGame({ rng: seeded() })
  const next = g.next
  const r = hardDrop(g)
  assert.ok(r.rows > 10)
  assert.equal(g.score, r.rows * 2)
  assert.equal(g.piece.type, next)
  assert.ok(g.board[ROWS - 1].some(Boolean))
})

test('linha completa some, vale 100 × nível e o tabuleiro desce', () => {
  const g = createGame({ rng: seeded() })
  g.board[ROWS - 1] = Array(COLS).fill('X').map((v, i) => (i < 4 ? 0 : v))   // falta um espaço de 4 (peça I)
  g.piece = { type: 'I', rot: 0, x: 0, y: ROWS - 2 }   // I deitada na linha ROWS-1
  const r = lockPiece(g)
  assert.equal(r.cleared, 1)
  assert.equal(g.score, 100)
  assert.equal(g.lines, 1)
  assert.equal(g.board[ROWS - 1].every(c => !c), true)
})

test('4 linhas de uma vez (tetris) = 800 e manda 4 de lixo', () => {
  const g = createGame({ rng: seeded() })
  for (let r = ROWS - 4; r < ROWS; r++) g.board[r] = Array(COLS).fill('X').map((v, i) => (i === 0 ? 0 : v))
  g.piece = { type: 'I', rot: 1, x: -2, y: ROWS - 4 }   // I em pé na coluna 0
  assert.equal(collides(g.board, 'I', 1, g.piece.x, g.piece.y), false)
  const r = lockPiece(g)
  assert.equal(r.cleared, 4)
  assert.equal(g.score, 800)
  assert.equal(garbageFor(4), 4)
  assert.equal(garbageFor(1), 0)
  assert.equal(garbageFor(2), 1)
})

test('linhas de lixo sobem o tabuleiro com um buraco e podem encerrar o jogo', () => {
  const g = createGame({ rng: seeded() })
  addGarbage(g, 2)
  const bottom = g.board[ROWS - 1]
  assert.equal(bottom.filter(c => !c).length, 1)
  assert.equal(g.over, false)
  addGarbage(g, ROWS)   // enche até o topo
  assert.equal(g.over, true)
})

test('gravidade acelera com o nível e o nível sobe a cada 10 linhas', () => {
  const g = createGame({ startLevel: 1 })
  const g1 = gravity(g)
  g.lines = 10
  assert.equal(levelOf(g), 2)
  assert.ok(gravity(g) < g1)
})

test('tick faz a peça cair sozinha e travar depois da folga no chão', () => {
  const g = createGame({ rng: seeded() })
  const y0 = g.piece.y
  tick(g, gravity(g) + 0.001)
  assert.equal(g.piece.y, y0 + 1)
  let locked = false
  for (let i = 0; i < 2000 && !locked; i++) locked = tick(g, 0.05).locked
  assert.equal(locked, true)
})

test('encher até o topo = fim de jogo', () => {
  const g = createGame({ rng: seeded() })
  for (let i = 0; i < 60 && !g.over; i++) hardDrop(g)
  assert.equal(g.over, true)
})
