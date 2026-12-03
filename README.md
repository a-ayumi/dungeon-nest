# DUNGEON NEST（2 層アリの巣ジオラマ）

スマホ縦画面を基本にした、**ランダム有機「2 層アリの巣」3D ドット絵ジオラマ**の地下迷宮プロジェクトです（まず地下の造形・質感を作り込み、後から地上を PULSAR と合体・キャラも再設計する方針で進行中）。

- **あそぶ（GitHub Pages）**：https://a-ayumi.github.io/dungeon-nest/
- **設計・計画**：[`docs/PLAN.md`](docs/PLAN.md) / [`AGENTS.md`](AGENTS.md)

## いま試せること

- **2 層スライス（縦割り断面）**：`手前層` / `縦割り`（左＝奥の層・右＝手前層）/ `奥の層` をワンタップで切り替え
- **浅い角度の短い通路＋連結部屋**：大きな丸いドーム部屋どうしが浅いスロープの細い通路や直結で広がる
- **ランダム生成＆＋掘る**：毎回まったく違う 2 層アリの巣を生成・掘り広げ可能
- **スマホ親指操作**：上下スワイプで深層スクロール、左右スワイプで ±38° の 3D 立体首振り、2 本指ピンチでズーム

## スクリーンショット（スマホ縦画面 390×844）

| ① 手前層 | ② 縦割り（左＝奥 / 右＝表） | ③ 奥の層（コア広間） |
| :---: | :---: | :---: |
| ![手前層](docs/media/01_phone_front.png) | ![縦割り](docs/media/02_phone_split.png) | ![奥の層](docs/media/03_phone_back.png) |

| ④ アップ（短通路＆連絡口） | ⑤ 掘り広げ後（30 部屋） | ⑥ PC 横画面（縦割り） |
| :---: | :---: | :---: |
| ![アップ](docs/media/04_phone_zoom.png) | ![掘り広げ後](docs/media/05_phone_grown_split.png) | ![PC 横画面](docs/media/06_pc_split.png) |

## 開発・確認コマンド

```bash
npm ci --ignore-scripts
npm run dev
npm run build
python3 tools/test/verify.py dist out/verify_slices
```