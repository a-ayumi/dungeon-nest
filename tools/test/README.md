# 確認スクリプト（`tools/test/`）

ビルド成果物 `dist/` をヘッドレス Chromium（SwiftShader）で開き、エラー検査・早送り計測・スクリーンショット撮影を行います。

```bash
npm run build
python3 tools/test/verify.py dist out/verify
```

出力される絵：
- `01_pc_diag.png` — PC（1280×800）斜め視点（地上＋地下断面）
- `02_pc_side.png` — PC（1280×800）横断面視点（アリの巣ケース）
- `03_pc_rotated.png` — PC（1280×800）反対側へ回転した視点（360°自動カット確認）
- `04_pc_grown.png` — 早送り後（掘削が進み、地上の城が育った状態）
- `05_phone.png` — スマホ（390×844）縦画面
