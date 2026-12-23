import { useState } from 'react'
import { Box, FormControlLabel, Switch, Typography } from '@mui/material'
import { HIDEABLE_CARDS, loadHiddenCards, setCardVisible } from '../utils/cardVisibility'

// 行のどこを押しても切り替わる。小さなスイッチだけを狙わせない
const ROW_SX = { display: 'flex', justifyContent: 'space-between', m: 0, minHeight: 44 }

/**
 * 画面のカードの表示 / 非表示。
 * 使わないカードを隠して、よく見るものを上に残す。いつでも戻せる。
 */
export default function CardVisibilitySettings() {
  const [hidden, setHidden] = useState(loadHiddenCards)

  const toggle = (id, visible) => {
    setCardVisible(id, visible)
    setHidden(loadHiddenCards())
  }

  return (
    <Box sx={{ p: 2 }}>
      <Typography variant="subtitle1" fontWeight={700}>表示するカード</Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
        オフにしたカードは画面に表示されません（データは保持されます）。いつでも再表示できます。
      </Typography>

      {HIDEABLE_CARDS.map((group) => (
        <Box key={group.tab} sx={{ mb: 2 }}>
          <Typography variant="caption" fontWeight={700} color="text.secondary"
            sx={{ display: 'block', mb: 0.5 }}>
            {group.tab}タブ
          </Typography>
          <Box sx={{ border: '1px solid var(--divider)', borderRadius: 2, px: 1.5 }}>
            {group.items.map((item, i) => (
              <FormControlLabel
                key={item.id}
                labelPlacement="start"
                label={item.label}
                slotProps={{ typography: { fontSize: 13 } }}
                sx={{ ...ROW_SX, borderTop: i > 0 ? '1px solid var(--surface-line)' : 'none' }}
                control={
                  <Switch size="small" checked={!hidden.includes(item.id)}
                    onChange={(e) => toggle(item.id, e.target.checked)} />
                }
              />
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  )
}
