# DUNGEON NEST（アリの巣迷宮経営ジオラマ）

地上は PULSAR そのままの「あたたかい森と勝手に育つ城」、その真下にアリの巣のように自動で掘り広がる地下迷宮を経営する、**スマホ縦画面基本の放置型 3D ドット絵ダンジョン経営ゲーム**です。

- **あそぶ（GitHub Pages）**：https://a-ayumi.github.io/dungeon-nest/
- **設計・計画**：[`docs/PLAN.md`](docs/PLAN.md) / [`AGENTS.md`](AGENTS.md)

## あそび方（スマホ片手プレイ対応）

- **人の指示は「方針」だけ**：下の 4 つのボタン（`掘削` / `おもてなし` / `地上の城` / `防衛・罠`）を切り替えると、ちび魔物ワーカー（ゴブリン・スライム）たちが自分で掘る場所や働き方を変えます。
- **カメラ操作**：
  - `全体` / `地下アップ`：上下スワイプで地上⇄地下 B5F をスクロール、左右スワイプで ±38° の立体首振り、2 本指ピンチでズーム
  - `地上`：PULSAR そのままの斜め見下ろし視点で 360° 回転鑑賞
- **ハイブリッド経営**：浅層（宿・売店・地下温泉）と深層（キノコ畑・宝物庫・罠・ダンジョンコア）を冒険者が巡って GOLD と DP を稼ぎ、資材が運ばれると地上の城も自動で発展します。

## スクリーンショット（スマホ縦画面 390×844）

| ① 全体（初期） | ② 地下アップ | ③ 立体首振り |
| :---: | :---: | :---: |
| ![全体 初期](docs/media/01_phone_all.png) | ![地下アップ](docs/media/02_phone_nest_zoom.png) | ![立体首振り](docs/media/03_phone_tilt.png) |

| ④ 成長後（B5F＋石の城） | ⑤ 地上ビュー | ⑥ PC 横画面 |
| :---: | :---: | :---: |
| ![成長後](docs/media/04_phone_grown.png) | ![地上ビュー](docs/media/05_phone_surface.png) | ![PC 横画面](docs/media/06_pc_all.png) |

## 開発・確認コマンド

```bash
npm ci --ignore-scripts
npm run dev
npm run build
python3 tools/test/verify.py dist out/verify
```