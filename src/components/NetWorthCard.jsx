import { useEffect, useState } from 'react'
import {
  Box, Button, ButtonBase, Card, CardContent, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, Stack, TextField, Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import { parseAmount } from '../utils/amount'
import AmountField from './AmountField'
import CardHeaderBar from './CardHeaderBar'
import { HeaderAction } from './CollapsibleHeader'
import NetWorthTrend from './NetWorthTrend'
import {
  balanceDate, loadAccounts, loadNetWorthHistory, recordNetWorth, removeAccount, saveAccounts, totalBalance,
} from '../utils/accounts'
import { ymOfDate } from '../utils/date'
import { fmt, newId } from '../utils/finance'
import { unpaidTotal } from '../utils/payability'
import { toastUndo } from '../utils/toast'
import { trySave } from '../utils/trySave'

const NUM_SX = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }

function AccountRow({ account, onClick }) {
  const date = balanceDate(account.updatedAt)
  return (
    <ButtonBase onClick={onClick}
      sx={{ width: '100%', minHeight: 44, py: 0.5, gap: 1, justifyContent: 'space-between', textAlign: 'left' }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography noWrap fontSize={13}>{account.name}</Typography>
        <Typography fontSize={11} color={date && !date.stale ? 'text.secondary' : 'warning.main'}>
          {date ? `${date.label} 時点` : '更新日不明'}
        </Typography>
      </Box>
      <Typography fontSize={13} fontWeight={600} sx={NUM_SX}>¥{fmt(account.balance)}</Typography>
    </ButtonBase>
  )
}

function TotalRow({ label, children }) {
  return (
    <Stack direction="row" justifyContent="space-between" gap={1} sx={{ py: 0.4 }}>
      <Typography fontSize={12} color="text.secondary">{label}</Typography>
      <Typography fontSize={12} color="text.secondary" sx={NUM_SX}>{children}</Typography>
    </Stack>
  )
}

function AccountDialog({ account, onSave, onDelete, onClose }) {
  const [name, setName] = useState(account?.name ?? '')
  const [balance, setBalance] = useState(account ? String(account.balance) : '')
  const [entered, setEntered] = useState(false)
  const trimmed = name.trim()

  const save = () => onSave({
    name: trimmed,
    balance: parseAmount(balance),
    // 額が同じでも、確かめて保存したなら今日の残高。名前だけ直したときは違う
    confirmed: entered || trimmed === account?.name,
  })

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ pb: 1, fontSize: 16 }}>{account ? '残高を更新' : '口座を追加'}</DialogTitle>
      <DialogContent sx={{ pt: '8px !important' }}>
        <Stack gap={2}>
          <TextField label="名前" size="small" fullWidth placeholder="例: ゆうちょ / 現金"
            value={name} onChange={(e) => setName(e.target.value)} />
          <AmountField label="残高" value={balance} allowZero
            onChange={(v) => { setBalance(v); setEntered(true) }} />
          {account && (
            <Typography variant="caption" color="text.secondary">
              金額に変更がない場合は、そのまま保存すると今日の残高として記録します。
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ '& button': { minHeight: 40 } }}>
        {account && <Button color="error" onClick={onDelete} sx={{ mr: 'auto' }}>削除</Button>}
        <Button onClick={onClose} color="inherit">キャンセル</Button>
        <Button onClick={save} variant="contained" disableElevation disabled={!trimmed}>保存</Button>
      </DialogActions>
    </Dialog>
  )
}

/**
 * 口座残高と純資産。
 *
 * 銀行とはつながらないので残高は手入力。行をタップして更新する。
 * 純資産 = 口座残高の合計 − カードの未払い（まだ引き落とされていない分ぜんぶ）。
 * 残高は今の値しか持たないので、見ている月に関係なく「今」を出す。以前は
 * 見ている請求月の利用だけを引いていて、締めたあと引き落としを待っている
 * 前の月の分が、使えるお金に見えていた。
 * 現金は「口座」として残高を持たせる（現金支出はカード側の集計に入るので、
 * ここで二重には引かない）。
 *
 * @param {() => void} [onChanged] 口座を直したことを画面に知らせる（引き落とし予定も変わる）
 */
