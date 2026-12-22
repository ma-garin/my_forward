---
name: implement
description: 機能追加・修正の標準開発フロー。実装から PR・CI の確認まで一気通貫で行う
disable-model-invocation: true
---

実装タスク: $ARGUMENTS

以下の手順で end-to-end で対応する。ブランチ・CI・配布の決まりは `doc/dev-workflow.md` が
唯一の出どころ。ここには写さない（食い違ったら向こうが正しい）。

## 0. 起点をそろえる
- `git fetch origin && git status -sb` で遅れていないか確かめてから読み始める
- 作業ブランチはセッションで指示されたもの。無ければ `git switch -c <名前> origin/main`

## 1. 探索（最小限）
- 変更対象のファイルを `Grep` で特定し、必要箇所のみ `Read`
- 大ファイルは全読みしない（`limit`/`offset` を活用）
- アーキテクチャ不明な場合は `doc/architecture.md` を参照

## 2. 実装
- 既存ファイルは `Edit` ツール優先（`Write` は新規のみ）
- 必要最小限の変更に留める。不要なリファクタはしない
- 直した不具合は「直す前なら落ちる」テストで固定する

## 3. 確認
```bash
npm run lint
npm test
npx vite build
```
エラーがあれば修正してから次へ進む。

## 4. コミット・プッシュ
```bash
git add <変更ファイル>
git commit -m "feat: 説明"          # 種類は doc/dev-workflow.md の規約
git push -u origin "$(git branch --show-current)"
```

## 5. PR 作成
- GitHub MCP の `create_pull_request` で PR を作り、CI（`ci.yml`）の結果を確かめる。落ちたら直す
- マージ（squash）は CI が通り、利用者がマージまで頼んでいるときだけ
- 配布（APK / Pages）を頼まれているときは `doc/dev-workflow.md` の「配る手順」で回す
- PR 番号・変更内容・どこまで届いたか（PR / マージ / 配布）を分けて報告する
