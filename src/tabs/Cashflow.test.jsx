import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import ToastHost from '../components/ToastHost'
import { loadBilled, loadFixed, loadVar, saveCards, DEFAULT_CARD_LIST } from '../utils/ccStorage'
import { clearStickyState } from '../utils/useStickyState'
import Cashflow from './Cashflow'

const put = (key, v) => localStorage.setItem(key, JSON.stringify(v))
const buy = (id, amount, date, extra) =>
  ({ id, name: id, payee: '', amount, category: '食費', spendType: '消費', date, ...extra })
// 行の後ろに隠れている「◯◯を削除」も同じ名前を含むので、行のほうを取る
const rowOf = (scope, name) => {
  const found = scope.getAllByRole('button', { name }).filter((b) => !/を削除$/.test(b.getAttribute('aria-label') ?? ''))
  expect(found).toHaveLength(1)
  return found[0]
}
const button = (name) => rowOf(screen, name)
const total = () => screen.getByText(/^月合計/).nextSibling.textContent
const show = () => render(<><Cashflow /><ToastHost /></>)
// 行の後ろに隠れている「削除」を押す（スワイプして出したときと同じボタン）
const swipeDelete = (name) => {
  const row = button(name)
  fireEvent.click(within(row.parentElement.parentElement).getByRole('button', { name: /を削除$/ }))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 10) })
  clearStickyState()
  saveCards(DEFAULT_CARD_LIST)
  window.history.replaceState(null, '')
})
afterEach(() => vi.useRealTimers())

describe('一覧に出すもの', () => {
  it('使った日の月で集める（請求月がずれていても入る）', () => {
    // JCB は 15 日締め。12/3 は 11 月請求ぶんに、12/20 は 12 月請求ぶんに入っている
    put('cc_var_jcb_2026-11', [buy('昼食', 1000, '2026-12-03'), buy('先月', 9999, '2026-11-20')])
    put('cc_var_jcb_2026-12', [buy('夕食', 2000, '2026-12-20')])
    show()
    expect(screen.getByText('12/1〜12/31 に使ったもの')).toBeInTheDocument()
    expect(total()).toBe('¥3,000')
    expect(button(/昼食 · JCB/)).toHaveTextContent('累計 ¥1,000')
    expect(button(/夕食 · JCB/)).toHaveTextContent('累計 ¥3,000')
    expect(screen.queryByText(/先月/)).toBeNull()
  })

  it('支払日の無い固定費も、月の頭に出して合計に入れる', () => {
    put('cc_fixed_smbc', [
      { id: 'f1', name: 'ジム', amount: 8000, category: '遊興費' },
      { id: 'f2', name: '保険', amount: 3000, category: 'その他', day: 31 },
    ])
    put('cc_var_smbc_2026-12', [buy('昼食', 1000, '2026-12-01')])
    show()
    expect(total()).toBe('¥12,000')
    const text = document.body.textContent
    expect(text.indexOf('支払日未設定')).toBeGreaterThan(-1)
    expect(text.indexOf('支払日未設定')).toBeLessThan(text.indexOf('12/1（火）'))
    expect(screen.getByText('12/31（木）')).toBeInTheDocument()
  })

  it('値上げした固定費は、過去の月では前の金額で出す', () => {
    put('cc_fixed_jcb', [{ id: 'f1', name: 'Netflix', amount: 1590, category: '遊興費', day: 5, amountHistory: [{ until: '2026-11', amount: 990 }] }])
    show()
    expect(total()).toBe('¥1,590')
    fireEvent.click(button('前の月'))
    expect(total()).toBe('¥990')
  })

  it('返金は引き、振替は数えない', () => {
    put('cc_var_smbc_2026-12', [
      buy('服', 5000, '2026-12-01'), buy('返品', 2000, '2026-12-02', { sign: 1 }),
      buy('チャージ', 3000, '2026-12-03', { transfer: true, category: '交通費' }),
    ])
    show()
    expect(total()).toBe('¥3,000')
    expect(button(/返品/)).toHaveTextContent('−¥2,000')
  })

  it('何も無い月は、次にどうすればよいかを出す', () => {
    show()
    expect(screen.getByText(/12月に使った記録はまだありません/)).toBeInTheDocument()
    fireEvent.click(button('前の月を見る'))
    expect(button(/現在: 2026年11月/)).toBeInTheDocument()
  })
})

