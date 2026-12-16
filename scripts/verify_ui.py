#!/usr/bin/env python3
"""로컬 서버에 띄운 시황 보드를 데스크톱/모바일로 검증하고 스크린샷을 저장한다."""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:8137/index.html"
OUT = Path("/workspace/downloads")
OUT.mkdir(parents=True, exist_ok=True)


def snap(page, name):
    page.screenshot(path=str(OUT / name), full_page=True)


def probe(page):
    return page.evaluate(
        """() => {
        const q = s => document.querySelector(s);
        const qa = s => [...document.querySelectorAll(s)];
        return {
          title: document.title,
          url: location.href,
          headline: (q('.hero h2')||{}).innerText || '',
          tags: qa('.tags .tag').length,
          checks: qa('.checkpoints li').length,
          kpis: qa('.kpi').length,
          kpiNames: qa('.kpi .k-name').map(x=>x.innerText),
          sections: qa('.sec').length,
          jumps: qa('.jump').length,
          top3: qa('.t3-card').length,
          calRows: qa('.cal-row').length,
          calHl: qa('.cal-row.hl').length,
          stockEntries: qa('.entry').length,
          sectors: qa('.sector-card').length,
          insights: qa('.insight').length,
          stats: qa('.stat').length,
          bars: qa('.bar-row').length,
          flowRows: qa('.fb-row').length,
          script: (q('.script-body')||{}).innerText?.length || 0,
          themes: qa('.chips .chip').length,
          dock: qa('#pickle-bottom-dock .pdk-i').length,
          dockHrefs: qa('#pickle-bottom-dock .pdk-i').map(a=>a.getAttribute('href')),
          activeChip: (q('.date-chip.active')||{}).dataset?.date || '',
          selectVal: (q('#dateSelect')||{}).value || '',
          hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          scrollW: document.documentElement.scrollWidth,
          clientW: document.documentElement.clientWidth,
          bodyW: document.body.scrollWidth,
          dockBox: (()=>{const d=q('#pickle-bottom-dock'); if(!d) return null; const r=d.getBoundingClientRect(); return {top:r.top, bottom:r.bottom, h:r.height, pos:getComputedStyle(d).position};})(),
          dockOverflow: (()=>{const d=q('#pickle-bottom-dock .pdk-in'); return d? {sw:d.scrollWidth, cw:d.clientWidth}: null;})(),
          lastSectionBottom: (()=>{const a=qa('.sec'); if(!a.length) return 0; return Math.round(a[a.length-1].getBoundingClientRect().bottom + window.scrollY);})(),
          footerTop: Math.round((q('.foot')||{getBoundingClientRect:()=>({top:0})}).getBoundingClientRect().top + window.scrollY),
          bodyPadBottom: getComputedStyle(document.body).paddingBottom,
        };
      }"""
    )


