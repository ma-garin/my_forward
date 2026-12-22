import { SaveFailedError } from './storage'

/**
 * 画面から渡された保存処理を呼び、保存できたかを返す。
 *
 * 失敗したのに入力画面を閉じると、打った内容がどこにも残らない。例外でも
 * false でも「保存できなかった」に寄せて、画面は閉じるかどうかだけを決める。
 */
export function trySave(save) {
  try {
    return save() !== false
  } catch (e) {
    if (!(e instanceof SaveFailedError)) console.error('保存の処理で例外が出ました', e)
    return false
  }
}
