import { useRef } from 'react'
import { Box } from '@mui/material'
import { motion, useMotionValue, useTransform, animate, useReducedMotion } from 'motion/react'

const MotionDiv = motion.div

// 削除アクションの赤。iOS の systemRed に合わせてある
const DELETE_RED = '#FF3B30'

const ACTION_W = 84
const DRAG_SLOP = 4   // これを超えて動いたらタップではなくスワイプ扱い

const FOCUS_SX = { '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: '-2px' } }
const BACK_STYLE = { position: 'absolute', inset: 0, display: 'flex', justifyContent: 'flex-end' }
const ACTION_SX = {
  width: ACTION_W, border: 'none', bgcolor: 'transparent', color: '#fff',
  fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer',
}

/** 行全体を押せるようにする。行の中のチェックボックスのキー操作は横取りしない */
const pressable = (onClick) => (onClick ? {
  role: 'button',
  tabIndex: 0,
  onKeyDown: (e) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
    e.preventDefault()
    onClick(e)
  },
} : {})

/**
 * iOS 風スワイプ削除行。
 * 左スワイプで赤い「削除」アクションを露出（ラバーバンド）、
 * 速く弾く / 半分以上引くと確定して削除。指を離すとスプリングでスナップ。
 * prefers-reduced-motion 時は静的な削除ボタンを右端に表示。
 *
 * props:
 *  - onDelete: 削除実行
 *  - onClick:  行タップ・Enter / Space（スワイプ中・アクション露出中は発火しない）
 *  - label:    行の名前。読み上げで、どの行の「削除」か分かるようにする
 *  - bg:       前面の背景色（背後の赤を透かさないため不透明にすること）
 *  - children: 行の中身
 */
export default function SwipeRow({ onDelete, onClick, label, bg = 'var(--bg-paper)', children }) {
  const reduce = useReducedMotion()
  const x = useMotionValue(0)
  // 赤は引いている間だけ敷く。常に敷くと、画面の倍率によって行の境目に赤い線が出る
  const backColor = useTransform(x, (v) => (v < 0 ? DELETE_RED : bg))
  const draggedRef = useRef(false)
  const openRef = useRef(false)
  const deleteLabel = label ? `${label}を削除` : undefined

  if (reduce) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'stretch', bgcolor: bg }}>
        <Box sx={{ flex: 1, minWidth: 0, cursor: onClick ? 'pointer' : 'default', ...FOCUS_SX }}
          onClick={onClick} {...pressable(onClick)}>
          {children}
        </Box>
        <Box component="button" type="button" aria-label={deleteLabel} onClick={onDelete}
          sx={{ width: 64, border: 'none', bgcolor: DELETE_RED, color: '#fff', fontSize: 13, fontFamily: 'inherit', cursor: 'pointer' }}>
          削除
        </Box>
      </Box>
    )
  }

  const settle = (to) => {
    openRef.current = to !== 0
    return animate(x, to, { type: 'spring', stiffness: 520, damping: 42 })
  }

  // 行を消すかどうかは親が決める（固定費は選ぶ画面が出る・保存に失敗もする）。
  // 画面の外へ飛ばしてしまうと、消えなかったときに行が見えないまま残る。
  // 消すと決まれば親が行ごと外すので、ここでは必ず元の位置へ戻す
  const commit = () => { settle(0); onDelete?.() }

  const onDragEnd = (_e, info) => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 390
    if (info.offset.x < -w * 0.45 || info.velocity.x < -1100) commit()
    else if (info.offset.x < -ACTION_W * 0.5 || info.velocity.x < -450) settle(-ACTION_W)
    else settle(0)
  }

  // スワイプ直後やアクション露出中のタップで編集を開かない
  const handleClick = (e) => {
    if (draggedRef.current) { draggedRef.current = false; return }
    if (openRef.current) { settle(0); return }
    onClick?.(e)
  }

  return (
    <Box sx={{ position: 'relative', overflow: 'hidden' }}>
      {/* 前面のドラッグ可能な行。包みは行がずれても幅いっぱいに残るので、タップは
          行だけが受け取る（包みが受け取ると、出てきた「削除」を押しても何も起きない） */}
      <Box sx={{
        position: 'relative', zIndex: 1, pointerEvents: 'none', '& > div': { pointerEvents: 'auto' },
        '& > div:focus-visible': FOCUS_SX['&:focus-visible'],
      }}>
        <MotionDiv
          style={{ x, background: bg, position: 'relative', cursor: onClick ? 'pointer' : 'default' }}
          drag="x"
          dragDirectionLock
          dragConstraints={{ left: -ACTION_W, right: 0 }}
          dragElastic={{ left: 0.35, right: 0 }}
          // 指の操作ではスワイプのあとに click が来ない。触れ直したときに戻さないと、
          // 次の 1 回のタップが無視される
          onPointerDown={() => { draggedRef.current = false }}
          onDrag={(_e, info) => { if (Math.abs(info.offset.x) > DRAG_SLOP) draggedRef.current = true }}
          onDragEnd={onDragEnd}
          onClick={handleClick}
          {...pressable(onClick)}
        >
          {children}
        </MotionDiv>
      </Box>
      {/* 背後の削除アクション。行に隠れて見えないので、キーボードでは止まらせない
          （キーボードからは行を開いて「削除」を押す） */}
      <MotionDiv style={{ ...BACK_STYLE, backgroundColor: backColor }}>
        <Box component="button" type="button" tabIndex={-1} aria-label={deleteLabel} onClick={commit} sx={ACTION_SX}>
          削除
        </Box>
      </MotionDiv>
    </Box>
  )
}
