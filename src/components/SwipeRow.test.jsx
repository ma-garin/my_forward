import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

// 指の動きは jsdom で再現できないので、離したときの処理だけを取り出して呼ぶ
const drag = vi.hoisted(() => ({ x: null, end: null, move: null, reduce: false }))
vi.mock('motion/react', () => ({
  useReducedMotion: () => drag.reduce,
  useMotionValue: (v) => (drag.x ??= { value: v }),
  useTransform: (x, to) => ({ get value() { return to(x.value) } }),
  animate: (x, to) => { x.value = to },
  motion: {
    div: ({ style, onDrag, onDragEnd, children, role, tabIndex, onClick, onKeyDown, onPointerDown }) => {
      if (!style.x) return <div data-testid="back" data-color={style.backgroundColor.value}>{children}</div>
      drag.end = onDragEnd
      drag.move = onDrag
      return <div {...{ role, tabIndex, onClick, onKeyDown, onPointerDown }} data-bg={style.background}>{children}</div>
    },
  },
}))
import SwipeRow from './SwipeRow'

const release = (offset, velocity = 0) => drag.end({}, { offset: { x: offset }, velocity: { x: velocity } })

beforeEach(() => { drag.x = null; drag.reduce = false })

describe('スワイプで削除', () => {
  it('速く弾いて消したあと、行は画面の外に残らない', () => {
    const onDelete = vi.fn()
    render(<SwipeRow onDelete={onDelete}>行</SwipeRow>)
    release(-60, -2000)
    expect(onDelete).toHaveBeenCalledTimes(1)
    // 親が消さなかった（固定費の確認でやめた・保存に失敗した）ときに見える位置
    expect(drag.x.value).toBe(0)
  })

  it('行の包みはタップを受け取らない（ずれた行の後ろの「削除」を隠さない）', () => {
    render(<SwipeRow onDelete={vi.fn()} onClick={vi.fn()} label="ランチ">行</SwipeRow>)
    const row = screen.getByText('行')
    expect(getComputedStyle(row.parentElement).pointerEvents).toBe('none')
    expect(getComputedStyle(row).pointerEvents).toBe('auto')
  })

  it('少し引いたときは「削除」を出したまま止まる', () => {
    const onDelete = vi.fn()
    render(<SwipeRow onDelete={onDelete}>行</SwipeRow>)
    release(-50)
    expect(drag.x.value).toBe(-84)
    fireEvent.click(screen.getByRole('button', { name: '削除' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(drag.x.value).toBe(0)
  })

  it('行の地は明暗で変わる色を使う', () => {
    render(<SwipeRow>行</SwipeRow>)
    expect(screen.getByText('行')).toHaveAttribute('data-bg', 'var(--bg-paper)')
    // 引いていないときは背後も同じ色（行の境目に赤い線を出さない）
    expect(screen.getByTestId('back')).toHaveAttribute('data-color', 'var(--bg-paper)')
  })
})

describe('スワイプのあとのタップ', () => {
  it('少しずらして戻したあと、次の 1 回のタップで開く', () => {
    const onClick = vi.fn()
    render(<SwipeRow onClick={onClick}>行</SwipeRow>)
    const row = screen.getByRole('button', { name: '行' })
    const swipe = () => { fireEvent.pointerDown(row); drag.move({}, { offset: { x: -30 } }); release(-30) }
    // マウスではスワイプの直後に click が来る。これでは開かない
    swipe()
    fireEvent.click(row)
    expect(onClick).not.toHaveBeenCalled()
    // 指では click が来ない
    swipe()
    fireEvent.pointerDown(row)
    fireEvent.click(row)
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})

describe('キーボード', () => {
  it.each([false, true])('Enter と Space で行を開ける（動きを減らす設定: %s）', (reduce) => {
    drag.reduce = reduce
    const onClick = vi.fn()
    render(<SwipeRow onClick={onClick}><input type="checkbox" />行</SwipeRow>)
    const row = screen.getByRole('button', { name: /行/ })
    fireEvent.keyDown(row, { key: 'Enter' })
    fireEvent.keyDown(row, { key: ' ' })
    expect(onClick).toHaveBeenCalledTimes(2)
    // 行の中のチェックを押しただけでは開かない
    fireEvent.keyDown(screen.getByRole('checkbox'), { key: ' ' })
    expect(onClick).toHaveBeenCalledTimes(2)
  })
})
