import { beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import BudgetBreakdown from './BudgetBreakdown'
import { DEFAULT_CARD_LIST, loadLivingOverride, saveCards } from '../utils/ccStorage'

const draw = (props = {}) => render(
  <BudgetBreakdown cardId="jcb" ym="2026-12" limit={100000}
    fixedTotal={10000} varTotal={5000} livingTotal={3000} onLimitChange={() => true} {...props} />,
)
const typeAmount = (label, keys) => {
  fireEvent.click(screen.getByLabelText(label))
  keys.forEach((k) => fireEvent.click(screen.getByRole('button', { name: k })))
  fireEvent.click(screen.getByRole('button', { name: '確認' }))
}
const save = () => fireEvent.click(screen.getByRole('button', { name: '保存', hidden: true }))

beforeEach(() => saveCards(DEFAULT_CARD_LIST))

it('生活費の列は、家計の月の区切りに使うカードで出す（JCB と決めない）', () => {
  saveCards(DEFAULT_CARD_LIST.filter((c) => c.id !== 'jcb'))
  draw({ cardId: 'smbc' })
  expect(screen.getByText('残額（予定）')).toBeInTheDocument()
  expect(screen.getByText(/^生活費の予算は/)).toBeInTheDocument()
})

it('ほかのカードでは残額だけを出す', () => {
  draw({ cardId: 'smbc' })
  expect(screen.getByText('残額').nextSibling).toHaveTextContent('¥85,000')
  expect(screen.queryByText('生活費')).not.toBeInTheDocument()
})

it('上限を 0 にして保存すると、上限なしとして伝わる', () => {
  const onLimitChange = vi.fn(() => true)
  draw({ onLimitChange })
  fireEvent.click(screen.getByRole('button', { name: '上限と生活費の予算を編集' }))
  typeAmount('月間上限', ['C', '0'])
  save()
  expect(onLimitChange).toHaveBeenCalledWith(0)
})

it('上限を保存できなければ、編集欄を閉じない', () => {
  draw({ onLimitChange: () => false })
  fireEvent.click(screen.getByRole('button', { name: '上限と生活費の予算を編集' }))
  typeAmount('月間上限', ['C', '5', '00'])
  save()
  expect(screen.getByLabelText('月間上限')).toBeInTheDocument()
})

it('生活費の予算を手動で直し、自動に戻せる', () => {
  draw()
  const edit = () => fireEvent.click(screen.getByRole('button', { name: /編集$/, hidden: true }))
  edit()
  typeAmount('生活費の予算', ['C', '2', '00', '00'])
  save()
  expect(loadLivingOverride('2026-12')).toBe(20000)
  expect(screen.getByText('手動')).toBeInTheDocument()
  edit()
  fireEvent.click(screen.getByRole('button', { name: '自動に戻す', hidden: true }))
  save()
  expect(loadLivingOverride('2026-12')).toBeNull()
})
