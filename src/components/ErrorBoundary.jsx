import { Component } from 'react'
import { Box, Button, Card, CardContent, Stack, Typography } from '@mui/material'
import { createBackup, markExported } from '../utils/backup'
import { saveFile } from '../utils/saveFile'
import { todayStr } from '../utils/date'
import { toast } from '../utils/toast'

/**
 * 画面が描けなかったときの受け皿。
 *
 * 1 枚のカードで例外が出ると React は木を丸ごと捨てるので、受け皿が無いと
 * アプリ全体が真っ白になり、設定（データの書き出し）にも行けなくなる。
 * データは端末にしか無いので、ここから必ず書き出せるようにする。
 *
 * @param {string} name どこで起きたか（「家計」など。画面に出す）
 */
export default class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error(`画面を表示できませんでした: ${this.props.name}`, error, info?.componentStack)
  }

  retry = () => {
    // 部品を読み込めなかったとき（版が入れ替わって古い部品が消えた等）は、
    // 描き直しても同じ失敗を返すだけなので、アプリごと読み直す
    if (this.state.error?.name === 'ScreenLoadError') window.location.reload()
    else this.setState({ error: null })
  }

  exportData = async () => {
    try {
      const json = JSON.stringify(createBackup(), null, 2)
      const saved = await saveFile(new Blob([json], { type: 'application/json' }), `myforward_backup_${todayStr()}.json`)
      if (saved !== 'cancelled') markExported()
    } catch (e) {
      console.error('書き出しに失敗しました', e)
      toast('書き出せませんでした', { severity: 'error' })
    }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <Box sx={{ p: 2 }}>
        <Card>
          <CardContent>
            <Typography fontWeight={700} sx={{ mb: 1 }}>{this.props.name}を表示できませんでした</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              記録は端末に残っています。もう一度開いても直らないときは、先にデータを書き出してください。
            </Typography>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 2, wordBreak: 'break-word' }}>
              {String(this.state.error?.message ?? this.state.error)}
            </Typography>
            <Stack direction="row" gap={1}>
              <Button variant="contained" disableElevation onClick={this.retry}>もう一度開く</Button>
              <Button variant="outlined" onClick={this.exportData}>データを書き出す</Button>
            </Stack>
          </CardContent>
        </Card>
      </Box>
    )
  }
}
