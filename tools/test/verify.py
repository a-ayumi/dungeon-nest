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

            # 1. B1F 初期（4部屋＋弱め・少なめの侵入者＋下に封印岩盤＆南京錠）
            s12 = page.evaluate("() => window.__dungeon.step(0.1, 120)")
            page.evaluate("() => window.__dungeon.setCamera(0, 0, 1.0, -9.2)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(out_dir / "01_phone_b1f.png"))

            # 2. 90 秒早送りしてゴールドを貯め、B1F の罠部屋（id=3）をタップ選択＆改装ドロワー展開！
            s102 = page.evaluate("() => window.__dungeon.step(0.1, 900)")
            sel = page.evaluate("() => window.__dungeon.selectRoom(3, true)")
            page.evaluate("() => window.__dungeon.setCamera(0, 0, 1.0, -9.2)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(out_dir / "02_phone_room_panel.png"))

            # 3. 部屋を直接強化（LvUP）＋番人配置＆熟練化（♛）＋宿(id=2)を温泉へ改装＋B2F解放！
            lv1 = page.evaluate("() => window.__dungeon.upgradeRoom(3)")
            lv2 = page.evaluate("() => window.__dungeon.upgradeRoom(3)")
            g1 = page.evaluate("() => window.__dungeon.assignGuard(3)")
            g2 = page.evaluate("() => window.__dungeon.assignGuard(3)")
            rm = page.evaluate("() => window.__dungeon.remodelRoom(2, 'onsen')")
            u2 = page.evaluate("() => window.__dungeon.unlockFloor()")
            page.evaluate("() => window.__dungeon.selectRoom(3, false)")
            page.evaluate("() => window.__dungeon.step(0.1, 40)")
            page.evaluate("() => window.__dungeon.setCamera(0, 0, 0.72, -4.0)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(out_dir / "03_phone_managed.png"))

            # 4. さらに 240 秒早送り→ B3F/B4F 解放して縦に伸びた迷宮を確認！
            page.evaluate("() => window.__dungeon.selectRoom(null)")
            page.evaluate("() => window.__dungeon.step(0.1, 2400)")
            u3 = page.evaluate("() => window.__dungeon.unlockFloor()")
            u4 = page.evaluate("() => window.__dungeon.unlockFloor()")
            s_grown = page.evaluate("() => window.__dungeon.step(0.1, 120)")
            page.evaluate("() => window.__dungeon.setCamera(0, 0, 1.0, -9.2)")
            page.wait_for_timeout(150)
            page.screenshot(path=str(out_dir / "04_phone_grown.png"))

            # 5. PC 横画面（1280×800）
            page.set_viewport_size({"width": 1280, "height": 800})
            page.evaluate("() => window.dispatchEvent(new Event('resize'))")
            page.evaluate("() => window.__dungeon.setCamera(0, 0, 1.0, -9.2)")
            page.wait_for_timeout(200)
            page.screenshot(path=str(out_dir / "05_pc_full.png"))

            browser.close()
    finally:
        httpd.shutdown()

    report = {
        "errors": errors,
        "webglWarnings": console_warns[:10],
        "t0": s0,
        "t12s": s12,
        "t102s_before_manage": s102,
        "selectedRoom": sel,
        "roomLvUp1": lv1["ok"],
        "roomLvUp2": lv2["ok"],
        "roomFinalLevel": lv2["chamber"]["level"] if lv2["chamber"] else None,
        "guardAssign": g1["ok"],
        "guardPromote": g2["ok"],
        "remodelToOnsen": rm["ok"],
        "unlockB2F": u2["ok"],
        "unlockB3F": u3["ok"],
        "unlockB4F": u4["ok"],
        "grown": s_grown,
        "screenshots": sorted(os.listdir(out_dir)),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
