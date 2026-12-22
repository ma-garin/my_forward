import { describe, expect, it } from 'vitest'
import { fmtExpr, fmtInput, parseAmount, pendingOp, pressKey } from './amount'

const type = (...keys) => keys.reduce(pressKey, '')

describe('金額を読む', () => {
  it('桁区切り・数値・空・読めない文字', () => {
    expect([parseAmount('1,234'), parseAmount(980), parseAmount('12.8'), parseAmount('1234円')]).toEqual([1234, 980, 12, 1234])
    expect([parseAmount(''), parseAmount(null), parseAmount(undefined), parseAmount('abc')]).toEqual([0, 0, 0, 0])
    expect(parseAmount('-500')).toBe(-500)
  })

  it('途中の式は計算し終えた額になる', () => {
    expect(parseAmount('1000+500')).toBe(1500)
    expect(parseAmount('1000−300')).toBe(700)
    expect(parseAmount('250×4')).toBe(1000)
    expect(parseAmount('1000÷3')).toBe(333)
  })

  it('打った順に計算し、数を待っている演算子は無視する', () => {
    expect(parseAmount('2+3×4')).toBe(20)
    expect(parseAmount('1000+')).toBe(1000)
  })

  it('0 で割っても壊れない', () => {
    expect(parseAmount('1000÷0')).toBe(1000)
  })

  it('式として書かれた文字列を実行しない', () => {
    expect(parseAmount('alert(1)')).toBe(0)
    expect(parseAmount('1;globalThis.x=1')).toBe(1)
  })

  it('表示は計算し終えた額の桁区切り。数が無ければ空', () => {
    expect([fmtInput('1000+500'), fmtInput(0), fmtInput('')]).toEqual(['1,500', '0', ''])
    expect([fmtExpr('1000+500'), fmtExpr('1000+'), fmtExpr('1500')]).toEqual(['1,000 + 500', '1,000 +', ''])
  })
})

describe('電卓のキー', () => {
  it('続けて演算子を押すと、そこまでを計算する', () => {
    expect(type('1', '000', '+', '5', '00', '+')).toBe('1500+')
    expect(type('8', '00', '+', '−')).toBe('800−')
    expect(pendingOp('800−')).toBe('−')
    expect(pendingOp('800−1')).toBeNull()
  })

  it('= と C と 1 文字消す', () => {
    expect(parseAmount(type('1', '00', '×', '3', '='))).toBe(300)
    expect(type('1', '00', 'C')).toBe('')
    expect(type('1', '00', '+', '5', 'back')).toBe('100+')
    expect(type('=')).toBe('')
    expect(type('+')).toBe('')
  })

  it('= のあとの数字は新しい数、演算子は結果の続き', () => {
    const sum = ['1', '000', '+', '5', '00', '=']
    expect(parseAmount(type(...sum, '2'))).toBe(2)
    expect(parseAmount(type(...sum, '00'))).toBe(0)
    expect(parseAmount(type(...sum, '+', '2'))).toBe(1502)
    expect(parseAmount(type(...sum, '=', 'back'))).toBe(150)
    expect([fmtInput(type(...sum)), fmtExpr(type(...sum)), pendingOp(type(...sum))]).toEqual(['1,500', '', null])
  })

  it('結果も入力と同じ桁までで、超えるキーは受け付けない', () => {
    const max = [...'9999999999']
    expect(parseAmount(type(...max, '9'))).toBe(9999999999)
    // 以前は指数表記になり、9 円と読まれていた
    expect(parseAmount(type(...max, '×', ...max, '×', ...max, '='))).toBeGreaterThan(9e9)
    expect(parseAmount(type(...max, '+', '1', '='))).toBeLessThan(1e10)
    expect(parseAmount(type('0', '−', ...max, '−', ...max, '='))).toBeGreaterThan(-1e10)
  })

  it('頭の 0 を並べない', () => {
    expect(type('0', '0', '5')).toBe('5')
    expect(type('00', '7')).toBe('7')
    expect(type('9', '+', '00', '3')).toBe('9+3')
  })
})
