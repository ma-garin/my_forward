import { Box, Stack } from '@mui/material'
import { visibleCardList } from '../utils/cardVisibility'

/**
 * 押して選ぶ丸いボタン。見た目は 32px のまま、押せる範囲だけ 40px にしてある。
 * 支払い元・消費分類・日付の近道・候補で共通。
 *
 * @param {boolean} [selected] 選択中か。候補のように選択状態を持たないものは省く
 * @param {string} [color] 選択中の地の色
 * @param {boolean} [outlined] 選んでいないときも color の枠を出す
 */
export function ToggleChip({ selected, color = 'var(--surface-header)', outlined = false, children, ...props }) {
  return (
    <Box component="button" type="button" aria-pressed={selected} {...props}
      sx={{
        position: 'relative', flexShrink: 0, minHeight: 32, minWidth: 40, maxWidth: 200, px: 1.5, borderRadius: '16px',
        border: '1px solid', borderColor: outlined || selected ? color : 'transparent',
        bgcolor: selected ? color : outlined ? 'transparent' : 'var(--surface-muted)',
        color: selected ? '#fff' : 'text.secondary',
        fontFamily: 'inherit', fontSize: 12, fontWeight: selected || outlined ? 700 : 400,
        cursor: 'pointer', userSelect: 'none', WebkitTapHighlightColor: 'transparent',
        '&::after': { content: '""', position: 'absolute', inset: '-5px -3px' },
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
      }}>
      <Box component="span" sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {children}
      </Box>
    </Box>
  )
}

// 支払い元を選ぶチップの並び。クレカタブの切替・手動入力・編集ダイアログで共通。
// 画面ごとに書くと、折り返しの有無や選択色の付け方が食い違う（実際に 1 行に
// 押し込んで端が切れていた）。
//
// 並べるのは「表示中のカード」＋ 今選んでいるカード（隠されていても、外すと
// 現在値が選べない）。5 枚を超えると親の幅に収まらないので折り返す。
export default function CardChips({ value, onChange }) {
  return (
    <Stack direction="row" role="group" aria-label="支払い元" sx={{ flexWrap: 'wrap', minWidth: 0, gap: 1 }}>
      {visibleCardList(value).map((c) => (
        <ToggleChip key={c.id} outlined selected={value === c.id} color={c.color} onClick={() => onChange(c.id)}>
          {c.shortName}
        </ToggleChip>
      ))}
    </Stack>
  )
}
