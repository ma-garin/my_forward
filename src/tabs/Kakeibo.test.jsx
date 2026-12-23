import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { loadLivingUnit, loadSummaryFixed, saveCards, DEFAULT_CARD_LIST } from '../utils/ccStorage'
import { saveSalaryMonth } from '../utils/finance'
import { monthlyBalance } from '../utils/monthly'
import { onToast } from '../utils/toast'
import { clearStickyState } from '../utils/useStickyState'
import Kakeibo from './Kakeibo'

const put = (key, v) => localStorage.setItem(key, JSON.stringify(v))
const putSalary = (map) => {
  put('cc_salary_override_by_ym', map)
  localStorage.setItem('cc_salary_override_migrated_v1', '1')
}
const buy = (id, amount, category, date, extra) =>
  ({ id, name: id, amount, category, spendType: '消費', date, ...extra })

// 12 月の請求: 食費 32,000（予算 5 週 × 10,000）＋ その他 8,000
const december = () => put('cc_var_jcb_2026-12', [
  buy('食料品', 32000, '食費', '2026-12-17'), buy('文具', 8000, 'その他', '2026-12-18'),
])
const RENT = { id: 'rent', label: '家賃', amount: 80000 }

// 見出しは分類名（生活費）と同じ文字のことがあるので、先に出てくるほうを取る
const cardOf = (title) => screen.getAllByText(title)[0].closest('.MuiCard-root')
const balance = () => screen.getByTestId('balance').textContent

let toasts
let offToast
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 10) })
  clearStickyState()
  saveCards(DEFAULT_CARD_LIST)
  toasts = []
  offToast = onToast((t) => toasts.push(t))
})
afterEach(() => { offToast(); vi.useRealTimers() })

describe('見出しの月', () => {
  it('見出しも中身も請求月で、入る利用日を添える', () => {
    december()
    render(<Kakeibo />)
    expect(screen.getByRole('button', { name: /年月を選択（現在: 2026年12月）/ })).toBeInTheDocument()
    expect(screen.getByText('12/16〜1/15 の利用分')).toBeInTheDocument()
    expect(within(cardOf('支出合計')).getByText('JCB').parentElement).toHaveTextContent('¥40,000')
  })

  it('締め日の前は 1 つ前の請求月が「今」', () => {
    vi.setSystemTime(new Date(2026, 11, 10))
    render(<Kakeibo />)
    expect(screen.getByText('11/16〜12/15 の利用分')).toBeInTheDocument()
  })

  it('家計の区切りのカードを変えると、月の区切りも変わる', () => {
    saveCards(DEFAULT_CARD_LIST.map((c) => ({ ...c, primary: c.id === 'smbc' })))
    vi.setSystemTime(new Date(2026, 11, 10))
    render(<Kakeibo />)
    expect(screen.getByText('12/1〜12/31 の利用分')).toBeInTheDocument()
  })

  it('支払い元が 1 つも無くても開ける', () => {
    saveCards([])
    render(<Kakeibo />)
    expect(screen.getByText('12/1〜12/31 の利用分')).toBeInTheDocument()
  })

  it('見ている月は、タブが作り直されても残る', async () => {
    const { unmount } = render(<Kakeibo />)
    await userEvent.click(screen.getByRole('button', { name: '前の月' }))
    unmount()
    render(<Kakeibo />)
    expect(screen.getByText('11/16〜12/15 の利用分')).toBeInTheDocument()
  })
})

describe('前の版から上げたときの知らせ', () => {
  const NOTE = /月の表示を、カードの請求月に統一しました/

  it('どの月に出るかを、上げた月で示し、閉じたら出さない', () => {
    localStorage.setItem('cc_month_label_note', '2026-10')
    const { unmount } = render(<Kakeibo />)
    expect(screen.getByText(NOTE)).toHaveTextContent('以前のバージョンで「10月」に表示されていた手取りとその他収入は、「9月」に表示されます')
    expect(screen.queryByText(/入力済みの賞与/)).toBeNull()
    fireEvent.click(within(screen.getByText(NOTE).parentElement).getByRole('button', { name: '閉じる' }))
    expect(screen.queryByText(NOTE)).toBeNull()
    unmount()
    render(<Kakeibo />)
    expect(screen.queryByText(NOTE)).toBeNull()
  })

  it('収入に数えるようになった賞与があれば、月と金額も出す', () => {
    localStorage.setItem('cc_month_label_note', '2026-12')
    // 6 月に入れてあっても、数えるのは 5 月（賞与の月の設定どおり）
    saveSalaryMonth('2026-06', { fixed: {}, bonusTakeHome: '300,000' })
    render(<Kakeibo />)
    expect(screen.getByText(/入力済みの賞与/)).toHaveTextContent('2026年5月 ¥300,000')
    expect(monthlyBalance('2026-05').bonus).toBe(300000)
  })

  it('ふだんは出さない', () => {
    render(<Kakeibo />)
    expect(screen.queryByText(NOTE)).toBeNull()
  })
})