describe('直す', () => {
  it('振替の行を直しても、振替のまま合計に入らない', () => {
    put('cc_var_smbc_2026-12', [buy('チャージ', 3000, '2026-12-03', { transfer: true, category: '交通費' })])
    show()
    fireEvent.click(button(/チャージ/))
    fireEvent.change(screen.getByLabelText('項目名'), { target: { value: 'Suica チャージ' } })
    fireEvent.click(button('保存'))
    expect(loadVar('smbc', '2026-12')).toEqual([
      { ...buy('チャージ', 3000, '2026-12-03', { transfer: true, category: '交通費' }), name: 'Suica チャージ' },
    ])
    expect(total()).toBe('¥0')
  })

  it('固定費のカードを変えると、引き落とし済みの印も付いていく', () => {
    put('cc_fixed_jcb', [{ id: 'f1', name: 'Netflix', amount: 1590, category: '遊興費', day: 5 }])
    put('cc_billed_jcb_2026-11', ['f1'])
    show()
    fireEvent.click(button(/Netflix/))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'VISA' }))
    fireEvent.click(screen.getByLabelText('過去の月もすべて直す'))
    fireEvent.click(button('保存'))
    expect(loadFixed('jcb')).toEqual([])
    expect(loadFixed('smbc').map((x) => x.id)).toEqual(['f1'])
    // 一覧で見せるために付けた値は保存しない
    expect(Object.keys(loadFixed('smbc')[0]).filter((k) => /^_|date|notes|sub/.test(k))).toEqual([])
    expect(loadBilled('smbc', '2026-11')).toEqual(['f1'])
  })

  it('固定費のカードをこの月から変えると、済んだ月は元のカードに残る', () => {
    put('cc_fixed_jcb', [{ id: 'f1', name: 'Netflix', amount: 1590, category: '遊興費', day: 5 }])
    put('cc_billed_jcb_2026-11', ['f1'])
    put('cc_billed_jcb_2026-12', ['f1'])
    show()
    fireEvent.click(button(/Netflix/))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'VISA' }))
    fireEvent.click(button('保存'))

    expect(loadFixed('jcb')).toMatchObject([{ id: 'f1', endYm: '2026-11' }])
    const [moved, ...rest] = loadFixed('smbc')
    expect(rest).toEqual([])
    expect(moved).toMatchObject({ name: 'Netflix', amount: 1590, startYm: '2026-12' })
    expect(moved.id).not.toBe('f1')
    // 印は、移した月から先だけが付いていく
    expect(loadBilled('jcb', '2026-11')).toEqual(['f1'])
    expect(loadBilled('jcb', '2026-12')).toEqual([])
    expect(loadBilled('smbc', '2026-12')).toEqual([moved.id])
    expect(total()).toBe('¥1,590')
  })

  it('別の月の日付に直したら、どの月に入ったかを知らせて見に行ける', () => {
    put('cc_var_smbc_2026-12', [buy('昼食', 1000, '2026-12-03')])
    show()
    fireEvent.click(button(/昼食/))
    fireEvent.change(screen.getByLabelText('日付'), { target: { value: '2026-10-03' } })
    fireEvent.click(button('保存'))
    expect(screen.getByText('2026年10月の一覧に入れました')).toBeInTheDocument()
    fireEvent.click(button('見る'))
    expect(button(/現在: 2026年10月/)).toBeInTheDocument()
    expect(total()).toBe('¥1,000')
  })
})

