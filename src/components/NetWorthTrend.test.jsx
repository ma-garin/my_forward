import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import NetWorthTrend from './NetWorthTrend'

describe('純資産の推移の折れ線', () => {
  it('記録の抜けた月のぶんも、横の間隔を空ける', () => {
    const { container } = render(<NetWorthTrend history={[
      { ym: '2026-08', value: 0 }, { ym: '2026-09', value: 100 }, { ym: '2026-12', value: 200 },
    ]} />)
    // 8 月 → 9 月は全体の 1/4。点の順番で並べると 1/2 になる
    const xs = [...container.querySelector('path[fill="none"]').getAttribute('d').matchAll(/([\d.]+),/g)].map((m) => +m[1])
    expect(xs).toEqual([8, 79, 292])
  })

  it('年をまたぐときは年も出す', () => {
    render(<NetWorthTrend history={[{ ym: '2025-08', value: 1 }, { ym: '2026-08', value: 2 }]} />)
    expect(screen.getByText('推移（2025年8月〜2026年8月）')).toBeInTheDocument()
  })
})