describe('収支', () => {
  it('カードで払った食費を、生活費の予算でもう一度数えない', () => {
    december()
    putSalary({ '2026-12': '300000' })
    put('cc_summary_fixed', [RENT])
    render(<Kakeibo />)

    // 40,000（カード）＋ 80,000（家賃）＋ 18,000（予算の残り）
    expect(screen.getByTestId('expense-total')).toHaveTextContent('¥138,000')
    expect(balance()).toBe('¥162,000')
    expect(cardOf('収支サマリー')).toHaveTextContent('予算 50,000 − 使用 32,000')
    expect(cardOf('支出合計')).toHaveTextContent('予算 50,000（5週 × ¥10,000）− 使用 32,000')
  })

  it('収入 → 支出 → 収支 の順に並び、赤字は − で出す', () => {
    december()
    putSalary({ '2026-12': '50000' })
    render(<Kakeibo />)
    // 見出しの「収支サマリー」にも「収支」が入るので、題名を除いた並びで見る
    const labels = cardOf('収支サマリー').textContent.replace('収支サマリー', '').match(/^収入|(?<!その他)支出|収支/g)
    expect(labels).toEqual(['収入', '支出', '収支'])
    expect(balance()).toBe('−¥8,000')
  })

  it('その月に入る賞与を収入の行に出す', () => {
    putSalary({ '2026-11': '300000', '2026-12': '300000' })
    // 冬の賞与は既定で 11 月に入る
    saveSalaryMonth('2026-11', { bonusTakeHome: '450000' })
    render(<Kakeibo />)
    expect(within(cardOf('収支サマリー')).queryByText('賞与（手取り）')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '前の月' }))
    const card = cardOf('収支サマリー')
    expect(within(card).getByText('賞与（手取り）').parentElement).toHaveTextContent('¥450,000')
    expect(within(card).getByText('収入').parentElement).toHaveTextContent('¥750,000')
  })

  it('収入が無い月は赤字と決めつけず、入れ方を示す', () => {
    december()
    render(<Kakeibo />)
    const card = cardOf('収支サマリー')
    expect(card).toHaveTextContent('未入力')
    expect(card).toHaveTextContent('手取りを入力すると、収支を表示します')
    expect(screen.queryByTestId('balance')).toBeNull()
    expect(within(card).getByRole('button', { name: 'その他収入を追加' })).toBeInTheDocument()
  })

  it('下のカードで手取りを直すと、上の収支サマリーもその場で変わる', async () => {
    const user = userEvent.setup()
    december()
    putSalary({ '2026-12': '300000' })
    render(<Kakeibo />)
    expect(balance()).toBe('¥242,000')

    await user.click(within(cardOf('支出合計')).getByRole('textbox'))
    await user.click(await screen.findByRole('button', { name: 'C' }))
    for (const k of ['2', '00', '00', '0']) await user.click(screen.getByRole('button', { name: k }))
    await user.click(screen.getByRole('button', { name: '確認' }))
    await waitFor(() => expect(balance()).toBe('¥142,000'))
  })

  it('月間上限があれば予定と並べ、上限の中の生活費をもう一度引かない', () => {
    december()
    putSalary({ '2026-12': '300000' })
    put('cc_limit_jcb', 100000)
    render(<Kakeibo />)
    const row = within(cardOf('支出合計')).getByText('収支').parentElement
    expect(row).toHaveTextContent('収支¥200,000¥242,000')
    expect(within(cardOf('支出合計')).getByText('上限に含む')).toBeInTheDocument()
  })

  it('昔の金額の月は、昔の金額で数える', () => {
    put('cc_fixed_jcb', [{
      id: 'gym', name: 'ジム', amount: 8000, category: 'その他', recurrence: 'monthly',
      amountHistory: [{ until: '2026-11', amount: 5000 }],
    }])
    render(<Kakeibo />)
    expect(within(cardOf('支出合計')).getByText('JCB').parentElement).toHaveTextContent('¥8,000')
    fireEvent.click(screen.getByRole('button', { name: '前の月' }))
    expect(within(cardOf('支出合計')).getByText('JCB').parentElement).toHaveTextContent('¥5,000')
    expect(cardOf('カテゴリ別集計')).toHaveTextContent('¥5,000')
  })
})

