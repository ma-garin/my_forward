import { expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import RestoreDialog from './RestoreDialog'
import { parseBackup } from '../utils/backup'

const open = (data) => render(
  <RestoreDialog target={{ parsed: parseBackup(JSON.stringify(data)), title: 'x' }} onClose={() => {}} />)

it('旧形式のファイルでは、賞与の月の設定を残すことを伝える', () => {
  open({ cc_limit_jcb: 5, cc_cards: [], salary_simulation: { fixed: {} } })
  expect(screen.getByText(/現在の設定を維持します/)).toBeInTheDocument()
  expect(screen.queryByText(/破損のため/)).toBeNull()
})

it('除いた行の数を出す', () => {
  open({ cc_cards: [{ id: 'jcb' }], cc_fixed_jcb: [null, { id: 'a' }] })
  expect(screen.getByText(/読み込めない行が 1 件/)).toBeInTheDocument()
})
