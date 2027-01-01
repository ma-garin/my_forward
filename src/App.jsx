import { Suspense, useState, useCallback, useEffect, useLayoutEffect, useRef, useMemo } from 'react'
import { ThemeProvider, CssBaseline } from '@mui/material'
import { Box, AppBar, Toolbar, Typography, BottomNavigation, BottomNavigationAction, Paper, IconButton, Drawer, CircularProgress } from '@mui/material'
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet'
import CreditCardIcon from '@mui/icons-material/CreditCard'
import HomeIcon from '@mui/icons-material/Home'
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong'
import SettingsIcon from '@mui/icons-material/Settings'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { buildTheme } from './theme'
import { getDataVersion, placedAtStartup } from './utils/ccStorage'
import CreditCard from './tabs/CreditCard'
import { goBackUntil, pushScreen, useAndroidBack } from './utils/useAndroidBack'
import { useKeyboardInset } from './utils/useKeyboardInset'
import { useLaunchIntent } from './utils/useLaunchIntent'
import { useReminderSync } from './utils/useReminders'
import { useAutoBackup } from './utils/useAutoBackup'
import { useWidgetSync } from './utils/useWidget'
import { useColorMode } from './utils/useColorMode'
import { ReloadContext, createReloadSignal } from './utils/reload'
import { writeItem } from './utils/storage'
import { toast } from './utils/toast'
import { useRestoredExport } from './utils/exportBackup'
import ErrorBoundary from './components/ErrorBoundary'
import { lazyScreen, preloadWhenIdle } from './components/lazyScreen'
import RestoreOffer from './components/RestoreOffer'
import ToastHost from './components/ToastHost'

// 起動して最初に見えるクレカタブだけを最初に読み込む。残りは空き時間に先読みする
const TABS = [
  { label: 'クレカ',   icon: <CreditCardIcon />,           Screen: CreditCard },
  { label: '家計',     icon: <HomeIcon />,                 Screen: lazyScreen(() => import('./tabs/Kakeibo')) },
  { label: '支出一覧', icon: <ReceiptLongIcon />,          Screen: lazyScreen(() => import('./tabs/Cashflow')) },
  { label: '給与',     icon: <AccountBalanceWalletIcon />, Screen: lazyScreen(() => import('./tabs/SalarySimulation')) },
]

const SettingsMain = lazyScreen(() => import('./settings/SettingsMain'))

const SETTINGS_PAGES = {
  salary:        { title: '給与設定',       Screen: lazyScreen(() => import('./settings/SalarySettings')) },
  card:          { title: 'カード設定',     Screen: lazyScreen(() => import('./settings/CardSettings')) },
  data:          { title: 'データ管理',     Screen: lazyScreen(() => import('./settings/DataSettings')) },
  mfImport:      { title: 'マネーフォワードから移行', Screen: lazyScreen(() => import('./settings/MoneyForwardImport')) },
  salaryHistory: { title: '給与履歴',       Screen: lazyScreen(() => import('./tabs/SalaryHistory')) },
  appInfo:       { title: 'アプリ情報',     Screen: lazyScreen(() => import('./settings/AppInfo')) },
  reminders:     { title: '通知',           Screen: lazyScreen(() => import('./settings/ReminderSettings')) },
  notifications: { title: '通知の取り込み', Screen: lazyScreen(() => import('./settings/NotificationCaptureSettings')) },
  appearance:    { title: '外観',           Screen: lazyScreen(() => import('./settings/AppearanceSettings')) },
  cards:         { title: '表示するカード', Screen: lazyScreen(() => import('./settings/CardVisibilitySettings')) },
  icon:          { title: 'アイコン',       Screen: lazyScreen(() => import('./settings/IconSettings')) },
}

const PRELOAD = [
  ...TABS.map((t) => t.Screen).filter((s) => s.preload),
  SettingsMain,
  ...Object.values(SETTINGS_PAGES).map((p) => p.Screen),
]

/** 読み込み中の表示。先読みが間に合わなかったときだけ出る */
const LOADING = (
  <Box role="status" aria-label="読み込み中" sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
    <CircularProgress size={24} />
  </Box>
)

// Android アプリは WebView が画面全体に描画されるので、そのままだとヘッダーが
// ステータスバーに潜り込む。バーの色を上まで伸ばし、中身はその下から始める。
// ブラウザでは inset が 0 になるだけなので Web 版に影響しない。
const APPBAR_SX = { pt: 'env(safe-area-inset-top)' }