describe('カード以外の固定費', () => {
  const HINT = '家賃・保険・奨学金など、カード以外の固定費を登録すると、収支に反映されます'

  it('給与が未入力でも、よくある項目から足せる', async () => {
    const user = userEvent.setup()
    render(<Kakeibo />)
    expect(screen.getByText(HINT)).toBeInTheDocument()

    // 項目を押すと、そのまま金額の電卓が開く
    await user.click(screen.getByRole('button', { name: '家賃' }))
    for (const k of ['8', '00', '00']) await user.click(await screen.findByRole('button', { name: k }))
    await user.click(screen.getByRole('button', { name: '確認' }))
    await user.click(await screen.findByRole('button', { name: '保存' }))

    expect(loadSummaryFixed()).toMatchObject([{ label: '家賃', amount: 80000 }])
    await waitFor(() => expect(screen.queryByText(HINT)).toBeNull())
    // 家賃 80,000 ＋ 生活費予算 50,000。収支サマリーも同じ支出になる
    expect(screen.getByTestId('expense-total')).toHaveTextContent('¥130,000')
    expect(within(cardOf('収支サマリー')).getByText('支出').parentElement).toHaveTextContent('¥130,000')
  })

  it('やめた月から先だけ消え、元に戻せる', async () => {
    const user = userEvent.setup()
    put('cc_summary_fixed', [RENT, { id: 'ins', label: '保険', amount: 3000 }])
    render(<Kakeibo />)
    await user.click(screen.getByRole('button', { name: '家賃 ¥80,000 を編集' }))
    await user.click(screen.getByRole('button', { name: '削除' }))
    await user.click(await screen.findByRole('button', { name: /以降を削除$/ }))
    // 引っ越す前の月の収支は変わらない
    expect(monthlyBalance('2026-11').fixed).toBe(83000)
    expect(monthlyBalance('2026-12').fixed).toBe(3000)

    act(() => toasts.at(-1).action.onClick())
    expect(monthlyBalance('2026-12').fixed).toBe(83000)
  })

  it('過去の月からも消したものも、元に戻せる', async () => {
    const user = userEvent.setup()
    put('cc_summary_fixed', [RENT, { id: 'ins', label: '保険', amount: 3000 }])
    render(<Kakeibo />)
    await user.click(screen.getByRole('button', { name: '家賃 ¥80,000 を編集' }))
    await user.click(screen.getByRole('button', { name: '削除' }))
    await user.click(await screen.findByRole('button', { name: '過去の月も含めて削除' }))
    expect(loadSummaryFixed().map((x) => x.id)).toEqual(['ins'])
    expect(toasts.at(-1).message).toBe('「家賃」を削除しました')

    act(() => toasts.at(-1).action.onClick())
    expect(loadSummaryFixed().map((x) => x.id)).toEqual(['rent', 'ins'])
    expect(await screen.findByRole('button', { name: '家賃 ¥80,000 を編集' })).toBeInTheDocument()
  })
})

describe('生活費', () => {
  it('請求月の使用額と予算は、収支サマリーと同じ数字になる', async () => {
    december()
    // 月末締めのカードで 1 月に払ったぶんは 1 月の請求。12 月には入れない
    put('cc_var_smbc_2027-01', [buy('年始', 5000, '食費', '2027-01-05')])
    render(<Kakeibo />)
    await userEvent.click(screen.getByRole('button', { name: '請求月' }))
    const card = cardOf('生活費')
    expect(card).toHaveTextContent('12月の請求分（12/16〜1/15）')
    expect(card).toHaveTextContent('使用 ¥32,000 ／ 予算 ¥50,000')
    expect(monthlyBalance('2026-12').living).toBe(18000)
  })

  it('週予算を直すと、生活費の残りも変わる', async () => {
    const user = userEvent.setup()
    december()
    render(<Kakeibo />)
    await user.click(within(cardOf('生活費')).getByRole('button', { name: '生活費の週予算を編集' }))
    await user.click(screen.getByLabelText('週予算（円）'))
    await user.click(await screen.findByRole('button', { name: 'C' }))
    for (const k of ['2', '00', '00']) await user.click(screen.getByRole('button', { name: k }))
    await user.click(screen.getByRole('button', { name: '確認' }))
    await user.click(await screen.findByRole('button', { name: '保存' }))
    expect(loadLivingUnit()).toBe(20000)
    expect(cardOf('収支サマリー')).toHaveTextContent('予算 100,000 − 使用 32,000')
  })
})

