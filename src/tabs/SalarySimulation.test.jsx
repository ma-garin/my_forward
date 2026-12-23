import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import SalarySimulation from './SalarySimulation'
import { getDataVersion } from '../utils/dataVersion'
import {
  loadSalaryMonth, salaryBreakdown, saveBonusCycleSettings, savePayMonthOffset, saveSalaryMonth,
} from '../utils/finance'
import { monthlyBalance } from '../utils/monthly'
import { onToast } from '../utils/toast'
import { clearStickyState } from '../utils/useStickyState'

const STORE = 'salary_simulation_monthly'
const FIXED = { shokunokyuu: 300000, kenkouhoken: 15000, kouseinenkin: 27450, jyuuminzei: 20000 }
const savedYms = () => Object.keys(JSON.parse(localStorage.getItem(STORE)).months).sort()

const goTo = (dir, times = 1) => {
  for (let i = 0; i < times; i++) fireEvent.click(screen.getByRole('button', { name: dir }))
}
const next = (times) => goTo('次の月', times)
const prev = (times) => goTo('前の月', times)
const startEditing = () => fireEvent.click(screen.getByRole('button', { name: '固定項目を編集' }))

/** 電卓で打つ。confirm: false なら確定せずに閉じる */
async function typeAmount(label, keys, { confirm = true } = {}) {
  fireEvent.click(screen.getByLabelText(label))
  await screen.findByRole('button', { name: '完了' })
  for (const k of keys) fireEvent.click(screen.getByRole('button', { name: k }))
  if (confirm) fireEvent.click(screen.getByRole('button', { name: '確認' }))
  else fireEvent.keyDown(screen.getByRole('button', { name: '完了' }), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('button', { name: '完了' })).toBeNull())
}

let toasts
let stopToast
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 9, 20)) // 締め日のあとなので 10 月から始まる
  clearStickyState()
  toasts = []
  stopToast = onToast((t) => toasts.push(t))
  saveSalaryMonth('2026-08', { fixed: FIXED, overtime: 0 })
})
afterEach(() => {
  stopToast()
  vi.useRealTimers()
})

describe('給与タブ: 見ただけでは保存しない', () => {
  it('開いて月を行き来しても、保存されている内容も版数も変わらない', () => {
    const before = localStorage.getItem(STORE)
    const version = getDataVersion()
    render(<SalarySimulation />)
    next(3)
    prev(5)
    expect(localStorage.getItem(STORE)).toBe(before)
    expect(getDataVersion()).toBe(version)
  })

  it('ドラムの自動の位置合わせでは保存せず、指で動かしたときだけ保存する', async () => {
    render(<SalarySimulation />)
    const drum = screen.getByRole('spinbutton', { name: '残業の時間' })
    Object.defineProperty(drum, 'clientHeight', { value: 108 })
    const scrollAndSettle = async (top) => {
      drum.scrollTop = top
      fireEvent.scroll(drum)
      await act(() => new Promise((r) => setTimeout(r, 200)))
    }
    // 開いてしばらく経ってから位置合わせが届いても、触っていなければ書かない
    await act(() => new Promise((r) => setTimeout(r, 650)))
    await scrollAndSettle(36 * 3)
    expect(savedYms()).toEqual(['2026-08'])

    fireEvent.touchStart(drum)
    await scrollAndSettle(36 * 12)
    expect(loadSalaryMonth('2026-10').overtime).toBe(12)
  })

  it('見ていた月は、タブが作り直されても残る', () => {
    const first = render(<SalarySimulation />)
    next(2)
    first.unmount()
    render(<SalarySimulation />)
    expect(screen.getByText('2026年12月の手取り（見込み）')).toBeInTheDocument()
  })
})

