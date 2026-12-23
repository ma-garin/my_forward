import { useState } from 'react'
import {
  Alert, Box, Button, ButtonBase, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, IconButton, Stack, Switch, TextField, Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import CheckIcon from '@mui/icons-material/Check'
import DeleteIcon from '@mui/icons-material/Delete'
import EditIcon from '@mui/icons-material/Edit'
import { loadAccounts } from '../utils/accounts'
import { cutoffLabel, paymentLabel } from '../utils/billingCycle'
import { loadHiddenCards, paymentCardKey, setCardVisible } from '../utils/cardVisibility'
import {
  cardHasRecords, countRebucket, loadCards, loadFixed, loadVar, primaryCard, rebucketVar, saveCards, varMonths,
} from '../utils/ccStorage'
import { fmt, newId } from '../utils/finance'
import { toast, toastUndo } from '../utils/toast'
import { trySave } from '../utils/trySave'

const COLORS = [
  { value: '#37474f', label: 'グレー' }, { value: '#1b5e20', label: '緑' }, { value: '#1a237e', label: '紺' },
  { value: '#4a148c', label: '紫' }, { value: '#b71c1c', label: '赤' }, { value: '#e65100', label: 'オレンジ' },
]

// 29〜31 日は無い月があるので選ばせず「月末」にまとめる。保存する値は、
// 締め日の月末が 0、支払日の月末が 31（日付の計算が、その月の末日に合わせる）
const DAYS = Array.from({ length: 28 }, (_, i) => i + 1)
const CUTOFF_END = 0
const PAYMENT_END = 31
const isDay = (d) => DAYS.includes(d)

const toCutoffDay = (d) => (isDay(d) ? d : CUTOFF_END)
const toPaymentDay = (d) => (isDay(d) ? d : PAYMENT_END)

const ICON_BUTTON_SX = { width: 40, height: 40 }
const DIALOG_ACTIONS_SX = { '& button': { minHeight: 40 } }

/** カード 1 枚を差し込んだ一覧。月の区切りに使うのは 1 枚だけにする */
function withCard(cards, card) {
  const others = cards.map((c) => {
    if (c.id === card.id || !card.primary || !c.primary) return c
    const { primary: _, ...rest } = c
    return rest
  })
  return others.some((c) => c.id === card.id)
    ? others.map((c) => (c.id === card.id ? card : c))
    : [...others, card]
}

function countRecords(cardId) {
  return {
    fixed: loadFixed(cardId).length,
    variable: varMonths(cardId).reduce((s, ym) => s + loadVar(cardId, ym).length, 0),
  }
}

function DaySelect({ label, value, endValue, onChange }) {
  return (
    <TextField select label={label} size="small" fullWidth value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
      {DAYS.map((d) => <option key={d} value={d}>{d}日</option>)}
      <option value={endValue}>月末</option>
    </TextField>
  )
}

function SwitchRow({ label, note, checked, disabled, onChange }) {
  return (
    <FormControlLabel
      control={<Switch size="small" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
        slotProps={{ input: { 'aria-label': label } }} />}
      sx={{ minHeight: 40, mr: 0 }}
      label={
        <Box>
          <Typography variant="body2">{label}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.4 }}>{note}</Typography>
        </Box>
      }
    />
  )
}