describe('支出トレンド', () => {
  it('返金を引いた、支出合計と同じ額を出す', async () => {
    put('cc_var_jcb_2026-12', [
      buy('買い物', 30000, 'その他', '2026-12-17'),
      buy('返品', 10000, 'その他', '2026-12-18', { sign: 1 }),
    ])
    render(<Kakeibo />)
    await screen.findByText('支出トレンド（6ヶ月）')
    expect(cardOf('支出トレンド（6ヶ月）')).toHaveTextContent('2.0万')
  })
})

describe('畳めるカード', () => {
  const header = (name) => screen.findByRole('button', { name })

  it('畳んだままでも結論が見出しに出て、開いた状態は残る', async () => {
    december()
    putSalary({ '2026-12': '300000' })
    put('cc_fixed_jcb', [{ id: 'net', name: '回線', amount: 5000, category: '通信費', recurrence: 'monthly' }])
    const { unmount } = render(<Kakeibo />)

    const diagnosis = await header(/家計診断 [A-D] \d+点/)
    expect(diagnosis).toHaveAttribute('aria-expanded', 'false')
    expect(await header('固定費の棚卸し 年 ¥60,000')).toHaveAttribute('aria-expanded', 'false')
    expect(await header(/2026年の振り返り 貯蓄率 \d+% ?1ヶ月分/)).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('貯蓄率')).toBeNull()

    await userEvent.click(diagnosis)
    expect(screen.getByText('貯蓄率')).toBeInTheDocument()
    unmount()
    render(<Kakeibo />)
    expect(await header(/家計診断 [A-D] \d+点/)).toHaveAttribute('aria-expanded', 'true')
  })

  it('値上げは、畳んでいても件数が見出しに出る', async () => {
    put('cc_fixed_jcb', [{
      id: 'v', name: '動画', amount: 1500, category: 'その他', recurrence: 'monthly',
      amountHistory: [{ until: '2026-11', amount: 1000 }],
    }])
    render(<Kakeibo />)
    expect(await header('固定費の棚卸し 値上げ 1件・年 ¥18,000')).toBeInTheDocument()
  })

  it('古い値上げはいつまでも出さない', async () => {
    put('cc_fixed_jcb', [{
      id: 'v', name: '動画', amount: 1500, category: 'その他', recurrence: 'monthly',
      amountHistory: [{ until: '2026-05', amount: 1000 }],
    }])
    render(<Kakeibo />)
    expect(await header('固定費の棚卸し 年 ¥18,000')).toBeInTheDocument()
  })

  it('年次の振り返りに未来の月を入れず、何ヶ月ぶんかを出す', async () => {
    vi.setSystemTime(new Date(2026, 9, 20))
    // 給与の見込みは先の月にも出るので、除かないと 12 ヶ月ぶん埋まる
    saveSalaryMonth('2026-09', { fixed: { shokunokyuu: 300000 } })
    put('cc_var_jcb_2026-09', [buy('a', 10000, 'その他', '2026-09-20')])
    put('cc_var_jcb_2026-10', [buy('b', 10000, 'その他', '2026-10-18')])
    render(<Kakeibo />)

    await userEvent.click(await header(/2026年の振り返り 貯蓄率 −?\d+% ?2ヶ月分/))
    expect(screen.getByText(/記録のある 2ヶ月分の集計/)).toBeInTheDocument()
    expect(screen.getAllByText('未到来')).toHaveLength(2)
    expect(screen.getAllByText('記録なし')).toHaveLength(8)
    expect(screen.getByRole('button', { name: '次の年' })).toBeDisabled()
  })
})
