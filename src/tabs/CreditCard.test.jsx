import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import CreditCard from './CreditCard'
import ToastHost from '../components/ToastHost'
import {
  CARD_LIST, DEFAULT_CARD_LIST, loadFixed, loadVar, saveCards, saveFixed, saveLimit, saveVar, upsertFixedItem,
} from '../utils/ccStorage'
import { getCCTotal, fmt } from '../utils/finance'
import { clearStickyState } from '../utils/useStickyState'

// 2026-12-22（火）。JCB は 15 日締めなので今の請求月は 2026-12（12/16〜1/15）
const NOW = new Date(2026, 11, 22, 10, 0, 0)

const spend = (over = {}) => ({
  id: 'v1', name: '昼ごはん', payee: 'ローソン', amount: 800, category: '食費',
  spendType: '消費', date: '2026-12-20', ...over,
})

const draw = () => render(<><CreditCard /><ToastHost /></>)
const button = (name) => screen.getByRole('button', { name })
const openVar = () => fireEvent.click(button(/^変動費 \d+件/))
const monthShown = () => screen.getByRole('button', { name: /^年月を選択/ }).textContent
const save = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '保存' }))

/** 容量不足。prefix で始まるキーへの書き込みだけ失敗させる */
const failWrites = (prefix) => {
  const real = Storage.prototype.setItem
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(key, value) {
    if (key.startsWith(prefix)) throw new DOMException('full', 'QuotaExceededError')
    return real.call(this, key, value)
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  clearStickyState()
  saveCards(DEFAULT_CARD_LIST)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('保存先の請求月', () => {
  it('日付を別の請求月に直すと、その月へ移り、見に行ける', async () => {
    saveVar('jcb', '2026-12', [spend()])
    draw()
    openVar()
    fireEvent.click(screen.getByText('食費 · ローソン'))
    fireEvent.change(await screen.findByLabelText('日付'), { target: { value: '2026-11-20' } })
    save()

    expect(await screen.findByText('2026年11月分に登録しました')).toBeInTheDocument()
    expect(loadVar('jcb', '2026-12')).toEqual([])
    expect(loadVar('jcb', '2026-11').map((x) => x.id)).toEqual(['v1'])

    fireEvent.click(button('表示'))
    expect(monthShown()).toBe('2026年11月')
    expect(screen.getByText('食費 · ローソン')).toBeInTheDocument()
  })

  it('カードを変えると、どのカードのどの月に入ったかを言う', async () => {
    saveVar('jcb', '2026-12', [spend()])
    draw()
    openVar()
    fireEvent.click(screen.getByText('食費 · ローソン'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'VISA' }))
    save()
    fireEvent.click(await screen.findByRole('button', { name: '表示' }))
    expect(screen.getByText('VISA の 2026年12月分に登録しました')).toBeInTheDocument()
    expect(screen.getByText('三井住友VISAナンバーレスゴールド')).toBeInTheDocument()
    expect(loadVar('smbc', '2026-12').map((x) => x.id)).toEqual(['v1'])
  })

  it('見出しの＋から入れた支出も、日付で請求月が決まる', async () => {
    draw()
    fireEvent.click(button('変動費を追加'))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('項目名'), { target: { value: '本' } })
    fireEvent.change(dialog.getByLabelText('日付'), { target: { value: '2026-12-10' } })
    fireEvent.click(dialog.getByLabelText('金額'))
    const pad = within(await screen.findByRole('dialog', { name: '金額の入力' }))
    fireEvent.click(pad.getByRole('button', { name: '5' }))
    fireEvent.click(pad.getByRole('button', { name: '00' }))
    fireEvent.click(pad.getByRole('button', { name: '確認' }))
    fireEvent.click(dialog.getByRole('button', { name: '保存', hidden: true }))

    // 12/10 は 15 日締めの JCB では 11 月ぶん
    expect(await screen.findByText('2026年11月分に登録しました')).toBeInTheDocument()
    expect(loadVar('jcb', '2026-11')).toMatchObject([{ name: '本', amount: 500, date: '2026-12-10' }])
    expect(loadVar('jcb', '2026-12')).toEqual([])
  })

  it('朝 9 時前でも、追加画面の日付は端末の今日になる', async () => {
    vi.stubEnv('TZ', 'Asia/Tokyo')
    vi.setSystemTime(new Date('2026-12-16T00:30:00+09:00'))
    draw()
    fireEvent.click(button('変動費を追加'))
    expect(await screen.findByLabelText('日付')).toHaveValue('2026-12-16')
    vi.unstubAllEnvs()
  })
})