export default function NetWorthCard({ onChanged = () => {} }) {
  const [accounts, setAccounts] = useState(loadAccounts)
  const [editing, setEditing] = useState(null)   // null | {} （追加） | 口座

  const balance = totalBalance(accounts)
  const unpaid = unpaidTotal()
  const netWorth = balance - unpaid
  const hasStale = accounts.some((a) => balanceDate(a.updatedAt)?.stale ?? true)

  const [history, setHistory] = useState(loadNetWorthHistory)
  useEffect(() => {
    if (accounts.length === 0) return
    // 記録は描画のあとに回す。effect の中で同期に state を更新すると
    // 開くたびに描画が 1 回増える
    const timer = setTimeout(() => setHistory(recordNetWorth(netWorth, ymOfDate())), 0)
    return () => clearTimeout(timer)
  }, [netWorth, accounts.length])

  const reload = () => {
    setAccounts(loadAccounts())
    onChanged()
  }

  const handleSave = ({ confirmed, ...fields }) => {
    const { id = newId() } = editing
    const next = { ...editing, ...fields, id, ...(confirmed && { updatedAt: new Date().toISOString() }) }
    const list = editing.id ? accounts.map((a) => (a.id === id ? next : a)) : [...accounts, next]
    if (!saveAccounts(list)) return
    setEditing(null)
    reload()
  }

  const handleDelete = () => {
    const { id, name } = editing
    setEditing(null)
    trySave(() => {
      const { undo } = removeAccount(id)
      reload()
      toastUndo(`「${name}」を削除しました`, () => trySave(() => { undo(); reload() }))
    })
  }

  return (
    <Card sx={{ mb: 1.5 }}>
      <CardHeaderBar
        title="資産"
        sx={{ py: 0.25, pr: 0.5 }}
        right={<HeaderAction label="口座を追加" onClick={() => setEditing({})}><AddIcon /></HeaderAction>}
      />
      <CardContent sx={{ px: 2, py: 1.5, '&:last-child': { pb: 1.5 } }}>
        {accounts.length === 0 ? (
          <Stack alignItems="center" gap={1} sx={{ py: 1 }}>
            <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>
              口座（銀行・現金）の残高を入力すると、純資産と、カードの引き落としに対する過不足を表示します
            </Typography>
            <Button variant="outlined" sx={{ minHeight: 40 }} onClick={() => setEditing({})}>残高を入力</Button>
          </Stack>
        ) : (
          <>
            {accounts.map((a) => <AccountRow key={a.id} account={a} onClick={() => setEditing(a)} />)}
            {hasStale && (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', py: 0.5 }}>
                残高の更新から日数が経過しています。口座をタップすると、現在の金額に変更できます
              </Typography>
            )}
            <Divider sx={{ my: 0.75 }} />
            <TotalRow label="口座残高 合計">¥{fmt(balance)}</TotalRow>
            <TotalRow label="カードの未払い（引き落とし前の分）">{unpaid < 0 ? '+' : '−'}¥{fmt(Math.abs(unpaid))}</TotalRow>
            <Stack direction="row" justifyContent="space-between" alignItems="baseline" sx={{ pt: 0.6 }}>
              <Typography fontSize={13} fontWeight={700}>純資産</Typography>
              <Typography data-testid="net-worth" fontSize={18} fontWeight={700}
                sx={{ ...NUM_SX, color: netWorth < 0 ? 'error.main' : 'inherit' }}>
                {netWorth < 0 ? '−' : ''}¥{fmt(Math.abs(netWorth))}
              </Typography>
            </Stack>

            <NetWorthTrend history={history} />
          </>
        )}
      </CardContent>

      {editing && (
        <AccountDialog account={editing.id ? editing : null}
          onSave={handleSave} onDelete={handleDelete} onClose={() => setEditing(null)} />
      )}
    </Card>
  )
}