describe('給与タブ: 変えたらその場で保存する', () => {
  it('残業時間を変えると保存され、他のタブに反映される（版数が上がる）', () => {
    render(<SalarySimulation />)
    const version = getDataVersion()
    fireEvent.click(screen.getByRole('button', { name: '残業の時間を1時間増やす' }))
    expect(loadSalaryMonth('2026-10').overtime).toBe(1)
    expect(getDataVersion()).toBeGreaterThan(version)
  })

  it('固定項目は電卓で確定した時点で保存され、先の月にも引き継ぐ', async () => {
    render(<SalarySimulation />)
    startEditing()
    await typeAmount('基本給', ['C', '3', '2', '00', '00'])
    expect(loadSalaryMonth('2026-10').fixed.shokunokyuu).toBe(320000)
    expect(loadSalaryMonth('2027-03').fixed.shokunokyuu).toBe(320000)
    expect(loadSalaryMonth('2026-09').fixed.shokunokyuu).toBe(300000)
  })

  it('消して打ち直す途中でやめても 0 円にならない', async () => {
    render(<SalarySimulation />)
    startEditing()
    await typeAmount('基本給', ['C'], { confirm: false })
    expect(savedYms()).toEqual(['2026-08'])
    expect(loadSalaryMonth('2026-10').fixed.shokunokyuu).toBe(300000)
  })

  it('同じ額で確定しただけなら書かない', async () => {
    render(<SalarySimulation />)
    startEditing()
    await typeAmount('基本給', [])
    expect(savedYms()).toEqual(['2026-08'])
  })

  it('自分で足した項目を消しても、元に戻せる', () => {
    const items = [{ id: 'a', label: '出張手当', amount: 5000 }, { id: 'b', label: '調整', amount: 100 }]
    saveSalaryMonth('2026-10', { ...loadSalaryMonth('2026-10'), payItems: items })
    render(<SalarySimulation />)
    startEditing()
    fireEvent.click(screen.getByRole('button', { name: '出張手当を削除' }))
    expect(loadSalaryMonth('2026-10').payItems).toEqual([items[1]])
    act(() => toasts[0].action.onClick())
    expect(loadSalaryMonth('2026-10').payItems).toEqual(items)
    expect(screen.getByRole('button', { name: '出張手当を削除' })).toBeInTheDocument()
  })

  it('消して元に戻しても、もともと無かった先の月には付かない', () => {
    const allowance = [{ id: 'a', label: '出張手当', amount: 5000 }]
    const put = (ym, tokumei, payItems) =>
      saveSalaryMonth(ym, { ...loadSalaryMonth(ym), fixed: { ...FIXED, tokumei }, payItems })
    put('2026-10', 10000, allowance)
    put('2026-11', 0, [])
    render(<SalarySimulation />)
    startEditing()
    for (const name of ['特命手当を削除', '出張手当を削除']) {
      fireEvent.click(screen.getByRole('button', { name }))
      act(() => toasts.at(-1).action.onClick())
    }
    expect(loadSalaryMonth('2026-10')).toMatchObject({ fixed: { tokumei: 10000 }, payItems: allowance })
    expect(loadSalaryMonth('2026-11')).toMatchObject({ fixed: { tokumei: 0 }, payItems: [] })
  })

  it('支給の項目に税がかかるかどうかが見えて、切り替えられる', () => {
    saveSalaryMonth('2026-10', {
      ...loadSalaryMonth('2026-10'), payItems: [{ id: 'a', label: '資格手当', amount: 30000 }],
    })
    render(<SalarySimulation />)
    expect(screen.getByText('所得税・雇用保険の対象外として計算')).toBeInTheDocument()
    const takeHome = () => salaryBreakdown(loadSalaryMonth('2026-10'), '2026-10').takeHome
    const before = takeHome()

    startEditing()
    const check = screen.getByRole('checkbox', { name: '資格手当は所得税・雇用保険の対象' })
    expect(check).not.toBeChecked()
    fireEvent.click(check)
    expect(loadSalaryMonth('2026-10').payItems[0].taxable).toBe(true)
    expect(takeHome()).toBeLessThan(before)
    fireEvent.click(screen.getByRole('button', { name: '編集を終了' }))
    expect(screen.queryByText('所得税・雇用保険の対象外として計算')).toBeNull()
  })

  it('残業は時間と分のまま保存し、式と金額が合う', () => {
    saveSalaryMonth('2026-10', { ...loadSalaryMonth('2026-10'), overtime: 20 + 19 / 60, customUnit: '2000' })
    render(<SalarySimulation />)
    fireEvent.click(screen.getByRole('button', { name: '残業の分を1分増やす' }))
    expect(screen.getByText('¥2,000 × 20時間20分 = ¥40,666')).toBeInTheDocument()
  })

  it('項目名は入力欄を離れたときに保存し、空のままなら元の名前を残す', () => {
    saveSalaryMonth('2026-10', {
      ...loadSalaryMonth('2026-10'), dedItems: [{ id: 'a', label: '財形', amount: 5000 }],
    })
    render(<SalarySimulation />)
    startEditing()
    const name = screen.getByLabelText('項目名')
    fireEvent.change(name, { target: { value: '' } })
    fireEvent.blur(name)
    expect(name).toHaveValue('財形')
    fireEvent.change(name, { target: { value: '財形貯蓄' } })
    expect(loadSalaryMonth('2026-10').dedItems[0].label).toBe('財形')
    fireEvent.blur(name)
    expect(loadSalaryMonth('2026-10').dedItems[0].label).toBe('財形貯蓄')
  })
})

