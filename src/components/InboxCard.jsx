import { useState } from 'react'
import { Card, Box, Typography, Stack, Button, ButtonBase, Chip } from '@mui/material'
import CardHeaderBar from './CardHeaderBar'
import ExpenseDialog from './ExpenseDialog'
import { CARDS, CARD_LIST } from '../utils/ccStorage'
import { duplicateMessage } from '../utils/duplicates'
import { fmt } from '../utils/finance'
import { draftDefaults } from '../utils/inbox'
import { toast, toastUndo } from '../utils/toast'

// これより多いと家計の表が画面の外へ押し出されるので、畳んで残りの件数を出す
const FOLD_FROM = 6
const FOLDED_ROWS = 5

const labelOf = (d) => d.payee || '利用先なし'
const cardName = (cardId) => CARDS[cardId]?.shortName ?? '不明な支払い元'
const ymLabel = (ym) => `${Number(ym.slice(0, 4))}年${Number(ym.slice(5))}月分`

const hintOf = ({ recalled, category, transfer }) => {
  if (transfer) return 'チャージ（支出に数えません）'
  return recalled ? `前回と同じ: ${category}` : 'タップして分類を選ぶ'
}

function DraftRow({ draft, hint, onOpen, onDismiss }) {
  return (
    <Box sx={{ px: 2, pt: 0.5, pb: 0.75, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
      <ButtonBase
        onClick={onOpen}
        sx={{ width: '100%', minHeight: 44, gap: 1, justifyContent: 'space-between', textAlign: 'left', borderRadius: 1 }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" alignItems="center" gap={0.75} sx={{ minWidth: 0 }}>
            <Typography component="span" sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}>
              {draft.date.slice(5).replace('-', '/')}
            </Typography>
            <Chip
              component="span" size="small" label={cardName(draft.cardId)}
              sx={{ height: 20, fontSize: 11, bgcolor: CARDS[draft.cardId]?.color ?? '#616161', color: '#fff' }}
            />
            <Typography component="span" noWrap sx={{ fontSize: 13, fontWeight: 500 }}>{labelOf(draft)}</Typography>
          </Stack>
          <Typography component="span" noWrap sx={{ display: 'block', fontSize: 11, color: 'text.secondary' }}>
            {hint}
          </Typography>
        </Box>
        <Typography component="span" sx={{ fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
          ¥{fmt(draft.amount)}
        </Typography>
      </ButtonBase>
      {/* 並べて置くと押し間違える。行の両端に離す */}
      <Stack direction="row" justifyContent="space-between">
        <Button color="inherit" onClick={onDismiss} aria-label={`${labelOf(draft)}を無視する`}
          sx={{ minHeight: 40, minWidth: 72, px: 0, justifyContent: 'flex-start', fontSize: 12, color: 'text.secondary' }}>
          無視する
        </Button>
        <Button variant="contained" disableElevation onClick={onOpen} aria-label={`${labelOf(draft)}を登録`}
          sx={{ minHeight: 40, minWidth: 96, fontSize: 13 }}>
          登録
        </Button>
      </Stack>
    </Box>
  )
}

/**
 * カード利用通知から作った「未確定の支出」。
 *
 * 通知が届いたぶんをそのまま家計に入れると身に覚えのない行が増えるので、
 * ここで一度見せて、押したものだけ登録する。
 *   行をタップ・「登録」 … 同じ確認ダイアログを開く（押しただけでは保存しない）
 *   「無視する」         … 受信箱から外す（同じ通知が再び届いても復活しない。直後なら戻せる）
 *
 * どの支払い元の通知かは、見ているカードと関係が無い。渡されたものは全部出す。
 */
export default function InboxCard({ drafts, onAccept, onDismiss, categories }) {
  const [editing, setEditing] = useState(null)
  const [expanded, setExpanded] = useState(false)

  if (!drafts.length) return null

  const folded = drafts.length >= FOLD_FROM && !expanded
  const shown = folded ? drafts.slice(0, FOLDED_ROWS) : drafts

  const open = (draft) => setEditing({ draft, defaults: draftDefaults(draft, categories) })

  // 保存できなかった知らせは ToastHost が出す。一覧は変わらない
  const quietly = (fn) => { try { return fn() } catch { return false } }

  // false を返すと、ダイアログは入力を残したまま閉じない
  const accept = (payload) => {
    const saved = quietly(() => onAccept(editing.draft.id, payload))
    if (!saved) return saved
    const message = `登録しました（${ymLabel(saved.ym)}・${cardName(saved.cardId)}）`
    if (saved.duplicate) {
      toast(`${message}。${duplicateMessage(saved.duplicate)}`, { severity: 'warning', duration: 8000 })
    } else {
      toast(message)
    }
    return true
  }

  const dismiss = (draft) => {
    const done = quietly(() => onDismiss(draft.id))
    if (done) toastUndo(`「${labelOf(draft)}」を無視しました`, () => quietly(done.undo))
  }

  return (
    <>
      <Card sx={{ mb: 1.5 }}>
        <CardHeaderBar
          title={`未確定の支出 ${drafts.length}件`}
          right={
            <Typography variant="caption" sx={{ color: 'rgba(255,255,255,.75)', fontSize: 11, whiteSpace: 'nowrap' }}>
              カード利用通知から
            </Typography>
          }
        />
        {shown.map((d) => (
          <DraftRow
            key={d.id} draft={d} hint={hintOf(draftDefaults(d, categories))}
            onOpen={() => open(d)} onDismiss={() => dismiss(d)}
          />
        ))}
        {drafts.length >= FOLD_FROM && (
          <Button fullWidth onClick={() => setExpanded(folded)} aria-expanded={!folded}
            sx={{ minHeight: 44, fontSize: 13, borderTop: 1, borderColor: 'divider', borderRadius: 0 }}>
            {folded ? `ほか ${drafts.length - FOLDED_ROWS} 件を表示` : 'たたむ'}
          </Button>
        )}
      </Card>

      {editing && (
        <ExpenseDialog
          open
          title="通知から追加"
          initial={{ ...editing.draft, ...editing.defaults }}
          categories={categories}
          cardId={CARDS[editing.draft.cardId] ? editing.draft.cardId : CARD_LIST[0]?.id}
          onClose={() => setEditing(null)}
          onSave={accept}
        />
      )}
    </>
  )
}
