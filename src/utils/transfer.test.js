import { describe, it, expect } from 'vitest'
import { isChargeTarget, looksLikeTransfer, transferTargetCard } from './transfer'
import { loadCards, saveCards, DEFAULT_CARD_LIST } from './ccStorage'

describe('振替らしさ', () => {
  it.each([
    ['モバイルSuica'],
    ['モバイルＳｕｉｃａ'.normalize('NFKC')],
    ['Suica チャージ'],
    ['オートチャージ'],
    ['PASMO'],
    ['楽天Edy チャージ'],
    ['モバイルＳｕｉｃａ'],
    ['楽天ペイチャージ'],
    ['PayPayチャージ'],
    ['JR東日本 モバイルSuica'],
    ['Suica入金'],
    ['nanacoカード'],
    ['スイカチャージ'],
    ['Kyash チャージ'],
    ['Suica クイックチャージ'],
    ['モバイルSuica スマホチャージ'],
    ['nanacoクレジット'],
    ['JR EAST Suica'],
    ['モバイルＳｕｉｃａ／ＮＦＣ'],
  ])('%s は振替', (text) => {
    expect(looksLikeTransfer(text)).toBe(true)
  })

  it.each([
    ['セブン-イレブン'],
    ['ユニクロ'],
    ['Amazon.co.jp'],
    ['燃油サーチャージ'],
    ['テーブルチャージ'],
    ['USBチャージャー'],
    ['EVチャージ'],
    ['EV チャージ'],
    ['クイックチャージ'],
    ['クイックチャージャー'],
    ['suicaペンギングッズ'],
    ['Suicaのペンギン ぬいぐるみ'],
    ['モバイルSuica定期券'],
    ['PASMO チャージスポット'],
    ['PayPay'],
    [''],
  ])('%s は振替ではない', (text) => {
    expect(looksLikeTransfer(text)).toBe(false)
  })

  it('支払先と品名の両方を見る', () => {
    expect(looksLikeTransfer('', 'Suica チャージ')).toBe(true)
    expect(looksLikeTransfer('ローソン', '弁当')).toBe(false)
  })
})

describe('チャージ先', () => {
  it.each([
    ['モバイルSuica', 'suica'],
    ['モバイルＳｕｉｃａ', 'suica'],
    ['PayPay チャージ', 'paypay'],
    ['PayPay', 'paypay'],
    ['PASMO', null],          // 支払い元に無い
    ['オートチャージ', null], // どこへ移したかが書かれていない
    ['ユニクロ', null],
  ])('%s → %s', (text, target) => {
    expect(transferTargetCard(text)).toBe(target)
  })

  it('品名からも決まる', () => {
    expect(transferTargetCard('JR東日本', 'Suica チャージ')).toBe('suica')
  })

  it('自分で足した支払い元は名前で決まる', () => {
    saveCards([...loadCards(), { id: 'abc123', name: 'PASMO', shortName: 'パスモ', cutoffDay: 0, noBilling: true }])
    expect(transferTargetCard('モバイルPASMO')).toBe('abc123')
    expect(isChargeTarget('abc123')).toBe(true)
    saveCards(DEFAULT_CARD_LIST)
  })

  it('チャージして使う支払い元だけが対象になる', () => {
    expect(['jcb', 'smbc', 'cash', 'paypay', 'suica'].filter(isChargeTarget)).toEqual(['paypay', 'suica'])
  })
})
