#!/usr/bin/env python3
"""
DUNGEON NEST 確認スクリプト（有機アリの巣・スマホ縦画面 390×844 基本の 6 枚撮影＋エラー検査）。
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
    out_dir = Path(sys.argv[2] if len(sys.argv) > 2 else "out/verify_organic")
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
            page.wait_for_timeout(350)

            s0 = page.evaluate("() => window.__dungeon.state()")

            # 1. スマホ「全体」（初期 10 部屋）
            page.evaluate("() => window.__dungeon.setView('all')")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "01_phone_all.png"))

            # 2. スマホ「アップ」（丸いドーム小部屋・細い坂トンネル・木の根っこの質感確認）
            page.evaluate("() => window.__dungeon.setView('zoom')")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "02_phone_zoom.png"))

            # 3. スマホ 立体首振り（-26° で 3D 押し出し内壁の奥行き確認）
            page.evaluate("() => window.__dungeon.setCamera(-26, 8, 0.96, -7.8)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "03_phone_tilt.png"))

            # 4. 自動掘削で 10 部屋さらに広げた状態
            s_grown = page.evaluate("() => window.__dungeon.dig(10)")
            page.evaluate("() => window.__dungeon.setView('all')")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "04_phone_grown.png"))

            # 5. 別のランダムシード（毎回まったく違うアリの巣になる確認）
            s_seed2 = page.evaluate("() => window.__dungeon.regenerate(7777)")
            page.evaluate("() => window.__dungeon.dig(6)")
            page.evaluate("() => window.__dungeon.setView('all')")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "05_phone_random2.png"))

            # 6. PC 横画面（1280×800）
            page.set_viewport_size({"width": 1280, "height": 800})
            page.evaluate("() => window.dispatchEvent(new Event('resize'))")
            page.evaluate("() => window.__dungeon.setView('all')")
            page.wait_for_timeout(250)
            page.screenshot(path=str(out_dir / "06_pc_all.png"))

            browser.close()
    finally:
        httpd.shutdown()

    report = {
        "errors": errors,
        "webglWarnings": console_warns[:10],
        "t0": s0,
        "after_dig_10": s_grown,
        "seed_7777": s_seed2,
        "screenshots": sorted(os.listdir(out_dir)),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
