import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import SalaryHistory from './SalaryHistory'
import { onToast } from '../utils/toast'
import { loadExtra, loadExtraWH, saveExtra, saveExtraWH } from '../utils/salaryHistory'

const parsed = vi.hoisted(() => ({ value: null }))
vi.mock('../utils/parseSalaryPdf', () => ({ parseMultiplePdfs: async () => parsed.value }))
const failImport = () => vi.doMock('../utils/parseSalaryPdf', () => {
  throw new TypeError('Failed to fetch dynamically imported module: http://localhost/a.js')
})

const slip = (year, month, over = {}) => ({
  year, month, type: 'salary', totalPay: 300000, totalDed: 50000, takeHome: 250000, basePay: 280000,
  overtime: 0, overtimeHours: 0, health: 14900, pension: 27450, employment: 1800, income: 5850,
  resident: 0, union: 0, workDays: 20, ...over,
})

let toasts
beforeEach(() => {
  toasts = []
  return onToast((t) => toasts.push(t))
})

const importPdf = ({ salaries = [], ...result }) => {
  // いまの読み方で取り込んだ記録には reader が付く
  parsed.value = { withholding: [], errors: [], ...result, salaries: salaries.map((r) => ({ ...r, reader: 2 })) }
  fireEvent.change(screen.getByLabelText('給与明細のPDF'), { target: { files: [new File(['x'], 'a.pdf')] } })
}
const pickedYear = () => screen.getByRole('button', { pressed: true, name: /^\d{4}年$/ })

