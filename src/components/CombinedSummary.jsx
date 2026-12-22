import { useReducer, useState } from 'react'
import { Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
         Divider, Stack, TextField, Typography } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import EditIcon from '@mui/icons-material/Edit'
import { yen } from '../utils/expenseTotals'
import { getCCTotal, fmt, newId } from '../utils/finance'
import { takeHomeFor, incomeDiffLabel } from '../utils/income'
import { fixedEditChanges } from '../utils/fixedCost'
import { livingWeeksFor, monthlyBalance } from '../utils/monthly'
import {
  CARD_LIST,
  loadLimit, loadLivingOverride, loadLivingUnit,
  loadSalaryOverride, saveSalaryOverride,
  dismissSummaryFixedDropped, removeSummaryItem, summaryFixedDropped, summaryFixedForYm, upsertSummaryItem,
} from '../utils/ccStorage'
import { trySave } from '../utils/trySave'
import { parseAmount } from '../utils/amount'
import AmountField from './AmountField'
import CardHeaderBar from './CardHeaderBar'
import FixedDeleteDialog from './FixedDeleteDialog'
import ScopeChoice from './ScopeChoice'
import WeeklyBudgetDialog from './WeeklyBudgetDialog'

const COMMON_FIXED = ['家賃', '保険', '奨学金', 'サブスク', '通信費']

const NUM_SX = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', flexShrink: 0 }
const HEAD_SX = { fontSize: 12, fontWeight: 700 }
// 直せる行。行全体を押せるようにし、鉛筆と下線で押せると分かるようにする
const EDIT_ROW_SX = {
  width: '100%', minHeight: 40, px: 0, py: 0.5, gap: 1, border: 'none', bgcolor: 'transparent',
  color: 'inherit', fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
  '&:active': { bgcolor: 'action.selected' },
}


function EditRow({ label, note, value, onClick, ariaLabel }) {
  return (
    <Box component="button" type="button" aria-label={ariaLabel} onClick={onClick} sx={EDIT_ROW_SX}>
      <Box sx={{ minWidth: 0 }}>
        <Typography noWrap sx={{ fontSize: 13 }}>{label}</Typography>
        {note && <Typography sx={{ fontSize: 11, color: 'text.secondary' }}>{note}</Typography>}
      </Box>
      <Stack component="span" direction="row" alignItems="center" gap={0.75} sx={{ flexShrink: 0 }}>
        <Typography component="span" sx={{ fontSize: 13, textDecoration: 'underline', textUnderlineOffset: 3, ...NUM_SX }}>
          {value}
        </Typography>
        <EditIcon sx={{ fontSize: 15, color: 'text.secondary' }} />
      </Stack>
    </Box>
  )
}

/**
 * 予定（月間上限どおりに使った場合）と実績。上限を決めていないと並べる意味が無い。
 * @param {{ total: number, partial: boolean }} plan 全部の支払い元の予定の合計と、
 *   実績で埋めた支払い元があるか
 */
function PlanTable({ b, plan }) {
  // 生活費もカードで払うので、上限の中に入っている。予定の側にもう一度足さない
  const rows = [
    { label: '収入', plan: b.income, actual: b.income },
    { label: '固定費', plan: b.fixed, actual: b.fixed },
    { label: 'カード・現金', plan: plan.total, actual: b.cards },
    // 締め日を過ぎた月は、もう出ていくお金が無い
    ...(b.closed ? [] : [{ label: '生活費の残り', plan: null, actual: b.living }]),
  ]
  const cell = { flex: 1, fontSize: 12, textAlign: 'right', ...NUM_SX }
  const planBalance = b.income - b.fixed - plan.total
  const tone = (v) => (v < 0 ? 'error.main' : 'success.main')
  return (
    <Box sx={{ mt: 1.5, px: 1.25, py: 1, bgcolor: 'var(--surface-subtle)', borderRadius: 1 }}>
      <Stack direction="row" gap={1}>
        <Box sx={{ flex: 1.4 }} />
        <Typography sx={{ ...cell, fontSize: 11, color: 'text.secondary' }}>予定（月間上限）</Typography>
        <Typography sx={{ ...cell, fontSize: 11, color: 'text.secondary' }}>実績</Typography>
      </Stack>
      {rows.map(({ label, plan, actual }) => (
        <Stack key={label} direction="row" gap={1} alignItems="baseline" sx={{ py: 0.5 }}>
          <Typography sx={{ flex: 1.4, fontSize: 12, color: 'text.secondary' }}>{label}</Typography>
          <Typography sx={cell}>{plan === null ? '上限に含む' : yen(plan)}</Typography>
          <Typography sx={cell}>{yen(actual)}</Typography>
        </Stack>
      ))}
      <Divider sx={{ my: 0.5 }} />
      <Stack direction="row" gap={1} alignItems="baseline">
        <Typography sx={{ flex: 1.4, fontSize: 12, fontWeight: 700 }}>残る額</Typography>
        <Typography sx={{ ...cell, fontSize: 14, fontWeight: 700, color: tone(planBalance) }}>{yen(planBalance)}</Typography>
        <Typography sx={{ ...cell, fontSize: 14, fontWeight: 700, color: tone(b.balance) }}>{yen(b.balance)}</Typography>
      </Stack>
      {plan.partial && (
        <Typography sx={{ mt: 0.5, fontSize: 11, color: 'text.secondary' }}>
          上限を決めていない支払い元は、予定にも実績の額を使っています
        </Typography>
      )}
    </Box>
  )
}

