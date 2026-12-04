#!/usr/bin/env python3
"""
DUNGEON NEST 確認スクリプト（2層アリの巣・浅い短通路・縦割りスライス確認・スマホ 390×844 基本の 6 枚撮影）。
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
    out_dir = Path(sys.argv[2] if len(sys.argv) > 2 else "out/verify_slices")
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

            # 1. 手前層（浅い短通路＋連結部屋＋奥壁の連絡アーチ）
            page.evaluate("() => window.__dungeon.setSlice('front')")
            page.evaluate("() => window.__dungeon.setCamera(10, 6, 1.0, -7.84)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "01_phone_front.png"))

            # 2. 縦割りビュー（左＝奥の層 / 右＝手前層を 3D 段差で同時表示！）
            page.evaluate("() => window.__dungeon.setSlice('split')")
            page.evaluate("() => window.__dungeon.setCamera(-22, 8, 1.0, -7.84)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "02_phone_split.png"))

            # 3. 奥の層（手前層を割って奥の迷宮＋巨大コア広間を全面表示）
            page.evaluate("() => window.__dungeon.setSlice('back')")
            page.evaluate("() => window.__dungeon.setCamera(10, 6, 1.0, -7.84)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "03_phone_back.png"))

            # 4. アップ（浅い短通路と隣り合う連結部屋＋連絡口アーチのディテール）
            page.evaluate("() => window.__dungeon.setSlice('front')")
            page.evaluate("() => window.__dungeon.setCamera(12, 6, 0.56, -5.8)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "04_phone_zoom.png"))

            # 5. 掘り広げ後（両層あわせてさらに拡張）
            page.evaluate("() => window.__dungeon.setSlice('split')")
            s_grown = page.evaluate("() => window.__dungeon.dig(8)")
            page.evaluate("() => window.__dungeon.setCamera(-20, 7, 1.0, -7.84)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "05_phone_grown_split.png"))

            # 6. PC 横画面（縦割りビュー）
            page.set_viewport_size({"width": 1280, "height": 800})
            page.evaluate("() => window.dispatchEvent(new Event('resize'))")
            page.evaluate("() => window.__dungeon.setCamera(-20, 7, 1.0, -7.84)")
            page.wait_for_timeout(250)
            page.screenshot(path=str(out_dir / "06_pc_split.png"))

            browser.close()
    finally:
        httpd.shutdown()

    report = {
        "errors": errors,
        "webglWarnings": console_warns[:10],
        "t0": s0,
        "after_dig_8": s_grown,
        "screenshots": sorted(os.listdir(out_dir)),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
