import { useState, useRef } from 'react'
import { Box, Typography, Divider, Stack, Chip, Button, Alert, CircularProgress, LinearProgress, Link } from '@mui/material'
import { Capacitor } from '@capacitor/core'
import SmartphoneIcon from '@mui/icons-material/Smartphone'
import StorageIcon from '@mui/icons-material/Storage'
import LockOpenIcon from '@mui/icons-material/LockOpen'
import CloudOutlinedIcon from '@mui/icons-material/CloudOutlined'
import WifiOffIcon from '@mui/icons-material/WifiOff'
import SystemUpdateIcon from '@mui/icons-material/SystemUpdate'
import { checkForUpdate, buildNumber, APK_URL, downloadApk, installApk, canInstall, openInstallSettings, lastUpdateCheckAt, isUpdateCheckDue } from '../utils/appUpdate'
// 変更履歴は git の履歴から作る（scripts/gen-changelog.mjs）。
// 手書きすると書き忘れて止まる（実際に 1.4 で止まっていた）
import CHANGELOG from '../changelog.json'

// バージョンの出どころは package.json（vite.config.js が注入する）
const APP_VERSION = __APP_VERSION__

const TECH_STACK = [
  { label: 'React 19', color: 'var(--tint-blue)' },
  { label: 'Vite 8',   color: 'var(--tint-green)' },
  { label: 'MUI v6',   color: 'var(--tint-red)' },
  { label: 'PWA',      color: 'var(--tint-purple)' },
]

const isNative = Capacitor.isNativePlatform()

/** データの扱い。実際にやっていることだけを書く（安全かどうかの判断に使われる） */
const DATA_POLICY = [
  {
    icon: StorageIcon, title: '記録は端末内にのみ保存',
    text: `家計や給与の記録は、この端末の${isNative ? 'アプリ' : 'ブラウザ'}内にのみ保存します。${isNative ? 'アプリの削除' : 'ブラウザのデータ消去'}で失われるため、データ管理からの書き出しをおすすめします。`,
  },
  {
    icon: WifiOffIcon, title: isNative ? '通信は「更新を確認」を押したときのみ' : '記録は送信しません',
    text: isNative
      ? '新しいバージョンの有無を確認し、「更新」を押したときにダウンロードします。記録は送信しません。その他の操作はオフラインで使用できます。'
      : '通信するのは、アプリ本体の読み込み時と、新しいバージョンへの更新時のみです。一度開けば、オフラインでも使用できます。',
  },
  {
    icon: LockOpenIcon, title: '書き出したファイルは暗号化されていません',
    text: 'データ管理で書き出したファイルは、第三者でも内容を閲覧できます。給与や口座残高を含むため、保管場所と送信先に注意してください。',
  },
  ...(isNative ? [{
    icon: CloudOutlinedIcon, title: 'Android のクラウドバックアップ',
    text: '端末の画面ロックで暗号化できる場合のみ、Android の機能で Google アカウントに控えが保存されます。取り込んだ通知の本文は含みません。',
  }] : []),
]

/**
 * 更新の確認と適用。
 *
 * ストア配布ではないので自動更新が来ない。GitHub の最新リリースと今のビルド番号を
 * 比べ、新しければアプリ内で APK を取得してインストーラに渡すところまで行う。
 * 上書きするかどうかはインストーラの画面でユーザーが決める（データは残る）。
 */
function UpdateSection() {
  const [state, setState] = useState(null)     // { loading } | { error } | 確認結果
  const [phase, setPhase] = useState('idle')   // idle | downloading | needPermission | installing
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const lastCheck = lastUpdateCheckAt()
  // 取得済みの APK。許可を取り直した後の再実行で 13MB を落とし直さない
  const apkRef = useRef('')

  const result = state && !state.loading && !state.error ? state : null
  const busy = phase === 'downloading' || phase === 'installing'

  const check = async () => {
    setState({ loading: true })
    setError('')
    setPhase('idle')
    // 確認し直したら取得済みの APK は捨てる（その間に更に新しい版が出ていることがある）
    apkRef.current = ''
    try {
      setState(await checkForUpdate())
    } catch (e) {
      setState({ error: e.message })
    }
  }

  const update = async () => {
    setError('')
    try {
      if (!apkRef.current) {
        setPhase('downloading')
        setProgress(0)
        apkRef.current = await downloadApk(setProgress)
      }
      // 許可が無いとインストーラは何も出さずに戻る。先に確かめて設定へ誘導する
      if (!(await canInstall())) {
        setPhase('needPermission')
        return
      }
      setPhase('installing')
      await installApk(apkRef.current)
    } catch (e) {
      setError(e.message ?? '更新できませんでした')
      setPhase('idle')
    }
  }

  // 更新できる（新しい版がある／ビルド番号が判定できない）ときに出すボタン
  const updateButton = (
    <Button size="small" onClick={update} disabled={busy}>
      {phase === 'downloading' ? `${Math.round(progress * 100)}%` : '更新'}
    </Button>
  )

  return (
    <Box sx={{ mb: 2 }}>
      <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>更新</Typography>

      <Button
        variant="outlined" size="small" fullWidth
        onClick={check} disabled={!!state?.loading || busy} sx={{ minHeight: 40 }}
        startIcon={state?.loading ? <CircularProgress size={14} /> : <SystemUpdateIcon />}
      >
        {state?.loading ? '確認中…' : '更新を確認'}
      </Button>
      <Typography variant="caption" color={isUpdateCheckDue() ? 'warning.main' : 'text.secondary'}
        sx={{ display: 'block', mt: 0.5, fontSize: 11 }}>
        {lastCheck ? `前回の確認: ${lastCheck.getMonth() + 1}/${lastCheck.getDate()}` : '前回の確認: なし'}
      </Typography>

      {state?.error && (
        <Alert severity="error" sx={{ mt: 1, fontSize: 12 }}>{state.error}</Alert>
      )}

      {result?.hasUpdate && (
        <Alert severity="info" sx={{ mt: 1, fontSize: 12 }} action={updateButton}>
          ビルド {result.latest} が公開されています（現在 {result.current}）。
        </Alert>
      )}

      {result && !result.hasUpdate && !result.unknown && (
        <Alert severity="success" sx={{ mt: 1, fontSize: 12 }}>最新版です（ビルド {result.current}）。</Alert>
      )}

      {result?.unknown && (
        <Alert severity="warning" sx={{ mt: 1, fontSize: 12 }} action={updateButton}>
          ビルド番号を判定できませんでした（最新: {result.tag || '不明'}）。正式に公開されたビルドではない可能性があります。
        </Alert>
      )}

      {phase === 'downloading' && (
        <LinearProgress variant="determinate" value={progress * 100} sx={{ mt: 1, borderRadius: 1 }} />
      )}

      {phase === 'needPermission' && (
        <Alert severity="warning" sx={{ mt: 1, fontSize: 12 }}
          action={<Button size="small" onClick={openInstallSettings}>設定</Button>}>
          このアプリからのインストールが許可されていません。設定で許可してから、もう一度「更新」を押してください。
        </Alert>
      )}

      {phase === 'installing' && (
        <Alert severity="success" sx={{ mt: 1, fontSize: 12 }}>
          インストーラを開きました。画面の指示に従ってください。
        </Alert>
      )}

      {error && <Alert severity="error" sx={{ mt: 1, fontSize: 12 }}>{error}</Alert>}

      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1, fontSize: 11 }}>
        上書きインストールされ、データはそのまま残ります。
        更新できない場合は、<Link href={APK_URL} target="_blank" rel="noreferrer">APK を直接ダウンロード</Link>してください。
      </Typography>

      <Divider sx={{ mt: 2 }} />
    </Box>
  )
}

