import { readFileSync } from 'fs'
import { describe, it, expect } from 'vitest'

const html = readFileSync('index.html', 'utf-8')

describe('index.html', () => {
  it('2 本指での拡大を禁じない', () => {
    const viewport = /<meta name="viewport" content="([^"]+)"/.exec(html)[1]
    expect(viewport).not.toMatch(/user-scalable|maximum-scale/)
    expect(viewport).toContain('viewport-fit=cover')
  })

  it('同梱していないフォントを指定しない', () => {
    expect(html).not.toContain('Inter')
  })
})
