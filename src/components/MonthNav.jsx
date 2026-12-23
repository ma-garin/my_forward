import { useState } from 'react'
import {
  Box, Stack, Typography, IconButton, Button,
  Dialog, DialogTitle, DialogContent, DialogActions,
} from '@mui/material'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import { ymOfDate, ymStr } from '../utils/date'

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)

const TAP_SX = { width: 40, height: 40 }
const LABEL_SX = {
  minWidth: 96, minHeight: 40, textAlign: 'center', border: 'none', bgcolor: 'transparent',
  fontFamily: 'inherit', color: 'inherit', cursor: 'pointer', px: 1, py: 0.25,
  borderRadius: 1.5, '&:active': { bgcolor: 'action.selected' },
}
// 左右の列を同じ幅にしておく。「今月へ」が出ても消えても、年月と矢印の位置が
// 動かない（続けて押している途中で矢印がずれない）
const ROW_SX  = { display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center' }
const GRID_SX = { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1 }

/**
 * 月ナビゲーション（クレカ・家計・支出一覧で共通）。
 *
 * 前後ボタンだけだと半年前を見るのに 6 タップかかるので、年月をタップして
 * 直接ジャンプできるようにしている。画面ごとに書くと見た目と操作が食い違うため
 * ここに一本化する。
 *
 * @param {(delta: number) => void} onStep 前後の月へ
 * @param {(year: number, month: number) => void} onJump 指定の月へ
 * @param {string} [currentYm] その画面の「今」（YYYY-MM）。請求月で動く画面では
 *   暦の今月と違うので、画面から渡す。渡すと、離れているときに「今月へ」を出す
 * @param {string} [caption] 月の下に出す期間（例: 12/16〜1/15 の利用分）
 */
export default function MonthNav({ year, month, onStep, onJump, currentYm, caption }) {
  const [open, setOpen] = useState(false)
  const [pickYear, setPickYear] = useState(year)

  const nowYm = currentYm ?? ymOfDate()
  const away  = !!currentYm && ymStr(year, month) !== currentYm

  const jump  = (y, m) => { onJump(y, m); setOpen(false) }
  const toNow = () => jump(...nowYm.split('-').map(Number))

  return (
    <>
      <Box sx={{ mb: 1.5 }}>
        <Box sx={ROW_SX}>
          <span />
          <Stack direction="row" alignItems="center" justifyContent="center">
            <IconButton size="small" aria-label="前の月" onClick={() => onStep(-1)} sx={TAP_SX}><ChevronLeftIcon /></IconButton>
            <Typography
              component="button" type="button" variant="subtitle2" fontWeight={600}
              aria-label={`年月を選択（現在: ${year}年${month}月）`}
              onClick={() => { setPickYear(year); setOpen(true) }}
              sx={LABEL_SX}
            >
              {year}年{month}月
            </Typography>
            <IconButton size="small" aria-label="次の月" onClick={() => onStep(1)} sx={TAP_SX}><ChevronRightIcon /></IconButton>
          </Stack>
          {away ? (
            <Button size="small" onClick={toNow}
              sx={{ justifySelf: 'start', minWidth: 0, minHeight: 40, px: 0.75, fontSize: 12, whiteSpace: 'nowrap' }}>
              今月へ
            </Button>
          ) : <span />}
        </Box>
        {caption && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center', fontSize: 11, lineHeight: 1.3 }}>
            {caption}
          </Typography>
        )}
      </Box>

      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ pb: 1, fontSize: 15 }}>年月を選択</DialogTitle>
        <DialogContent>
          <Stack direction="row" alignItems="center" justifyContent="center" sx={{ mb: 1.5 }}>
            <IconButton size="small" aria-label="前の年" onClick={() => setPickYear(y => y - 1)} sx={TAP_SX}>
              <ChevronLeftIcon />
            </IconButton>
            <Typography sx={{ minWidth: 72, textAlign: 'center', fontWeight: 700 }}>{pickYear}年</Typography>
            <IconButton size="small" aria-label="次の年" onClick={() => setPickYear(y => y + 1)} sx={TAP_SX}>
              <ChevronRightIcon />
            </IconButton>
          </Stack>
          <Box sx={GRID_SX}>
            {MONTHS.map(m => {
              const selected = pickYear === year && m === month
              // 今月は枠線で分かるようにする（遠い月まで飛んだあと戻る目印になる）
              const isNow = ymStr(pickYear, m) === nowYm
              return (
                <Button
                  key={m} size="small" onClick={() => jump(pickYear, m)}
                  variant={selected ? 'contained' : 'outlined'}
                  aria-current={isNow ? 'date' : undefined}
                  sx={{
                    minWidth: 0, minHeight: 40, fontSize: 13, fontWeight: selected ? 700 : 500,
                    ...(isNow && !selected ? { borderColor: 'primary.main', borderWidth: 2 } : null),
                  }}
                >
                  {m}月
                </Button>
              )
            })}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button size="small" onClick={toNow} sx={{ minHeight: 40 }}>今月</Button>
          <Button size="small" onClick={() => setOpen(false)} sx={{ minHeight: 40 }}>キャンセル</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
