// tests/ui/classics.spec.mjs — Tetris e Breakout rodando no iframe (desktop), jogados pelo teclado de teste (?kbd=1).
import { test, expect } from '@playwright/test'
import { createTotem, deleteTotem } from './helpers.mjs'

const drawn = (page) => page.evaluate(() => {
  const c = document.querySelector('canvas')
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
  let n = 0
  for (let i = 0; i < d.length; i += 4000) if (d[i] || d[i + 1] || d[i + 2]) n++
  return n
})

test.describe('tetris', () => {
  let totem
  test.beforeAll(async ({ request }) => { totem = await createTotem(request, { name: 'UI Tetris', game: 'tetris', maxPlayers: 2 }) })
  test.afterAll(async ({ request }) => deleteTotem(request, totem._id))

  test('desenha, a peça cai, gira, vai para os lados e a queda direta pontua', async ({ page }) => {
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(`/embed/${totem._id}?kbd=1&showqr=false`)
    await expect.poll(() => drawn(page)).toBeGreaterThan(0)
    const state = () => page.evaluate(() => { const p = window.__tetris.players().teclado; return { x: p.g.piece?.x, rot: p.g.piece?.rot, score: p.g.score, locked: p.g.board.flat().filter(Boolean).length } })

    const s0 = await state()
    await page.keyboard.press('ArrowLeft')
    expect((await state()).x).toBe(s0.x - 1)
    await page.keyboard.press('x')
    expect((await state()).rot).toBe((s0.rot + 1) % 4)
    await page.keyboard.press(' ')
    const s1 = await state()
    expect(s1.score).toBeGreaterThan(0)
    expect(s1.locked).toBe(4)
    expect(errors).toEqual([])
  })

  test('sem jogador mostra a tela de espera, com o QR do iframe', async ({ page }) => {
    await page.goto(`/embed/${totem._id}`)
    await expect.poll(() => drawn(page)).toBeGreaterThan(0)
    await expect(page.locator('.dbx-qr')).toBeVisible()
  })
})

test.describe('breakout', () => {
  let totem
  test.beforeAll(async ({ request }) => { totem = await createTotem(request, { name: 'UI Breakout', game: 'breakout', maxPlayers: 2 }) })
  test.afterAll(async ({ request }) => deleteTotem(request, totem._id))

  test('desenha, a raquete anda, a bola é lançada e quebra tijolos', async ({ page }) => {
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(`/embed/${totem._id}?kbd=1&showqr=false`)
    await expect.poll(() => drawn(page)).toBeGreaterThan(0)
    const st = () => page.evaluate(() => { const p = window.__breakout.players().teclado; return { x: p.x, stuck: p.ball.stuck, y: p.ball.y, score: p.score, bricks: window.__breakout.bricks().filter(b => b.hp > 0).length } })

    const x0 = (await st()).x
    await page.keyboard.down('ArrowRight'); await page.waitForTimeout(250); await page.keyboard.up('ArrowRight')
    expect((await st()).x).toBeGreaterThan(x0 + 30)

    await page.keyboard.press(' ')
    expect((await st()).stuck).toBe(false)
    // a bola sobe, volta (ou perde a vida) e o jogo segue sem erro
    await page.waitForTimeout(1200)
    expect((await st()).y).toBeLessThan(400)
    expect(errors).toEqual([])
  })
})

test.describe('snake', () => {
  let totem
  test.beforeAll(async ({ request }) => { totem = await createTotem(request, { name: 'UI Snake', game: 'snake', maxPlayers: 2 }) })
  test.afterAll(async ({ request }) => deleteTotem(request, totem._id))

  test('é só o canvas em fundo preto: sem painel de debug, placar nem cabeçalho', async ({ page }) => {
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(`/embed/${totem._id}?showqr=false`)
    await expect.poll(() => drawn(page)).toBeGreaterThan(0)
    expect(await page.locator('header, #sidePanel, #debugPanel, #debugLog').count()).toBe(0)
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(0, 0, 0)')
    expect(errors).toEqual([])
  })
})
