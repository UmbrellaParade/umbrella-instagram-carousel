# Phase 1 Design

## 置き場所

Instagram用ツールは既存の4コマ運用ツールへ組み込まず、GitHubリポジトリ `UmbrellaParade/umbrella-instagram-carousel` に分離して配置する。

ローカル作業場所:

```text
C:\Users\myabe\Documents\Codex\2026-07-10\instagram-html-x-wordpress-4-instagram\work\umbrella-instagram-carousel
```

参照元のバックアップ:

```text
C:\Users\myabe\OneDrive\Desktop\Obsidian Folder\Umbrella Parade\Instagram開発バックアップ
```

## 現行ツールで触らない領域

- `漫画半自動制作ツール.html`
- `x-post-server.js`
- `/var/lib/umbrella-comic-studio/x-scheduled-posts.json`
- `/var/lib/umbrella-comic-studio/client-state.json`
- `/var/lib/umbrella-comic-studio/runtime-images.json`
- X token / WordPress Application Password / OAuth secret

Phase 1では上記に書き込みしない。画像はブラウザから手動選択する。

## 保存先設計

Phase 1は本番予約投稿データと分離する。

```text
localStorage key:
umbrellaInstagramCarousel.v1.projects

IndexedDB:
umbrellaInstagramCarouselPhase1
  objectStore: images
```

`localStorage` にはタイトル、キャラ、日付、投稿状態、分割設定などの軽いメタデータだけを保存する。画像本体は `IndexedDB` に保存し、既存4コマツールの `umbrellaManga*` 系キーを使わない。

## Phase 1の範囲

- 既存4コマ画像をブラウザで読み込む
- 縦分割、横分割、グリッド分割に対応する
- 自動分割で画像比率から初期方向を決める
- 境界線をスライダーで調整する
- 分割後の各コマ内に白余白がある場合は、漫画部分を自動トリムする
- Instagram向け `1080 x 1350`、`1080 x 1080`、横長コマ用 `1080 x 608` でプレビューする
- サイズを `自動` にした場合、分割後のコマ比率から横長 / 正方形 / 縦長を選ぶ
- 表紙とCTAを任意で追加する
- 各スライドをPNGとしてダウンロードする
- 投稿文とハッシュタグを下書き保存する

Meta API投稿、X予約キュー連携、WordPress連携はPhase 1の対象外。

## 手動テスト

1. `npm run dev` を実行する。
2. `http://127.0.0.1:4173` を開く。
3. `漫画選択` で4コマ画像を読み込む。
4. `カルーセル作成` で `自動分割` を押す。
5. 分割プレビューが4枚以上になっていることを確認する。
6. 境界線スライダーを動かし、プレビューが更新されることを確認する。
7. `余白を自動トリム` がオンの状態で、コマ内の白余白が詰められることを確認する。
8. 横長コマでは `サイズ` が `自動` のまま、出力が `1080 x 608` になることを確認する。
9. `表紙を付ける` と `CTAを付ける` をオンにし、枚数が増えることを確認する。
10. 個別ダウンロードと一括ダウンロードを確認する。
11. `投稿` で投稿文とハッシュタグが保存されることを確認する。
