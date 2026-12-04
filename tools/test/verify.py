#!/usr/bin/env python3
"""
DUNGEON NEST 確認スクリプト（地下クオリティ＆侵入者撃退・エネルギー回収の早送り計測＋スマホ 5 枚撮影）。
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
    out_dir = Path(sys.argv[2] if len(sys.argv) > 2 else "out/verify_quality")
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

            # 少し早送り（12 秒）して侵入者たちが迷宮内を探索＆仕掛け発動中の場面を撮る！
            s12 = page.evaluate("() => window.__dungeon.step(0.1, 120)")
            page.evaluate("() => window.__dungeon.setLayer('front')")
            page.evaluate("() => window.__dungeon.setCamera(10, 6, 1.0, -7.84)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(out_dir / "01_phone_front.png"))

            # 2. 手前層アップ（振り子罠・鍾乳石・魔方陣・胞子・侵入者のディテール確認）
            page.evaluate("() => window.__dungeon.setCamera(12, 6, 0.56, -5.8)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(out_dir / "02_phone_zoom.png"))

            # 3. 奥の層（魔方陣・結晶洞・巨大ダンジョンコア広間）
            page.evaluate("() => window.__dungeon.setLayer('back')")
            page.evaluate("() => window.__dungeon.setCamera(10, 6, 1.0, -7.84)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(out_dir / "03_phone_back.png"))

            # 4. 90 秒早送り計測（多様なパターンで撃退・エネルギー回収→自動拡張が機能するか数値確認！）
            s90 = page.evaluate("() => window.__dungeon.step(0.1, 900)")
            page.evaluate("() => window.__dungeon.setLayer('front')")
            page.evaluate("() => window.__dungeon.setCamera(10, 6, 1.0, -7.84)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(out_dir / "04_phone_grown.png"))

            # 5. PC 横画面（1280×800）
            page.set_viewport_size({"width": 1280, "height": 800})
            page.evaluate("() => window.dispatchEvent(new Event('resize'))")
            page.evaluate("() => window.__dungeon.setCamera(10, 6, 1.0, -7.84)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "05_pc_front.png"))

            browser.close()
    finally:
        httpd.shutdown()

    report = {
        "errors": errors,
        "webglWarnings": console_warns[:10],
        "t0": s0,
        "t12s": s12,
        "t102s": s90,
        "screenshots": sorted(os.listdir(out_dir)),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