def main():
    result = {}
    with sync_playwright() as p:
        browser = p.chromium.launch()

        # ---------- desktop
        ctx = browser.new_context(viewport={"width": 1440, "height": 940}, device_scale_factor=1,
                                  permissions=["clipboard-read", "clipboard-write"])
        page = ctx.new_page()
        errors = []
        page.on("console", lambda m: errors.append(f"{m.type}: {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.goto(URL, wait_until="networkidle")
        page.wait_for_selector(".hero h2", timeout=15000)
        page.wait_for_timeout(400)
        d = probe(page)
        d["errors"] = errors[:]
        result["desktop"] = d
        snap(page, "market-briefing-board-desktop.png")

        # date switch: 최근 두 날짜 칩으로 (데이터가 줄어도 동작하도록 동적 선택)
        chips = page.eval_on_selector_all(".date-chip", "els => els.map(e => e.dataset.date)")
        if len(chips) < 2:
            raise RuntimeError(f"날짜 칩이 2개 미만입니다: {chips}")
        prev_date, latest_date = chips[-2], chips[-1]
        page.click(f'.date-chip[data-date="{prev_date}"]')
        page.wait_for_timeout(700)
        after = probe(page)
        result["switch_prev"] = {
            "date": prev_date,
            **{k: after[k] for k in ("headline", "url", "activeChip", "selectVal", "kpis", "sections")},
        }
        page.click(f'.date-chip[data-date="{latest_date}"]')
        page.wait_for_timeout(700)

        # select switch via dropdown -> 12/02 (구버전 8섹션)
        page.select_option("#dateSelect", "2026-12-02")
        page.wait_for_timeout(700)
        old = probe(page)
        result["switch_1202"] = {k: old[k] for k in ("headline", "url", "sections", "kpis", "checks", "top3", "calRows", "stockEntries")}
        page.select_option("#dateSelect", "2026-12-09")
        page.wait_for_timeout(700)

        # copy buttons
        page.click('[data-copy="script"]')
        page.wait_for_timeout(250)
        toast1 = page.inner_text("#toast")
        clip1 = page.evaluate("navigator.clipboard.readText()")
        page.click('[data-copy="summary"]')
        page.wait_for_timeout(250)
        clip2 = page.evaluate("navigator.clipboard.readText()")
        page.click('[data-copy="link"]')
        page.wait_for_timeout(250)
        clip3 = page.evaluate("navigator.clipboard.readText()")
        result["copy"] = {
            "toast": toast1,
            "script_len": len(clip1),
            "script_head": clip1[:80],
            "summary_len": len(clip2),
            "summary_head": clip2[:80],
            "link": clip3,
        }

        # stock search + sector filter
        page.fill("#stockSearch", "NVDA")
        page.wait_for_timeout(250)
        search = page.evaluate(
            """() => ({count: document.querySelector('#stockCount').innerText,
                       visible: [...document.querySelectorAll('.entry')].filter(e=>e.offsetParent!==null).length,
                       cards: [...document.querySelectorAll('.sector-card')].filter(c=>!c.classList.contains('hidden')).length})"""
        )
        page.fill("#stockSearch", "")
        page.wait_for_timeout(200)
        page.click('.schip:nth-child(3)')
        page.wait_for_timeout(250)
        filt = page.evaluate(
            """() => ({count: document.querySelector('#stockCount').innerText,
                       cards: [...document.querySelectorAll('.sector-card')].filter(c=>!c.classList.contains('hidden')).length})"""
        )
        result["filter"] = {"search": search, "sector": filt}

        # section jump
        page.click('.jump:nth-child(6)')
        page.wait_for_timeout(600)
        result["jump"] = page.evaluate("() => ({hash: location.hash, top: Math.round(document.querySelector(location.hash).getBoundingClientRect().top)})")

        ctx.close()

        # ---------- mobile
        for width, name in ((390, "market-briefing-board-mobile.png"), (360, "market-briefing-board-mobile360.png")):
            m = browser.new_context(viewport={"width": width, "height": 844}, device_scale_factor=2,
                                    is_mobile=True, has_touch=True,
                                    permissions=["clipboard-read", "clipboard-write"])
            mp = m.new_page()
            merr = []
            mp.on("console", lambda msg: merr.append(f"{msg.type}: {msg.text}") if msg.type == "error" else None)
            mp.on("pageerror", lambda e: merr.append(f"pageerror: {e}"))
            mp.goto(f"{URL}?date=2026-12-09", wait_until="networkidle")
            mp.wait_for_selector(".hero h2", timeout=15000)
            mp.wait_for_timeout(400)
            r = probe(mp)
            r["errors"] = merr[:]
            r["topbarH"] = mp.evaluate("() => Math.round(document.querySelector('.topbar').getBoundingClientRect().height)")
            r["dockItemBox"] = mp.evaluate("() => {const d=document.querySelector('#pickle-bottom-dock .pdk-i').getBoundingClientRect(); return {w: Math.round(d.width), h: Math.round(d.height)}}")
            # bottom content not hidden behind dock: scroll to end and check the last card bottom vs dock top
            mp.evaluate("window.scrollTo(0, document.body.scrollHeight)")
            mp.wait_for_timeout(500)
            r["dockOverlap"] = mp.evaluate(
                """() => {const f=document.querySelector('.foot').getBoundingClientRect();
                          const d=document.querySelector('#pickle-bottom-dock .pdk-in').getBoundingClientRect();
                          return {footBottom: Math.round(f.bottom), dockTop: Math.round(d.top), overlap: f.bottom > d.top};}"""
            )
            mp.evaluate("window.scrollTo(0,0)")
            mp.wait_for_timeout(300)
            snap(mp, name)
            result[f"mobile{width}"] = r
            m.close()

        browser.close()

    print(json.dumps(result, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
