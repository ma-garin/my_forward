import { describe, expect, it } from 'vitest'
import { changelogItems } from './changelogItems.mjs'

describe('変更点の項目', () => {
  it('本文に項目が無ければ題名を 1 件にする（PR 番号は落とす）', () => {
    expect(changelogItems('fix: 一覧が日付順にならない (#186)'))
      .toEqual([{ kind: '修正', text: '一覧が日付順にならない' }])
  })

  it('本文に「- feat: …」があれば、題名の代わりにそれを並べる', () => {
    const body = [
      '説明の行は出さない',
      '- fix: 使うほど支出が膨らんで見えた',
      '- feat(家計): 引き落とし日の残高不足を先に知らせる',
      '- perf: 起動を速くした',
      '- docs: 文書を直した',
      '',
      'Co-Authored-By: someone',
    ].join('\n')
    expect(changelogItems('fix: 家計の数字をまとめて直す (#187)', body)).toEqual([
      { kind: '修正', text: '使うほど支出が膨らんで見えた' },
      { kind: '追加', text: '引き落とし日の残高不足を先に知らせる' },
      { kind: '改善', text: '起動を速くした' },
    ])
  })

  it('GitHub が自動で付ける「* fix: …」は拾わない（前のマージの分まで載っている）', () => {
    const body = '* fix: 前のマージで直したこと\n\n* fix: 今回直したこと'
    expect(changelogItems('fix: 今回直したこと (#186)', body))
      .toEqual([{ kind: '修正', text: '今回直したこと' }])
  })

  it('利用者に関係の無い種類は出さない', () => {
    expect(changelogItems('docs: 見積の出し方を直す (#177)')).toEqual([])
    expect(changelogItems('chore: 依存を上げる')).toEqual([])
  })
})