/** カードを通さない固定費の追加・編集。開くたびに作り直す */
function FixedItemDialog({ target, ym, usedLabels, onClose, onSave, onDelete }) {
  const [label, setLabel] = useState(target.label)
  const [amount, setAmount] = useState(target.amount ? String(target.amount) : '')
  const isNew = !target.id
  const [scope, setScope] = useState(isNew ? 'all' : 'from')
  const valid = label.trim() !== '' && parseAmount(amount) > 0
  // 金額は見ている月のもの。過去の月に響くときだけ、いつからかを聞く
  const asksScope = !isNew && valid
    && fixedEditChanges(target, { ...target, amount: parseAmount(amount) }, ym, false).length > 0
  const chips = COMMON_FIXED.filter((x) => !usedLabels.includes(x))

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ pb: 1, fontSize: 15 }}>{isNew ? '固定費を追加' : '固定費を編集'}</DialogTitle>
      <DialogContent sx={{ pt: '8px !important' }}>
        <Stack gap={2}>
          {isNew && chips.length > 0 && <LabelChips labels={chips} selected={label} onPick={setLabel} />}
          <TextField label="項目名" value={label} onChange={(e) => setLabel(e.target.value)} size="small" fullWidth />
          <AmountField value={amount} onChange={setAmount} label="1ヶ月の金額"
            autoFocus={isNew && target.label !== ''} />
          {isNew && (
            <ScopeChoice question="いつから入れますか" adding ym={ym} value={scope} onChange={setScope} />
          )}
          {asksScope && (
            <ScopeChoice question={`¥${fmt(target.amount)} → ¥${fmt(parseAmount(amount))} をいつから変えますか`}
              ym={ym} value={scope} onChange={setScope} />
          )}
          <Typography variant="caption" color="text.secondary">
            口座振替や振込など、カードの記録に出てこないものを入れます
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        {!isNew && <Button color="error" onClick={onDelete} sx={{ minHeight: 40, mr: 'auto' }}>削除</Button>}
        <Button onClick={onClose} sx={{ minHeight: 40 }}>キャンセル</Button>
        <Button variant="contained" disabled={!valid} sx={{ minHeight: 40 }}
          onClick={() => onSave({ ...target, label: label.trim(), amount: parseAmount(amount) }, scope)}>
          保存
        </Button>
      </DialogActions>
    </Dialog>
  )
}

function LabelChips({ labels, selected, onPick }) {
  return (
    <Stack direction="row" flexWrap="wrap" gap={1}>
      {labels.map((x) => (
        <Chip key={x} label={x} variant={x === selected ? 'filled' : 'outlined'}
          color={x === selected ? 'primary' : 'default'} onClick={() => onPick(x)}
          sx={{ height: 40, borderRadius: 20, fontSize: 13 }} />
      ))}
    </Stack>
  )
}

/**
 * 支出合計（全部の支払い元 ＋ カードを通さない固定費 ＋ 生活費の残り）。
 *
 * 合計は monthlyBalance の expense をそのまま出す。以前はここで固定費と生活費予算を
 * 足し直していて、カードで払った食費が予算とカードの両方に入っていた。
 */
