import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CardHeaderBar from './CardHeaderBar'

function Demo() {
  const [open, setOpen] = useState(false)
  return <CardHeaderBar title="家計診断" right="A 90点" open={open} onToggle={() => setOpen((v) => !v)} />
}

describe('カードの見出し', () => {
  it('開閉できる見出しは、開いているかが読み上げに伝わりキーでも動く', async () => {
    const user = userEvent.setup()
    render(<Demo />)
    const bar = screen.getByRole('button', { name: '家計診断 A 90点' })
    expect(bar).toHaveAttribute('aria-expanded', 'false')

    await user.tab()
    expect(bar).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(bar).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard(' ')
    expect(bar).toHaveAttribute('aria-expanded', 'false')
    await user.click(bar)
    expect(bar).toHaveAttribute('aria-expanded', 'true')
  })

  it('開閉しない見出しはボタンにならず、右に置いたボタンが使える', () => {
    render(<CardHeaderBar title="資産" right={<button>追加</button>} />)
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })
})
