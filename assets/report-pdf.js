/* =========================================================================
   데일리 글로벌 & 국내 시황 — A4 1장 리포트 PDF
   · 오프스크린 DOM(794x1123 = A4 비율)을 만들고 html2canvas → jsPDF 로 변환
   · 데이터: data/YYYY-MM-DD.json (build_briefings.py 생성)
   ========================================================================= */
(() => {
  "use strict";

  const W = 794;
  const H = 1123; // A4 세로 비율 (794 x 1123px)
  const FAM =
    "'Pretendard','Pretendard Variable','Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif";

  const INK = "#0B132B";
  const INK2 = "#334155";
  const MUTED = "#64748B";
  const MUTED2 = "#94A3B8";
  const LINE = "#E2E8F0";
  const LINE2 = "#EEF2F7";
  const BLUE = "#1D4ED8";
  const BLUE_SOFT = "#EFF4FF";
  const UP = "#D93025";
  const DOWN = "#1D4ED8";
  const SOFT = "#FBFCFE";

  /* ------------------------------------------------------------- helpers */
  function strip(h) {
    return String(h == null ? "" : h)
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ")
      .trim();
  }
  function esc(v) {
    return String(v == null ? "" : v).replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  }
  let _cctx = null;
  function mctx() {
    if (!_cctx) _cctx = document.createElement("canvas").getContext("2d");
    return _cctx;
  }
  function measure(text, font) {
    const c = mctx();
    c.font = font;
    return c.measureText(String(text)).width;
  }
  function wrapLines(text, font, maxW) {
    const src = String(text || "").replace(/\s+/g, " ").trim();
    if (!src) return [];
    const words = src.split(" ");
    const lines = [];
    let cur = "";
    for (const word of words) {
      const next = cur ? cur + " " + word : word;
      if (!cur || measure(next, font) <= maxW) {
        cur = next;
      } else {
        lines.push(cur);
        cur = word;
      }
      while (measure(cur, font) > maxW && cur.length > 1) {
        let i = cur.length;
        while (i > 1 && measure(cur.slice(0, i), font) > maxW) i--;
        lines.push(cur.slice(0, i));
        cur = cur.slice(i);
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }
  function clampText(text, font, maxW, maxLines) {
    const src = String(text || "").replace(/\s+/g, " ").trim();
    if (!src) return "";
    if (wrapLines(src, font, maxW).length <= maxLines) return src;
    let cut = src;
    while (cut.length > 1) {
      cut = cut.slice(0, -1).replace(/[\s,·:;.\-]$/, "");
      if (!cut) break;
      if (wrapLines(cut + "…", font, maxW).length <= maxLines) return cut + "…";
    }
    return "…";
  }
  // 여러 색 구간을 한 줄에 맞춰 자른다: [{text, color, bold, sep}] → HTML
  // sep:false 는 앞 구간과 구분자 없이 붙여 쓴다(종목명 + 등락률).
  function richLine(segs, font, maxW, sep) {
    const sepW = measure(sep, font);
    const gap = parseFloat(font.match(/([\d.]+)px/)[1]) * 0.26;
    const out = [];
    let used = 0;
    for (const sg of segs) {
      const wantSep = sg.sep !== false;
      const w = measure(sg.text, font);
      const add = (out.length ? (wantSep ? sepW : gap) : 0) + w;
      if (used + add <= maxW) {
        out.push(sg);
        used += add;
        continue;
      }
      const remain = maxW - used - (out.length ? (wantSep ? sepW : gap) : 0);
      if (remain > measure("…", font) + 10) {
        let t = sg.text;
        while (t.length > 1 && measure(t + "…", font) > remain) t = t.slice(0, -1).replace(/[\s,·]$/, "");
        out.push({ ...sg, text: t + "…" });
      } else if (out.length) {
        const last = out[out.length - 1];
        out[out.length - 1] = { ...last, text: last.text + "…" };
      }
      break;
    }
    let html = "";
    out.forEach((sg, i) => {
      if (i) html += sg.sep === false ? " " : `<span style="color:${MUTED2}">${esc(sep)}</span>`;
      html += `<span style="color:${sg.color || INK2};font-weight:${sg.bold ? 800 : 600}">${esc(sg.text)}</span>`;
    });
    return html;
  }
  const toneOf = (v) => {
    const s = String(v || "").trim();
    if (/^[+▲]/.test(s)) return "up";
    if (/^[-−▼]/.test(s)) return "down";
    return "";
  };
  const colorOf = (tone) => (tone === "up" ? UP : tone === "down" ? DOWN : INK2);

  /* --------------------------------------------------------------- model */
  function model(d) {
    const rows = (d.indices && d.indices.rows) || [];
    const tape = {};
    (d.tape || []).forEach((t) => {
      if (t && t.label) tape[strip(t.label)] = t.value;
    });
    const macroSec = (d.sections || []).find((s) => s.kind === "macro");
    const blockText = (b) => {
      if (!b || typeof b !== "object") return "";
      const out = [];
      if (b.h) out.push(strip(b.h));
      if (b.table && b.table.rows) {
        b.table.rows.forEach((r) => (r.cells || []).forEach((c) => out.push(strip(c.t || c.h))));
      }
      (b.blocks || []).forEach((x) => out.push(blockText(x)));
      return out.join(" ");
    };
    const macroText = macroSec ? (macroSec.blocks || []).map(blockText).join(" ") : "";
    const allText = (d.sections || []).map((s) => (s.blocks || []).map(blockText).join(" ")).join(" ");
    const fullText = [macroText, allText, strip(d.summary_text || "")].filter(Boolean).join(" ");

    const findRow = (kw) => {
      const k = kw.replace(/\s/g, "");
      return rows.find((r) => strip(r.name).replace(/\s/g, "").includes(k)) || null;
    };
    const metrics = [];
    const addIdx = (kw, label) => {
      const r = findRow(kw);
      if (!r) return;
      metrics.push({
        k: label || strip(r.name),
        v: strip(r.close),
        c: strip(r.d1),
        tone: r.d1_tone || toneOf(r.d1),
      });
    };
    addIdx("다우존스", "다우");
    addIdx("나스닥", "나스닥");
    addIdx("S&P500", "S&P500");
    addIdx("필라델피아", "필반도체");
    addIdx("KOSPI", "KOSPI");
    addIdx("KOSDAQ", "KOSDAQ");

    const fxm = fullText.match(/원\/달러[^\d]{0,14}([\d,]+(?:\.\d+)?)\s*원\s*\(([^)]*)\)/);
    if (fxm) metrics.push({ k: "원/달러", v: fxm[1], c: fxm[2], tone: toneOf(fxm[2]) });
    else if (tape["원/달러"]) metrics.push({ k: "원/달러", v: tape["원/달러"], c: "", tone: "" });

    const y10m = fullText.match(/미\s*10년물?\s*([\d.]+%)\s*\(([^)]*)\)/);
    if (y10m) metrics.push({ k: "미 10년", v: y10m[1], c: y10m[2], tone: toneOf(y10m[2].replace(/[^+\-]/g, "") ) });
    else if (tape["미 10년물"]) metrics.push({ k: "미 10년", v: tape["미 10년물"], c: "", tone: "" });

    const vixm = fullText.match(/VIX\s*([\d.,]+)\s*\(([^)]*)\)/);
    if (vixm) metrics.push({ k: "VIX", v: vixm[1], c: vixm[2], tone: toneOf(vixm[2]) });
    else if (tape["VIX"]) metrics.push({ k: "VIX", v: tape["VIX"], c: "", tone: "" });

    const wtim = fullText.match(/WTI\s*\$?([\d,.]+)\s*\(([^)]*)\)/);
    if (wtim) metrics.push({ k: "WTI", v: "$" + wtim[1], c: wtim[2], tone: toneOf(wtim[2]) });
    else if (tape["WTI"]) metrics.push({ k: "WTI", v: "$" + tape["WTI"], c: "", tone: "" });

    const btcm = fullText.match(/BTC\s*\$?([\d,.]+)\s*\(([^)]*)\)/);
    if (btcm) metrics.push({ k: "BTC", v: "$" + btcm[1], c: btcm[2], tone: toneOf(btcm[2]) });

    const dxym = fullText.match(/DXY\s*([\d.,]+)\s*\(([^)]*)\)/);
    if (dxym) metrics.push({ k: "DXY", v: dxym[1], c: dxym[2], tone: toneOf(dxym[2]) });
    else if (tape["DXY"]) metrics.push({ k: "DXY", v: tape["DXY"], c: "", tone: "" });

    // 섹터 — 당일 등락 폭이 큰 순서로 8개
    const sectors = ((d.stocks && d.stocks.items) || [])
      .map((s) => {
        const entries = (s.entries || []).map((e) => ({
          name: strip(e.name),
          chg: strip(e.chg),
          tone: e.tone || toneOf(e.chg),
        }));
        const maxAbs = entries.reduce((a, e) => Math.max(a, Math.abs(parseFloat(e.chg) || 0)), 0);
        return { name: strip(s.sector), entries, note: strip(s.note), maxAbs };
      })
      .filter((s) => s.name)
      .sort((a, b) => b.maxAbs - a.maxAbs)
      .slice(0, 8);

    const top3 = (d.top3 || []).slice(0, 3).map((t) => {
      const head = strip(t.head || "");
      const chg = strip(t.chg || (head.match(/[+-][\d.]+%/) || [""])[0]);
      const name = strip(t.name || head.replace(/\s*[+-]?[\d.]+%\s*$/, ""));
      return { name: name || head, chg, tone: t.tone || toneOf(chg), sub: strip(t.sub), body: strip(t.body) };
    });

    const cal = (d.calendar && d.calendar.items) || [];
    const events = cal
      .filter((c) => c.hl)
      .concat(cal.filter((c) => !c.hl))
      .slice(0, 5)
      .map((c) => ({ when: strip(c.when), event: strip(c.event), note: strip(c.note) }));

    const asof = strip(d.as_of || "");
    const bits = asof.split("·").map((x) => x.trim()).filter(Boolean);
    const asofTime = (bits[0] || "").replace(/작성\s*\d{4}-\d{2}-\d{2}\s*/, "작성 ");
    const asofBasis = (bits[1] || "").replace(/기준\s*(\d{4})-(\d{2})-(\d{2})/, (m0, yy, mm, dd) => `기준 ${Number(mm)}/${Number(dd)}`);

    return {
      date: d.date || "",
      weekday: d.weekday || "",
      asofTime,
      asofBasis,
      headline: strip(d.headline_h || d.title || ""),
      checkpoints: (d.bullets || []).slice(0, 3).map((b) => {
        const raw = String(b || "").replace(/^·\s*/, "");
        const m = raw.match(/^\s*<strong>([\s\S]*?)<\/strong>\s*[—–-]\s*([\s\S]*)$/);
        if (m) return { label: strip(m[1]), text: strip(m[2]) };
        const p = strip(raw);
        const cut = p.indexOf("—");
        if (cut > 0 && cut < 24) return { label: p.slice(0, cut).trim(), text: p.slice(cut + 1).trim() };
        return { label: "", text: p };
      }),
      tags: (d.tags || []).slice(0, 4).map((t) => strip(t)),
      metrics,
      sectors,
      top3,
      script30: strip(d.script30 || ""),
      themes: (d.themes || []).slice(0, 4).map((t) => strip(t)),
      events,
    };
  }

  /* ----------------------------------------------------------------- css */
  const q = (v) => `calc(${v}px * var(--rp-s, 1))`;
  function ensureCss() {
    if (document.getElementById("rp-pdf-style")) return;
    const st = document.createElement("style");
    st.id = "rp-pdf-style";
    st.textContent = `
#rp-pdf{width:${W}px; min-height:${H}px; background:#FFFFFF; color:${INK};
  font-family:${FAM}; box-sizing:border-box; padding:${q(26)} ${q(30)} ${q(20)};
  -webkit-font-smoothing:antialiased; letter-spacing:0; word-break:keep-all; overflow:hidden;}
#rp-pdf *{box-sizing:border-box; margin:0; padding:0;}
#rp-pdf .n{font-variant-numeric:tabular-nums; font-feature-settings:"tnum";}
#rp-pdf .hd{display:flex; align-items:flex-end; justify-content:space-between; gap:${q(14)};
  border-bottom:${q(2.5)} solid ${INK}; padding-bottom:${q(9)};}
#rp-pdf .kicker{font-size:${q(8)}; font-weight:800; letter-spacing:1.6px; color:${BLUE};}
#rp-pdf .title{font-size:${q(19)}; font-weight:900; letter-spacing:-.6px; color:${INK}; margin-top:${q(2)}; line-height:1.25; display:flex; align-items:center; gap:${q(7)};}
#rp-pdf .title svg{flex:none; display:block;}
#rp-pdf .hdr{text-align:right; flex:none;}
#rp-pdf .date{font-size:${q(14)}; font-weight:900; letter-spacing:-.4px;}
#rp-pdf .asof{font-size:${q(8)}; color:${MUTED}; margin-top:${q(3)}; line-height:1.45;}
#rp-pdf .sh{display:flex; align-items:center; gap:${q(6)}; margin:${q(13)} 0 ${q(6)};}
#rp-pdf .no{font-size:${q(7.5)}; font-weight:900; color:#fff; background:${INK}; border-radius:${q(3)};
  padding:${q(2)} ${q(4.5)}; line-height:1;}
#rp-pdf .st{font-size:${q(10.5)}; font-weight:900; letter-spacing:-.35px; color:${INK};}
#rp-pdf .sl{font-size:${q(6.5)}; font-weight:800; letter-spacing:1.1px; color:${MUTED2};}
#rp-pdf .rule{flex:1; height:1px; background:${LINE};}
#rp-pdf .head{font-size:${q(11.5)}; font-weight:800; line-height:1.5; letter-spacing:-.35px; color:${INK};}
#rp-pdf .cps{margin-top:${q(5)}; display:flex; flex-direction:column; gap:${q(3)};}
#rp-pdf .cp{display:flex; gap:${q(6)}; font-size:${q(8.8)}; line-height:1.5; color:${INK2};}
#rp-pdf .cp b{flex:none; font-weight:900; color:${INK}; min-width:${q(30)};}
#rp-pdf .tags{display:flex; gap:${q(4)}; flex-wrap:wrap; margin-top:${q(6)};}
#rp-pdf .tag{font-size:${q(7.5)}; font-weight:800; color:${BLUE}; background:${BLUE_SOFT};
  border-radius:99px; padding:${q(1.5)} ${q(7)};}
#rp-pdf .grid{display:grid; grid-template-columns:repeat(4,1fr); gap:${q(5)};}
#rp-pdf .cell{border:1px solid ${LINE}; border-radius:${q(5)}; background:${SOFT}; padding:${q(4.5)} ${q(7)};}
#rp-pdf .cell .k{font-size:${q(7.5)}; font-weight:700; color:${MUTED}; white-space:nowrap; overflow:hidden;}
#rp-pdf .cell .v{display:flex; align-items:baseline; justify-content:space-between; gap:${q(4)}; margin-top:${q(1.5)};}
#rp-pdf .cell .val{font-size:${q(11)}; font-weight:900; letter-spacing:-.4px; white-space:nowrap;}
#rp-pdf .cell .chg{font-size:${q(7.8)}; font-weight:800; white-space:nowrap;}
#rp-pdf .row{display:grid; grid-template-columns:${q(94)} 1fr; gap:${q(8)};
  padding:${q(3.5)} 0; border-bottom:1px dashed ${LINE2};}
#rp-pdf .row:last-child{border-bottom:0;}
#rp-pdf .row .sn{font-size:${q(8.6)}; font-weight:900; color:${INK}; line-height:1.35; letter-spacing:-.3px;}
#rp-pdf .row .se{font-size:${q(8.2)}; color:${INK2}; line-height:1.4;}
#rp-pdf .row .rs{font-size:${q(7.2)}; color:${MUTED}; line-height:1.4; margin-top:${q(1)};}
#rp-pdf .t3{display:grid; grid-template-columns:${q(15)} 1fr; gap:${q(7)};
  padding:${q(4)} 0; border-bottom:1px dashed ${LINE2};}
#rp-pdf .t3:last-child{border-bottom:0;}
#rp-pdf .t3 .no3{width:${q(15)}; height:${q(15)}; border-radius:${q(3)}; background:${INK}; color:#fff;
  font-size:${q(8)}; font-weight:900; display:flex; align-items:center; justify-content:center; margin-top:${q(1)};}
#rp-pdf .t3 .h{font-size:${q(9.6)}; font-weight:900; color:${INK}; letter-spacing:-.35px;}
#rp-pdf .t3 .s{font-size:${q(7.4)}; font-weight:800; color:${BLUE}; margin-top:${q(1)};}
#rp-pdf .t3 .b{font-size:${q(8)}; color:${MUTED}; line-height:1.5; margin-top:${q(1.5)};}
#rp-pdf .two{display:grid; grid-template-columns:1.1fr 1fr; gap:${q(14)};}
#rp-pdf .ment{font-size:${q(8.4)}; line-height:1.62; color:${INK2};}
#rp-pdf .themes{display:flex; flex-wrap:wrap; gap:${q(4)}; margin-top:${q(6)};}
#rp-pdf .th{font-size:${q(7.4)}; font-weight:800; color:#0F766E; background:#ECFDF5;
  border-radius:${q(4)}; padding:${q(1.5)} ${q(6)};}
#rp-pdf .ev{display:grid; grid-template-columns:${q(62)} 1fr; gap:${q(5)};
  padding:${q(2.2)} 0; border-bottom:1px dotted ${LINE2};}
#rp-pdf .ev:last-child{border-bottom:0;}
#rp-pdf .ev .w{font-size:${q(7.2)}; font-weight:800; color:${BLUE}; line-height:1.35;}
#rp-pdf .ev .e{font-size:${q(7.4)}; color:${INK2}; line-height:1.35;}
#rp-pdf .ev .e small{color:${MUTED}; font-size:${q(6.8)};}
#rp-pdf .ft{margin-top:${q(12)}; border-top:1px solid ${LINE}; padding-top:${q(6)};
  font-size:${q(7)}; color:${MUTED2}; line-height:1.5; display:flex; justify-content:space-between; gap:${q(10)};}
#rp-pdf .ft b{color:${MUTED}; font-weight:800;}
#rp-pdf .ft .r{text-align:right; flex:none;}
`;
    document.head.appendChild(st);
  }

  /* --------------------------------------------------------------- build */
  // 이모지 폰트가 없는 환경(PC 크롬 등)에서도 깨지지 않도록 해 아이콘을 SVG로 그린다.
  const SUN_SVG =
    `<svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">` +
    `<path d="M12 2.6v2.6M4.4 5.6l1.8 1.8M19.6 5.6l-1.8 1.8M1.8 13.4h20.4" ` +
    `stroke="#F59E0B" stroke-width="2" stroke-linecap="round"/>` +
    `<path d="M6.4 13.4a5.6 5.6 0 0 1 11.2 0Z" fill="#F59E0B"/>` +
    `<path d="M6.4 13.4a5.6 5.6 0 0 1 11.2 0Z" fill="#FBBF24" opacity=".55"/>` +
    `</svg>`;

  function buildNode(m, s) {
    ensureCss();
    const fs = (size, weight) => `${weight || 400} ${(size * s).toFixed(2)}px ${FAM}`;
    const inner = W - 60; // 좌우 패딩 30px

    const root = document.createElement("div");
    root.id = "rp-pdf";
    root.style.setProperty("--rp-s", String(s));

    const secHead = (no, title, sub) => {
      const el = document.createElement("div");
      el.className = "sh";
      el.innerHTML =
        `<span class="no">${no}</span><span class="st">${esc(title)}</span>` +
        `<span class="sl">${esc(sub)}</span><span class="rule"></span>`;
      return el;
    };

    // ── 헤더
    const head = document.createElement("div");
    head.className = "hd";
    head.innerHTML =
      `<div><div class="kicker">GLOBAL MORNING MARKET REPORT</div>` +
      `<div class="title">${SUN_SVG}<span>데일리 글로벌 &amp; 국내 시황 리포트</span></div></div>` +
      `<div class="hdr"><div class="date">${esc(m.date)} (${esc(m.weekday)})</div>` +
      `<div class="asof">${esc(m.asofTime) || "작성 시각 미상"}<br>${esc(m.asofBasis)}</div></div>`;
    root.appendChild(head);

    // ── 01 핵심 요약
    root.appendChild(secHead("01", "핵심 요약", "EXECUTIVE SUMMARY"));
    const sum = document.createElement("div");
    let html = `<p class="head">${esc(clampText(m.headline, fs(11.5, 800), inner, 2))}</p>`;
    if (m.checkpoints.length) {
      html += `<div class="cps">`;
      m.checkpoints.forEach((c) => {
        const text = clampText(c.text, fs(8.8, 400), inner - 40, 2);
        html += `<div class="cp">${c.label ? `<b>${esc(c.label)}</b>` : ""}<span>${esc(text)}</span></div>`;
      });
      html += `</div>`;
    }
    if (m.tags.length) {
      html += `<div class="tags">${m.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>`;
    }
    sum.innerHTML = html;
    root.appendChild(sum);

    // ── 02 핵심 지표
    if (m.metrics.length) {
      root.appendChild(secHead("02", "핵심 지표", "MARKET SNAPSHOT"));
      const grid = document.createElement("div");
      grid.className = "grid";
      grid.innerHTML = m.metrics
        .slice(0, 12)
        .map(
          (x) =>
            `<div class="cell"><div class="k">${esc(x.k)}</div><div class="v">` +
            `<span class="val n">${esc(x.v)}</span>` +
            `<span class="chg n" style="color:${colorOf(x.tone)}">${esc(x.c || "")}</span></div></div>`
        )
        .join("");
      root.appendChild(grid);
    }

    // ── 03 섹터 & 특징 종목
    if (m.sectors.length) {
      root.appendChild(secHead("03", "섹터 & 특징 종목", "SECTOR MOVERS · 등락 폭 상위 8개"));
      const box = document.createElement("div");
      box.innerHTML = m.sectors
        .map((sec) => {
          const segs = [];
          sec.entries.slice(0, 4).forEach((e) => {
            segs.push({ text: e.name, color: INK, bold: true });
            segs.push({ text: e.chg, color: colorOf(e.tone), bold: true, sep: false });
          });
          const line = richLine(segs, fs(8.2, 600), inner - 104, " · ");
          const reason = clampText(sec.note, fs(7.2, 400), inner - 104, 1);
          return (
            `<div class="row"><div class="sn">${esc(sec.name)}</div><div>` +
            `<div class="se">${line}</div>` +
            (reason ? `<div class="rs">${esc(reason)}</div>` : "") +
            `</div></div>`
          );
        })
        .join("");
      root.appendChild(box);
    }

    // ── 04 오늘의 관심 종목 TOP 3
    if (m.top3.length) {
      root.appendChild(secHead("04", "오늘의 관심 종목 TOP 3", "WATCH LIST"));
      const box = document.createElement("div");
      box.innerHTML = m.top3
        .map((t, i) => {
          const sub = clampText(t.sub, fs(7.4, 800), inner - 24, 1);
          const body = clampText(t.body, fs(8, 400), inner - 24, 2);
          return (
            `<div class="t3"><div class="no3">${i + 1}</div><div>` +
            `<div class="h">${esc(t.name)}<span class="n" style="color:${colorOf(t.tone)}"> ${esc(t.chg)}</span></div>` +
            (sub ? `<div class="s">${esc(sub)}</div>` : "") +
            (body ? `<div class="b">${esc(body)}</div>` : "") +
            `</div></div>`
          );
        })
        .join("");
      root.appendChild(box);
    }

    // ── 05 한국 증시 30초 멘트 · 체크 테마 · 금주 일정
    if (m.script30 || m.events.length) {
      root.appendChild(secHead("05", "한국 증시 30초 멘트 · 금주 일정", "TALK TRACK &amp; CALENDAR"));
      const two = document.createElement("div");
    two.className = "two";
    const left = document.createElement("div");
    left.innerHTML =
      `<p class="ment">${esc(clampText(m.script30, fs(8.4, 400), inner * 0.5 - 8, 8))}</p>` +
      (m.themes.length
        ? `<div class="themes">${m.themes.map((t) => `<span class="th">${esc(t)}</span>`).join("")}</div>`
        : "");
    const right = document.createElement("div");
    const evW = inner * 0.46 - 62;
    right.innerHTML = m.events
      .map((e) => {
        const noteTxt = e.note ? "· " + e.note : "";
        let noteW = noteTxt ? Math.min(measure(noteTxt, fs(6.8, 400)), evW * 0.45) : 0;
        let evText = clampText(e.event, fs(7.4, 400), evW - (noteW ? noteW + 6 : 0), 1);
        if (!evText && e.event) {
          evText = clampText(e.event, fs(7.4, 400), evW, 1);
          noteW = 0;
        }
        const note = noteW ? clampText(noteTxt, fs(6.8, 400), noteW, 1) : "";
        return (
          `<div class="ev"><div class="w">${esc(e.when)}</div><div class="e">${esc(evText)}` +
          `${note ? ` <small>${esc(note)}</small>` : ""}</div></div>`
        );
      })
      .join("");
    two.appendChild(left);
    two.appendChild(right);
    root.appendChild(two);
    }

    // ── 푸터
    const ft = document.createElement("div");
    ft.className = "ft";
    ft.innerHTML =
      `<div><b>데이터 출처</b> · Yahoo Finance · CNBC · 한국거래소 · 서울 외환시장 · CoinGecko (작성 시점 기준)</div>` +
      `<div class="r">투자 참고용 · 투자권유 아님</div>`;
    root.appendChild(ft);

    return root;
  }

  /* ------------------------------------------------------------ generate */
  const SCALES = [1.16, 1.13, 1.1, 1.07, 1.04, 1.01, 0.98, 0.95, 0.92, 0.89, 0.86, 0.82];

  function contentHeight(node) {
    const nodeTop = node.getBoundingClientRect().top;
    let bottom = 0;
    for (const kid of node.children) {
      const r = kid.getBoundingClientRect();
      if (r.height > 0) bottom = Math.max(bottom, r.bottom - nodeTop);
    }
    const pad = parseFloat(getComputedStyle(node).paddingBottom) || 0;
    return bottom + pad;
  }

  async function generate(d, opts) {
    const o = opts || {};
    if (typeof window.html2canvas !== "function") throw new Error("html2canvas를 불러오지 못했습니다.");
    const jspdfNs = window.jspdf;
    if (!jspdfNs || !jspdfNs.jsPDF) throw new Error("jsPDF를 불러오지 못했습니다.");

    const m = model(d);
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText =
      "position:absolute; left:-20000px; top:0; width:" + W + "px; background:#fff; z-index:-1;";
    document.body.appendChild(host);

    try {
      let node = null;
      let used = SCALES[SCALES.length - 1];
      for (const s of SCALES) {
        if (node) node.remove();
        node = buildNode(m, s);
        host.appendChild(node);
        used = s;
        void node.offsetHeight;
        if (contentHeight(node) <= H - 2) break;
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

      const canvas = await window.html2canvas(node, {
        scale: o.scale || 2,
        backgroundColor: "#FFFFFF",
        useCORS: true,
        logging: false,
        width: W,
        height: Math.max(node.scrollHeight, H),
        windowWidth: W,
        windowHeight: Math.max(node.scrollHeight, H),
        scrollX: 0,
        scrollY: 0,
      });
      if (!canvas || !canvas.width) throw new Error("리포트 이미지를 만들지 못했습니다.");

      const { jsPDF } = jspdfNs;
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
      const pw = 210;
      const ph = 297;
      const ratio = canvas.width / canvas.height;
      let w = pw;
      let h = pw / ratio;
      if (h > ph) {
        h = ph;
        w = ph * ratio;
      }
      let dataUrl;
      let fmt = "PNG";
      const png = canvas.toDataURL("image/png");
      if (png.length > 2200000) {
        dataUrl = canvas.toDataURL("image/jpeg", 0.94);
        fmt = "JPEG";
      } else {
        dataUrl = png;
      }
      pdf.addImage(dataUrl, fmt, (pw - w) / 2, 0, w, h, undefined, "FAST");
      const blob = pdf.output("blob");
      const date = m.date || new Date().toISOString().slice(0, 10);
      return {
        blob,
        filename: `데일리_시황_리포트_${date}.pdf`,
        scale: used,
        pages: pdf.getNumberOfPages(),
        canvas,
      };
    } finally {
      host.remove();
    }
  }

  window.PickleReport = { model, buildNode, generate, W, H };
})();
