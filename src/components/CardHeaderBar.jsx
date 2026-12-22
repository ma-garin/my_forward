import { Box, Typography, Stack } from '@mui/material'
import CollapsibleHeader from './CollapsibleHeader'

/**
 * カード上部の色付きヘッダーバー（共通コンポーネント）。
 *
 * onToggle を渡すと開閉できる見出しになる（CollapsibleHeader と同じ見た目）。
 * 画面側は開閉の state と、畳んでも見せたい結論（right）だけ渡す。
 *
 * props:
 *  - title:  ヘッダー文言（string）
 *  - right:  右寄せ要素（任意）。onToggle のときは文字だけ（ボタンの中にボタンは置けない）
 *  - rightSub: right の補足（任意・onToggle のときだけ）。長い結論は 2 行に分けて題名を残す
 *  - startIcon: タイトル左のアイコン（任意）
 *  - open, onToggle: 開閉するカードのとき
 *  - onClick, sx: passthrough
 */
export default function CardHeaderBar({ title, right, rightSub, startIcon, open = false, onToggle, onClick, sx }) {
  if (onToggle) return <CollapsibleHeader title={title} right={right} rightSub={rightSub} open={open} onToggle={onToggle} />
  return (
    <Box
      onClick={onClick}
      sx={{
        bgcolor: 'var(--surface-header)', color: '#fff',
        px: 2, py: 0.75, gap: 1,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        ...(onClick && { userSelect: 'none', cursor: 'pointer' }),
        ...sx,
      }}
    >
      <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 0 }}>
        {startIcon}
        <Typography
          variant="caption"
          sx={{ color: 'rgba(255,255,255,.9)', fontWeight: 600, letterSpacing: 0.5 }}
          noWrap
        >
          {title}
        </Typography>
      </Stack>
      {right}
    </Box>
  )
}
