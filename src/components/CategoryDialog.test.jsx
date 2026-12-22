import { useState } from 'react'
import { expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import CategoryDialog from './CategoryDialog'
import ToastHost from './ToastHost'
import { loadCategories, saveCategories } from '../utils/finance'

function Host() {
  const [list, setList] = useState(loadCategories)
  const change = (next) => { const ok = saveCategories(next); if (ok) setList(next); return ok }
  return <><CategoryDialog open onClose={() => {}} categories={list} onChange={change} /><ToastHost /></>
}
const click = (name) => fireEvent.click(screen.getByRole('button', { name, hidden: true }))

it('消したカテゴリは元の位置に戻せる。その間に足したものは残る', () => {
  saveCategories(['食費', '交通費', '医療'])
  render(<Host />)
  click('交通費を削除')
  expect(loadCategories()).toEqual(['食費', '医療'])
  fireEvent.change(screen.getByLabelText('新しいカテゴリ'), { target: { value: '趣味' } })
  click('追加')
  click('元に戻す')
  expect(loadCategories()).toEqual(['食費', '交通費', '医療', '趣味'])
})

it('最後の 1 つは消せず、同じ名前は足せない', () => {
  saveCategories(['食費'])
  render(<Host />)
  expect(screen.getByRole('button', { name: '食費を削除' })).toBeDisabled()
  fireEvent.change(screen.getByLabelText('新しいカテゴリ'), { target: { value: '食費' } })
  expect(screen.getByText('同じ名前のカテゴリがあります')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '追加' })).toBeDisabled()
})
