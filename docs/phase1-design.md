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
- 各スライドをPNGとしてダウンロードし、全体はZIPでまとめる
- 投稿文とハッシュタグを下書き保存し、Instagramの上限を警告する
- プロジェクトと元画像をZIPでバックアップ / 復元する

Meta API投稿、X予約キュー連携、WordPress連携はPhase 1の対象外。

## 読み順

日本語の漫画は右から左に読む。分割の並びは `読み順` で切り替える。

| 値 | 横分割 | グリッド |
| --- | --- | --- |
| `rtl-column`（既定） | 右→左 | 右列を上から下、次に左列（4コマ折り返し） |
| `rtl-row` | 右→左 | 右上→左上→右下→左下 |
| `ltr-row` | 左→右 | 左上→右上→左下→右下 |

縦分割は常に上から下で、`読み順` の影響を受けない。

## ZIP

`src/zip.js` は依存関係なしの store-only ZIP を書き出す。PNGはすでに圧縮済みのため再圧縮しない。無圧縮で書くので、読み込み側も inflate なしでバックアップを復元できる。

## バックアップ形式

```text
umbrella-instagram-carousel-backup_YYYY-MM-DD.zip
  projects.json          format: umbrella-instagram-carousel-backup/v1
  images/<projectId>.png  元画像そのまま
```

`projects.json` の各プロジェクトには、対応する画像への `imageFile` と `imageType` が付く。復元時は未登録のIDだけを追加する。

## 手動テスト

1. `npm run dev` を実行する。
2. `http://127.0.0.1:4173` を開く。
3. `漫画選択` で4コマ画像を読み込む。
4. `カルーセル作成` で `自動分割` を押す。
5. 分割プレビューが4枚以上になっていることを確認する。
6. 元画像プレビューで、すべてのコマに番号バッジと水色の枠が出ていることを確認する。
7. 境界線スライダーを動かし、プレビューが更新されることを確認する。
8. 2x2のグリッドで、1枚目が右上のコマになっていることを確認する。
9. `余白を自動トリム` がオンの状態で、コマ内の白余白が詰められることを確認する。
10. 横長コマでは `サイズ` が `自動` のまま、出力が `1080 x 608` になることを確認する。
11. `表紙を付ける` と `CTAを付ける` をオンにし、枚数が増えることを確認する。
12. 個別ダウンロードと、一括ダウンロードのZIPを確認する。
13. `投稿` で投稿文とハッシュタグが保存され、文字数とタグ数が更新されることを確認する。
14. `投稿文をコピー` でクリップボードに入ることを確認する。
15. `ホーム` でバックアップを書き出し、サイトデータを消してから読み込み直せることを確認する。
