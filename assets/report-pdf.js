/* =========================================================================
   데일리 글로벌 & 국내 시황 — A4 1장 리포트 PDF (프리미엄 리서치 톤)
   · 오프스크린 DOM(794x1123 = A4 비율)을 만들고 html2canvas → jsPDF 로 변환
   · 데이터: data/YYYY-MM-DD.json (build_briefings.py 생성)
   · 디자인: 딥네이비(#0B192C) 풀폭 배너 + 골드(#C59B43) 포인트
     (미니앱 report_pdf.py 와 같은 좌표계·같은 값을 쓴다)
   ========================================================================= */
(() => {
  "use strict";

  const W = 794;
  const H = 1123; // A4 세로 비율 (794 x 1123px)
  const FAM =
    "'Pretendard','Pretendard Variable','Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif";

  /* ------------------------------------------------------------ 팔레트 */
  const NAVY = "#0B192C";
  const NAVY2 = "#162B4D";
  const GOLD = "#C59B43";
  const GOLD2 = "#B48A34";
  const GOLD_SOFT = "#FBF6EA";
  const GOLD_LINE = "#EADFC6";
  const INK = "#0B192C";
  const INK2 = "#334155";
  const BODY = "#4A5A70";
  const MUTED = "#8494A8";
  const MUTED2 = "#9FB0C4";
  const HAIR = "#DCE3EE";
  const HAIR2 = "#EEF2F7";
  const PAPER = "#F7F9FC";
  const UP = "#C92A2A";
  const DOWN = "#1864AB";
  const UP_BG = "#FBEDED";
  const DOWN_BG = "#EAF1F9";
  const HL_BG = "#FFF8E7";
  const BANNER_META = "#9FB4CE";
  const BANNER_DIV = "#2E4162";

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
  // 일정의 '언제' 칸은 날짜·시각만 담고, 뒤에 붙은 설명은 일정 내용 앞으로 옮긴다.
  function splitWhen(when) {
    const s = String(when || "").replace(/\s+/g, " ").trim();
    const m = s.match(/^(\d{1,2}\/\d{1,2}\s*\([월화수목금토일]\)(?:\s*(?:\d{1,2}:\d{2}|밤|오전|오후))?)(?:\s+(.+))?$/);
    if (m && (m[2] || "").trim()) return { when: m[1].trim(), extra: m[2].trim() };
    return { when: s, extra: "" };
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
    // 안전망: 넘치는 글자는 말줄임(…) 없이 줄 단위로만 덜어낸다.
    const src = String(text || "").replace(/\s+/g, " ").trim();
    if (!src) return "";
    const lines = wrapLines(src, font, maxW);
    if (lines.length <= maxLines) return src;
    return lines.slice(0, maxLines).join(" ").trim();
  }
  /* 문장 경계: 마침표·물음표·느낌표 뒤 공백(소수점·날짜는 건드리지 않는다) */
  function splitSentences(text) {
    const src = String(text || "").replace(/\s+/g, " ").trim();
    if (!src) return [];
    const out = [];
    let start = 0;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (ch !== "." && ch !== "!" && ch !== "?") continue;
      const next = src[i + 1];
      if (next !== undefined && !/\s/.test(next)) continue; // 1.45% 같은 소수점
      const piece = src.slice(start, i + 1).trim();
      if (piece) out.push(piece);
      start = i + 1;
    }
    const rest = src.slice(start).trim();
    if (rest) out.push(rest);
    return out.filter(Boolean);
  }
  /* 완결된 문장만 앞에서부터 담는다(말줄임 없음). 한 문장도 안 들어가면 "". */
  function fitSentences(text, font, maxW, maxLines) {
    let acc = "";
    for (const s of splitSentences(text)) {
      const cand = acc ? acc + " " + s : s;
      if (wrapLines(cand, font, maxW).length <= maxLines) acc = cand;
      else break;
    }
    return acc;
  }
  // 여러 색 구간을 한 줄에 맞춰 담는다: [{text, color, bold, sep}] → HTML
  // sep:false 는 앞 구간과 구분자 없이 붙여 쓴다(종목명 + 등락률).
  // 폭이 모자라면 말줄임 대신 뒤 구간을 통째로 빼고, 종목명과 등락률 짝을 맞춘다.
  function segmentLine(segs, font, maxW, sep) {
    const sepW = measure(sep, font);
    const gap = parseFloat(font.match(/([\d.]+)px/)[1]) * 0.44;
    const out = [];
    let used = 0;
    for (const sg of segs) {
      const wantSep = sg.sep !== false;
      const add = (out.length ? (wantSep ? sepW : gap) : 0) + measure(sg.text + (sg.extraText || ""), font);
      if (used + add > maxW) break;
      out.push(sg);
      used += add;
    }
    while (out.length % 2) out.pop(); // 이름만 남고 등락률이 빠지는 일을 막는다
    let html = "";
    out.forEach((sg, i) => {
      if (i) html += sg.sep === false ? " " : `<span style="color:${MUTED2}">${esc(sep)}</span>`;
      html += `<span style="color:${sg.color || BODY};font-weight:${sg.bold ? 800 : 400}">${esc(sg.text)}${sg.extra || ""}</span>`;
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
  const badgeStyle = (tone) =>
    tone === "up"
      ? `background:${UP_BG};color:${UP}`
      : tone === "down"
        ? `background:${DOWN_BG};color:${DOWN}`
        : `color:${MUTED}`;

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
    if (y10m) metrics.push({ k: "미 10년", v: y10m[1], c: y10m[2], tone: toneOf(y10m[2].replace(/[^+\-▼▲]/g, "")) });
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
          close: strip(e.close),
          mcap: strip(e.mcap),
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
      return {
        name: name || head,
        chg,
        tone: t.tone || toneOf(chg),
        sub: strip(t.sub),
        body: strip(t.body),
        close: strip(t.close),
        mcap: strip(t.mcap),
      };
    });

    // 강조(hl) 일정은 반드시 담되, 표시는 시간순 그대로.
    const cal = (d.calendar && d.calendar.items) || [];
    const ordered = cal.filter((c) => c.hl).concat(cal.filter((c) => !c.hl)).slice(0, 5);
    const events = ordered
      .map((c, i) => ({ c, i }))
      .sort((a, b) => cal.indexOf(a.c) - cal.indexOf(b.c))
      .map(({ c }) => {
        const w = splitWhen(strip(c.when));
        const ev = strip(c.event);
        return {
          when: w.when,
          event: w.extra ? w.extra + " · " + ev : ev,
          note: strip(c.note),
          hl: !!c.hl,
        };
      });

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
      marketFlowTitle: strip(d.market_flow_title || ""),
      marketFlow: (d.market_flow || [])
        .map((x) => ({ label: strip((x && x.label) || ""), text: strip((x && (x.text || x.h)) || "") }))
        .filter((x) => x.label || x.text),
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
  // html2canvas 는 calc(var()) 를 계산하지 못하므로, 스케일이 반영된 실제 px 로 넣는다.
  let _cssEl = null;
  function applyCss(s) {
    if (!_cssEl) {
      _cssEl = document.createElement("style");
      _cssEl.id = "rp-pdf-style";
      document.head.appendChild(_cssEl);
    }
    _cssEl.textContent = CSS_TEMPLATE.replace(/calc\((-?[\d.]+)px \* var\(--rp-s, 1\)\)/g, (m0, v) =>
      (parseFloat(v) * s).toFixed(2) + "px"
    );
  }
  const CSS_TEMPLATE = `
#rp-pdf{width:${W}px; min-height:${H}px; background:#FFFFFF; color:${INK};
  font-family:${FAM}; box-sizing:border-box; padding:0 0 ${q(18)} 0; line-height:normal;
  -webkit-font-smoothing:antialiased; letter-spacing:0; word-break:keep-all; overflow:hidden;}
#rp-pdf *{box-sizing:border-box; margin:0; padding:0;}
/* 숫자 폭은 캔버스 측정값과 같게 둔다(html2canvas 는 tnum 을 반영하지 못한다) */
#rp-pdf .n{font-variant-numeric:normal;}
/* ── 헤더 배너 */
#rp-pdf .bn{background:${NAVY}; color:#fff; padding:${q(19)} ${q(34)} ${q(16)};}
#rp-pdf .bn-in{display:flex; align-items:flex-end; justify-content:space-between; gap:${q(20)};}
#rp-pdf .eyebrow{display:flex; align-items:center; gap:${q(7)}; font-size:${q(7.4)};
  font-weight:700; letter-spacing:${q(2.3)}; color:${GOLD}; text-transform:uppercase;
  /* 보드 공통 CSS(.eyebrow)의 알약 배경이 새지 않도록 초기화 */
  background:none; border:0; border-radius:0; padding:0; margin:0;}
#rp-pdf .eyebrow i{display:block; width:${q(16)}; height:${q(1.6)}; background:${GOLD}; flex:none;}
#rp-pdf .ttl{font-size:${q(20)}; font-weight:800; letter-spacing:${q(-0.5)}; line-height:1.24;
  margin-top:${q(7)}; color:#FFFFFF;}
#rp-pdf .bn-r{text-align:right; flex:none; border-left:${q(0.8)} solid ${BANNER_DIV};
  padding-left:${q(16)};}
#rp-pdf .bdate{font-size:${q(12.6)}; font-weight:800; letter-spacing:${q(-0.3)}; color:#FFFFFF;}
#rp-pdf .bmeta{font-size:${q(6.9)}; color:${BANNER_META}; line-height:1.55; margin-top:${q(4)};}
#rp-pdf .goldline{height:${q(2)}; background:${GOLD};}
/* ── 섹션 헤드 */
#rp-pdf .body{padding:0 ${q(34)};}
#rp-pdf .sh{display:flex; align-items:center; gap:${q(8)}; margin:${q(13)} 0 ${q(7)};}
#rp-pdf .no{font-size:${q(8.2)}; font-weight:800; letter-spacing:${q(1.1)}; color:${GOLD2}; flex:none;}
#rp-pdf .st{font-size:${q(11.4)}; font-weight:800; letter-spacing:${q(-0.35)}; color:${NAVY}; flex:none;}
#rp-pdf .sl{font-size:${q(6.3)}; font-weight:700; letter-spacing:${q(1.4)}; color:${MUTED2}; flex:none;}
#rp-pdf .rule{flex:1; height:${q(0.8)}; background:${HAIR};}
/* ── 01 핵심 요약 */
#rp-pdf .sum{background:${PAPER}; border-left:${q(3)} solid ${NAVY};
  padding:${q(10)} ${q(13)} ${q(10)} ${q(14)};}
#rp-pdf .head{font-size:${q(12)}; font-weight:800; line-height:1.52; letter-spacing:${q(-0.35)}; color:${NAVY};}
#rp-pdf .cps{margin-top:${q(7)}; display:flex; flex-direction:column; gap:${q(4.5)};}
#rp-pdf .cp{display:flex; font-size:${q(8.5)}; line-height:1.55; color:${INK2};}
#rp-pdf .cp b{flex:none; width:${q(39)}; padding-right:${q(9)}; font-weight:800; color:${NAVY2};
  font-size:${q(8.3)}; line-height:1.55; white-space:nowrap; overflow:hidden;}
#rp-pdf .tags{display:flex; gap:${q(5)}; flex-wrap:wrap; margin:${q(8)} 0 0;}
#rp-pdf .tag{font-size:${q(7.1)}; font-weight:700; letter-spacing:${q(0.2)}; color:${NAVY2};
  background:#FFFFFF; border:${q(0.8)} solid ${HAIR}; border-radius:${q(2)}; padding:${q(2.2)} ${q(7)};}
/* ── 01b 간밤 시황 흐름 */
#rp-pdf .flow{margin-top:${q(9)}; background:${GOLD_SOFT}; border-left:${q(3)} solid ${GOLD};
  padding:${q(8)} ${q(11)};}
#rp-pdf .flow .ftitle{font-size:${q(8.8)}; font-weight:800; letter-spacing:${q(-0.2)}; color:${NAVY};
  line-height:1.3; margin-bottom:${q(5)};}
#rp-pdf .flow .frow{display:flex; font-size:${q(7.3)}; line-height:1.5; color:${INK2};}
#rp-pdf .flow .frow + .frow{margin-top:${q(3.6)};}
#rp-pdf .flow .frow b{flex:none; width:${q(86)}; padding-right:${q(6)}; font-size:${q(7.7)}; font-weight:800;
  color:${GOLD2}; line-height:1.5; white-space:nowrap;}
#rp-pdf .flow .frow span{flex:1; min-width:0;}
/* ── 02 핵심 지표 */
#rp-pdf .grid{display:grid; grid-template-columns:repeat(4,1fr); gap:${q(5.5)};}
#rp-pdf .cell{border:${q(0.8)} solid ${HAIR}; border-radius:${q(3)}; background:#FFFFFF;
  padding:${q(5.5)} ${q(8)} ${q(6)};}
#rp-pdf .cell .k{font-size:${q(6.9)}; font-weight:700; letter-spacing:${q(0.45)}; color:${MUTED};
  white-space:nowrap; overflow:hidden;}
#rp-pdf .cell .v{display:flex; align-items:center; justify-content:space-between; gap:${q(3)};
  margin-top:${q(2.5)};}
#rp-pdf .cell .val{font-size:${q(10.8)}; font-weight:800; letter-spacing:${q(-0.45)}; color:${NAVY};
  white-space:nowrap; overflow:hidden; min-width:0; line-height:1.2;}
#rp-pdf .cell .chg{font-size:${q(6.9)}; font-weight:800; white-space:nowrap; letter-spacing:${q(-0.1)};
  border-radius:${q(2)}; padding:${q(1)} ${q(4)}; line-height:1.2; flex:none;}
/* ── 03 섹터 */
#rp-pdf .row{display:grid; grid-template-columns:${q(102)} 1fr; gap:${q(10)};
  padding:${q(4.6)} 0; border-bottom:${q(0.8)} solid ${HAIR2};}
#rp-pdf .row:last-child{border-bottom:0;}
#rp-pdf .row .sn{font-size:${q(8.5)}; font-weight:800; color:${NAVY2}; line-height:1.4; letter-spacing:${q(-0.25)};}
#rp-pdf .row .se{font-size:${q(8)}; color:${INK2}; line-height:1.45;}
#rp-pdf .row .rs{font-size:${q(7.05)}; color:${MUTED}; line-height:1.45; margin-top:${q(1.4)};}
/* ── 04 TOP 3 */
#rp-pdf .t3{border-left:${q(2)} solid ${GOLD}; padding:${q(5)} 0 ${q(5)} ${q(10)};
  display:grid; grid-template-columns:${q(19)} 1fr; gap:${q(8)}; border-bottom:${q(0.8)} solid ${HAIR2};}
#rp-pdf .t3:last-child{border-bottom:0;}
#rp-pdf .t3 .no3{width:${q(19)}; height:${q(15)}; border-radius:${q(2)}; background:${NAVY}; color:${GOLD};
  font-size:${q(7.8)}; font-weight:800; letter-spacing:${q(0.4)}; display:flex; align-items:center;
  justify-content:center; margin-top:${q(1)};}
#rp-pdf .t3 .h{font-size:${q(10)}; font-weight:800; color:${NAVY}; letter-spacing:${q(-0.35)}; line-height:1.35;
  white-space:nowrap; overflow:hidden;}
#rp-pdf .t3 .s{font-size:${q(7.3)}; font-weight:700; color:${GOLD2}; margin-top:${q(1.6)}; line-height:1.4;}
#rp-pdf .t3 .b{font-size:${q(7.9)}; color:${BODY}; line-height:1.55; margin-top:${q(2)};}
/* ── 05 멘트 & 일정 */
#rp-pdf .two{display:grid; grid-template-columns:1.04fr 1fr;}
#rp-pdf .left{padding-right:${q(13)};}
#rp-pdf .right{padding-left:${q(13)}; border-left:${q(0.8)} solid ${HAIR};}
#rp-pdf .ment{background:${PAPER}; border-left:${q(3)} solid ${NAVY2};
  padding:${q(8)} ${q(10)} ${q(8)} ${q(9)}; font-size:${q(8.05)}; line-height:1.74; color:${INK2};}
#rp-pdf .themes{display:flex; flex-wrap:wrap; gap:${q(4.5)}; margin-top:${q(7)};}
#rp-pdf .th{font-size:${q(7.1)}; font-weight:700; letter-spacing:${q(0.2)}; color:${NAVY2};
  background:${GOLD_SOFT}; border:${q(0.8)} solid ${GOLD_LINE}; border-radius:${q(2)}; padding:${q(2.2)} ${q(6.5)};}
#rp-pdf .ev{display:grid; grid-template-columns:${q(63)} 1fr; gap:${q(6)};
  padding:${q(2.4)} ${q(5)}; border-bottom:${q(0.8)} solid ${HAIR2};}
#rp-pdf .ev:last-child{border-bottom:0;}
#rp-pdf .ev .w{font-size:${q(6.95)}; font-weight:700; color:${NAVY2}; line-height:1.4;}
#rp-pdf .ev .e{font-size:${q(7.15)}; color:${INK2}; line-height:1.4;}
#rp-pdf .ev .e small{color:${MUTED}; font-size:${q(6.7)};}
#rp-pdf .ev.hl{background:${HL_BG}; border-radius:${q(2)}; margin:0 ${q(-5)}; padding:${q(2.4)} ${q(5)};}
#rp-pdf .ev.hl .w{color:${GOLD2};}
/* ── 푸터 */
#rp-pdf .tail{height:0;}
#rp-pdf .ft{margin-top:${q(11)}; border-top:${q(0.8)} solid ${HAIR}; padding-top:${q(6)};
  display:flex; justify-content:space-between; align-items:center; gap:${q(10)};
  font-size:${q(6.6)}; color:${MUTED2}; line-height:1.5;}
#rp-pdf .ft b{color:${MUTED}; font-weight:700;}
#rp-pdf .ft .r{text-align:right; flex:none;}
#rp-pdf .ft .pg{color:${GOLD2}; font-weight:700; letter-spacing:${q(0.8)}; flex:none;}
`;

  /* --------------------------------------------------------------- build */
  function buildNode(m, s) {
    applyCss(s);
    const fs = (size, weight) => `${weight || 400} ${(size * s).toFixed(2)}px ${FAM}`;
    const inner = W - 2 * 34 * s; // 좌우 패딩 34px(스케일 반영)
    const px = (v) => `${(v * s).toFixed(2)}px`;
    // 완결된 문장만 맞춘다(말줄임 없음). 크기를 조금씩 줄여가며 시도한다.
    const fitAt = (text, sizes, weight, maxW, maxLines) => {
      for (const size of sizes) {
        const t = fitSentences(text, fs(size, weight), maxW, maxLines);
        if (t) return { text: t, size };
      }
      return { text: "", size: sizes[sizes.length - 1] };
    };

    const root = document.createElement("div");
    root.id = "rp-pdf";

    const secHead = (no, title, sub) => {
      const el = document.createElement("div");
      el.className = "sh";
      el.innerHTML =
        `<span class="no">${no}</span><span class="st">${esc(title)}</span>` +
        `<span class="sl">${esc(sub)}</span><span class="rule"></span>`;
      return el;
    };

    // ── 헤더 배너
    const bn = document.createElement("div");
    bn.className = "bn";
    bn.innerHTML =
      `<div class="bn-in"><div>` +
      `<div class="eyebrow"><i></i><span>GLOBAL MORNING STRATEGY BRIEF</span></div>` +
      `<div class="ttl">데일리 글로벌 &amp; 국내 시황 리포트</div></div>` +
      `<div class="bn-r"><div class="bdate">${esc(m.date)}${m.weekday ? ` (${esc(m.weekday)})` : ""}</div>` +
      `<div class="bmeta">${esc(m.asofTime) || "작성 시각 미상"}` +
      `${m.asofBasis ? `<br>${esc(m.asofBasis)}` : ""}</div></div></div>`;
    root.appendChild(bn);
    const gl = document.createElement("div");
    gl.className = "goldline";
    root.appendChild(gl);

    const body = document.createElement("div");
    body.className = "body";
    root.appendChild(body);

    // ── 01 핵심 요약
    body.appendChild(secHead("01", "핵심 요약", "EXECUTIVE SUMMARY"));
    const sum = document.createElement("div");
    sum.className = "sum";
    let html = "";
    const headFit = fitAt(m.headline, [12, 11.5, 11, 10.5], 800, inner - 3 * s - 14 * s - 13 * s, 2);
    html += `<p class="head"${headFit.size === 12 ? "" : ` style="font-size:${px(headFit.size)}"`}>` +
      `${esc(headFit.text || m.headline)}</p>`;
    if (m.checkpoints.length) {
      html += `<div class="cps">`;
      m.checkpoints.forEach((c) => {
        const cpw = inner - 3 * s - 14 * s - 13 * s - (c.label ? 39 * s : 0);
        const f = fitAt(c.text, [8.5, 8.1, 7.7], 400, cpw, 2);
        html += `<div class="cp">${c.label ? `<b>${esc(c.label)}</b>` : ""}` +
          `<span${f.size === 8.5 ? "" : ` style="font-size:${px(f.size)}"`}>${esc(f.text || c.text)}</span></div>`;
      });
      html += `</div>`;
    }
    if (m.tags.length) {
      html += `<div class="tags">${m.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>`;
    }
    sum.innerHTML = html;
    body.appendChild(sum);

    // ── 01b 간밤 미 증시 마감 시황 · 핵심 흐름 (있을 때만)
    if (m.marketFlow && m.marketFlow.length) {
      const flow = document.createElement("div");
      flow.className = "flow";
      const fw = inner - 3 * s - 11 * s - 11 * s;
      let fh = `<div class="ftitle">${esc(m.marketFlowTitle || "간밤 미 증시 마감 시황 · 핵심 흐름")}</div>`;
      m.marketFlow.forEach((it) => {
        const lw = it.label ? 86 * s : 0;
        let f = fitAt(it.text, [7.3, 7.0, 6.7, 6.4], 400, fw - lw, 2);
        if (!f.text || f.text !== it.text) {
          const f3 = fitAt(it.text, [7.3, 7.0, 6.7, 6.4], 400, fw - lw, 3);
          if (f3.text && f3.text.length > (f.text || "").length) f = f3;
        }
        const fsize = f.size === 7.3 ? "" : ` style="font-size:${px(f.size)}"`;
        fh += `<div class="frow"><b>${esc(it.label || "")}</b>` +
          `<span${fsize}>${esc(f.text || it.text)}</span></div>`;
      });
      flow.innerHTML = fh;
      body.appendChild(flow);
    }

    // ── 02 핵심 지표
    const cells = m.metrics.filter((x) => x.v).slice(0, 12);
    if (cells.length) {
      body.appendChild(secHead("02", "핵심 지표", "MARKET SNAPSHOT"));
      const cellw = (inner - 5.5 * s * 3) / 4;
      const maxChgW = cellw * 0.6 - 9 * s;
      const grid = document.createElement("div");
      grid.className = "grid";
      grid.innerHTML = cells
        .map((x) => {
          let chg = String(x.c || "");
          if (chg && measure(chg, fs(6.9, 800)) > maxChgW) chg = chg.split(",")[0].trim();
          const chgFit = fitAt(chg, [6.9, 6.6, 6.3], 800, maxChgW, 1);
          chg = chgFit.text;
          const chgW = chg ? measure(chg, fs(chgFit.size, 800)) + 8 * s : 0;
          const valFit = fitAt(x.v, [10.8, 10.2, 9.6], 800,
                               (cellw - 16 * s - chgW - 3 * s) * 0.97, 1);
          const val = valFit.text || x.v;
          return (
            `<div class="cell"><div class="k">${esc(clampText(x.k, fs(6.9, 700), cellw - 16 * s, 1))}</div>` +
            `<div class="v"><span class="val n"${valFit.size === 10.8 ? "" : ` style="font-size:${px(valFit.size)}"`}>${esc(val)}</span>` +
            (chg ? `<span class="chg n" style="${badgeStyle(x.tone)}${chgFit.size === 6.9 ? "" : `;font-size:${px(chgFit.size)}`}">${esc(chg)}</span>` : "") +
            `</div></div>`
          );
        })
        .join("");
      body.appendChild(grid);
    }

    // ── 03 섹터 & 특징 종목
    if (m.sectors.length) {
      body.appendChild(secHead("03", "섹터 & 특징 종목", "SECTOR MOVERS · 등락 폭 상위 8개 · 종가·시총"));
      const box = document.createElement("div");
      box.innerHTML = m.sectors
        .map((sec) => {
          const segs = [];
          sec.entries.slice(0, 4).forEach((e) => {
            const meta = [e.close, e.mcap ? "시총 " + e.mcap : ""].filter(Boolean).join(" · ");
            segs.push({ text: e.name, color: NAVY2, bold: true });
            segs.push({
              text: e.chg,
              color: colorOf(e.tone),
              bold: true,
              sep: false,
              extra: meta ? `<span style="color:${MUTED};font-weight:600"> ${esc(meta)}</span>` : "",
              extraText: meta ? " " + meta : "",
            });
          });
          const rw = inner - 102 * s - 10 * s;
          const line = segmentLine(segs, fs(8, 600), rw, " · ");
          // 사유: 한 줄에 들어가는 완결된 단문 1개(길면 두 줄)
          const noteSent = splitSentences(sec.note)[0] || "";
          let reason = fitAt(noteSent, [7.05], 400, rw, 1);
          if (!reason.text) reason = fitAt(noteSent, [7.05, 6.8, 6.6], 400, rw, 2);
          const nameFit = fitAt(sec.name, [8.5, 8.0, 7.6], 800, 102 * s, 1);
          return (
            `<div class="row"><div class="sn"${nameFit.size === 8.5 ? "" : ` style="font-size:${px(nameFit.size)}"`}>${esc(nameFit.text || sec.name)}</div><div>` +
            `<div class="se">${line}</div>` +
            (reason.text ? `<div class="rs"${reason.size === 7.05 ? "" : ` style="font-size:${px(reason.size)}"`}>${esc(reason.text)}</div>` : "") +
            `</div></div>`
          );
        })
        .join("");
      body.appendChild(box);
    }

    // ── 04 오늘의 관심 종목 TOP 3
    if (m.top3.length) {
      body.appendChild(secHead("04", "오늘의 관심 종목 TOP 3", "RESEARCH PICKS · 종가·시총"));
      const cw = inner - 2 * s - 10 * s - 19 * s - 8 * s;
      const box = document.createElement("div");
      box.innerHTML = m.top3
        .map((t, i) => {
          const cw0 = cw;
          const tmeta = [t.close, t.mcap ? "시총 " + t.mcap : ""].filter(Boolean).join(" · ");
          const chgW = (t.chg ? measure(t.chg, fs(10, 800)) + 4 * s : 0) + (tmeta ? measure(" " + tmeta, fs(6.4, 600)) + 3 * s : 0);
          const nameFit = fitAt(t.name, [10, 9.4, 8.8], 800, cw0 - chgW, 1);
          const name = nameFit.text || t.name;
          const subFit = fitAt(t.sub, [7.3, 7.0, 6.7], 700, cw, 1);
          let bodyFit = fitAt(t.body, [7.9, 7.5, 7.1], 400, cw, 2);
          if (!bodyFit.text) bodyFit = fitAt(t.body, [7.9, 7.5], 400, cw, 3); // 한 문장이 길면 세 줄까지
          const sub = subFit.text;
          const bodyTxt = bodyFit.text;
          return (
            `<div class="t3"><div class="no3">0${i + 1}</div><div>` +
            `<div class="h"${nameFit.size === 10 ? "" : ` style="font-size:${px(nameFit.size)}"`}>${esc(name)}` +
            (t.chg ? `<span class="n" style="color:${colorOf(t.tone)}"> ${esc(t.chg)}</span>` : "") +
            (tmeta ? `<span style="color:${MUTED};font-size:${px(6.4)};font-weight:600"> ${esc(tmeta)}</span>` : "") +
            `</div>` +
            (sub ? `<div class="s"${subFit.size === 7.3 ? "" : ` style="font-size:${px(subFit.size)}"`}>${esc(sub)}</div>` : "") +
            (bodyTxt ? `<div class="b"${bodyFit.size === 7.9 ? "" : ` style="font-size:${px(bodyFit.size)}"`}>${esc(bodyTxt)}</div>` : "") +
            `</div></div>`
          );
        })
        .join("");
      body.appendChild(box);
    }

    // ── 05 30초 멘트 & 금주 일정
    if (m.script30 || m.events.length) {
      body.appendChild(secHead("05", "한국 증시 30초 멘트 · 금주 일정", "TALK TRACK & CALENDAR"));
      const two = document.createElement("div");
      two.className = "two";
      const left = document.createElement("div");
      left.className = "left";
      const mentW = inner * 1.04 / 2.04 - 13 * s - 3 * s - 9 * s - 10 * s;
      let mentFit = fitAt(m.script30, [8.05, 7.8, 7.5], 400, mentW, 11);
      if (!mentFit.text) mentFit = fitAt(m.script30, [7.5, 7.2], 400, mentW, 14);
      left.innerHTML =
        `<div class="ment"${mentFit.size === 8.05 ? "" : ` style="font-size:${px(mentFit.size)}"`}>${esc(mentFit.text || m.script30)}</div>` +
        (m.themes.length
          ? `<div class="themes">${m.themes.map((t) => `<span class="th">${esc(t)}</span>`).join("")}</div>`
          : "");
      const right = document.createElement("div");
      right.className = "right";
      const evW = inner / 2.04 - 13 * s - 63 * s - 6 * s;
      right.innerHTML = m.events
        .map((e) => {
          const noteTxt = e.note ? "· " + e.note : "";
          let noteW = noteTxt ? Math.min(measure(noteTxt, fs(6.7, 400)), evW * 0.55) : 0;
          let evFit = fitAt(e.event, [7.15], 400, evW - (noteW ? noteW + 4 * s : 0), 1);
          if (!evFit.text && noteW) {
            noteW = 0;
            evFit = fitAt(e.event, [7.15], 400, evW, 1);
          }
          if (!evFit.text) evFit = fitAt(e.event, [7.15, 6.9], 400, evW, 2);
          const note = noteW ? clampText(noteTxt, fs(6.7, 400), noteW, 1) : "";
          const whenFit = fitAt(e.when, [6.95, 6.6], 700, 63 * s, 1);
          return (
            `<div class="ev${e.hl ? " hl" : ""}"><div class="w"${whenFit.size === 6.95 ? "" : ` style="font-size:${px(whenFit.size)}"`}>${esc(whenFit.text || e.when)}</div>` +
            `<div class="e"${evFit.size === 7.15 ? "" : ` style="font-size:${px(evFit.size)}"`}>${esc(evFit.text || e.event)}${note ? ` <small>${esc(note)}</small>` : ""}</div></div>`
          );
        })
        .join("");
      two.appendChild(left);
      two.appendChild(right);
      body.appendChild(two);
    }

    // ── 푸터 (아래 spacer 로 페이지 하단에 붙인다)
    const tail = document.createElement("div");
    tail.className = "tail";
    body.appendChild(tail);
    const ft = document.createElement("div");
    ft.className = "ft";
    ft.innerHTML =
      `<div><b>데이터 출처</b> · Yahoo Finance · CNBC · 한국거래소 · 서울 외환시장 · CoinGecko (작성 시점 기준)</div>` +
      `<div class="pg">01 / 01</div>` +
      `<div class="r">투자 참고용 · 투자권유 아님</div>`;
    body.appendChild(ft);

    return root;
  }

  /* ------------------------------------------------------------ layout */
  // 내용이 A4 보다 짧으면 spacer 로 푸터를 페이지 하단에 붙인다.
  function contentBottom(node) {
    const tail = node.querySelector(".tail");
    if (tail) tail.style.height = "0px";
    void node.offsetHeight;
    const ft = node.querySelector(".ft");
    if (!ft) return node.scrollHeight;
    const nb = node.getBoundingClientRect();
    const fb = ft.getBoundingClientRect();
    return fb.bottom - nb.top;
  }
  function naturalBottom(node) {
    return contentBottom(node);
  }
  function fitFooter(node, s) {
    const tail = node.querySelector(".tail");
    const ft = node.querySelector(".ft");
    if (!tail || !ft) return;
    const bottom = contentBottom(node);
    const spare = H - 18 * s - bottom;
    tail.style.height = `${Math.max(0, spare).toFixed(1)}px`;
  }

  const SCALES = [1.18, 1.15, 1.12, 1.09, 1.06, 1.03, 1.0, 0.97, 0.94, 0.91, 0.88, 0.84, 0.8];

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
        if (naturalBottom(node) <= H - 18 * s) {
          fitFooter(node, s);
          break;
        }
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

  window.PickleReport = { model, buildNode, generate, fitFooter, naturalBottom, W, H };
})();