function ColorPicker({ value, onChange }) {
  // 既定の支払い元は一覧に無い色を持つ。現在の色を並べないと、選び直せない
  const colors = COLORS.some((c) => c.value === value) ? COLORS : [{ value, label: '現在の色' }, ...COLORS]
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">カラー</Typography>
      <Stack direction="row" flexWrap="wrap" role="radiogroup" aria-label="カラー">
        {colors.map((c) => (
          <ButtonBase key={c.value} role="radio" aria-checked={value === c.value} aria-label={c.label}
            onClick={() => onChange(c.value)} sx={{ width: 40, height: 40, borderRadius: '50%' }}>
            <Box sx={{
              width: 28, height: 28, borderRadius: '50%', bgcolor: c.value, color: '#fff',
              border: '1px solid var(--divider)', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              {value === c.value && <CheckIcon sx={{ fontSize: 18 }} />}
            </Box>
          </ButtonBase>
        ))}
      </Stack>
    </Box>
  )
}

function AccountSelect({ accounts, value, onChange }) {
  if (accounts.length === 0) {
    return (
      <Box>
        <Typography variant="body2">引き落とし口座</Typography>
        <Typography variant="caption" color="text.secondary">家計タブの資産で口座を追加すると選択できます</Typography>
      </Box>
    )
  }
  return (
    <TextField select label="引き落とし口座" size="small" fullWidth value={value}
      onChange={(e) => onChange(e.target.value)}
      helperText="支払日の残高の過不足を、家計タブと通知で知らせます"
      slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}>
      <option value="">指定しない</option>
      {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </TextField>
  )
}

function CardDialog({ initial, isPrimary, onSave, onClose }) {
  const [accounts] = useState(loadAccounts)
  const [f, setF] = useState(() => ({
    name:       initial?.name ?? '',
    shortName:  initial?.shortName ?? '',
    color:      initial?.color ?? COLORS[0].value,
    // 残高払い（現金・PayPay・Suica）は締め日も支払日も持たない。
    // クレジットカードと同じ扱いにすると、来ない支払日の通知が出る
    noBilling:  initial?.noBilling ?? false,
    cutoffDay:  toCutoffDay(initial?.cutoffDay ?? 15),
    paymentDay: initial?.noBilling ? 10 : toPaymentDay(initial?.paymentDay ?? 10),
    primary:    isPrimary,
    // 消した口座を指したままなら、指定なしに見せる
    accountId:  accounts.some((a) => a.id === initial?.accountId) ? initial.accountId : '',
  }))
  const set = (patch) => setF((prev) => ({ ...prev, ...patch }))

  const name = f.name.trim()
  const shortName = f.shortName.trim()

  const save = () => {
    // 付け外しする印は、外したときに元のカードの値が残らないよう一度落とす
    const { noBilling: _n, primary: _p, accountId: _a, ...rest } = initial ?? { id: newId() }
    onSave({
      ...rest,
      name, shortName, color: f.color,
      cutoffDay:  f.noBilling ? 0 : f.cutoffDay,
      paymentDay: f.noBilling ? 0 : f.paymentDay,
      ...(f.noBilling && { noBilling: true }),
      ...(f.primary && { primary: true }),
      ...(!f.noBilling && f.accountId && { accountId: f.accountId }),
    })
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{initial ? 'カードを編集' : 'カードを追加'}</DialogTitle>
      <DialogContent>
        <Stack gap={1.5} sx={{ pt: 1 }}>
          <TextField label="カード名" value={f.name} onChange={(e) => set({ name: e.target.value })} size="small" fullWidth />
          <TextField label="略称（タブ表示名）" value={f.shortName} onChange={(e) => set({ shortName: e.target.value })} size="small" fullWidth />
          <SwitchRow label="残高払い・現金" checked={f.noBilling} onChange={(v) => set({ noBilling: v })}
            note="電子マネー（PayPay・Suica）や現金（締め日・支払日なし）" />
          {!f.noBilling && (
            <>
              <Stack direction="row" gap={1}>
                <DaySelect label="締め日" value={f.cutoffDay} endValue={CUTOFF_END} onChange={(v) => set({ cutoffDay: v })} />
                <DaySelect label="支払日（翌月）" value={f.paymentDay} endValue={PAYMENT_END} onChange={(v) => set({ paymentDay: v })} />
              </Stack>
              <AccountSelect accounts={accounts} value={f.accountId} onChange={(v) => set({ accountId: v })} />
            </>
          )}
          {/* 外すだけだと、どのカードで区切るのか決まらない。ほかのカードで選んで移す */}
          <SwitchRow label="家計の月の区切りに使う" checked={f.primary} disabled={isPrimary}
            onChange={(v) => set({ primary: v })}
            note={`生活費の週数・家計タブの月・ウィジェットを、このカードの締め日で区切ります。${
              isPrimary ? '変更する場合は、ほかのカードでオンにしてください' : '設定できるのは 1 枚のみです'}`} />
          <ColorPicker value={f.color} onChange={(v) => set({ color: v })} />
        </Stack>
      </DialogContent>
      <DialogActions sx={DIALOG_ACTIONS_SX}>
        <Button onClick={onClose} color="inherit">キャンセル</Button>
        <Button variant="contained" disableElevation disabled={!name || !shortName} onClick={save}>保存</Button>
      </DialogActions>
    </Dialog>
  )
}

/** 締め日を変更と記録の請求月が動く。何件動くかを見せてから変える */
function CutoffConfirm({ from, card, count, onConfirm, onClose }) {
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ fontSize: 16 }}>{fmt(count)} 件の請求月が変わります</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary">
          {cutoffLabel(from)}から{cutoffLabel(card)}に変更すると、登録済みの変動費 {fmt(count)} 件が新しい締め日の請求月に移ります。
          日付と金額は変わりませんが、月ごとの合計は変わります。
        </Typography>
      </DialogContent>
      <DialogActions sx={DIALOG_ACTIONS_SX}>
        <Button onClick={onClose} color="inherit">戻る</Button>
        <Button onClick={onConfirm} variant="contained" disableElevation>締め日を変更</Button>
      </DialogActions>
    </Dialog>
  )
}

