#!/usr/bin/env python3
"""
DUNGEON NEST 確認スクリプト（ビルド成果物 dist/ のエラー検査・早送り計測・複数角度スクショ撮影）。
使い方: python3 tools/test/verify.py [dist_dir] [out_dir]
"""
import functools
import http.server
import json
import os
import socketserver
import sys
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def start_server(dist_dir: str):
    handler = functools.partial(QuietHandler, directory=dist_dir)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def main():
    dist_dir = sys.argv[1] if len(sys.argv) > 1 else "dist"
    out_dir = Path(sys.argv[2] if len(sys.argv) > 2 else "out/verify")
    out_dir.mkdir(parents=True, exist_ok=True)

    httpd, port = start_server(dist_dir)
    url = f"http://127.0.0.1:{port}/index.html"
    errors = []
    console_warns = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True,
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-webgl",
                    "--ignore-gpu-blocklist",
                    "--no-sandbox",
                ],
            )
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
            page.on(
                "console",
                lambda msg: (
                    errors.append(f"console.{msg.type}: {msg.text}")
                    if msg.type == "error"
                    else (
                        console_warns.append(msg.text)
                        if msg.type == "warning" and ("THREE" in msg.text or "WebGL" in msg.text or "shader" in msg.text.lower())
                        else None
                    )
                ),
            )

            page.goto(url, wait_until="networkidle")
            page.wait_for_function("() => Boolean(window.__dungeon)")
            page.wait_for_timeout(400)

            s0 = page.evaluate("() => window.__dungeon.state()")

            # 1. PC 斜め（初期状態・地上と地下が一体で見える標準視点）
            page.evaluate("() => window.__dungeon.setCamera(40, 24, 1.05, -1.8)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "01_pc_diag.png"))

            # 2. PC 横断面（アリの巣観察ケース視点）
            page.evaluate("() => window.__dungeon.setCamera(18, 8, 0.94, -2.5)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "02_pc_side.png"))

            # 3. PC 反対側へ 180° 回転（どの角度から見ても手前の土が開いて中が見える確認）
            page.evaluate("() => window.__dungeon.setCamera(215, 22, 1.05, -1.8)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "03_pc_rotated.png"))

            # 4. 早送り計測（0.1 秒 × 1800 歩 = 3 分間）
            s_mid = page.evaluate("() => window.__dungeon.step(0.1, 900)")
            page.evaluate("() => window.__dungeon.setPolicy('castle')")
            s_end = page.evaluate("() => window.__dungeon.step(0.1, 1800)")

            # 早送り後の広がったダンジョン＆育った城（斜め視点）
            page.evaluate("() => window.__dungeon.setCamera(42, 25, 1.08, -1.6)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "04_pc_grown.png"))

            # 5. スマホ縦画面（390×844）
            page.set_viewport_size({"width": 390, "height": 844})
            page.evaluate("() => window.dispatchEvent(new Event('resize'))")
            page.evaluate("() => window.__dungeon.setCamera(38, 22, 1.35, -1.8)")
            page.wait_for_timeout(300)
            page.screenshot(path=str(out_dir / "05_phone.png"))

            browser.close()
    finally:
        httpd.shutdown()

    report = {
        "errors": errors,
        "webglWarnings": console_warns[:10],
        "t0": s0,
        "t90s": s_mid,
        "t270s_after_castle_policy": s_end,
        "screenshots": sorted(os.listdir(out_dir)),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
