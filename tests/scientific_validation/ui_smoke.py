"""Automated headless browser UI + functional E2E regression test for WaveCraft.

Catches real UI/UX & 3D rendering regressions that unit tests miss:
- console.error / uncaught pageerror / unexpected HTTP >= 400
- Light-theme inverted contrast bugs on solid buttons
- Narrow-laptop (1280x720) TopBar clipping & horizontal overflow
- Keep-alive hidden <canvas> / WebGL context accumulation across workspace switches
- Real molecule file loading via File Hub (zero mocks)
- Weak Interaction dual-fragment & implicit-complement ('c') coloring + actual 3D WebGL
  pixel-diff verification across ALL 3D layout modes ('并排分栏', '上下堆叠', '聚焦 3D')
- Stale fragment state cleanup when switching molecules
- 3D Orbital & Real-Space ESP workspace smoke checks

Supports both Playwright (used in GitHub Actions CI) and zero-dependency local
Chrome/Edge Headless CDP fallback (for Windows/macOS/Linux developer runs).

Usage:
  python tests/scientific_validation/ui_smoke.py --url http://127.0.0.1:18426
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from typing import Any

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


def png_diff_ratio(png_a: bytes, png_b: bytes) -> float:
    """Compute fraction of pixels that visibly changed between two PNG screenshots."""
    try:
        from PIL import Image  # type: ignore

        im_a = Image.open(io.BytesIO(png_a)).convert("RGB")
        im_b = Image.open(io.BytesIO(png_b)).convert("RGB")
        if im_a.size != im_b.size:
            im_b = im_b.resize(im_a.size)
        ba = im_a.tobytes()
        bb = im_b.tobytes()
        total = len(ba) // 3
        if total == 0:
            return 0.0
        changed = 0
        for i in range(0, len(ba), 3):
            if abs(ba[i] - bb[i]) + abs(ba[i + 1] - bb[i + 1]) + abs(ba[i + 2] - bb[i + 2]) > 24:
                changed += 1
        return changed / total
    except Exception:
        # Pure-stdlib fallback when Pillow is not installed (e.g. minimal CI python):
        # compare compressed PNG payloads directly (identical frames produce identical PNGs).
        if png_a == png_b:
            return 0.0
        # Estimate byte-level divergence ratio as a conservative non-zero signal
        min_len = min(len(png_a), len(png_b))
        if min_len == 0:
            return 0.0
        diff_bytes = sum(1 for x, y in zip(png_a[:min_len], png_b[:min_len]) if x != y)
        return diff_bytes / min_len


def find_local_browser() -> str | None:
    candidates = [os.environ.get("WAVECRAFT_UI_BROWSER")]
    candidates += [
        shutil.which("chrome"),
        shutil.which("google-chrome"),
        shutil.which("chromium"),
        shutil.which("chromium-browser"),
        shutil.which("msedge"),
    ]
    if os.name == "nt":
        for root in (
            os.environ.get("PROGRAMFILES", ""),
            os.environ.get("PROGRAMFILES(X86)", ""),
            os.environ.get("LOCALAPPDATA", ""),
        ):
            if not root:
                continue
            candidates.extend(
                [
                    os.path.join(root, "Google", "Chrome", "Application", "chrome.exe"),
                    os.path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
                ]
            )
    for c in candidates:
        if c and os.path.isfile(c):
            return c
    return None


class CdpPageAdapter:
    """Minimal Playwright-compatible page driver over Chrome DevTools Protocol (CDP)."""

    def __init__(self, browser_exe: str, width: int = 1920, height: int = 1080) -> None:
        import websocket  # type: ignore

        self._ws_mod = websocket
        self._user_dir = tempfile.mkdtemp(prefix="wc_ui_smoke_cdp_")
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        self._port = sock.getsockname()[1]
        sock.close()

        self._proc = subprocess.Popen(
            [
                browser_exe,
                "--headless=new",
                f"--remote-debugging-port={self._port}",
                f"--user-data-dir={self._user_dir}",
                "--no-first-run",
                "--no-default-browser-check",
                f"--window-size={width},{height}",
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
                "--disable-gpu-sandbox",
                "--disable-gpu",
                "--disable-dev-shm-usage",
                "--remote-allow-origins=http://localhost",
                "--enable-automation",
                "about:blank",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        ws_url = self._wait_for_target_ws()
        # Allow only this fixed loopback origin; never use a wildcard. The
        # browser uses only this isolated temporary profile.
        self._ws = self._ws_mod.create_connection(ws_url, timeout=30, origin="http://localhost")
        # Keep recv polling finite so CDP event bursts cannot turn one delayed
        # command into an unbounded socket wait; _send owns the 60 s deadline.
        self._ws.settimeout(5)
        self._msg_id = 0
        self.console_errors: list[str] = []
        self.page_errors: list[str] = []
        self.bad_http: list[str] = []
        self._send("Page.enable")
        self._send("Runtime.enable")
        self._send("Network.enable")
        self.set_viewport_size({"width": width, "height": height})

    def _wait_for_target_ws(self) -> str:
        deadline = time.time() + 20
        while time.time() < deadline:
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{self._port}/json/list", timeout=2) as r:
                    targets = json.loads(r.read().decode("utf-8"))
                for t in targets:
                    if t.get("type") == "page" and t.get("webSocketDebuggerUrl"):
                        return t["webSocketDebuggerUrl"]
            except Exception:
                time.sleep(0.2)
        raise RuntimeError("Headless Chrome/Edge CDP target did not start in time")

    def _handle_event(self, ev: dict[str, Any]) -> None:
        method = ev.get("method", "")
        params = ev.get("params", {})
        if method == "Runtime.consoleAPICalled" and params.get("type") == "error":
            parts = [str(a.get("value", a.get("description", ""))) for a in params.get("args", [])]
            self.console_errors.append(" ".join(parts)[:250])
        elif method == "Runtime.exceptionThrown":
            desc = params.get("exceptionDetails", {}).get("text", "Uncaught exception")
            self.page_errors.append(str(desc)[:250])
        elif method == "Network.responseReceived":
            resp = params.get("response", {})
            status = int(resp.get("status", 0))
            url = str(resp.get("url", ""))
            if status >= 400 and "favicon" not in url:
                self.bad_http.append(f"{status} {url}")

    def _send(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        self._msg_id += 1
        cid = self._msg_id
        self._ws.send(json.dumps({"id": cid, "method": method, "params": params or {}}))
        deadline = time.monotonic() + 60.0
        while True:
            try:
                raw = self._ws.recv()
            except self._ws_mod.WebSocketTimeoutException:
                if time.monotonic() >= deadline:
                    raise RuntimeError(f"CDP {method} timed out waiting for response")
                continue
            msg = json.loads(raw)
            if "id" in msg and msg["id"] == cid:
                if "error" in msg:
                    raise RuntimeError(f"CDP {method} failed: {msg['error']}")
                return msg.get("result", {})
            if "method" in msg:
                self._handle_event(msg)

    def goto(self, url: str) -> None:
        self._send("Page.navigate", {"url": url})
        self.wait_for_timeout(1500)

    def wait_for_timeout(self, ms: int) -> None:
        time.sleep(ms / 1000.0)

    def set_viewport_size(self, size: dict[str, int]) -> None:
        self._send(
            "Emulation.setDeviceMetricsOverride",
            {"width": size["width"], "height": size["height"], "deviceScaleFactor": 1, "mobile": False},
        )

    def press_escape(self) -> None:
        self._send("Input.dispatchKeyEvent", {"type": "keyDown", "key": "Escape", "code": "Escape", "windowsVirtualKeyCode": 27})
        self._send("Input.dispatchKeyEvent", {"type": "keyUp", "key": "Escape", "code": "Escape", "windowsVirtualKeyCode": 27})

    def evaluate(self, js_fn: str, arg: Any = None) -> Any:
        if arg is None:
            expr = f"({js_fn})()"
        else:
            expr = f"({js_fn})({json.dumps(arg)})"
        res = self._send("Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": True})
        if "exceptionDetails" in res:
            raise RuntimeError(f"JS eval error: {res['exceptionDetails']}")
        return res.get("result", {}).get("value")

    def screenshot_clip(self, clip: dict[str, float]) -> bytes:
        res = self._send(
            "Page.captureScreenshot",
            {
                "format": "png",
                "clip": {
                    "x": float(clip["x"]),
                    "y": float(clip["y"]),
                    "width": max(1.0, float(clip["width"])),
                    "height": max(1.0, float(clip["height"])),
                    "scale": 1,
                },
            },
        )
        return base64.b64decode(res["data"])

    def close(self) -> None:
        try:
            self._ws.close()
        except Exception:
            pass
        try:
            self._proc.terminate()
            self._proc.wait(timeout=5)
        except Exception:
            try:
                self._proc.kill()
            except Exception:
                pass
        shutil.rmtree(self._user_dir, ignore_errors=True)


class PlaywrightPageAdapter:
    """Thin wrapper normalizing Playwright Page API to match CdpPageAdapter."""

    def __init__(self, pw, width: int = 1920, height: int = 1080) -> None:
        self._browser = pw.chromium.launch(
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
            ],
            # Ubuntu runners provide a sandbox-enabled system Chrome. Keep the
            # temporary Playwright profile and the same rendering assertions.
            channel="chrome" if os.getenv("WAVECRAFT_USE_RUNNER_CHROME") == "1" else None,
            chromium_sandbox=True,
        )
        self._page = self._browser.new_page(viewport={"width": width, "height": height})
        self.console_errors: list[str] = []
        self.page_errors: list[str] = []
        self.bad_http: list[str] = []
        self._page.on("console", lambda m: self.console_errors.append(m.text[:250]) if m.type == "error" else None)
        self._page.on("pageerror", lambda e: self.page_errors.append(str(e)[:250]))
        self._page.on(
            "response",
            lambda r: self.bad_http.append(f"{r.status} {r.url}")
            if r.status >= 400 and "favicon" not in r.url
            else None,
        )

    def goto(self, url: str) -> None:
        self._page.goto(url, wait_until="domcontentloaded", timeout=30000)

    def wait_for_timeout(self, ms: int) -> None:
        self._page.wait_for_timeout(ms)

    def set_viewport_size(self, size: dict[str, int]) -> None:
        self._page.set_viewport_size(size)

    def press_escape(self) -> None:
        self._page.keyboard.press("Escape")

    def evaluate(self, js_fn: str, arg: Any = None) -> Any:
        if arg is None:
            return self._page.evaluate(js_fn)
        return self._page.evaluate(js_fn, arg)

    def screenshot_clip(self, clip: dict[str, float]) -> bytes:
        return self._page.screenshot(clip=clip, type="png")

    def close(self) -> None:
        self._browser.close()


def click_button_containing(page, label: str) -> bool:
    return bool(
        page.evaluate(
            """(needle) => {
                const btns = Array.from(document.querySelectorAll('button'));
                const hit = btns.find(b => (b.innerText || b.textContent || '').includes(needle) && b.offsetParent !== null && !b.disabled);
                if (hit) { hit.click(); return true; }
                return false;
            }""",
            label,
        )
    )


def set_react_input_value(page, selector: str, value: str) -> bool:
    return bool(
        page.evaluate(
            """([sel, val]) => {
                const el = document.querySelector(sel);
                if (!el) return false;
                const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
                if (!setter) return false;
                setter.call(el, val);
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
            }""",
            [selector, value],
        )
    )


def load_fixture_via_file_hub(page, fixture_path: str) -> bool:
    click_button_containing(page, "波函数中心")
    page.wait_for_timeout(400)
    ok_input = set_react_input_value(page, 'input[placeholder*="输入本地波函数路径"]', fixture_path)
    if not ok_input:
        return False
    page.wait_for_timeout(150)
    ok_btn = click_button_containing(page, "载入/解析")
    if not ok_btn:
        return False
    fname = pathlib.Path(fixture_path).name
    for _ in range(30):
        page.wait_for_timeout(200)
        loaded = page.evaluate(
            """(expected) => {
                const hdr = document.querySelector('header');
                const txt = (hdr && hdr.innerText) ? hdr.innerText : '';
                return txt.includes(expected);
            }""",
            fname,
        )
        if loaded:
            return True
    return False


def get_primary_canvas_clip(page) -> dict[str, float] | None:
    return page.evaluate(
        """() => {
            const canvases = Array.from(document.querySelectorAll('canvas'))
              .map(c => ({ el: c, r: c.getBoundingClientRect() }))
              .filter(x => x.r.width > 120 && x.r.height > 120 && x.r.bottom > 0 && x.r.top < window.innerHeight);
            if (!canvases.length) return null;
            canvases.sort((a, b) => (b.r.width * b.r.height) - (a.r.width * a.r.height));
            const r = canvases[0].r;
            const x = Math.max(0, r.left);
            const y = Math.max(0, r.top);
            const w = Math.min(window.innerWidth - x, r.width);
            const h = Math.min(window.innerHeight - y, r.height);
            return { x, y, width: w, height: h };
        }"""
    )


def run_functional_e2e_regression(page, repo_root: pathlib.Path, failures: list[str]) -> None:
    """Real end-to-end UI regression tests locking out weak-interaction & 3D state bugs."""
    fix1 = repo_root / "tests" / "scientific_validation" / "fixtures" / "03_opv_bdt_ic_conjugated.fchk"
    fix2 = repo_root / "tests" / "scientific_validation" / "fixtures" / "01_h2o_rhf_closed.fchk"
    assert fix1.is_file() and fix2.is_file(), f"Missing scientific fixtures: {fix1}, {fix2}"

    # 1. Load real conjugated OPV fixture through File Hub UI
    loaded1 = load_fixture_via_file_hub(page, str(fix1))
    print(f"[E2E · FileHub] loaded={loaded1} file={fix1.name}")
    if not loaded1:
        failures.append(f"E2E FileHub failed to load {fix1.name}")
        return

    # 2. Check 3D Structure & Orbitals workspace renders a live 3D canvas & orbital metadata
    click_button_containing(page, "3D 结构与轨道")
    page.wait_for_timeout(600)
    orb_clip = get_primary_canvas_clip(page)
    orb_ok = bool(orb_clip and orb_clip["width"] > 200 and orb_clip["height"] > 200)
    print(f"[E2E · 3D Orbitals] canvas_visible={orb_ok} clip={orb_clip}")
    if not orb_ok:
        failures.append("E2E 3D Orbitals: primary WebGL canvas not visible")

    # 3. Weak Interaction dual-fragment + implicit complement ('c') + 4-layout REAL PIXEL DIFF check
    click_button_containing(page, "弱相互作用")
    page.wait_for_timeout(500)

    # 3a. Single-fragment implicit complement 'c' guard (regression for slot-2 truncation bug)
    ok_raw = set_react_input_value(page, 'input[placeholder*="片段 (如"]', "1-4")
    page.wait_for_timeout(200)
    click_button_containing(page, "+ 多片段")
    page.wait_for_timeout(250)
    has_comp = bool(
        page.evaluate(
            """() => (document.body.innerText || '').includes('互补集 c')"""
        )
    )
    # Toggle tint on complement 'c' and verify it stays active
    comp_tinted = bool(
        page.evaluate(
            """() => {
                const spans = Array.from(document.querySelectorAll('span'));
                const compLabel = spans.find(s => (s.textContent || '').trim() === '互补集 c');
                if (!compLabel || !compLabel.parentElement) return false;
                const btn = Array.from(compLabel.parentElement.querySelectorAll('button'))
                  .find(b => ['原', '染'].includes((b.textContent || '').trim()));
                if (!btn) return false;
                if ((btn.textContent || '').trim() === '原') btn.click();
                return true;
            }"""
        )
    )
    page.wait_for_timeout(200)
    comp_is_tinted = bool(
        page.evaluate(
            """() => {
                const spans = Array.from(document.querySelectorAll('span'));
                const compLabel = spans.find(s => (s.textContent || '').trim() === '互补集 c');
                if (!compLabel || !compLabel.parentElement) return false;
                const btn = Array.from(compLabel.parentElement.querySelectorAll('button'))
                  .find(b => ['原', '染'].includes((b.textContent || '').trim()));
                return !!btn && (btn.textContent || '').trim() === '染';
            }"""
        )
    )
    print(f"[E2E · Weak Single-Frag 'c'] raw_ok={ok_raw} has_comp={has_comp} comp_tinted={comp_tinted} active={comp_is_tinted}")
    if not (ok_raw and has_comp and comp_tinted and comp_is_tinted):
        failures.append("E2E WeakInteraction: implicit complement 'c' fragment tint slot failed")

    # 3b. Dual-fragment explicit split (1-4; 5-8) + real 3D pixel diff across ALL 3D layouts!
    set_react_input_value(page, 'input[placeholder*="片段 (如"]', "1-4; 5-8")
    page.wait_for_timeout(300)

    # Set vivid contrasting colors (#ff1111 and #00f0ff) on Fragment 1 and Fragment 2
    color_set_count = int(
        page.evaluate(
            """() => {
                const pickers = Array.from(document.querySelectorAll('input[type="color"]')).filter(el => el.offsetParent !== null);
                const cols = ['#ff1111', '#00f0ff'];
                const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
                let n = 0;
                for (let i = 0; i < Math.min(2, pickers.length); i++) {
                    setter.call(pickers[i], cols[i]);
                    pickers[i].dispatchEvent(new Event('input', { bubbles: true }));
                    pickers[i].dispatchEvent(new Event('change', { bubbles: true }));
                    n++;
                }
                return n;
            }"""
        )
    )
    page.wait_for_timeout(250)
    if color_set_count < 2:
        failures.append(f"E2E WeakInteraction: expected >=2 fragment color pickers, found {color_set_count}")

    for layout_label in ("并排分栏", "上下堆叠", "聚焦 3D"):
        clicked_layout = click_button_containing(page, layout_label)
        page.wait_for_timeout(450)
        # Scroll canvas into view so clip is clean
        page.evaluate(
            """() => {
                const c = document.querySelector('canvas');
                if (c) c.scrollIntoView({ block: 'center', behavior: 'instant' });
            }"""
        )
        page.wait_for_timeout(200)
        clip = get_primary_canvas_clip(page)
        if not clicked_layout or not clip:
            failures.append(f"E2E WeakInteraction ({layout_label}): layout/canvas unavailable")
            continue

        # Capture baseline CPK colors vs tinted dual-fragment colors in this EXACT layout
        click_button_containing(page, "还原原色")
        page.wait_for_timeout(450)
        png_cpk = page.screenshot_clip(clip)

        click_button_containing(page, "区分染色")
        page.wait_for_timeout(450)
        png_tinted = page.screenshot_clip(clip)

        diff = png_diff_ratio(png_cpk, png_tinted)
        tinted_badges = int(
            page.evaluate(
                """() => Array.from(document.querySelectorAll('button'))
                    .filter(b => b.offsetParent !== null && (b.textContent || '').trim() === '染').length"""
            )
        )
        print(f"[E2E · Weak Layout '{layout_label}'] badges_active={tinted_badges} canvas_pixel_diff={diff:.4f}")
        if tinted_badges < 2:
            failures.append(f"E2E WeakInteraction ({layout_label}): fragment tint badges dropped ({tinted_badges} < 2)")
        if diff < 0.0005:
            failures.append(
                f"E2E WeakInteraction ({layout_label}): 3D canvas pixels DID NOT CHANGE on fragment recoloring (diff={diff:.6f})"
            )

    # Also verify scatter-focus switches cleanly without canvas leak
    click_button_containing(page, "聚焦散点")
    page.wait_for_timeout(350)
    aud_sf = page.evaluate(AUDIT_JS)
    print(f"[E2E · Weak Layout '聚焦散点'] canvases={aud_sf['canvasCount']} issues={aud_sf['issues']}")
    if aud_sf["issues"]:
        failures.append(f"E2E WeakInteraction (聚焦散点): {aud_sf['issues']}")

    # 4. Molecule-switch stale-state cleanup guard
    loaded2 = load_fixture_via_file_hub(page, str(fix2))
    click_button_containing(page, "弱相互作用")
    page.wait_for_timeout(400)
    frag_after_switch = str(
        page.evaluate(
            """() => {
                const el = document.querySelector('input[placeholder*="片段 (如"]');
                return el ? el.value : '__MISSING__';
            }"""
        )
    )
    print(f"[E2E · Molecule Switch Clear] loaded2={loaded2} frag_after_switch={frag_after_switch!r}")
    if not loaded2 or frag_after_switch != "":
        failures.append(f"E2E Molecule Switch: stale fragment input leaked ({frag_after_switch!r})")

    # 5. Real-space ESP workspace check
    click_button_containing(page, "实空间分析")
    page.wait_for_timeout(400)
    aud_esp = page.evaluate(AUDIT_JS)
    print(f"[E2E · Real-Space ESP] canvases={aud_esp['canvasCount']} issues={aud_esp['issues']}")
    if aud_esp["issues"]:
        failures.append(f"E2E Real-Space ESP: {aud_esp['issues']}")


def run_suite(page, url: str, repo_root: pathlib.Path) -> list[str]:
    failures: list[str] = []
    page.goto(url)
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
    page.press_escape()
    page.wait_for_timeout(250)

    for ws in WORKSPACES_SWEEP:
        ok = click_button_containing(page, ws)
        page.wait_for_timeout(400)
        aud = page.evaluate(AUDIT_JS)
        print(f"[Light 1920 · {ws}] clicked={ok} canvases={aud['canvasCount']} issues={aud['issues']}")
        if not ok or aud["issues"]:
            failures.append(f"Light 1920 ({ws}): clicked={ok} issues={aud['issues']}")

    # 3. Functional real-molecule & real-pixel-diff E2E regression checks (at 1920x1080)
    run_functional_e2e_regression(page, repo_root, failures)

    # 4. Narrow laptop 1280x720 check (TopBar clipping / horizontal overflow)
    page.set_viewport_size({"width": 1280, "height": 720})
    page.wait_for_timeout(300)
    for ws in ("波函数中心", "实空间分析", "弱相互作用", "高级量子工具"):
        click_button_containing(page, ws)
        page.wait_for_timeout(350)
        aud = page.evaluate(AUDIT_JS)
        print(f"[Light 1280 · {ws}] canvases={aud['canvasCount']} issues={aud['issues']}")
        if aud["issues"]:
            failures.append(f"Light 1280 ({ws}): {aud['issues']}")

    if page.console_errors:
        failures.append(f"console.error: {page.console_errors[:5]}")
    if page.page_errors:
        failures.append(f"pageerror: {page.page_errors[:5]}")
    if page.bad_http:
        failures.append(f"HTTP>=400: {page.bad_http[:5]}")
    return failures


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:18426")
    parser.add_argument("--backend", choices=("auto", "playwright", "cdp"), default="auto")
    args = parser.parse_args()

    repo_root = pathlib.Path(__file__).resolve().parents[2]
    wait_for_server(args.url)

    use_pw = False
    if args.backend in ("auto", "playwright"):
        try:
            from playwright.sync_api import sync_playwright  # type: ignore

            use_pw = True
        except ImportError:
            if args.backend == "playwright":
                raise
            use_pw = False

    if use_pw:
        from playwright.sync_api import sync_playwright  # type: ignore

        print("[UI Smoke] Driver: Playwright Chromium")
        with sync_playwright() as pw:
            page = PlaywrightPageAdapter(pw)
            try:
                failures = run_suite(page, args.url, repo_root)
            finally:
                page.close()
    else:
        browser_exe = find_local_browser()
        if not browser_exe:
            print("UI SMOKE FAILED: neither playwright nor local Chrome/Edge found", file=sys.stderr)
            return 1
        print(f"[UI Smoke] Driver: Headless CDP ({browser_exe})")
        page = CdpPageAdapter(browser_exe)
        try:
            failures = run_suite(page, args.url, repo_root)
        finally:
            page.close()

    if failures:
        print("\nUI SMOKE FAILED:")
        for f in failures:
            print(f"  - {f}")
        return 1

    print("\nUI SMOKE + FUNCTIONAL E2E PASSED (0 errors, 0 contrast/clip bugs, 3D fragment tint pixel-diff verified across all 3D layouts)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
