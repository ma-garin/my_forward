import { beforeEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DEFAULT_CARD_LIST, saveCards, saveFixed, saveVar } from '../utils/ccStorage'
import MonthlyTrendCard from './MonthlyTrendCard'

const buy = (id, amount, date) => ({ id, name: id, amount, category: 'その他', spendType: '消費', date })
const show = async () => {
  render(<MonthlyTrendCard currentBillingYm="2026-12" rev={0} />)
  return (await screen.findByText('支出トレンド（6ヶ月）')).closest('.MuiCard-root')
}

beforeEach(() => {
  localStorage.clear()
  saveCards(DEFAULT_CARD_LIST)
  saveFixed('jcb', [{ id: 'n', name: 'N', amount: 1000, category: '遊興費', recurrence: 'monthly' }])
})

describe('支出トレンドの対象にする月', () => {
  it('固定費だけの月は記録なしとして、棒も前年比も出さない', async () => {
    saveVar('jcb', '2026-12', [buy('a', 50000, '2026-12-20')])
    const card = await show()
    expect(card).not.toHaveTextContent('前年の12月')
    expect(card).toHaveTextContent('去年の記録がある月に出ます')
    expect(card).toHaveTextContent('5.1万')
    expect(card).not.toHaveTextContent('1,000')
  })

  it('去年の同じ月に記録があれば比べる', async () => {
    saveVar('jcb', '2026-12', [buy('a', 50000, '2026-12-20')])
    saveVar('jcb', '2025-12', [buy('b', 33000, '2025-12-20')])
    expect(await show()).toHaveTextContent('前年の12月 ¥34,000+¥17,000（+50%）')
  })

  it('今月の記録がまだ無ければ比べない', async () => {
    saveVar('jcb', '2026-11', [buy('a', 50000, '2026-11-20')])
    saveVar('jcb', '2025-12', [buy('b', 33000, '2025-12-20')])
    expect(await show()).not.toHaveTextContent('前年の12月')
  })
})