export default function AppInfo() {
  return (
    <Box sx={{ p: 2, pb: 6 }}>

      {/* ヘッダー */}
      <Box sx={{ textAlign: 'center', py: 3 }}>
        <SmartphoneIcon sx={{ fontSize: 48, color: 'primary.main', mb: 1 }} />
        <Typography variant="h6" fontWeight={700}>my_forward</Typography>
        <Typography variant="caption" color="text.secondary">
          バージョン {APP_VERSION}{buildNumber() != null && `（ビルド ${buildNumber()}）`}
        </Typography>
      </Box>

      <Divider sx={{ mb: 2 }} />

      {/* 更新（アプリ版のみ。Web版はリロードで最新になる） */}
      {isNative && <UpdateSection />}

      {/* アプリ概要 */}
      <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>アプリ概要</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2, lineHeight: 1.7 }}>
        クレジットカードの固定費・変動費と給与をまとめて管理する個人向け家計アプリです。
      </Typography>

      <Box sx={{ bgcolor: 'var(--surface-subtle)', borderRadius: 2, p: 2, mb: 2 }}>
        <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1.5 }}>データの扱い</Typography>
        <Stack spacing={1.5}>
          {DATA_POLICY.map((row) => (
            <Stack key={row.title} direction="row" spacing={1.5} alignItems="flex-start">
              <row.icon sx={{ fontSize: 18, color: 'text.secondary', mt: 0.25 }} />
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" fontWeight={600} fontSize={13}>{row.title}</Typography>
                <Typography variant="caption" color="text.secondary">{row.text}</Typography>
              </Box>
            </Stack>
          ))}
        </Stack>
      </Box>

      {/* 技術情報 */}
      <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1 }}>使用技術</Typography>
      <Stack direction="row" flexWrap="wrap" gap={0.75} sx={{ mb: 2 }}>
        {TECH_STACK.map(t => (
          <Chip key={t.label} label={t.label} size="small"
            sx={{ bgcolor: t.color, fontSize: 11, height: 24 }} />
        ))}
      </Stack>

      <Divider sx={{ mb: 2 }} />

      {/* 変更履歴 */}
      <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 1.5 }}>変更履歴</Typography>
      {CHANGELOG.map((release, ri) => (
        <Box key={release.label} sx={{ mb: 2 }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.75 }}>
            <Typography variant="caption" fontWeight={700}
              sx={{ bgcolor: ri === 0 ? 'var(--surface-header)' : 'var(--divider)',
                    color: ri === 0 ? '#fff' : 'text.primary',
                    px: 1, py: 0.25, borderRadius: 1, fontSize: 11 }}>
              {release.label}
            </Typography>
            <Typography variant="caption" color="text.secondary" fontSize={11}>
              {release.date} · {release.items.length}件
            </Typography>
          </Stack>
          <Box sx={{ pl: 1.5, borderLeft: 2, borderColor: 'divider' }}>
            {release.items.map((item, i) => (
              <Typography key={i} variant="caption" color="text.secondary"
                sx={{ display: 'block', lineHeight: 1.8, fontSize: 12 }}>
                <Box component="span" sx={{ color: 'text.secondary', mr: 0.5 }}>{item.kind}</Box>
                {item.text}
              </Typography>
            ))}
          </Box>
        </Box>
      ))}

      <Divider sx={{ mb: 2 }} />

      {/* ライセンス・著作権 */}
      <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 0.5 }}>ライセンス</Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.25 }}>
        MIT License
      </Typography>
      <Typography variant="caption" color="text.secondary">
        Copyright © 2026 Y.F
      </Typography>
    </Box>
  )
}