function DeleteConfirm({ card, records, isPrimary, onConfirm, onClose }) {
  const counts = [
    records.fixed > 0 && `固定費 ${fmt(records.fixed)} 件`,
    records.variable > 0 && `変動費 ${fmt(records.variable)} 件`,
  ].filter(Boolean).join('・')
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ fontSize: 16 }}>「{card.name}」を削除しますか？</DialogTitle>
      <DialogContent>
        <Alert severity="warning" sx={{ fontSize: 13 }}>
          {counts ? `${counts}の記録があります。` : '記録があります。'}
          削除すると、画面と合計に表示されなくなります。
          {isPrimary && '家計の月の区切りは、残りのカードから自動で選択されます。'}
        </Alert>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
          使用しなくなった場合は、一覧のスイッチで非表示にすると、過去の合計は維持されます。
        </Typography>
      </DialogContent>
      <DialogActions sx={DIALOG_ACTIONS_SX}>
        <Button onClick={onClose} color="inherit">キャンセル</Button>
        <Button onClick={onConfirm} color="error" variant="contained" disableElevation>削除する</Button>
      </DialogActions>
    </Dialog>
  )
}

function CardRow({ card, accountName, isPrimary, visible, canDelete, onToggle, onEdit, onDelete }) {
  return (
    <Box sx={{ p: 1.5, border: '1px solid var(--divider)', borderRadius: 2, borderLeft: `4px solid ${card.color}` }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" gap={0.5}>
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" alignItems="center" gap={0.75}>
            <Typography fontWeight={600} fontSize={14} noWrap sx={{ minWidth: 0 }}>{card.name}</Typography>
            <Chip label={card.shortName} size="small"
              sx={{ height: 20, fontSize: 11, fontWeight: 700, bgcolor: card.color, color: '#fff', maxWidth: 88 }} />
          </Stack>
          {/* 残高払いに締め日・支払日は無い。0 日払いと出すと嘘になる */}
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {card.noBilling ? '残高払い・現金（締め日なし）' : `${cutoffLabel(card)} ${paymentLabel(card)}`}
          </Typography>
          {accountName && (
            <Typography noWrap variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              引き落とし口座: {accountName}
            </Typography>
          )}
          {isPrimary && (
            <Typography variant="caption" sx={{ display: 'block', fontWeight: 700 }}>家計の月の区切り</Typography>
          )}
        </Box>
        <Stack direction="row" alignItems="center" sx={{ flexShrink: 0 }}>
          {/* 隠すのは並びだけ。合計や家計タブの合算からは外さない */}
          <Switch size="small" checked={visible} onChange={(e) => onToggle(e.target.checked)}
            slotProps={{ input: { 'aria-label': `${card.name} を表示` } }} />
          <IconButton aria-label={`${card.name} を編集`} onClick={onEdit} sx={ICON_BUTTON_SX}>
            <EditIcon fontSize="small" />
          </IconButton>
          <IconButton aria-label={`${card.name} を削除`} disabled={!canDelete} onClick={onDelete} sx={ICON_BUTTON_SX}>
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Stack>
      </Stack>
    </Box>
  )
}

export default function CardSettings() {
  const [cards, setCards] = useState(loadCards)
  const [accounts] = useState(loadAccounts)
  const [dlg, setDlg] = useState(null)           // null | { initial? }
  const [cutoff, setCutoff] = useState(null)     // 締め日の変更の確認 { from, card, count }
  const [deleting, setDeleting] = useState(null) // 記録があるカードを消す前の確認 { card, records }
  // 隠しているものの一覧。消すのと違い、隠すだけなら合計は変わらない
  const [hidden, setHidden] = useState(loadHiddenCards)
  // 選んでいないときに自動で決まるカードも含めて、今どれで区切っているか
  const primaryId = primaryCard()?.id

  const toggleVisible = (id, visible) => {
    setCardVisible(paymentCardKey(id), visible)
    setHidden(loadHiddenCards())
  }

  const commit = (card) => {
    if (!saveCards(withCard(cards, card))) return
    // 締め日と記録の置き場所は必ず一緒に変える。記録を移せなかったら締め日も戻す
    const from = cards.find((c) => c.id === card.id)
    let moved = 0
    if (from && from.cutoffDay !== card.cutoffDay
      && !trySave(() => { moved = rebucketVar(card.id, card.cutoffDay) })) {
      saveCards(cards)
      return
    }
    setCards(loadCards())
    setCutoff(null)
    setDlg(null)
    toast(moved > 0 ? `${fmt(moved)} 件を新しい請求月に移しました` : `「${card.name}」を保存しました`)
  }

  const handleSave = (card) => {
    const from = cards.find((c) => c.id === card.id)
    const count = from && from.cutoffDay !== card.cutoffDay ? countRebucket(card.id, card.cutoffDay) : 0
    if (count > 0) setCutoff({ from, card, count })
    else commit(card)
  }

  const remove = (card) => {
    setDeleting(null)
    const index = cards.findIndex((c) => c.id === card.id)
    const rest = cards.filter((c) => c.id !== card.id)
    // 1 枚も無いと、記録の付け先も月の区切りも決まらない
    if (rest.length === 0 || !saveCards(rest)) return
    setCards(loadCards())
    toastUndo(`「${card.name}」を削除しました`, () => {
      const now = loadCards().filter((c) => c.id !== card.id)
      const list = [...now.slice(0, index), card, ...now.slice(index)]
      if (saveCards(withCard(list, card))) setCards(loadCards())
    })
  }

  const handleDelete = (card) => {
    if (cardHasRecords(card.id)) setDeleting({ card, records: countRecords(card.id) })
    else remove(card)
  }

  return (
    <Box sx={{ p: 2 }}>
      <Typography variant="subtitle1" fontWeight={700} sx={{ mb: 2 }}>カード設定</Typography>

      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
        クレジットカードのほか、現金・電子マネーも支払い元として追加できます。
        使用しない支払い元は、スイッチで非表示にできます（合計は変わりません）。
      </Typography>

      {cards.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          支払い元がありません。追加してください。
        </Typography>
      )}

      <Stack gap={1} sx={{ mb: 2 }}>
        {cards.map((card) => (
          <CardRow
            key={card.id}
            card={card}
            accountName={card.noBilling ? undefined : accounts.find((a) => a.id === card.accountId)?.name}
            isPrimary={card.id === primaryId}
            visible={!hidden.includes(paymentCardKey(card.id))}
            canDelete={cards.length > 1}
            onToggle={(v) => toggleVisible(card.id, v)}
            onEdit={() => setDlg({ initial: card })}
            onDelete={() => handleDelete(card)}
          />
        ))}
      </Stack>
      {cards.length === 1 && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
          最後の 1 枚は削除できません。入れ替える場合は、先に新しいカードを追加してください。
        </Typography>
      )}

      <Button variant="outlined" startIcon={<AddIcon />} fullWidth sx={{ minHeight: 44 }} onClick={() => setDlg({})}>
        カードを追加
      </Button>

      {dlg && (
        <CardDialog initial={dlg.initial} isPrimary={!!dlg.initial && dlg.initial.id === primaryId}
          onSave={handleSave} onClose={() => setDlg(null)} />
      )}
      {cutoff && <CutoffConfirm {...cutoff} onConfirm={() => commit(cutoff.card)} onClose={() => setCutoff(null)} />}
      {deleting && (
        <DeleteConfirm {...deleting} isPrimary={deleting.card.id === primaryId}
          onConfirm={() => remove(deleting.card)} onClose={() => setDeleting(null)} />
      )}
    </Box>
  )
}
