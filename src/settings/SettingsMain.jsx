import { useEffect, useState } from 'react'
import { List, ListItem, ListItemButton, ListItemText, ListItemIcon, Chip, Typography, Box, Card } from '@mui/material'
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet'
import CreditCardIcon from '@mui/icons-material/CreditCard'
import HistoryIcon from '@mui/icons-material/History'
import CloudDownloadIcon from '@mui/icons-material/CloudDownload'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import NotificationsActiveOutlinedIcon from '@mui/icons-material/NotificationsActiveOutlined'
import AlarmOutlinedIcon from '@mui/icons-material/AlarmOutlined'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined'
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined'
import MoveToInboxOutlinedIcon from '@mui/icons-material/MoveToInboxOutlined'
import AppsOutlinedIcon from '@mui/icons-material/AppsOutlined'
import { APP_ICONS, getAppIcon } from '../utils/appIcon'
import { isUpdateCheckDue } from '../utils/appUpdate'
import { backupLabel, listBackups } from '../utils/autoBackup'
import { exportStatus } from '../utils/backup'
import { loadHiddenCards } from '../utils/cardVisibility'
import { CARD_LIST, primaryCutoffDay } from '../utils/ccStorage'
import { currentBillingYm, fmt } from '../utils/finance'
import { takeHomeFor } from '../utils/income'
import { isNativeApp, isPermissionGranted } from '../utils/notificationCapture'
import { loadRemindersEnabled } from '../utils/reminders'
import { isDated, loadBase, loadExtra } from '../utils/salaryHistory'
import { loadThemeMode, THEME_MODE_LABELS } from '../utils/useColorMode'

// ─── 今の状態 ───────────────────────────────────────────
// 開かなくても今どうなっているか分かるように、各行に 1 つだけ添える。
// 端末に聞かないと分からないもの（控え・許可・アイコン）は Promise を返す。

function salaryStatus() {
  const ym = currentBillingYm(primaryCutoffDay())
  const { amount, isActual } = takeHomeFor(ym)
  if (!(amount > 0)) return '未入力'
  return `${Number(ym.slice(5))}月の手取り${isActual ? '' : '見込み'} ¥${fmt(amount)}`
}

function cardStatus() {
  if (CARD_LIST.length === 0) return '未登録'
  const names = CARD_LIST.slice(0, 3).map((c) => c.shortName).join('・')
  return CARD_LIST.length > 3 ? `${names} ほか${CARD_LIST.length - 3}件` : names
}

function salaryHistoryStatus() {
  const slips = [...loadBase(), ...loadExtra()].filter(isDated)
  if (slips.length === 0) return '取り込みなし'
  const latest = slips.reduce((a, b) => (b.year * 100 + b.month > a.year * 100 + a.month ? b : a))
  return `最新 ${latest.year}年${latest.month}月分`
}

// 端末ごと失ったときに戻せるのは書き出したファイルだけなので、そちらを先に出す
function backupStatus() {
  const { lastAt } = exportStatus()
  const exported = lastAt ? `最終書き出し日 ${lastAt.getMonth() + 1}/${lastAt.getDate()}` : '書き出し履歴なし'
  if (!isNativeApp()) return exported
  return listBackups().then((list) => {
    // 上書きしたファイルの元の中身は、残した日のデータではない
    const newest = list.find((x) => x.kind !== 'kept')
    return newest ? `${exported}・控え ${backupLabel(newest.name)}` : exported
  })
}

function hiddenStatus() {
  const n = loadHiddenCards().length
  return n === 0 ? 'すべて表示' : `${n}件を非表示`
}

async function iconStatus() {
  const id = await getAppIcon()
  return APP_ICONS.find((i) => i.id === id)?.label ?? ''
}

