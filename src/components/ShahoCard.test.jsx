import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import ShahoCard from './ShahoCard'
import { saveSalaryMonth } from '../utils/finance'
import { saveExtra } from '../utils/salaryHistory'

const slip = (month, totalPay) => ({
  type: 'salary', year: 2027, month, totalPay, takeHome: 0, health: 22440, pension: 41175,
})
const saveSim = (fixed) => saveSalaryMonth('2027-01', {
  fixed: { shokunokyuu: 420000, kenkouhoken: 22440, kouseinenkin: 41175, ...fixed }, overtime: 10, customUnit: '3100',
})
const show = () => render(<ShahoCard ym="2027-06" />)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2027, 5, 10))
})
afterEach(() => vi.useRealTimers())

describe('9月からの社会保険料のカード', () => {
  it('結論・根拠・条件を出し、月ごとに実績か見込みかを示す', () => {
    saveSim()
    saveExtra([slip(4, 471000), slip(5, 466000)])
    show()
    expect(screen.getByText('月 ¥4,275 増の見込み')).toBeInTheDocument()
    expect(screen.getByText(/年額 ¥51,300 増/)).toBeInTheDocument()
    expect(screen.getByText(/標準報酬月額 ¥440,000 → ¥470,000/)).toBeInTheDocument()
    expect(screen.getByText('6月の残業が 2.5 時間以内の場合は据え置き')).toBeInTheDocument()
    expect(screen.getAllByText('実績')).toHaveLength(2)
    expect(screen.getAllByText('見込み')).toHaveLength(1)
    expect(screen.getByText(/概算です。/)).toBeInTheDocument()
  })

  it('据え置きのときは、あと何時間まで残業できるかを出す', () => {
    saveSim()
    saveExtra([slip(4, 440000), slip(5, 440000)])
    show()
    expect(screen.getByText('据え置きの見込み')).toBeInTheDocument()
    // 1,365,000 − 880,000 = 485,000。(484,999 − 420,000) ÷ 3,100 = 20.9
    expect(screen.getByText('6月の残業が 20.5 時間を超えると等級が上がります')).toBeInTheDocument()
  })

  it('厚生年金が上限なら変わらないと言い、健康保険は含めていないと添える', () => {
    vi.setSystemTime(new Date(2026, 5, 10))
    saveSalaryMonth('2026-01', { fixed: { shokunokyuu: 800000, kenkouhoken: 40000, kouseinenkin: 59475 }, overtime: 0 })
    show()
    expect(screen.getByText('厚生年金は上限のため変更ありません')).toBeInTheDocument()
    expect(screen.getByText(/健康保険の増減は含めていません/)).toBeInTheDocument()
  })

  it('明細で読めなかった健康保険は、給与タブの額で計算したと添える', () => {
    saveSim()
    saveExtra([slip(4, 471000), slip(5, 466000)].map((s) => ({ ...s, health: null })))
    show()
    expect(screen.getByText('月 ¥4,275 増の見込み')).toBeInTheDocument()
    expect(screen.getByText(/^健康保険の控除額を明細から読み取れないため、給与タブの金額で計算しています。概算です。/)).toBeInTheDocument()
  })

  it('厚生年金の控除額が無ければ、それだけを出す', () => {
    show()
    expect(screen.getByText('厚生年金の控除額を入力すると、等級を計算できます')).toBeInTheDocument()
    expect(screen.queryByText(/見込み/)).toBeNull()
  })

  it('10〜3 月は出さない', () => {
    saveSim()
    vi.setSystemTime(new Date(2027, 9, 1))
    expect(show().container).toBeEmptyDOMElement()
  })
})