describe('削除', () => {
  it('変動費はすぐ消え、「元に戻す」で戻る', async () => {
    saveVar('jcb', '2026-12', [spend()])
    draw()
    openVar()
    fireEvent.click(screen.getByRole('button', { name: /を削除$/ }))

    expect(screen.queryByText('食費 · ローソン')).not.toBeInTheDocument()
    expect(loadVar('jcb', '2026-12')).toEqual([])
    fireEvent.click(await screen.findByRole('button', { name: '元に戻す' }))
    expect(screen.getByText('食費 · ローソン')).toBeInTheDocument()
    expect(loadVar('jcb', '2026-12')).toEqual([spend()])
  })

  it('固定費をこの月からやめても、過去の月には残る', async () => {
    saveFixed('jcb', [{ id: 'f1', name: '動画', amount: 1000, category: '遊興費' }])
    draw()
    fireEvent.click(button(/^固定費 1件/))
    fireEvent.click(screen.getByRole('button', { name: /を削除$/ }))
    fireEvent.click(await screen.findByRole('button', { name: '2026年12月以降を削除' }))

    expect(button(/^固定費 0件/)).toBeInTheDocument()
    expect(getCCTotal('jcb', '2026-11').fixed).toBe(1000)
    fireEvent.click(await screen.findByRole('button', { name: '元に戻す' }))
    expect(button(/^固定費 1件/)).toBeInTheDocument()
  })
})

it('支払い元を変えた月にやめても、前のカードで払った月は残る', async () => {
  saveFixed('jcb', [{ id: 'f1', name: '動画', amount: 1000, category: '遊興費' }])
  upsertFixedItem({ item: loadFixed('jcb')[0], fromCard: 'jcb', toCard: 'smbc', viewYm: '2026-12' })
  draw()
  fireEvent.click(button('VISA'))
  fireEvent.click(button(/^固定費 1件/))
  fireEvent.click(screen.getByRole('button', { name: /を削除$/ }))
  fireEvent.click(await screen.findByRole('button', { name: '2026年12月以降を削除' }))
  expect(getCCTotal('smbc', '2026-12').fixed).toBe(0)
  expect(getCCTotal('jcb', '2026-11').fixed).toBe(1000)
})

it('固定費の金額を直しても、過去の月の合計は変わらない', async () => {
  saveFixed('jcb', [{ id: 'f1', name: '動画', amount: 1000, category: '遊興費' }])
  draw()
  fireEvent.click(button(/^固定費 1件/))
  fireEvent.click(screen.getByText('動画'))
  const dialog = within(await screen.findByRole('dialog'))
  fireEvent.click(dialog.getByLabelText('金額'))
  const pad = within(await screen.findByRole('dialog', { name: '金額の入力' }))
  fireEvent.click(pad.getByRole('button', { name: 'C' }))
  fireEvent.click(pad.getByRole('button', { name: '9' }))
  fireEvent.click(pad.getByRole('button', { name: '00' }))
  fireEvent.click(pad.getByRole('button', { name: '確認' }))
  fireEvent.click(dialog.getByRole('button', { name: '保存', hidden: true }))

  expect(await screen.findByText('支出を更新しました')).toBeInTheDocument()
  expect(getCCTotal('jcb', '2026-12').fixed).toBe(900)
  expect(getCCTotal('jcb', '2026-11').fixed).toBe(1000)
})

describe('保存できなかったとき', () => {
  it('成功の知らせを出さず、支出も画面に残す', async () => {
    saveVar('jcb', '2026-12', [spend()])
    draw()
    openVar()
    failWrites('cc_var_')
    fireEvent.click(screen.getByRole('button', { name: /を削除$/ }))

    expect(await screen.findByText(/保存できませんでした/)).toBeInTheDocument()
    expect(screen.queryByText(/削除しました/)).not.toBeInTheDocument()
    expect(screen.getByText('食費 · ローソン')).toBeInTheDocument()
  })

  it('右下の＋から入れた支出を「記録しました」と言わない', async () => {
    draw()
    failWrites('cc_var_')
    fireEvent.click(button('支出を追加'))
    fireEvent.click(screen.getByRole('button', { name: '7' }))
    fireEvent.click(screen.getByRole('button', { name: '00' }))
    fireEvent.click(screen.getAllByRole('button', { name: '保存' })[0])

    expect(await screen.findByText(/保存できませんでした。端末の空き容量/)).toBeInTheDocument()
    expect(screen.queryByText('記録しました')).not.toBeInTheDocument()
    // 入力画面は開いたまま
    expect(screen.getByText('支出を追加')).toBeInTheDocument()
  })
})

