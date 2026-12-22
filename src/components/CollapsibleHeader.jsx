import { Box, ButtonBase, IconButton, Typography } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'

const BAR_SX = {
  bgcolor: 'var(--surface-header)', color: '#fff', minHeight: 44, pr: 0.5,
  display: 'flex', alignItems: 'center',
}
const TOGGLE_SX = {
  flex: 1, minWidth: 0, minHeight: 44, pl: 2, pr: 0.5, gap: 1, font: 'inherit', color: 'inherit',
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', textAlign: 'left',
}
const SUB_SX = { fontSize: 11, lineHeight: 1.3, color: 'rgba(255,255,255,.75)', whiteSpace: 'nowrap' }

/** 見出し行に並べる操作ボタン。アイコンだけなので label を必ず付ける */
export function HeaderAction({ label, onClick, children, ...rest }) {
  return (
    <IconButton aria-label={label} onClick={onClick}
      sx={{ width: 40, height: 40, flexShrink: 0, color: '#fff', '& svg': { fontSize: 20 } }} {...rest}>
      {children}
    </IconButton>
  )
}

/**
 * 折りたためる一覧の見出し（固定費・変動費・年間サマリー）。
 *
 * 開閉は左側のボタンだけが受け持ち、追加や検索などの操作（actions）はその外に
 * 並べる。以前は帯の全体が開閉で、中のボタンが押すたびに伝播を止めていた。
 * ボタンの入れ子も作れないので、読み上げでは開閉できることが分からなかった。
 *
 * right / rightSub … 金額とその補足。rightSubColor は補足の色
 */
export default function CollapsibleHeader({ title, sub, right, rightSub, rightSubColor, open, onToggle, actions }) {
  return (
    <Box sx={BAR_SX}>
      <ButtonBase onClick={onToggle} aria-expanded={open} sx={TOGGLE_SX}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
          <ExpandMoreIcon sx={{ fontSize: 18, flexShrink: 0, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} />
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3, whiteSpace: 'nowrap' }}>{title}</Typography>
            {sub && <Typography noWrap sx={SUB_SX}>{sub}</Typography>}
          </Box>
        </Box>
        <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
            {right}
          </Typography>
          {rightSub && (
            <Typography sx={{ ...SUB_SX, ...(rightSubColor && { color: rightSubColor }) }}>{rightSub}</Typography>
          )}
        </Box>
      </ButtonBase>
      {actions}
    </Box>
  )
}