describe('給与履歴', () => {
  it('何も無いときは次にすることを示す', () => {
    render(<SalaryHistory />)
    expect(screen.getByText('給与明細がありません')).toBeInTheDocument()
    expect(screen.queryByText(/undefined/)).toBeNull()
  })

  it('PDF だけを選べる', () => {
    render(<SalaryHistory />)
    expect(screen.getByLabelText('給与明細のPDF')).toHaveAttribute('accept', 'application/pdf,.pdf')
  })

  it('取り込むと最新の年に切り替わり、件数と月を知らせる', async () => {
    saveExtra([slip(2025, 12)])
    render(<SalaryHistory />)
    expect(pickedYear()).toHaveTextContent('2025年')
    importPdf({ salaries: [slip(2026, 10), slip(2026, 11), slip(2026, 12)] })
    await waitFor(() => expect(pickedYear()).toHaveTextContent('2026年'))
    expect(toasts.map((t) => t.message)).toEqual(['3 件取り込みました（2026年10〜12月）'])
    expect(screen.queryByText('取り込みの確認')).toBeNull()
  })

  it('同じ月を取り込み直すと置き換わる（以前の取り込み分より優先）', async () => {
    localStorage.setItem('salary_base_data', JSON.stringify([slip(2026, 10, { takeHome: 111111 })]))
    saveExtra([slip(2026, 10, { takeHome: 222222 })])
    render(<SalaryHistory />)
    importPdf({ salaries: [slip(2026, 10, { takeHome: 250000 })] })
    await waitFor(() => expect(loadExtra()).toHaveLength(1))
    await waitFor(() => expect(loadExtra()[0].takeHome).toBe(250000))
    expect(await screen.findAllByText('¥250,000')).not.toHaveLength(0)
    expect(screen.queryByText('¥111,111')).toBeNull()
    expect(screen.queryByText('¥222,222')).toBeNull()
  })

  it('読めなかった項目を月ごとに示す', async () => {
    render(<SalaryHistory />)
    importPdf({ salaries: [slip(2026, 10, { resident: null })], errors: ['b.pdf: PDFとして開けませんでした'] })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('2026年10月の給与明細')).toBeInTheDocument()
    expect(within(dialog).getByText('住民税を読み取れませんでした')).toBeInTheDocument()
    expect(within(dialog).getByText('b.pdf: PDFとして開けませんでした')).toBeInTheDocument()
  })

  it('内訳が合計と合わない明細は、取り込んだあと確かめてもらう', async () => {
    render(<SalaryHistory />)
    importPdf({ salaries: [slip(2026, 10, { mismatch: ['控除'] })] })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('控除の内訳が合計と一致しません。確認してください')).toBeInTheDocument()
  })

  it('途中で部品が取れなくなっても、読めたぶんは残して読み直しを案内する', async () => {
    render(<SalaryHistory />)
    importPdf({ salaries: [slip(2026, 10)], needsReload: true })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('アプリが更新されました。再読み込みしてください')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '再読み込み' })).toBeInTheDocument()
    expect(loadExtra()).toHaveLength(1)
  })

  it('PDFを読む部品を取得できないときは、英語のエラーではなく読み直しを案内する', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.resetModules()
    failImport()
    render(<SalaryHistory />)
    importPdf({ salaries: [slip(2026, 10)] })
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('アプリが更新されました。再読み込みしてください')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '再読み込み' })).toBeInTheDocument()
    expect(dialog).not.toHaveTextContent('Failed')
    expect(screen.getByRole('button', { name: 'PDFを取り込む', hidden: true })).toBeEnabled()
    vi.doMock('../utils/parseSalaryPdf', () => ({ parseMultiplePdfs: async () => parsed.value }))
    vi.restoreAllMocks()
  })

  it('取り込んだ月を消して、元に戻せる', async () => {
    saveExtra([slip(2026, 10), slip(2026, 11)])
    render(<SalaryHistory />)
    fireEvent.click(screen.getByLabelText('2026年10月の給与明細を削除'))
    expect(loadExtra().map((r) => r.month)).toEqual([11])
    toasts.at(-1).action.onClick()
    expect(loadExtra().map((r) => r.month).sort()).toEqual([10, 11])
    expect(await screen.findByLabelText('2026年10月の給与明細を削除')).toBeInTheDocument()
  })

  it('以前の取り込み分の金額を使った明細は、一覧にも同じ金額と、そのことを出す', () => {
    localStorage.setItem('salary_base_data', JSON.stringify([slip(2026, 10, { takeHome: 211111 }), slip(2026, 11)]))
    saveExtra([slip(2026, 10, { takeHome: null }), slip(2026, 12)])
    render(<SalaryHistory />)
    expect(screen.getAllByText('¥211,111')).not.toHaveLength(0)
    const row = within(screen.getByText('手取り ¥211,111').closest('.MuiStack-root').parentElement)
    expect(row.getByText('以前の取り込み分の金額を使用しています')).toBeInTheDocument()
    expect(row.queryByText(/手取りを読み取れませんでした/)).toBeNull()
    expect(screen.getAllByText('以前の取り込み分の金額を使用しています')).toHaveLength(1)
    // 消すのは、取り込んだ 1 件だけ
    fireEvent.click(screen.getByLabelText('2026年10月の給与明細を削除'))
    expect(loadExtra()).toEqual([slip(2026, 12)])
    act(() => toasts.at(-1).action.onClick())
    expect(loadExtra()).toContainEqual(slip(2026, 10, { takeHome: null }))
  })

  it('以前の取り込み分の金額を使うなら、使っていない金額の検算の注意は出さない', () => {
    localStorage.setItem('salary_base_data', JSON.stringify([slip(2026, 10)]))
    saveExtra([slip(2026, 10, { totalDed: 290000, mismatch: ['控除'] }), slip(2026, 11, { mismatch: ['支給'] })])
    render(<SalaryHistory />)
    expect(screen.queryByText(/控除の内訳が合計と一致しません/)).toBeNull()
    // 以前の取り込み分が無い月は、取り込んだ金額をそのまま使うので、注意も残す
    expect(screen.getByText('支給の内訳が合計と一致しません。確認してください')).toBeInTheDocument()
  })

  it('年月が読めなかった明細も、分けて出して消せる', async () => {
    saveExtra([
      slip(2026, 10), slip(null, null, { takeHome: 123456 }), slip(2026, null, { takeHome: 234567 }),
      slip(null, 9, { type: 'bonus', takeHome: 345678 }),
    ])
    saveExtraWH([{ year: null, totalPay: 4567890 }])
    render(<SalaryHistory />)
    expect(screen.queryByText(/null|undefined/)).toBeNull()
    const card = within(screen.getByText('年月が不明な明細').closest('.MuiCard-root'))
    expect(card.getByText('手取り ¥123,456')).toBeInTheDocument()
    expect(card.getByText('手取り ¥234,567')).toBeInTheDocument()
    expect(card.getByText('2026年 給与')).toBeInTheDocument()
    expect(card.getByText('手取り ¥345,678')).toBeInTheDocument()
    expect(card.getByText('支払金額 ¥4,567,890')).toBeInTheDocument()
    // 月の合計には入れない
    expect(within(screen.getByText('PDFから取り込んだ明細').closest('.MuiCard-root')).queryByText('手取り ¥234,567')).toBeNull()

    fireEvent.click(card.getByLabelText('（年月が不明）の給与明細を削除'))
    expect(loadExtra()).toHaveLength(3)
    expect(toasts.at(-1).message).toBe('（年月が不明）の給与明細を削除しました')
    act(() => toasts.at(-1).action.onClick())
    expect(await card.findByText('手取り ¥123,456')).toBeInTheDocument()
    fireEvent.click(card.getByLabelText('対象年が不明の源泉徴収票を削除'))
    expect(loadExtraWH()).toEqual([])
  })

  it('年月の読めない明細しか無くても、画面に出す', () => {
    saveExtra([slip(null, null, { takeHome: 123456 })])
    render(<SalaryHistory />)
    expect(screen.getByText('給与明細がありません')).toBeInTheDocument()
    expect(screen.getByText('手取り ¥123,456')).toBeInTheDocument()
  })

  it('保存できなかったときは「取り込みました」と言わない', async () => {
    render(<SalaryHistory />)
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    importPdf({ salaries: [slip(2026, 10)] })
    await waitFor(() => expect(spy).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByRole('button', { name: 'PDFを取り込む' })).toBeEnabled())
    expect(toasts).toEqual([])
    expect(screen.getByText('給与明細がありません')).toBeInTheDocument()
    vi.restoreAllMocks()
  })

  it('賞与の前年比は 1 つ前の年と比べる', () => {
    saveExtra([slip(2025, 6, { type: 'bonus', takeHome: 400000 }), slip(2026, 6, { type: 'bonus', takeHome: 450000 })])
    render(<SalaryHistory />)
    const cells = (y) => screen.getAllByRole('row').find((r) => r.textContent.startsWith(`${y}年`)).textContent
    expect(cells(2026)).toContain('+¥50,000')
    expect(cells(2025)).toContain('—')
  })

  it('賞与が 1 回だけの年に、空の合計行を出さない', () => {
    saveExtra([slip(2026, 6, { type: 'bonus' })])
    const { container } = render(<SalaryHistory />)
    expect([...container.querySelectorAll('tr')].filter((r) => r.textContent === '')).toEqual([])
  })

  it('前年との合計は、両方の年に明細がある月だけで比べる', () => {
    saveExtra([slip(2025, 1), slip(2025, 2), slip(2025, 3), slip(2026, 1, { takeHome: 260000 })])
    render(<SalaryHistory />)
    const total = screen.getByText('合計（1か月）').closest('tr')
    expect(total).toHaveTextContent('+¥10,000')
  })
})