// 開く回数の多い順。通知とアイコンは Android アプリ版だけの機能なので、
// Web 版では項目ごと出さない（開いても「使えません」と出るだけの行を並べない）
const GROUPS = [
  {
    title: '家計・給与',
    items: [
      { key: 'card',          label: 'カード設定', icon: <CreditCardIcon />, status: cardStatus },
      { key: 'salary',        label: '給与設定',   icon: <AccountBalanceWalletIcon />, status: salaryStatus },
      { key: 'salaryHistory', label: '給与履歴',   icon: <HistoryIcon />, status: salaryHistoryStatus },
    ],
  },
  {
    title: 'データ',
    items: [
      { key: 'data', label: 'データ管理', icon: <CloudDownloadIcon />, status: backupStatus },
      { key: 'mfImport', label: 'マネーフォワードから移行', icon: <MoveToInboxOutlinedIcon />, status: () => '過去の明細の CSV を取り込む' },
    ],
  },
  {
    title: '通知',
    native: true,
    items: [
      { key: 'notifications', label: '通知の取り込み', icon: <NotificationsActiveOutlinedIcon />,
        status: async () => ((await isPermissionGranted()) ? '取り込み中' : '通知の読み取りが許可されていません') },
      { key: 'reminders', label: '通知', icon: <AlarmOutlinedIcon />,
        status: () => `締め日・支払日の通知 ${loadRemindersEnabled() ? 'オン' : 'オフ'}` },
    ],
  },
  {
    title: '表示',
    items: [
      { key: 'cards',      label: '表示するカード', icon: <TuneOutlinedIcon />, status: hiddenStatus },
      { key: 'appearance', label: '外観', icon: <DarkModeOutlinedIcon />, status: () => THEME_MODE_LABELS[loadThemeMode()] },
      { key: 'icon',       label: 'アイコン', native: true, icon: <AppsOutlinedIcon />, status: iconStatus },
    ],
  },
  {
    title: 'アプリについて',
    items: [
      { key: 'appInfo', label: 'アプリ情報', icon: <InfoOutlinedIcon />, status: () => `バージョン ${__APP_VERSION__}`,
        badge: () => (isUpdateCheckDue() ? '更新を確認' : null) },
    ],
  },
]

const forPlatform = (list, native) => list.filter((x) => native || !x.native)

export default function SettingsMain({ onNavigate }) {
  const native = isNativeApp()
  return (
    <Box sx={{ p: 2, pb: 4, minHeight: '100%', bgcolor: 'background.default' }}>
      {forPlatform(GROUPS, native).map((group) => (
        <Box key={group.title} component="section" aria-label={group.title} sx={{ mb: 2 }}>
          <Typography component="h3" fontSize={12} fontWeight={600} color="text.secondary" sx={{ px: 1, mb: 0.75 }}>
            {group.title}
          </Typography>
          <Card>
            <List disablePadding>
              {forPlatform(group.items, native).map((item, i) => (
                <SettingsRow key={item.key} item={item} divided={i > 0} onClick={() => onNavigate(item.key)} />
              ))}
            </List>
          </Card>
        </Box>
      ))}
    </Box>
  )
}

function SettingsRow({ item, divided, onClick }) {
  const [initial] = useState(() => item.status())
  const pending = typeof initial !== 'string'
  const [status, setStatus] = useState(pending ? '' : initial)
  const badge = item.badge?.()

  useEffect(() => {
    if (!pending) return
    let alive = true
    initial.then((v) => { if (alive) setStatus(v) }, () => {})
    return () => { alive = false }
  }, [initial, pending])

  return (
    <ListItem disablePadding sx={divided ? { borderTop: 1, borderColor: 'divider' } : undefined}>
      <ListItemButton onClick={onClick} sx={{ py: 1, minHeight: 60 }}>
        <ListItemIcon sx={{ minWidth: 40, color: 'primary.main' }}>{item.icon}</ListItemIcon>
        <ListItemText
          primary={item.label}
          // 端末の答えを待つ間も 1 行ぶん空けておく（届いたときに行がずれない）
          secondary={status || '\u00a0'}
          slotProps={{
            primary: { fontSize: 14, fontWeight: 600 },
            secondary: { fontSize: 12, noWrap: true },
          }}
        />
        {badge && <Chip label={badge} size="small" color="warning" variant="outlined" sx={{ fontSize: 11, mr: 0.5 }} />}
        <ChevronRightIcon sx={{ color: 'text.disabled' }} />
      </ListItemButton>
    </ListItem>
  )
}