describe('消す', () => {
  it('消すとすぐ消え、「元に戻す」で同じ場所に戻る', async () => {
    put('cc_var_smbc_2026-12', [buy('昼食', 1000, '2026-12-03'), buy('夕食', 2000, '2026-12-04')])
    show()
    swipeDelete(/昼食/)
    expect(screen.queryByRole('button', { name: /昼食/ })).toBeNull()
    expect(total()).toBe('¥2,000')
    fireEvent.click(await screen.findByRole('button', { name: '元に戻す' }))
    expect(button(/昼食/)).toBeInTheDocument()
    expect(total()).toBe('¥3,000')
  })

  it('スワイプしなくても、編集の画面から消せる', async () => {
    put('cc_var_smbc_2026-12', [buy('昼食', 1000, '2026-12-03')])
    show()
    fireEvent.click(button(/昼食/))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '削除' }))
    expect(loadVar('smbc', '2026-12')).toEqual([])
    expect(await screen.findByText('「昼食」を削除しました')).toBeInTheDocument()
  })

  it('固定費は、この月からやめるを選ぶと過去の月に残る', async () => {
    put('cc_fixed_smbc', [{ id: 'f1', name: 'ジム', amount: 8000, category: '遊興費', day: 5 }])
    show()
    swipeDelete(/ジム/)
    fireEvent.click(button('2026年12月からやめる'))
    await waitFor(() => expect(screen.queryByRole('button', { name: /ジム/ })).toBeNull())
    fireEvent.click(button('前の月を見る'))
    expect(total()).toBe('¥8,000')
  })
})

describe('月の移動', () => {
  it('離れた月から今月へ戻れ、作り直されても見ていた月のまま', () => {
    const first = show()
    fireEvent.click(button('前の月'))
    fireEvent.click(button('前の月'))
    first.unmount()
    show()
    expect(button(/現在: 2026年10月/)).toBeInTheDocument()
    fireEvent.click(button('今月へ'))
    expect(button(/現在: 2026年12月/)).toBeInTheDocument()
  })
})

describe('画面を移ってからの「元に戻す」', () => {
  beforeEach(() => {
    put('cc_var_smbc_2026-11', [buy('先月', 500, '2026-11-10')])
    put('cc_var_smbc_2026-12', [buy('昼食', 1000, '2026-12-05'), buy('夕食', 2000, '2026-12-06')])
    show()
  })

  it('別の月へ移っていても、見出しと中身は同じ月のまま', () => {
    swipeDelete(/昼食/)
    fireEvent.click(button('前の月'))
    fireEvent.click(button('元に戻す'))
    expect(screen.getByText('11/1〜11/30 に使ったもの')).toBeInTheDocument()
    expect(total()).toBe('¥500')
    fireEvent.click(button('次の月'))
    expect(total()).toBe('¥3,000')
  })

  it('検索で消し、検索を閉じてから戻しても、一覧と合計に戻る', async () => {
    fireEvent.click(button('支出を検索'))
    const s = screen.getByRole('dialog', { name: '支出を検索' })
    fireEvent.change(within(s).getByLabelText('検索する言葉'), { target: { value: '昼食' } })
    fireEvent.click(within(s).getByRole('button', { name: /昼食を削除$/ }))
    fireEvent.click(within(s).getByRole('button', { name: '戻る' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '支出を検索' })).toBeNull())
    expect(total()).toBe('¥2,000')
    fireEvent.click(button('元に戻す'))
    expect(total()).toBe('¥3,000')
  })
})

it('検索の中で直した内容が、閉じたあとの一覧に出る', async () => {
  put('cc_var_smbc_2026-12', [buy('昼食', 1000, '2026-12-03')])
  show()
  fireEvent.click(button('支出を検索'))
  const dialog = within(screen.getByRole('dialog', { name: '支出を検索' }))
  fireEvent.change(dialog.getByLabelText('検索する言葉'), { target: { value: '昼食' } })
  fireEvent.click(rowOf(dialog, /昼食/))
  fireEvent.change(screen.getByLabelText('項目名'), { target: { value: 'ランチ' } })
  fireEvent.click(button('保存'))
  await waitFor(() => expect(window.history.state).toEqual({ searchOpen: true }))
  await act(async () => { window.history.back() })
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '支出を検索' })).toBeNull())
  expect(button(/ランチ/)).toBeInTheDocument()
})
