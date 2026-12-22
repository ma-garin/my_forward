import { expect, it } from 'vitest'
import { loadVar } from './ccStorage'
import { getCCTotal } from './finance'
import { readRows } from './rows'

const put = (list) => localStorage.setItem('cc_var_jcb_2026-12', JSON.stringify(list))
const row = (id, amount) => ({ id, amount, date: '2026-12-20' })

it('壊れた行だけを除き、残りの記録は見せる', () => {
  put([null, row('a', 100), 'x', [1], row('b', 200)])
  expect(loadVar('jcb', '2026-12').map((x) => x.id)).toEqual(['a', 'b'])
  expect(getCCTotal('jcb', '2026-12').total).toBe(300)
})

it('文字で入った金額は数として足す', () => {
  put([row('a', '1000'), row('b', 500), row('c', '1,200'), row('d', '￥３，０００')])
  expect(getCCTotal('jcb', '2026-12').total).toBe(5700)
})

it('数にできない金額は 0 とみなし、行は残す（画面から直せる）', () => {
  put([row('a', '千円'), { id: 'b', date: '2026-12-20' }, row('c', 500)])
  expect(readRows('cc_var_jcb_2026-12').map((x) => x.amount)).toEqual([0, 0, 500])
})

it('一覧の形でなければ空', () => {
  localStorage.setItem('cc_var_jcb_2026-12', '{"a":1}')
  expect(readRows('cc_var_jcb_2026-12')).toEqual([])
})
