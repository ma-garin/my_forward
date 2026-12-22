import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DailyBarChart, VarExpenseTable } from './CCExpenseViews'

const buy = (id, amount, date, extra) =>
  ({ id, name: id, amount, category: '食費', spendType: '消費', date, ...extra })

afterEach(() => vi.useRealTimers())

describe('日別支出のグラフ', () => {
  it('朝 9 時より前でも、今日の棒が今日になる', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 8, 16, 7) })
    const { container } = render(<DailyBarChart varList={[buy('a', 100, '2026-09-15'), buy('b', 200, '2026-09-16')]} />)
    expect(container.querySelector('[data-today]')).toHaveAttribute('data-date', '2026-09-16')
  })

  it('返金を引いた額で描き、返金のほうが多い日と振替だけの日は出さない', () => {
    const { container } = render(<DailyBarChart varList={[
      buy('a', 5000, '2026-09-01'), buy('b', 2000, '2026-09-01', { sign: 1 }),
      buy('c', 1000, '2026-09-02', { sign: 1 }), buy('d', 9000, '2026-09-03', { transfer: true }),
    ]} />)
    expect([...container.querySelectorAll('[data-date]')].map((x) => x.dataset.date)).toEqual(['2026-09-01'])
    expect(screen.getByRole('img')).toHaveAccessibleName('日別支出のグラフ。支出があったのは1日、最大は9/1の¥3,000')
  })
})

it('金額が文字で入っていても、日別グラフで画面を落とさない', () => {
  const { container } = render(<DailyBarChart varList={[buy('a', '1000', '2026-09-01'), buy('b', 500, '2026-09-02')]} />)
  expect(container.querySelectorAll('[data-date]')).toHaveLength(2)
})

it('返金の行は印とマイナスの金額で見分けられる', () => {
  render(<VarExpenseTable onEdit={() => {}} onDelete={() => {}}
    varList={[buy('服', 5000, '2026-09-01'), buy('返品', 2000, '2026-09-02', { sign: 1 })]} />)
  const row = screen.getByRole('button', { name: /返品(?!を削除)/ })
  expect(row).toHaveTextContent('返金')
  expect(row).toHaveTextContent('−¥2,000累計 ¥3,000')
})