export default function CombinedSummary({ ym, onChanged }) {
  // 数字は描くたびに保存先から読む（state に写すと、ほかのカードで直した値とずれる）
  const [, redraw] = useReducer((n) => n + 1, 0)
  const [editing, setEditing] = useState(null)       // 固定費の編集対象。null なら閉じている
  const [deleting, setDeleting] = useState(null)
  const [budgetOpen, setBudgetOpen] = useState(false)

  const b = monthlyBalance(ym)
  const income = takeHomeFor(ym)
  const allCards = CARD_LIST.map((card) => ({
    card, total: getCCTotal(card.id, ym).total, limit: parseFloat(loadLimit(card.id)) || 0,
  }))
  const perCard = allCards.filter((x) => x.total !== 0)
  const hasLimit = allCards.some((x) => x.limit > 0)
  // 上限の無い支払い元を 0 円の予定にすると、実績より多く残るように見える
  const plan = {
    total: allCards.reduce((s, x) => s + (x.limit > 0 ? x.limit : x.total), 0),
    partial: perCard.some((x) => x.limit <= 0),
  }
  const fixedItems = summaryFixedForYm(ym)
  const dropped = fixedItems.length === 0 && summaryFixedDropped()
  const unit = loadLivingUnit()
  const overridden = loadLivingOverride(ym) != null

  const changed = () => { redraw(); onChanged?.() }

  // 保存できなければ閉じない（入れた内容が消えるため）。知らせは ToastHost が出す
  const saveItem = (item, scope) => {
    const next = item.id ? item : { ...item, id: newId(), ...(scope === 'from' && { startYm: ym }) }
    if (!trySave(() => { upsertSummaryItem({ item: next, viewYm: ym, scope }) })) return
    setEditing(null)
    changed()
  }

  const openAdd = (label = '') => setEditing({ label, amount: 0 })
  const budgetBasis = overridden ? 'この月だけの予算' : `${livingWeeksFor(ym)}週 × ¥${fmt(unit)}`
  const livingNote = b.livingBudget === 0
    ? '決めると、まだ使っていないぶんを支出に見込みます'
    : b.closed
      ? `${budgetBasis}・使用 ${fmt(b.livingSpent)}。締め日を過ぎたので、残りは支出に入れていません`
      : `予算 ${fmt(b.livingBudget)}（${budgetBasis}）− 使用 ${fmt(b.livingSpent)}`

  return (
    <>
      <Card sx={{ mb: 1.5 }}>
        <CardHeaderBar title="支出合計" />
        <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
          <Typography data-testid="expense-total" sx={{ fontSize: 24, lineHeight: 1.2, fontWeight: 700, ...NUM_SX }}>
            {yen(b.expense)}
          </Typography>

          {/* 支払い元ごと。使っていないものまで並べると合計が探しにくい */}
          <Stack direction="row" justifyContent="space-between" alignItems="baseline" sx={{ mt: 1.5 }}>
            <Typography sx={HEAD_SX}>カード・現金</Typography>
            <Typography sx={{ ...HEAD_SX, ...NUM_SX }}>{yen(b.cards)}</Typography>
          </Stack>
          {perCard.length === 0 ? (
            <Typography sx={{ fontSize: 12, color: 'text.secondary', mt: 0.5 }}>
              この月の記録はまだありません。クレカタブの + から足せます
            </Typography>
          ) : perCard.map(({ card, total }) => (
            <Stack key={card.id} direction="row" alignItems="center" gap={1} sx={{ mt: 0.5 }}>
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: card.color, flexShrink: 0,
                border: '1px solid var(--divider)' }} />
              <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 13 }}>{card.shortName}</Typography>
              <Typography sx={{ fontSize: 13, ...NUM_SX }}>{yen(total)}</Typography>
            </Stack>
          ))}

          <Divider sx={{ my: 1.25 }} />

          {/* 給与が未入力でも直せる。入口を収入の有無で隠すと、入れた額を消せなくなる */}
          <Stack direction="row" justifyContent="space-between" alignItems="center">
            <Typography sx={HEAD_SX}>カードを通さない固定費</Typography>
            <Button startIcon={<AddIcon />} aria-label="固定費を追加" onClick={() => openAdd()}
              sx={{ minHeight: 40, fontSize: 12 }}>
              追加
            </Button>
          </Stack>
          {fixedItems.length === 0 ? (
            <>
              {dropped ? (
                <Box role="status" sx={{ mb: 1, px: 1.25, py: 1, borderRadius: 1, bgcolor: 'var(--tint-orange)' }}>
                  <Typography sx={{ fontSize: 12 }}>
                    前の版では、例の金額（家賃など）が支出に入っていました。今は空なので、自分の金額を入れてください
                  </Typography>
                  <Button size="small" sx={{ minHeight: 40, fontSize: 12 }}
                    onClick={() => { dismissSummaryFixedDropped(); changed() }}>
                    固定費は無い
                  </Button>
                </Box>
              ) : (
                <Typography sx={{ fontSize: 12, color: 'text.secondary', mb: 1 }}>
                  家賃・保険・奨学金など、カードを通さない固定費を入れると収支が合います
                </Typography>
              )}
              <LabelChips labels={COMMON_FIXED} onPick={openAdd} />
            </>
          ) : (
            <>
              {fixedItems.map((item) => (
                <EditRow key={item.id} label={item.label} value={`¥${fmt(item.amount)}`}
                  ariaLabel={`${item.label} ¥${fmt(item.amount)} を編集`} onClick={() => setEditing(item)} />
              ))}
              <Stack direction="row" justifyContent="space-between" sx={{ mt: 0.5 }}>
                <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>小計</Typography>
                <Typography sx={{ fontSize: 12, color: 'text.secondary', ...NUM_SX }}>¥{fmt(b.fixed)}</Typography>
              </Stack>
            </>
          )}

          <Divider sx={{ my: 1.25 }} />

          <EditRow
            label={b.livingBudget > 0 && !b.closed ? '生活費の残り' : '生活費の予算'}
            note={livingNote}
            value={b.livingBudget === 0 ? '未設定' : `¥${fmt(b.closed ? b.livingBudget : b.living)}`}
            ariaLabel="生活費の週予算を編集" onClick={() => setBudgetOpen(true)}
          />

          <Divider sx={{ my: 1.25 }} />

          {/* 空のままなら見込みを使う。空欄は「未記録」であって「¥0」ではないので、
              見込み額を薄く出しておく */}
          <Stack direction="row" alignItems="center" gap={1.5}>
            <Typography sx={HEAD_SX}>手取りの実績</Typography>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <AmountField
                value={loadSalaryOverride(ym)}
                onChange={(raw) => { saveSalaryOverride(raw, ym); changed() }}
                placeholder={income.estimate > 0 ? `見込み ${fmt(income.estimate)}` : '振り込まれた額'}
                inputSx={{ '& .MuiInputBase-root': { minHeight: 40 } }}
              />
            </Box>
          </Stack>
          {/* 見込みが外れているなら、残業の入れ方か控除の設定が古い */}
          {income.isActual && income.estimate > 0 && (
            <Typography sx={{ mt: 0.5, fontSize: 11, textAlign: 'right', color: 'text.secondary' }}>
              見込み ¥{fmt(income.estimate)}・{income.diff === 0
                ? '見込みどおり'
                : `${income.diff > 0 ? '+' : '−'}¥${fmt(Math.abs(income.diff))}・${incomeDiffLabel(income.diff)}`}
            </Typography>
          )}

          {hasLimit && b.income > 0 && <PlanTable b={b} plan={plan} />}
        </CardContent>
      </Card>

      {editing && (
        <FixedItemDialog key={editing.id ?? 'new'} target={editing} ym={ym} usedLabels={fixedItems.map((x) => x.label)}
          onClose={() => setEditing(null)} onSave={saveItem}
          onDelete={() => { setEditing(null); setDeleting(editing) }} />
      )}
      <FixedDeleteDialog target={deleting && { item: deleting }} ym={ym} removeItem={removeSummaryItem}
        onClose={() => setDeleting(null)} onDone={changed} />
      {budgetOpen && <WeeklyBudgetDialog ym={ym} onClose={() => setBudgetOpen(false)} onSaved={changed} />}
    </>
  )
}
