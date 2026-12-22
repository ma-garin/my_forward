import { forwardRef, useRef } from 'react'
import { Fade, Grow, Slide, useForkRef } from '@mui/material'
import { useDialogStep } from '../utils/useAndroidBack'

/**
 * 開いている間だけ履歴に 1 段積む、ダイアログの出し方。
 *
 * 戻るで手前の 1 枚だけを閉じるためのもの。画面ごとに書いていたときは、書き忘れた
 * ダイアログで戻ると、下の画面やアプリごと閉じて、打った内容が消えていた。
 * theme.js が Dialog と Menu（選択欄も中身は Menu）の既定にしているので、画面側では何もしない。
 *
 * 閉じ方は画面ごとに違うので、Escape を押したのと同じ道を通す（受け取るのは手前の
 * 1 枚だけ）。別の閉じ方をさせたいときは slotProps.transition.onBack で渡す。
 */
const withBackStep = (Transition) => {
  const WithBackStep = forwardRef(function WithBackStep({ onBack, ...props }, ref) {
    const node = useRef(null)
    const handleRef = useForkRef(node, ref)
    const pressEscape = () =>
      node.current?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    useDialogStep(props.in, onBack ?? pressEscape)
    return <Transition ref={handleRef} {...props} />
  })
  // Menu が、開く速さを自動で決めてよい部品かを見る印
  WithBackStep.muiSupportAuto = Transition.muiSupportAuto
  return WithBackStep
}

export const FadeWithBack = withBackStep(Fade)
export const GrowWithBack = withBackStep(Grow)
export const SlideWithBack = withBackStep(Slide)