describe('支払い元', () => {
  it('1 枚も無くても落ちず、追加のしかたを出す', () => {
    saveCards([])
    draw()
    expect(CARD_LIST).toEqual([])
    expect(screen.getByText('支払い元がありません')).toBeInTheDocument()
    expect(screen.getByText(/設定 → カード設定/)).toBeInTheDocument()
  })

  it('覚えていたカードが消えていたら、先頭のカードを出す', () => {
    const { unmount } = draw()
    fireEvent.click(button('VISA'))
    unmount()
    saveCards(DEFAULT_CARD_LIST.filter((c) => c.id !== 'smbc'))
    draw()
    expect(screen.getByText('JCBゴールド')).toBeInTheDocument()
  })
})

describe('変動費の見出し', () => {
  it('畳んだまま虫めがねを押すと、一覧が開いて検索欄にフォーカスが移る', () => {
    saveVar('jcb', '2026-12', [spend(), spend({ id: 'v2', payee: '丸善', category: '遊興費' })])
    draw()
    const header = button(/^変動費 2件/)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button('絞り込む'))

    expect(header).toHaveAttribute('aria-expanded', 'true')
    const field = screen.getByRole('textbox', { name: '変動費を絞り込む' })
    expect(field).toHaveFocus()
    fireEvent.change(field, { target: { value: '丸善' } })
    expect(screen.queryByText('食費 · ローソン')).not.toBeInTheDocument()
  })

  it('＋・並べ替えを押しても一覧は開かない', () => {
    draw()
    const header = button(/^変動費 0件/)
    fireEvent.click(button('変動費を追加'))
    fireEvent.click(screen.getByRole('button', { name: /^並び順を変更/, hidden: true }))
    expect(header).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('年間サマリー', () => {
  it('支出を消した・戻したぶんが合計に反映され、月の合計の和と一致する', async () => {
    saveFixed('jcb', [{ id: 'f1', name: '動画', amount: 1000, category: '遊興費', startYm: '2026-11' }])
    saveVar('jcb', '2026-12', [spend()])
    draw()
    const total = (n) => screen.findByRole('button', { name: `年間サマリー 2026年 合計 ¥${fmt(n)}` })
    await total(getCCTotal('jcb', '2026-11').total + getCCTotal('jcb', '2026-12').total)
    openVar()
    fireEvent.click(screen.getByRole('button', { name: /を削除$/ }))
    expect(await total(2000)).toBeInTheDocument()
  })

  it('まだ来ていない月の固定費は合計に入れない', async () => {
    vi.setSystemTime(new Date(2026, 1, 20))
    saveFixed('jcb', [{ id: 'f1', name: '動画', amount: 1000, category: '遊興費' }])
    draw()
    // 今の請求月は 2 月。1〜2 月ぶんだけ
    expect(await screen.findByRole('button', { name: '年間サマリー 2026年 合計 ¥2,000' })).toBeInTheDocument()
  })
})

describe('使用額サマリー', () => {
  it('1 日あたりの利用可能額を、根拠と一緒に出す', () => {
    saveLimit('jcb', '100000')
    saveVar('jcb', '2026-12', [spend({ amount: 4000 })])
    draw()
    // 残り 96,000 円 ÷ 24 日（12/22 → 1/15）
    expect(screen.getByText('1日あたりの利用可能額').nextSibling).toHaveTextContent('¥4,000')
    expect(screen.getByText('上限までの残額 ¥96,000 ÷ 締め日まで残り24日')).toBeInTheDocument()
    expect(screen.getByText('12/16〜1/15 の利用分')).toBeInTheDocument()
  })

  it('前月の記録をあとから足しても、先月比が古いまま残らない', async () => {
    saveVar('jcb', '2026-12', [spend(), spend({ id: 'v2', amount: 200, payee: '丸善' })])
    saveVar('jcb', '2026-11', [spend({ id: 'v0', amount: 500, date: '2026-11-20' })])
    draw()
    expect(button(/先月比 \+¥500/)).toBeInTheDocument()
    openVar()
    fireEvent.click(screen.getByText('食費 · 丸善'))
    fireEvent.change(await screen.findByLabelText('日付'), { target: { value: '2026-11-25' } })
    save()
    await waitFor(() => expect(button(/先月比 \+¥100/)).toBeInTheDocument())
  })

  it('記録の無いカードでは、どこから入れるかを示す', () => {
    draw()
    expect(screen.getByText(/JCB の記録はありません。右下の「＋」から/)).toBeInTheDocument()
  })
})

it('タブが作り直されても、見ていたカード・月・開いていた一覧が残る', () => {
  const { unmount } = draw()
  fireEvent.click(button('VISA'))
  fireEvent.click(button('前の月'))
  openVar()
  unmount()

  draw()
  expect(screen.getByText('三井住友VISAナンバーレスゴールド')).toBeInTheDocument()
  expect(monthShown()).toBe('2026年11月')
  expect(button(/^変動費 0件/)).toHaveAttribute('aria-expanded', 'true')
})

it('未確定の支出は、選んでいるカードに関係なく出す', () => {
  localStorage.setItem('cc_inbox', JSON.stringify([
    { id: 'd1', source: 'vpass', cardId: 'smbc', amount: 1200, at: NOW.getTime(), date: '2026-12-21', payee: 'ユニクロ' },
  ]))
  draw()
  expect(screen.getByText('JCBゴールド')).toBeInTheDocument()
  expect(screen.getByText('未確定の支出 1件')).toBeInTheDocument()
})

it('サブスクを固定費に登録するとき、変動費で記録済みの月と二重にしない', async () => {
  const netflix = (ym, day) => spend({ id: ym, name: '動画', payee: 'Netflix', amount: 1490, date: `${ym}-${day}` })
  for (const ym of ['2026-09', '2026-10', '2026-11', '2026-12']) saveVar('jcb', ym, [netflix(ym, '20')])
  draw()
  fireEvent.click(button('前の月'))
  fireEvent.click(button('固定費に登録'))
  expect(await screen.findByText('固定費に登録しました。2027年1月分から反映されます')).toBeInTheDocument()
  expect(loadFixed('jcb')).toMatchObject([{ payee: 'Netflix', amount: 1490, startYm: '2027-01' }])
  expect(getCCTotal('jcb', '2026-12').total).toBe(1490)
})

it('サブスクの提案を非表示にしても、元に戻せる', async () => {
  for (const ym of ['2026-10', '2026-11', '2026-12']) {
    saveVar('jcb', ym, [spend({ id: ym, name: '動画', payee: 'Netflix', amount: 1490, date: `${ym}-20` })])
  }
  draw()
  fireEvent.click(button('非表示'))
  expect(screen.queryByText('毎月の支払いが見つかりました')).not.toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: '元に戻す' }))
  expect(await screen.findByText('毎月の支払いが見つかりました')).toBeInTheDocument()
})

it('固定費の追加は、見ている月から始まる（済んだ月の合計を変えない）', async () => {
  draw()
  fireEvent.click(button('固定費を追加'))
  expect(await screen.findByLabelText('開始年月')).toHaveValue('2026-12')
})

it('月が未設定の固定費は、直せる・消せるように一覧の下に出す', async () => {
  saveFixed('jcb', [{ id: 'f1', name: '車検', amount: 80000, category: 'その他', recurrence: 'once' }])
  draw()
  fireEvent.click(button(/^固定費 0件・月が未設定 1件/))
  expect(screen.getByText(/^月が未設定/)).toBeInTheDocument()
  expect(getCCTotal('jcb', '2026-12').fixed).toBe(0)
  fireEvent.click(screen.getByText(/車検/))
  fireEvent.change(await screen.findByLabelText('対象月'), { target: { value: '2026-12' } })
  save()
  expect(getCCTotal('jcb', '2026-12').fixed).toBe(80000)
  await waitFor(() => expect(screen.queryByText(/^月が未設定/)).toBeNull())
  expect(loadFixed('jcb').map((x) => x.id)).toEqual(['f1'])
})
