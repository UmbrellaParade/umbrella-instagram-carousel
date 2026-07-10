# Umbrella Instagram Carousel

Instagramカルーセル画像を作るためのPhase 1ツールです。既存の4コマ予約投稿ツール、X予約キュー、WordPress設定、トークン保存データには接続しません。

## できること

- 4コマ画像の読み込み
- 4枚以上のカルーセル分割
- Instagram向け `1080 x 1350` / `1080 x 1080` / `1080 x 608` プレビュー
- 横長コマの自動サイズ選択
- 境界線調整
- 分割後のコマ内余白の自動トリム
- 表紙とCTAの追加
- PNGダウンロード
- 投稿文とハッシュタグの下書き保存

## 起動

```powershell
npm run dev
```

ブラウザで開く:

```text
http://127.0.0.1:4173
```

## 保存先

- メタデータ: `localStorage` の `umbrellaInstagramCarousel.v1.projects`
- 画像: `IndexedDB` の `umbrellaInstagramCarouselPhase1/images`

## 開発メモ

詳細は [docs/phase1-design.md](docs/phase1-design.md) を参照してください。
