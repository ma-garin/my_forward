import { useCallback, useEffect, useState } from 'react'
import { findRestorable, hasNoData, isAutoBackupAvailable, runAutoBackup } from './autoBackup'

/**
 * 起動時に控えを取り、記録が空なら復元を勧める。
 *
 * 「消えてから気づく」のが一番困るので、気づける場所を起動時に置く。
 * 空でなければ何も出さない。
 */
export function useAutoBackup() {
  // 復元を勧める控え { name, parsed }。null なら何も出さない
  const [offer, setOffer] = useState(null)

  useEffect(() => {
    if (!isAutoBackupAvailable()) return
    let cancelled = false

    const run = async () => {
      if (hasNoData()) {
        const found = await findRestorable()
        if (!cancelled && found) setOffer(found)
        return
      }
      await runAutoBackup()
    }
    run()

    return () => { cancelled = true }
  }, [])

  const dismiss = useCallback(() => setOffer(null), [])
  return { offer, dismiss }
}
