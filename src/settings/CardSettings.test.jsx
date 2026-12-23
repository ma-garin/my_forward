import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { saveAccounts } from '../utils/accounts'
import { CARD_LIST, CARDS, DEFAULT_CARD_LIST, loadCards, loadVar, primaryCard, saveCards } from '../utils/ccStorage'
import { onToast } from '../utils/toast'
import CardSettings from './CardSettings'

const [JCB, SMBC] = DEFAULT_CARD_LIST
const put = (key, v) => localStorage.setItem(key, JSON.stringify(v))
const buy = (id, date) => ({ id, name: id, amount: 1000, category: 'その他', spendType: '消費', date })

let toasts
let offToast
beforeEach(() => {
  saveCards(DEFAULT_CARD_LIST)
  toasts = []
  offToast = onToast((t) => toasts.push(t))
})
afterEach(() => { offToast(); vi.restoreAllMocks() })

const click = (name) => userEvent.click(screen.getByRole('button', { name }))
const edit = (card) => click(`${card.name} を編集`)
const choose = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('締め日の変更', () => {
  // 15 日締めなので、11/5 は 10 月請求・11/20 は 11 月請求
  beforeEach(() => {
    put('cc_var_jcb_2026-10', [buy('a', '2026-10-20'), buy('b', '2026-11-05')])
    put('cc_var_jcb_2026-11', [buy('c', '2026-11-20')])
  })

  it('動く件数を確かめてから、記録を新しい請求月へ移す', async () => {
    render(<CardSettings />)
    await edit(JCB)
    choose('締め日', '0')
    await click('保存')
    expect(await screen.findByText('1 件の請求月が変わります')).toBeInTheDocument()
    expect(CARDS.jcb.cutoffDay).toBe(15)

    await click('締め日を変更')
    expect(CARDS.jcb.cutoffDay).toBe(0)
    expect(loadVar('jcb', '2026-10').map((x) => x.id)).toEqual(['a'])
    expect(loadVar('jcb', '2026-11').map((x) => x.id)).toEqual(['b', 'c'])
    expect(toasts.at(-1).message).toBe('1 件を新しい請求月に移しました')
  })

  it('確認で戻れば、何も変わらない', async () => {
    render(<CardSettings />)
    await edit(JCB)
    choose('締め日', '0')
    await click('保存')
    await click('戻る')
    expect(CARDS.jcb.cutoffDay).toBe(15)
    expect(loadVar('jcb', '2026-10')).toHaveLength(2)
  })

  it('記録を移せなかったら、締め日も元のまま', async () => {
    render(<CardSettings />)
    await edit(JCB)
    choose('締め日', '0')
    await click('保存')
    const write = Storage.prototype.setItem
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key.startsWith('cc_var_')) throw new Error('QuotaExceeded')
      write.call(this, key, value)
    })
    await click('締め日を変更')
    expect(loadCards().find((c) => c.id === 'jcb').cutoffDay).toBe(15)
    expect(loadVar('jcb', '2026-10')).toHaveLength(2)
  })

  it('動く記録が無ければ、確認を挟まずに保存する', async () => {
    render(<CardSettings />)
    await edit(SMBC)
    choose('締め日', '10')
    await click('保存')
    expect(CARDS.smbc.cutoffDay).toBe(10)
  })
})

describe('日付の選択肢', () => {
  it('締め日も支払日も 1〜28 日と月末だけ', async () => {
    render(<CardSettings />)
    await edit(JCB)
    for (const label of ['締め日', '支払日（翌月）']) {
      const options = within(screen.getByLabelText(label)).getAllByRole('option').map((o) => o.textContent)
      expect(options).toHaveLength(29)
      expect(options.slice(-2)).toEqual(['28日', '月末'])
    }
  })

  it('29〜31 日払いで入れてあったカードは、月末として開く', async () => {
    saveCards(DEFAULT_CARD_LIST.map((c) => (c.id === 'jcb' ? { ...c, paymentDay: 30 } : c)))
    render(<CardSettings />)
    await edit(JCB)
    expect(screen.getByLabelText('支払日（翌月）')).toHaveDisplayValue('月末')
  })
})

