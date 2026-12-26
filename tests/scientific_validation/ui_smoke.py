"""Automated headless browser UI regression smoke test for WaveCraft.

Catches UI/UX regressions that unit tests miss:
- console.error / uncaught pageerror / unexpected HTTP >= 400
- Light-theme inverted contrast bugs on solid buttons (e.g. bg-white + text-slate-900)
- Narrow-laptop (1280x720) TopBar clipping & horizontal overflow
- Keep-alive hidden <canvas> / WebGL context accumulation across workspace switches

Usage:
  python tests/scientific_validation/ui_smoke.py --url http://127.0.0.1:18426
"""

from __future__ import annotations

import argparse
import sys
import time
import urllib.request
from playwright.sync_api import sync_playwright

WORKSPACES_SWEEP = [
    "波函数中心",
    "3D 结构与轨道",
    "实空间分析",
    "原子电荷",
    "键级分析",
    "轨道成分",
    "光谱分析",
    "弱相互作用",
    "高级量子工具",
    "Linux 智算",
]

AUDIT_JS = r"""
() => {
  const issues = [];
  const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
  if (docOverflow > 4) {
    issues.push(`HORIZONTAL_OVERFLOW:+${docOverflow}px`);
  }

  // Track total live <canvas> elements (catches keep-alive WebGL context leaks!)
  const canvases = Array.from(document.querySelectorAll('canvas'));
  if (canvases.length > 4) {
    issues.push(`CANVAS_LEAK:${canvases.length}`);
  }

  // Check TopBar button and summary pill clipping
  const header = document.querySelector('header');
  if (header) {
    const hr = header.getBoundingClientRect();
    for (const btn of header.querySelectorAll('button')) {
      const br = btn.getBoundingClientRect();
      if (br.width > 0 && (br.right > hr.right + 4 || br.left < hr.left - 4)) {
        issues.push(`HEADER_BTN_CLIP:${(btn.textContent || '').trim().slice(0, 20)}`);
      }
    }
    for (const el of header.querySelectorAll('div')) {
      if (el.className && String(el.className).includes('max-w-[560px]')) {
        if (el.scrollWidth > el.clientWidth + 3) {
          issues.push(`HEADER_PILL_CLIP:${el.scrollWidth}>${el.clientWidth}`);
        }
      }
    }
  }

  // Contrast check on visible solid-background buttons (skips gradient buttons to avoid false positives)
  function parseRgb(str) {
    const m = str && str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  }
  function lum([r, g, b]) {
    const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  function hasGradient(el) {
    let cur = el;
    while (cur && cur !== document.documentElement) {
      const bi = getComputedStyle(cur).backgroundImage;
      if (bi && bi !== 'none') return true;
      const bg = parseRgb(getComputedStyle(cur).backgroundColor);
      if (bg && bg[3] >= 0.85) return false;
      cur = cur.parentElement;
    }
    return false;
  }
  function effBg(el) {
    let cur = el;
    while (cur && cur !== document.documentElement) {
      const c = parseRgb(getComputedStyle(cur).backgroundColor);
      if (c && c[3] >= 0.85) return c;
      cur = cur.parentElement;
    }
    return parseRgb(getComputedStyle(document.body).backgroundColor) || [15, 23, 42, 1];
  }

  for (const btn of document.querySelectorAll('button')) {
    const rect = btn.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 10) continue;
    const st = getComputedStyle(btn);
    if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.4) continue;
    if (btn.disabled) continue;
    if (hasGradient(btn)) continue;
    const text = (btn.innerText || btn.textContent || '').trim();
    if (text.length < 2) continue;
    const fg = parseRgb(st.color);
    const bg = effBg(btn);
    if (!fg || !bg) continue;
    const l1 = lum(fg), l2 = lum(bg);
    const cr = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    if (cr < 2.2) {
      issues.push(`LOW_CONTRAST_BTN:${text.slice(0, 20)}(cr=${cr.toFixed(2)})`);
    }
  }

  return { issues, canvasCount: canvases.length, docOverflow };
}
"""


def wait_for_server(url: str, timeout_s: int = 30) -> None:
    base = url.split("#", 1)[0].rstrip("/")
    deadline = time.time() + timeout_s
    last_err: Exception | None = None
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{base}/api/health", timeout=3) as resp:
                if resp.status == 200:
                    return
        except Exception as exc:
            last_err = exc
            time.sleep(0.4)
    raise RuntimeError(f"WaveCraft server did not become ready at {base}: {last_err}")


def click_button_containing(page, label: str) -> bool:
    return page.evaluate(
        """(needle) => {
            const btns = Array.from(document.querySelectorAll('button'));
            const hit = btns.find(b => (b.innerText || b.textContent || '').includes(needle) && b.offsetParent !== null);
            if (hit) { hit.click(); return true; }
            return false;
        }""",
        label,
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:18426")
    args = parser.parse_args()

    wait_for_server(args.url)
    console_errors: list[str] = []
    page_errors: list[str] = []
    bad_http: list[str] = []
    failures: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
                "--no-sandbox",
            ],
        )
        page = browser.new_page(viewport={"width": 1920, "height": 1080})
        page.on("console", lambda m: console_errors.append(m.text[:250]) if m.type == "error" else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)[:250]))
        page.on(
            "response",
            lambda r: bad_http.append(f"{r.status} {r.url}")
            if r.status >= 400 and "favicon" not in r.url
            else None,
        )

        page.goto(args.url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_timeout(2000)

        # 1. Dark 1920x1080 initial check
        aud = page.evaluate(AUDIT_JS)
        print(f"[Dark 1920] canvases={aud['canvasCount']} overflow={aud['docOverflow']} issues={aud['issues']}")
        if aud["issues"]:
            failures.append(f"Dark 1920: {aud['issues']}")

        # 2. Switch to 科研纯白 Light Theme and sweep workspaces
        click_button_containing(page, "外观")
        page.wait_for_timeout(250)
        click_button_containing(page, "科研纯白")
        page.wait_for_timeout(350)
        page.keyboard.press("Escape")
        page.wait_for_timeout(250)

        for ws in WORKSPACES_SWEEP:
            ok = click_button_containing(page, ws)
            page.wait_for_timeout(450)
            aud = page.evaluate(AUDIT_JS)
            print(f"[Light 1920 · {ws}] clicked={ok} canvases={aud['canvasCount']} issues={aud['issues']}")
            if not ok or aud["issues"]:
                failures.append(f"Light 1920 ({ws}): clicked={ok} issues={aud['issues']}")

        # 3. Narrow laptop 1280x720 check (TopBar clipping / horizontal overflow)
        page.set_viewport_size({"width": 1280, "height": 720})
        page.wait_for_timeout(300)
        for ws in ("波函数中心", "实空间分析", "高级量子工具"):
            click_button_containing(page, ws)
            page.wait_for_timeout(350)
            aud = page.evaluate(AUDIT_JS)
            print(f"[Light 1280 · {ws}] canvases={aud['canvasCount']} issues={aud['issues']}")
            if aud["issues"]:
                failures.append(f"Light 1280 ({ws}): {aud['issues']}")

        browser.close()

    if console_errors:
        failures.append(f"console.error: {console_errors[:5]}")
    if page_errors:
        failures.append(f"pageerror: {page_errors[:5]}")
    if bad_http:
        failures.append(f"HTTP>=400: {bad_http[:5]}")

    if failures:
        print("\nUI SMOKE FAILED:")
        for f in failures:
            print(f"  - {f}")
        return 1

    print("\nUI SMOKE PASSED (0 errors, 0 contrast bugs, 0 clipping, 0 canvas leaks)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