describe('給与タブ: 賞与', () => {
  it('賞与を数える月にだけ入力欄があり、入れると家計の収入に足される', async () => {
    render(<SalarySimulation />)
    expect(screen.queryByLabelText('賞与の手取り')).toBeNull()
    next() // 11 月（冬賞与の既定は前月）
    const before = monthlyBalance('2026-11').income
    await typeAmount('賞与の手取り', ['4', '5', '00', '00'])
    const after = monthlyBalance('2026-11')
    expect(after.bonus).toBe(450000)
    expect(after.income - before).toBe(450000)
    expect(monthlyBalance('2026-12').bonus).toBe(0)
    expect(screen.getByText('別途 冬賞与の手取り ¥450,000')).toBeInTheDocument()
  })

  it('数える月を当月に変更すると、入れた額ごと 12 月に移る', () => {
    saveSalaryMonth('2026-11', { ...loadSalaryMonth('2026-11'), bonusTakeHome: '450000' })
    render(<SalarySimulation />)
    next()
    fireEvent.click(screen.getByRole('button', { name: '12月（当月）' }))
    expect(monthlyBalance('2026-11').bonus).toBe(0)
    expect(monthlyBalance('2026-12').bonus).toBe(450000)
    fireEvent.click(screen.getByRole('button', { name: '12月を開く' }))
    expect(screen.getByLabelText('賞与の手取り')).toHaveValue('450,000')
  })

  it('数える月を変えたあとで 0 にすると、前の月に入れた額が収入に戻ってこない', async () => {
    saveSalaryMonth('2026-11', { ...loadSalaryMonth('2026-11'), bonusTakeHome: '450000' })
    saveBonusCycleSettings({ winter: 'current' })
    render(<SalarySimulation />)
    next(2)
    await typeAmount('賞与の手取り', ['C', '0'])
    expect(monthlyBalance('2026-12').bonus).toBe(0)
  })
})

describe('給与タブ: 税額表と支給月', () => {
  const NOTE = '2027年1月からの税額表で計算'
  const takeHomeShown = (label) =>
    within(screen.getByText(label).closest('.MuiCard-root')).getByRole('heading').textContent

  it('2027年1月の給与から新しい税額表になり、その根拠が出る', () => {
    render(<SalarySimulation />)
    next(2)
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(takeHomeShown('2026年12月の手取り（見込み）')).toBe('¥229,710')
    next()
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    expect(takeHomeShown('2027年1月の手取り（見込み）')).toBe('¥229,880')
  })

  it('翌月に受け取る人は、12 月の給与から新しい税額表になる', () => {
    savePayMonthOffset(1)
    render(<SalarySimulation />)
    next()
    expect(screen.queryByText(NOTE)).toBeNull()
    next()
    expect(screen.getByText(NOTE)).toBeInTheDocument()
    expect(takeHomeShown('2026年12月の手取り（見込み）')).toBe('¥229,880')
  })

  it('所得税を手で入れているときは、税額表の話を出さない', () => {
    saveSalaryMonth('2027-01', { fixed: { ...FIXED, shotokuOverride: 5000 }, overtime: 0 })
    render(<SalarySimulation />)
    next(3)
    expect(screen.queryByText(NOTE)).toBeNull()
  })
})

describe('給与タブ: 表示', () => {
  it('合計は計算側の内訳と一致する（自分で足した項目と残業を含む）', () => {
    const data = {
      ...loadSalaryMonth('2026-10'), overtime: 10.5,
      payItems: [{ id: 'a', label: '手当', amount: 7000 }], dedItems: [{ id: 'b', label: '財形', amount: 3000 }],
    }
    saveSalaryMonth('2026-10', data)
    render(<SalarySimulation />)
    const b = salaryBreakdown(data, '2026-10')
    const yen = (n) => `¥${n.toLocaleString('ja-JP')}`
    expect(screen.getByRole('heading', { name: yen(b.takeHome) })).toBeInTheDocument()
    expect(screen.getByText(`支給 ${yen(b.totalPay + 7000)} − 控除 ${yen(b.totalDed)}`)).toBeInTheDocument()
    expect(screen.getByText(/× 10時間30分 = /)).toBeInTheDocument()
  })

  it('残業単価は、どう決めた額かが分かる', () => {
    render(<SalarySimulation />)
    // 300,000 ÷ 154.8 × 1.25 = 2,422.48…
    expect(screen.getByText(/自動計算の ¥2,422 を使用しています/)).toBeInTheDocument()
    expect(screen.queryByText(/四捨五入なら/)).toBeNull()
  })

  it('切り捨てと四捨五入で単価が違うときだけ、四捨五入の額も出す', () => {
    // 301,000 ÷ 154.8 × 1.25 = 2,430.55…
    saveSalaryMonth('2026-10', { ...loadSalaryMonth('2026-10'), fixed: { ...FIXED, shokunokyuu: 301000 } })
    render(<SalarySimulation />)
    expect(screen.getByText(/自動計算の ¥2,430 .*四捨五入する会社の場合は ¥2,431 です/)).toBeInTheDocument()
  })

  it('給与が 0 円なら、何をすればよいかを出す', () => {
    localStorage.clear()
    render(<SalarySimulation />)
    expect(screen.getByText('給与設定で基本給を入力すると、手取りを計算します')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '基本給を入力' }))
    expect(screen.getByLabelText('基本給')).toBeInTheDocument()
  })
})