describe('家計の月の区切り', () => {
  it('ほかのカードを選ぶと、前のカードの印は外れて 1 枚だけになる', async () => {
    saveCards(DEFAULT_CARD_LIST.map((c) => (c.id === 'jcb' ? { ...c, primary: true } : c)))
    render(<CardSettings />)
    await edit(SMBC)
    await userEvent.click(screen.getByRole('checkbox', { name: '家計の月の区切りに使う' }))
    await click('保存')
    expect(CARD_LIST.filter((c) => c.primary).map((c) => c.id)).toEqual(['smbc'])
    expect(primaryCard().id).toBe('smbc')
  })

  it('今使っているカードでは外せない（どれで区切るか決まらなくなる）', async () => {
    render(<CardSettings />)
    await edit(JCB)
    const sw = screen.getByRole('checkbox', { name: '家計の月の区切りに使う' })
    expect(sw).toBeChecked()
    expect(sw).toBeDisabled()
  })
})

describe('引き落とし口座', () => {
  it('口座が無ければ、足し方を案内する', async () => {
    render(<CardSettings />)
    await edit(JCB)
    expect(screen.getByText('家計タブの資産で口座を追加すると選択できます')).toBeInTheDocument()
  })

  it('選んで保存し、指定なしに戻せる', async () => {
    saveAccounts([{ id: 'a', name: 'みずほ', balance: 1 }])
    render(<CardSettings />)
    await edit(JCB)
    choose('引き落とし口座', 'a')
    await click('保存')
    expect(CARDS.jcb.accountId).toBe('a')

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await edit(JCB)
    choose('引き落とし口座', '')
    await click('保存')
    expect(CARDS.jcb).not.toHaveProperty('accountId')
  })
})

describe('そのほかの属性', () => {
  it('残高払いをやめられる。画面に無い属性は残る', async () => {
    const paypay = CARDS.paypay
    render(<CardSettings />)
    await edit(paypay)
    await userEvent.click(screen.getByRole('checkbox', { name: '残高払い・現金' }))
    await click('保存')
    expect(CARDS.paypay).toEqual({
      id: 'paypay', name: 'PayPay', shortName: 'PayPay', color: paypay.color,
      cutoffDay: 0, paymentDay: 10, androidPackage: paypay.androidPackage,
    })
  })
})

describe('カードの削除', () => {
  it('最後の 1 枚は消せない', () => {
    saveCards([JCB])
    render(<CardSettings />)
    expect(screen.getByRole('button', { name: `${JCB.name} を削除` })).toBeDisabled()
    expect(screen.getByText(/最後の 1 枚は削除できません/)).toBeInTheDocument()
  })

  it('記録があれば、件数を見せて確かめる', async () => {
    put('cc_fixed_jcb', [{ id: 'f', name: 'Netflix', amount: 1000 }])
    put('cc_var_jcb_2026-10', [buy('a', '2026-10-20'), buy('b', '2026-11-05')])
    put('cc_var_jcb_2026-11', [buy('c', '2026-11-20')])
    render(<CardSettings />)
    await click(`${JCB.name} を削除`)
    expect(screen.getByRole('alert')).toHaveTextContent('固定費 1 件・変動費 3 件の記録があります')
    expect(CARDS.jcb).toBeDefined()
    await click('削除する')
    expect(CARDS.jcb).toBeUndefined()
  })

  it('消したカードは元に戻せる', async () => {
    render(<CardSettings />)
    await click(`${SMBC.name} を削除`)
    expect(CARDS.smbc).toBeUndefined()
    act(() => toasts.at(-1).action.onClick())
    expect(loadCards()).toEqual(DEFAULT_CARD_LIST)
    expect(screen.getByText(SMBC.name)).toBeInTheDocument()
  })
})
