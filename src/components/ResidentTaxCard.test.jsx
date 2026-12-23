import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import ResidentTaxCard from './ResidentTaxCard'
import ToastHost from './ToastHost'
import { saveVar } from '../utils/ccStorage'
import { loadSalaryMonth, saveSalaryMonth } from '../utils/finance'
import { loadPerCapitaExtra } from '../utils/residentTax'
import { saveExtra, saveExtraWH } from '../utils/salaryHistory'

const WH = {
  year: 2026, totalPay: 5200000, afterDeduction: 3760000, deductionTotal: 1810000,
  incomeTax: 100000, socialInsurance: 750000,
}
const taxOf = (ym) => loadSalaryMonth(ym).fixed.jyuuminzei
const show = () => {
  const onApplied = vi.fn()
  return { onApplied, ...render(<><ResidentTaxCard ym="2026-12" onApplied={onApplied} /><ToastHost /></>) }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 22))
  saveSalaryMonth('2026-08', { fixed: { shokunokyuu: 300000, jyuuminzei: 19800 }, overtime: 0 })
})
afterEach(() => vi.useRealTimers())

describe('6月からの住民税のカード', () => {
  it('源泉徴収票が無ければ出さない', () => {
    expect(show().container).toBeEmptyDOMElement()
  })

  it('結論と、課税所得・年額までの計算を出す', () => {
    saveExtraWH([WH])
    show()
    expect(screen.getByText('2027年6月から月 ¥21,500（+¥1,700）')).toBeInTheDocument()
    expect(screen.getByText('現在は月 ¥19,800・端数を含む6月のみ ¥22,000')).toBeInTheDocument()
    expect(screen.getByText(/課税所得 ¥2,560,000・年額 ¥258,500/)).toBeInTheDocument()
    expect(screen.getByText('所得割 ¥256,000 − 調整控除 ¥2,500 + 均等割など ¥5,000')).toBeInTheDocument()
  })

  it('寄付の記録があれば、減る額を見込みとは別に出す', async () => {
    saveExtraWH([WH])
    saveVar('smbc', '2026-08', [
      { id: 'f', name: '返礼品', payee: 'さとふる', amount: 32000, category: 'その他', date: '2026-08-10' },
    ])
    show()
    expect(await screen.findByText('ふるさと納税で年 ¥30,000 減る見込み（月額 約 ¥2,500）')).toBeInTheDocument()
    expect(screen.getByText(/2026年の寄付 ¥32,000から計算した概算で/)).toBeInTheDocument()
    expect(screen.getByText('2027年6月から月 ¥21,500（+¥1,700）')).toBeInTheDocument()   // 見込みは変えない
  })

  it('月にして 100 円に満たなければ、年額だけを出す', async () => {
    saveExtraWH([WH])
    saveVar('smbc', '2026-08', [
      { id: 'f', name: '返礼品', payee: 'さとふる', amount: 3000, category: 'その他', date: '2026-08-10' },
    ])
    show()
    expect(await screen.findByText('ふるさと納税で年 ¥1,000 減る見込み')).toBeInTheDocument()
  })

  it('1 回押すと反映され、知らせから元に戻せる', () => {
    saveExtraWH([WH])
    const { onApplied } = show()
    fireEvent.click(screen.getByRole('button', { name: '6月以降に反映' }))
    expect([taxOf('2027-06'), taxOf('2027-07')]).toEqual([22000, 21500])
    expect(screen.getByText('反映済み')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '6月以降に反映' })).toBeNull()
    expect(screen.getByText(/2ヶ月分を更新/)).toBeInTheDocument()
    expect(onApplied).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '元に戻す' }))
    expect([taxOf('2027-06'), taxOf('2027-07')]).toEqual([19800, 19800])
    expect(screen.getByRole('button', { name: '6月以降に反映' })).toBeInTheDocument()
    expect(onApplied).toHaveBeenCalledTimes(2)
  })

  it('6 月の明細が入ったら実際の額と差を出す', () => {
    vi.setSystemTime(new Date(2027, 5, 26))
    saveExtraWH([WH])
    saveExtra([{ type: 'salary', year: 2027, month: 6, totalPay: 300000, resident: 21900 }])
    show()
    expect(screen.getByText('6月の実額 ¥21,900（見込みとの差額 −¥100）')).toBeInTheDocument()
  })

  it('自治体の上乗せ額を入れると、保存して計算し直す', () => {
    saveExtraWH([WH])
    show()
    fireEvent.click(screen.getByLabelText('自治体の上乗せ額（年額）'))
    const sheet = within(screen.getByRole('dialog'))
    for (const k of ['1', '2', '00']) fireEvent.click(sheet.getByRole('button', { name: k }))
    fireEvent.click(sheet.getByRole('button', { name: '完了' }))
    expect(loadPerCapitaExtra()).toBe(1200)
    expect(screen.getByText('2027年6月から月 ¥21,600（+¥1,800）')).toBeInTheDocument()
    expect(screen.getByText(/均等割など ¥6,200/)).toBeInTheDocument()
  })

  it('所得が少なくかからない人には、理由だけを出し、0 円を反映できる', () => {
    saveExtraWH([{ ...WH, totalPay: 1000000, afterDeduction: 260000, deductionTotal: 1040000 }])
    show()
    expect(screen.getByText('2027年6月からの住民税は非課税の見込み')).toBeInTheDocument()
    expect(screen.getByText('給与所得 ¥260,000 が ¥450,000 以下のため')).toBeInTheDocument()
    expect(screen.queryByText(/端数を含む6月|均等割など/)).toBeNull()
    expect(screen.queryByLabelText('自治体の上乗せ額（年額）')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '6月以降に反映' }))
    expect([taxOf('2027-05'), taxOf('2027-06'), taxOf('2027-07')]).toEqual([19800, 0, 0])
  })

  it('控除の合計が読めない票では、理由を出す', () => {
    saveExtraWH([{ ...WH, deductionTotal: null }])
    show()
    expect(screen.getByText(/読み取れなかったため、計算できません/)).toBeInTheDocument()
  })
})
