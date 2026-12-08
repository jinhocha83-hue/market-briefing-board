#!/usr/bin/env python3
"""모든 아카이브 날짜를 순회하며 렌더·콘솔 오류·구성 요소를 점검한다."""
import json
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8137/index.html"
DATES = ["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-07", "2026-12-08", "2026-12-09"]

def main():
    out = {}
    with sync_playwright() as p:
        b = p.chromium.launch()
        c = b.new_context(viewport={"width": 1440, "height": 900}, permissions=["clipboard-read", "clipboard-write"])
        pg = c.new_page()
        errs = []
        pg.on("console", lambda m: errs.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        pg.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
        for d in DATES:
            pg.goto(f"{BASE}?date={d}", wait_until="networkidle")
            pg.wait_for_selector(".hero h2", timeout=15000)
            pg.wait_for_timeout(250)
            info = pg.evaluate(
                """() => ({
                  head: (document.querySelector('.hero h2')||{}).innerText?.slice(0,60) || '',
                  headlineLen: (document.querySelector('.hero h2')||{}).innerText?.length || 0,
                  checks: document.querySelectorAll('.checkpoints li').length,
                  summaryParas: document.querySelectorAll('.hero-summary p').length,
                  tags: document.querySelectorAll('.tags .tag').length,
                  secs: [...document.querySelectorAll('.sec')].map(s=>s.dataset.kind),
                  kpis: document.querySelectorAll('.kpi').length,
                  top3: document.querySelectorAll('.t3-card').length,
                  sectors: document.querySelectorAll('.sector-card').length,
                  entries: document.querySelectorAll('.entry').length,
                  cal: document.querySelectorAll('.cal-row').length,
                  insights: document.querySelectorAll('.insight').length,
                  script: (document.querySelector('.script-body')||{}).innerText?.length||0,
                  bodyH: document.body.scrollHeight,
                  hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                  brokenImg: [...document.images].filter(i=>!i.complete||i.naturalWidth===0).length,
                  active: (document.querySelector('.date-chip.active')||{}).dataset?.date || '',
                })"""
            )
            info["errors"] = [e for e in errs]
            errs.clear()
            out[d] = info
            if d in ("2026-12-02", "2026-12-07", "2026-12-05"):
                pg.screenshot(path=f"/workspace/browser/date-{d}.png", full_page=True)
        # 30초 멘트 없는 날짜 처리
        pg.goto(f"{BASE}?date=2026-12-02", wait_until="networkidle")
        pg.wait_for_selector(".hero h2")
        pg.click('[data-copy="script"]')
        pg.wait_for_timeout(200)
        out["no_script_toast"] = pg.inner_text("#toast")
        b.close()
    print(json.dumps(out, ensure_ascii=False, indent=1))

if __name__ == "__main__":
    main()