const BOTTOM_NAV_SX = {
  position: 'fixed', bottom: 0, left: '50%', transform: 'translateX(-50%)',
  width: '100%', maxWidth: 600, zIndex: 100, pb: 'env(safe-area-inset-bottom)',
}

const SHOW = { display: 'block' }
const HIDE = { display: 'none' }

export default function App() {
  // タブの外側で落ちても白い画面のままにせず、データの書き出しだけはできるようにする。
  // 知らせを出す部品も一緒に外れるので、書き出せたかを知らせる分を受け皿に持たせる
  return <ErrorBoundary name="アプリ" toasts={<ToastHost />}><AppInner /></ErrorBoundary>
}

const CLOSED = { open: false, page: null }

/** タブの上に重なる画面のうち、別のタブへ移る前に閉じておくもの */
const coversTabs = (state) => !!(state?.settings || state?.searchOpen)

/** 履歴の state から設定の開閉を読む。知らないページなら一覧を出す */
function readSettings(state) {
  if (!state?.settings) return CLOSED
  return { open: true, page: SETTINGS_PAGES[state.page] ? state.page : null }
}

const opensSettings = (state) => readSettings(state).open

function AppInner() {
  useAndroidBack(opensSettings)
  useKeyboardInset()
  useReminderSync()
  useWidgetSync()
  useRestoredExport()
  const { offer: restoreOffer, dismiss: dismissRestore } = useAutoBackup()

  // 日付と違う請求月に入っていた記録を、起動時に置き直したとき。過去の月の合計が
  // 変わるので、黙って動かさない
  useEffect(() => {
    if (placedAtStartup > 0) {
      toast(`日付と請求月が一致していなかった ${placedAtStartup}件を、正しい請求月に移動しました`, { severity: 'info', duration: 10000 })
    }
  }, [])

  const { resolved: colorMode } = useColorMode()
  const theme = useMemo(() => buildTheme(colorMode), [colorMode])

  // ステータスバーと、行き過ぎスクロールで覗く地の色をテーマに合わせる。
  // ここを変えないと、暗くしたときに画面の上下だけ明るいままになる。
  useEffect(() => {
    const bg = theme.palette.background.default
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',
      colorMode === 'dark' ? bg : theme.palette.primary.dark)
    document.documentElement.style.backgroundColor = bg
    document.body.style.backgroundColor = bg
    // 次回起動のスプラッシュがこの色をそのまま使う。
    // 判定をあちらにも書くと、決め方を変えたとき起動時だけ食い違う
    writeItem('cc_theme_bg', bg, { bump: false, quiet: true })
  }, [theme, colorMode])

  const [activeTab,   setActiveTab]   = useState(0)
  const [refreshKeys, setRefreshKeys] = useState([0, 0, 0, 0])
  const [mounted,     setMounted]     = useState([true, false, false, false])
  // 各タブが最後に見せたデータの版数。変わっていなければ作り直さない
  const seenVersion = useRef([0, 0, 0, 0])
  // 出ているタブ。履歴や端末からの呼び出しは描画の外で起きるので ref でも持つ
  const activeRef = useRef(0)
  const scrollTops = useRef([0, 0, 0, 0])
  // 見えているタブに、作り直さずに読み直してもらうための合図（タブごとに 1 つ）
  const [signals] = useState(() => TABS.map(createReloadSignal))

  // 設定の開閉は履歴の state をそのまま映す。何段戻っても、開いたまま
  // 読み直しても食い違わない
  const [settings, setSettings] = useState(() => readSettings(window.history.state))
  const settingsOpenRef = useRef(settings.open)

  useEffect(() => preloadWhenIdle(PRELOAD), [])

  // 要素参照を固定する。activeTab が変わっても再生成しないことで、
  // React は隠れているタブの再レンダーを丸ごとスキップできる。
  // 受け皿ごと作り直すので、落ちたタブもデータが変われば描き直される。
  const panes = useMemo(
    () => TABS.map((tab, i) => mounted[i] ? (
      <ErrorBoundary key={refreshKeys[i]} name={tab.label}>
        <ReloadContext.Provider value={signals[i]}>
          <Suspense fallback={LOADING}><tab.Screen /></Suspense>
        </ReloadContext.Provider>
      </ErrorBoundary>
    ) : null),
    [mounted, refreshKeys, signals],
  )

  // 出ているタブは自分の保存を自分で画面に出している。離れるときに今の版数を
  // 「見た」ことにしないと、自分の保存を他人の変更と取り違えて、戻ったときに
  // 作り直される（見ていた月や開閉が最初に戻る）
  const markSeen = useCallback(() => {
    seenVersion.current[activeRef.current] = getDataVersion()
  }, [])

  // 他の画面で変わっていれば作り直す。タブを切り替えたときと、設定を閉じたときに見る
  const refreshIfChanged = useCallback((index) => {
    const version = getDataVersion()
    if (seenVersion.current[index] === version) return
    seenVersion.current[index] = version
    setRefreshKeys((prev) => prev.map((k, i) => (i === index ? k + 1 : k)))
  }, [])

  const showTab = useCallback((index) => {
    // 今いるタブをもう一度押したら先頭へ戻す
    if (index === activeRef.current) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    markSeen()
    scrollTops.current[activeRef.current] = window.scrollY
    activeRef.current = index
    setActiveTab(index)
    setMounted((prev) => (prev[index] ? prev : prev.map((m, i) => i === index || m)))
    refreshIfChanged(index)
  }, [markSeen, refreshIfChanged])

  // 戻ってきたら、離れたときの位置から続ける
  useLayoutEffect(() => { window.scrollTo(0, scrollTops.current[activeTab]) }, [activeTab])

  // 設定でしか変えられないもの（支払い元・週予算）は、閉じたときに出ているタブへ
  // 反映する。閉じたのが設定でないとき（支出の追加・検索）は、そのタブが自分で
  // 読み直しているので触らない
  const applySettings = useCallback((next) => {
    if (next.open && !settingsOpenRef.current) markSeen()
    if (!next.open && settingsOpenRef.current) refreshIfChanged(activeRef.current)
    settingsOpenRef.current = next.open
    // 設定の上のダイアログを閉じただけのときは、描き直さない
    setSettings((prev) => (prev.open === next.open && prev.page === next.page ? prev : next))
  }, [markSeen, refreshIfChanged])

  // 開いている設定・検索を閉じてから then を呼ぶ。履歴の段も戻して片づける
  // （残すと、あとの「戻る」が何も起きない回になる）。戻るのは遅れて効くので、
  // 続きは popstate で呼ぶ。待っている間に届いた分は後ろに並べる
  const afterClose = useRef([])
  const closeScreens = useCallback((then) => {
    if (!coversTabs(window.history.state)) {
      if (settingsOpenRef.current) applySettings(CLOSED)
      then()
      return
    }
    afterClose.current.push(then)
    goBackUntil((state) => !coversTabs(state))
  }, [applySettings])

  // ショートカット・共有シートから来たときは、支出入力があるクレカタブへ寄せる。
  // 設定を開いたままだと、追加画面を開いてもフォーカスを設定に奪い返される
  const openOnCreditCard = useCallback((open) => closeScreens(() => {
    if (activeRef.current !== 0) showTab(0)
    open()
  }), [closeScreens, showTab])
  useLaunchIntent(openOnCreditCard)

  // 設定は履歴に積む。Android の戻るボタンは履歴があればそれを辿り、無ければ
  // アプリを終了する。積んでおかないと、設定を開いたまま戻るとアプリごと落ちる
  const openSettings = (page = null) => {
    const state = { settings: true, page }
    pushScreen(state)
    applySettings(readSettings(state))
  }
  const goBack = () => {
    const { state: now } = window.history
    if (now?.settings) goBackUntil((state) => !state?.settings || state.page !== now.page)
    else applySettings(CLOSED)
  }

  // 知らせを出した画面を離れてから、そのボタンが押されたとき。
  // 出した画面は自分の中しか描き直せないので、ここで補う
  const place = useRef(null)
  useLayoutEffect(() => {
    place.current = { tab: activeTab, screen: [activeTab, refreshKeys[activeTab], settings.open, settings.page].join() }
  }, [activeTab, refreshKeys, settings])
  const runToastAction = useCallback((action, from) => {
    const before = getDataVersion()
    action.onClick()
    const elsewhere = !!from && from.screen !== place.current.screen
    if (getDataVersion() !== before) {
      // 「元に戻す」は今見えている画面にも出す。作り直すと入力中の内容が消えるので、
      // 自分で読み直せるタブには合図だけ送る
      const index = activeRef.current
      if (!signals[index].fire() && elsewhere) refreshIfChanged(index)
    } else if (elsewhere && !action.undo && from.tab !== activeRef.current) {
      // 「表示」は行き先のあるタブを開く
      closeScreens(() => showTab(from.tab))
    }
  }, [signals, refreshIfChanged, showTab, closeScreens])

  useEffect(() => {
    const onPop = () => {
      // 戻っている間に頼まれた画面は、着いた直後に積まれる。届いた state ではなく今の段を見る
      const { state } = window.history
      applySettings(readSettings(state))
      if (!coversTabs(state)) afterClose.current.splice(0).forEach((then) => then())
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [applySettings])

  const page = SETTINGS_PAGES[settings.page]
  const SettingsScreen = page?.Screen ?? SettingsMain
  const settingsTitle = page?.title ?? '設定'

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {/* 下の画面が開いた直後に出す知らせも拾えるよう、画面より先に置く */}
      <ToastHost place={place} onAction={runToastAction} />
      <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: '100svh', maxWidth: 600, mx: 'auto', bgcolor: 'background.default' }}>

        {/* AppBar */}
        <AppBar position="static" color="primary" elevation={0} sx={APPBAR_SX}>
          <Toolbar variant="dense" sx={{ minHeight: 52 }}>
            <Typography variant="subtitle1" component="h1" sx={{ fontWeight: 600, letterSpacing: 1, flex: 1 }}>
              資産管理
            </Typography>
            <IconButton color="inherit" aria-label="設定を開く" onClick={() => openSettings()}>
              <SettingsIcon />
            </IconButton>
          </Toolbar>
        </AppBar>

        {/* Content */}
        <Box component="main" sx={{ flex: 1, overflowY: 'auto', // ボトムナビ(56px) に加えて FAB(56px) の高さぶんの余白を確保し、
          // 最下部の行が FAB や下部ナビに隠れないようにする
          pb: 'calc(132px + env(safe-area-inset-bottom))' }}>
          {/* タブは切り替えても作り直さず、表示/非表示だけを切り替える。
              pane の要素参照を useMemo で固定しているので、隠れているタブは
              再レンダーされない（切替が実質ゼロコストになる）。
              iOS のタブバー同様、切替アニメーションは持たせない。 */}
          {panes.map((pane, i) => pane && (
            <Box key={i} sx={i === activeTab ? SHOW : HIDE}>{pane}</Box>
          ))}
        </Box>

        {/* Bottom Navigation */}
        <Paper component="nav" aria-label="画面の切り替え" sx={BOTTOM_NAV_SX} elevation={3}>
          <BottomNavigation value={activeTab} onChange={(_, v) => showTab(v)} showLabels sx={{ bgcolor: 'transparent' }}>
            {TABS.map((tab, i) => (
              <BottomNavigationAction key={tab.label} label={tab.label} icon={tab.icon}
                aria-current={i === activeTab ? 'page' : undefined} />
            ))}
          </BottomNavigation>
        </Paper>

        {/* 設定ドロワー */}
        <Drawer anchor="right" open={settings.open} onClose={goBack}
          slotProps={{ paper: {
            role: 'dialog', 'aria-modal': true, 'aria-label': settingsTitle,
            sx: { width: '100vw', maxWidth: 600 },
          } }}>

          {/* 設定ヘッダー */}
          <AppBar position="static" color="primary" elevation={0} sx={APPBAR_SX}>
            <Toolbar variant="dense" sx={{ minHeight: 52 }}>
              <IconButton color="inherit" edge="start" aria-label={page ? '設定の一覧へ戻る' : '設定を閉じる'}
                onClick={goBack} sx={{ mr: 1 }}>
                <ArrowBackIcon />
              </IconButton>
              <Typography variant="subtitle1" component="h2" fontWeight={600}>{settingsTitle}</Typography>
            </Toolbar>
          </AppBar>

          {/* 設定コンテンツ。key を変えて、落ちたページから戻ったときに持ち越さない */}
          <Box key={settings.page ?? 'main'} sx={{ flex: 1, overflowY: 'auto', pb: 'env(safe-area-inset-bottom)' }}>
            <ErrorBoundary name={settingsTitle}>
              <Suspense fallback={LOADING}>
                <SettingsScreen onNavigate={page ? undefined : openSettings} />
              </Suspense>
            </ErrorBoundary>
          </Box>
        </Drawer>

        {/* データが空で控えが残っているときだけ出る */}
        <RestoreOffer backup={restoreOffer} onDismiss={dismissRestore} />
      </Box>
    </ThemeProvider>
  )
}
