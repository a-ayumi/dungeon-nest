#!/usr/bin/env python3
"""
DUNGEON NEST 確認スクリプト（スマホ縦画面基本の 6 枚撮影＋早送り計測＋エラー検査）。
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
    out_dir = Path(sys.argv[2] if len(sys.argv) > 2 else "out/verify2")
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
            # スマホ縦画面（390×844）をメイン基準で起動！
            page = browser.new_page(viewport={"width": 390, "height": 844})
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

            # 1. スマホ「全体」ビュー（初期状態）
            page.evaluate("() => window.__dungeon.setView('all')")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "01_phone_all.png"))

            # 2. スマホ「地下アップ」ビュー（アリの巣の穴とちび魔物）
            page.evaluate("() => window.__dungeon.setView('nest')")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "02_phone_nest_zoom.png"))

            # 3. スマホ 立体首振りアングル（-26° 左右に振った時の 3D 奥行き確認）
            page.evaluate("() => window.__dungeon.setCamera(-24, 12, 0.96, -3.2, -0.6)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "03_phone_tilt.png"))

            # 4. 早送り計測（90 秒掘削 → 150 秒地上の城）
            s_mid = page.evaluate("() => window.__dungeon.step(0.1, 900)")
            page.evaluate("() => window.__dungeon.setPolicy('castle')")
            s_end = page.evaluate("() => window.__dungeon.step(0.1, 1500)")

            # 広がったアリの巣＋育った城をスマホ「全体」で撮影
            page.evaluate("() => window.__dungeon.setView('all')")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "04_phone_grown.png"))

            # 5. スマホ「地上」ビュー（PULSAR そのままの森と白い城を斜め見下ろし）
            page.evaluate("() => window.__dungeon.setView('surface')")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "05_phone_surface.png"))

            # 6. PC 横画面（1280×800）での全体確認
            page.set_viewport_size({"width": 1280, "height": 800})
            page.evaluate("() => window.dispatchEvent(new Event('resize'))")
            page.evaluate("() => window.__dungeon.setView('all')")
            page.wait_for_timeout(300)
            page.screenshot(path=str(out_dir / "06_pc_all.png"))

            browser.close()
    finally:
        httpd.shutdown()

    report = {
        "errors": errors,
        "webglWarnings": console_warns[:10],
        "t0": s0,
        "t90s": s_mid,
        "t240s_after_castle_policy": s_end,
        "screenshots": sorted(os.listdir(out_dir)),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
