import { describe, it, expect, beforeEach } from 'vitest'
import { payeeKey, recentNames, recentPayees, suggestFromPayee } from './payeeMemory'
import { saveVar } from './ccStorage'
import { currentBillingYm, addMonth } from './finance'
import { ymOfDate } from './date'

beforeEach(() => localStorage.clear())

const NOW_YM = () => currentBillingYm(15)

const put = (ym, list) => saveVar('jcb', ym, list.map((x, i) => ({
  id: `v${i}`, amount: 1000, spendType: '消費', ...x,
})))

describe('支払先の表記を均す', () => {
  it('半角カナと全角英数を吸収する', () => {
    expect(payeeKey('ｾﾌﾞﾝ-ｲﾚﾌﾞﾝ')).toBe(payeeKey('セブンイレブン'))
    expect(payeeKey('ＡＭＡＺＯＮ')).toBe(payeeKey('amazon'))
  })

  it('空白と区切り記号を落とす', () => {
    expect(payeeKey(' スシロー　渋谷 ')).toBe(payeeKey('スシロー渋谷'))
    expect(payeeKey('AMAZON.CO.JP')).toBe(payeeKey('amazon co jp'))
  })

  it('長音は残す（語の一部なので消すと別物になる）', () => {
    expect(payeeKey('コーヒー')).not.toBe(payeeKey('コヒ'))
  })

  it('空のときは空を返す', () => {
    expect(payeeKey('')).toBe('')
    expect(payeeKey(undefined)).toBe('')
  })
})

describe('過去の登録から思い出す', () => {
  it('同じ支払先の項目名・分類・消費分類を返す', () => {
    put(NOW_YM(), [{ payee: 'スシロー', name: '昼食', category: '食費', spendType: '浪費', date: '2026-09-01' }])
    expect(suggestFromPayee('スシロー')).toMatchObject({
      name: '昼食', category: '食費', spendType: '浪費',
    })
  })

  it('通知の半角カナ表記でも当たる', () => {
    put(NOW_YM(), [{ payee: 'セブンイレブン', name: '昼食', category: '食費', date: '2026-09-01' }])
    expect(suggestFromPayee('ｾﾌﾞﾝ-ｲﾚﾌﾞﾝ')?.name).toBe('昼食')
  })

  it('過去に使った表記を返す（表記ゆれを揃えるため）', () => {
    put(NOW_YM(), [{ payee: 'セブンイレブン', name: '昼食', category: '食費', date: '2026-09-01' }])
    expect(suggestFromPayee('ｾﾌﾞﾝ-ｲﾚﾌﾞﾝ')?.payee).toBe('セブンイレブン')
  })

  it('いちばん新しい登録を採る', () => {
    put(NOW_YM(), [
      { payee: 'ローソン', name: '朝食', category: '食費', date: '2026-09-01' },
      { payee: 'ローソン', name: '日用品', category: '日用品', date: '2026-09-05' },
    ])
    expect(suggestFromPayee('ローソン')?.name).toBe('日用品')
  })

  it('店舗名が付いていても元の支払先に当てる', () => {
    put(NOW_YM(), [{ payee: 'ローソン', name: '朝食', category: '食費', date: '2026-09-01' }])
    expect(suggestFromPayee('ローソン渋谷店')?.category).toBe('食費')
  })

  it('前の月の登録も見る', () => {
    const prev = addMonth(NOW_YM(), -1)
    put(prev, [{ payee: 'ユニクロ', name: 'シャツ', category: '衣類', date: '2026-08-10' }])
    expect(suggestFromPayee('ユニクロ')?.category).toBe('衣類')
  })

  it('覚えが無ければ null', () => {
    expect(suggestFromPayee('はじめての店')).toBeNull()
  })

  it('支払先が空なら null（総当たりしない）', () => {
    put(NOW_YM(), [{ payee: 'スシロー', name: '昼食', category: '食費', date: '2026-09-01' }])
    expect(suggestFromPayee('')).toBeNull()
  })

  it('2文字以下は部分一致で拾わない（どこにでも含まれるため）', () => {
    put(NOW_YM(), [{ payee: 'ローソン', name: '朝食', category: '食費', date: '2026-09-01' }])
    expect(suggestFromPayee('ソン')).toBeNull()
  })
})

describe('最近使った順の候補', () => {
  it('支払先は使った日の新しい順。同じ相手は 1 回だけ、同じ日は後から入れたほうが先', () => {
    const ym = NOW_YM()
    put(ym, [
      { payee: 'スシロー', name: '昼食', category: '食費', date: `${ym}-20` },
      { payee: 'ローソン', name: '朝食', category: '食費', date: `${ym}-18` },
      { payee: 'ローソン', name: '朝食', category: '食費', date: `${ym}-21` },
      { payee: 'ユニクロ', name: '衣類', category: '衣類', date: `${ym}-21` },
      { payee: '', name: '', category: '食費', date: `${ym}-22` },
    ])
    expect(recentPayees()).toEqual(['ユニクロ', 'ローソン', 'スシロー'])
    // 項目名を省いたとき（＝カテゴリ名）は候補に出さない
    expect(recentNames()).toEqual(['朝食', '昼食'])
  })

  it('月末締めのカードの今月ぶんも見る', () => {
    const ym = ymOfDate()
    saveVar('smbc', ym, [{ id: 'a', amount: 1, payee: 'ニトリ', name: '棚', category: '日用品', date: `${ym}-01` }])
    expect(suggestFromPayee('ニトリ')?.name).toBe('棚')
  })
})
