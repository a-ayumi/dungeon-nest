# DUNGEON NEST（地下アリの巣ジオラマ）

スマホ縦画面を基本にした、**ランダム有機「アリの巣」3D ドット絵ジオラマ**の地下迷宮プロジェクトです（まず地下の造形・質感を作り込み、後から地上を PULSAR と合体・キャラも再設計する方針で進行中）。

- **あそぶ（GitHub Pages）**：https://a-ayumi.github.io/dungeon-nest/
- **設計・計画**：[`docs/PLAN.md`](docs/PLAN.md) / [`AGENTS.md`](AGENTS.md)

## いま試せること

- **ランダム生成**：毎回まったく違う形のアリの巣（細い斜め坂トンネル＋大小ランダムな楕円ドーム小部屋）を生成
- **＋掘る（＆自動掘削）**：既存の部屋や枝から新しいトンネル＆小部屋が有機的に掘り広がる
- **スマホ親指操作**：`全体` / `アップ` 切替、上下スワイプで深層スクロール、左右スワイプで ±34° の 3D 立体首振り、2 本指ピンチでズーム

## スクリーンショット（スマホ縦画面 390×844）

| ① 全体（初期 10 部屋） | ② アップ（トンネル＆根っこ） | ③ 立体首振り（-26°） |
| :---: | :---: | :---: |
| ![全体 初期](docs/media/01_phone_all.png) | ![アップ](docs/media/02_phone_zoom.png) | ![立体首振り](docs/media/03_phone_tilt.png) |

| ④ 掘り広げ後（19 部屋） | ⑤ 別シード（#7777） | ⑥ PC 横画面 |
| :---: | :---: | :---: |
| ![掘り広げ後](docs/media/04_phone_grown.png) | ![別シード](docs/media/05_phone_random2.png) | ![PC 横画面](docs/media/06_pc_all.png) |

## 開発・確認コマンド

```bash
npm ci --ignore-scripts
npm run dev
npm run build
python3 tools/test/verify.py dist out/verify_organic
```