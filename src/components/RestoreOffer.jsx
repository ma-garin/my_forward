import { backupTitle } from '../utils/restoreFlow'
import RestoreDialog from './RestoreDialog'

/**
 * 起動時に記録が空で、控えが残っているときだけ出す。
 * localStorage が消えても、ここから 1 タップで戻せるようにするのが目的。
 *
 * @param {{ name: string, parsed: object }|null} backup
 */
export default function RestoreOffer({ backup, onDismiss }) {
  return (
    <RestoreDialog
      target={backup && { parsed: backup.parsed, title: backupTitle(backup.name, backup.parsed) }}
      onClose={onDismiss}
      heading="記録が見つかりません"
      lead="端末内に控えがあります。ここから復元できます。"
      note="後で復元する場合は、設定 → データ管理 から選択できます。"
      cancelLabel="後で" confirmLabel="復元する" replacing={false}
    />
  )
}
