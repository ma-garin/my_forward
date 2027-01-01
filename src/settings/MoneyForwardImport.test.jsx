import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import MoneyForwardImport from './MoneyForwardImport'
import ToastHost from '../components/ToastHost'
import { keepCurrentData } from '../utils/autoBackup'
import { loadVar, saveVar } from '../utils/ccStorage'

vi.mock('../utils/autoBackup', () => ({ keepCurrentData: vi.fn() }))

const HEAD = '計算対象,日付,内容,金額（円）,保有金融機関,大項目,中項目,メモ,振替,ID'
const CSV = [HEAD,
  '1,2026/04/10,スーパー,-3000,JCBカード,食費,食料品,,0,a',
  '1,2026/05/20,書店,-1500,JCBカード,教養・教育,書籍,,0,b',
  '1,2026/05/21,スーパー,-2000,JCBカード,食費,食料品,,0,c'].join('\n')
const choose = (text) => fireEvent.change(screen.getByLabelText('マネーフォワードの CSV'), {
  target: { files: [new File([text], '収入・支出詳細.csv')] },
})

beforeEach(() => {
  localStorage.clear()
  keepCurrentData.mockReset().mockResolvedValue(null)
  saveVar('jcb', '2026-05', [{ id: 'x', name: '食費', amount: 2000, category: '食費', date: '2026-05-21' }])
  render(<><MoneyForwardImport /><ToastHost /></>)
})

describe('マネーフォワードから移行', () => {
  it('このアプリの記録がある月は外しておき、選べば記録済みの分を除いて取り込む。取り消せる', async () => {
    choose(CSV)
    expect(await screen.findByRole('checkbox', { name: '2026年4月を取り込む' })).toBeChecked()
    const may = screen.getByRole('checkbox', { name: '2026年5月を取り込む' })
    expect(may).not.toBeChecked()
    expect(screen.getByRole('button', { name: '支出 1件（¥3,000）を取り込む' })).toBeEnabled()
    fireEvent.click(may)
    expect(screen.getByText(/記録済み ¥2,000/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '支出 2件（¥4,500）を取り込む' }))
    expect(await screen.findByText('取り込みが完了しました')).toBeInTheDocument()
    expect(keepCurrentData).toHaveBeenCalledOnce()
    expect(loadVar('jcb', '2026-05')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: '取り込みを取り消す' }))
    expect(loadVar('jcb', '2026-05')).toHaveLength(1)
    expect(loadVar('jcb', '2026-03')).toHaveLength(0)
  })

  it('控えを取れなければ取り込まない', async () => {
    keepCurrentData.mockRejectedValue(new Error('x'))
    choose(CSV)
    fireEvent.click(await screen.findByRole('button', { name: /を取り込む$/ }))
    expect(await screen.findByText(/記録は変更していません/)).toBeInTheDocument()
    expect(loadVar('jcb', '2026-03')).toHaveLength(0)
  })

  it('別のファイルは、ファイル名を添えて断る', async () => {
    choose('a,b\n1,2')
    expect(await screen.findByText(/収入・支出詳細.csv: .*CSV ではありません/)).toBeInTheDocument()
  })
})
