import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { loadCategoryBudgets, loadVar } from '../utils/ccStorage'
import { onToast } from '../utils/toast'
import { CategoryBreakdown, CategoryChart, SpendTypeChart } from './CategoryViews'

const buy = (id, amount, category, extra) =>
  ({ id, name: id, amount, category, spendType: '消費', date: '2026-10-20', ...extra })
const LIST = [
  buy('肉', 5000, '食費'), buy('返品', 2000, '食費', { sign: 1 }),
  buy('洗剤', 1000, '日用品'), buy('チャージ', 9000, '交通費', { transfer: true }),
  buy('服の返品', 3000, '衣類', { sign: 1 }),
]
const button = (name) => screen.getByRole('button', { name })

describe('カテゴリ別グラフ', () => {
  it('返金は引き、返金が上回ったカテゴリは円に入れずマイナスで出す', () => {
    render(<CategoryChart fixedList={[{ id: 'f', name: 'スマホ', amount: 4000, category: '通信費' }]} varList={LIST} />)
    expect(screen.getByRole('img')).toHaveAccessibleName(
      'カテゴリ別の割合。合計 ¥5,000。通信費 ¥4,000（50%）、食費 ¥3,000（38%）、日用品 ¥1,000（13%）、衣類 −¥3,000（返金超過）')
    expect(screen.getByRole('img').querySelectorAll('path')).toHaveLength(3)
    expect(screen.queryByText('交通費')).toBeNull()
  })

  it('支出が残っていなくても、返金の分は一覧に出る', () => {
    render(<CategoryChart fixedList={[]} varList={[buy('返品', 3000, '衣類', { sign: 1 })]} />)
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('−¥3,000')).toBeInTheDocument()
  })
})

describe('消費分類', () => {
  it('返金はその分類から引く', () => {
    render(<SpendTypeChart varList={[
      buy('a', 5000, '食費'), buy('b', 2000, '食費', { sign: 1 }), buy('c', 1000, '遊興費', { spendType: '浪費' }),
    ]} />)
    expect(screen.getByRole('img')).toHaveAccessibleName(
      '消費分類の割合。消費 ¥3,000（75%）、投資 ¥0（0%）、浪費 ¥1,000（25%）')
  })
})

describe('カテゴリ別集計', () => {
  const show = (props) => {
    const onUpdate = vi.fn()
    render(<CategoryBreakdown fixedList={[]} varList={LIST} cardId="jcb" ym="2026-10" onUpdate={onUpdate} {...props} />)
    return onUpdate
  }
  beforeEach(() => localStorage.setItem('cc_var_jcb_2026-10', JSON.stringify(LIST)))

  it('返金を引いた額と、前の月との差を符号つきで出す', () => {
    show({ prevVarList: [buy('p', 4500, '食費', { date: '2026-09-20' })] })
    const row = button('食費の内訳を表示 ¥3,000')
    expect(row).toHaveTextContent('−¥1,500')
    expect(button('衣類の内訳を表示 −¥3,000')).toHaveTextContent('返金超過')
  })

  it('内訳の行を押すと編集でき、直していない印は残る', () => {
    const onUpdate = show({ varList: [...LIST, buy('Suica', 3000, '食費', { transfer: true })] })
    localStorage.setItem('cc_var_jcb_2026-10', JSON.stringify([buy('Suica', 3000, '食費', { transfer: true })]))
    fireEvent.click(button(/^食費の内訳/))
    fireEvent.click(within(screen.getByRole('dialog', { name: '食費の内訳' })).getByRole('button', { name: /Suica(?!.*を削除)/ }))
    fireEvent.change(screen.getByLabelText('項目名'), { target: { value: 'Suica チャージ' } })
    fireEvent.click(button('保存'))
    expect(loadVar('jcb', '2026-10')).toEqual([
      { ...buy('Suica', 3000, '食費', { transfer: true }), name: 'Suica チャージ', payee: '' },
    ])
    expect(onUpdate).toHaveBeenCalled()
  })

  it('内訳から消して、元に戻せる', () => {
    const toasts = []
    const off = onToast((t) => toasts.push(t))
    show()
    fireEvent.click(button(/^日用品の内訳/))
    fireEvent.click(button('洗剤を削除'))
    expect(loadVar('jcb', '2026-10').map((x) => x.id)).not.toContain('洗剤')
    expect(toasts[0].message).toBe('「洗剤」を削除しました')
    toasts[0].action.onClick()
    expect(loadVar('jcb', '2026-10').map((x) => x.id)).toContain('洗剤')
    off()
  })

  it('予算を入れると、返金を引いた額で消化率を出す', async () => {
    show()
    fireEvent.click(button('食費の月間予算を設定'))
    // 金額の欄が最初から開くので、電卓で 6,000 と打つ
    ;['6', '00', '0', '確認'].forEach((key) => fireEvent.click(button(key)))
    fireEvent.click(await screen.findByRole('button', { name: '保存' }))
    expect(loadCategoryBudgets()).toEqual({ 食費: 6000 })
    expect(screen.getByText('全カードで予算の50%')).toBeInTheDocument()
  })

  it('予算の割合は、カード 1 枚の画面でも全部の支払い元の合計で出す', () => {
    localStorage.setItem('cc_category_budgets', JSON.stringify({ 食費: 6000 }))
    localStorage.setItem('cc_var_smbc_2026-10', JSON.stringify([buy('外食', 1500, '食費')]))
    show()
    // JCB の 3,000 と VISA の 1,500
    expect(screen.getByText('全カードで予算の75%')).toBeInTheDocument()
    expect(button('食費の内訳を表示 ¥3,000')).toBeInTheDocument()
  })

  it('全カードの画面では、行の額と比べる', () => {
    localStorage.setItem('cc_category_budgets', JSON.stringify({ 食費: 6000 }))
    show({ cardId: 'all' })
    expect(screen.getByText('予算の50%')).toBeInTheDocument()
  })
})
