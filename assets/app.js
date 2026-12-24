/* =========================================================================
   데일리 글로벌 & 국내 시황 보드 — app
   데이터: data/index.json, data/YYYY-MM-DD.json (scripts/build_briefings.py 생성)
   ========================================================================= */
(() => {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const el = (html) => {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const strip = (h) =>
    String(h ?? "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();

  const state = { index: null, data: null, date: null, q: "", sector: "전체" };

  const KIND_LABEL = {
    indices: "지수",
    macro: "매크로",
    stocks: "섹터·종목",
    top3: "TOP 3",
    korea: "한국·ETF",
    calendar: "일정",
    generic: "기타",
  };

  /* ---------------------------------------------------------------- boot */
  async function init() {
    try {
      const idx = await fetchJSON("data/index.json");
      state.index = idx;
      buildDateControls(idx);
      const want = new URLSearchParams(location.search).get("date");
      const date = want && idx.dates.some((d) => d.date === want) ? want : idx.latest;
      await loadDate(date);
    } catch (err) {
      console.error(err);
      $("#app").innerHTML = errorCard(
        "시황 데이터를 불러오지 못했습니다.",
        "data/index.json 경로를 확인해 주세요. 로컬에서 열었다면 `python3 -m http.server`로 서버를 띄운 뒤 접속해야 합니다."
      );
    }
  }

  async function fetchJSON(path) {
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
    return res.json();
  }

  function buildDateControls(idx) {
    const recent = idx.dates.slice(-4).reverse();
    $("#dateStrip").innerHTML = recent
      .map(
        (d) =>
          `<button class="date-chip" role="tab" data-date="${d.date}" aria-selected="false">${esc(
            d.label
          )}<small>${esc(d.weekday)}</small></button>`
      )
      .join("");
    $("#dateSelect").innerHTML = idx.dates
      .slice()
      .reverse()
      .map((d) => `<option value="${d.date}" title="${esc(d.date)}">${esc(d.label)} (${esc(d.weekday)})</option>`)
      .join("");
  }

  async function loadDate(date) {
    if (state.data && state.date === date) return;
    if (!state.data) {
      $("#app").innerHTML = `<div class="loading"><div class="spinner"></div><p>시황 데이터를 불러오는 중…</p></div>`;
    }
    try {
      const d = await fetchJSON(`data/${date}.json`);
      state.data = d;
      state.date = date;
      state.q = "";
      state.sector = "전체";
      render(d);
      document.title = `${d.label}(${d.weekday}) 시황 보드 · 데일리 글로벌 & 국내`;
      const url = `${location.pathname}?date=${date}`;
      history.replaceState({ date }, "", url);
      document.querySelectorAll(".date-chip").forEach((c) => {
        const on = c.dataset.date === date;
        c.classList.toggle("active", on);
        c.setAttribute("aria-selected", on ? "true" : "false");
      });
      if (!document.querySelector(`.date-chip[data-date="${date}"]`)) {
        const meta = state.index.dates.find((x) => x.date === date);
        if (meta) {
          const chip = el(
            `<button class="date-chip active" role="tab" data-date="${date}" aria-selected="true">${esc(
              meta.label
            )}<small>${esc(meta.weekday)}</small></button>`
          );
          $("#dateStrip").prepend(chip);
        }
      }
      const sel = $("#dateSelect");
      if (sel.value !== date) sel.value = date;
      window.scrollTo({ top: 0, behavior: "auto" });
    } catch (err) {
      console.error(err);
      $("#app").innerHTML = errorCard(`${date} 시황 데이터를 불러오지 못했습니다.`, String(err.message || err));
    }
  }

  function errorCard(title, detail) {
    return `<div class="card" style="margin-top:20px;text-align:center;padding:40px 22px">
      <div style="font-size:26px;margin-bottom:10px">🌅</div>
      <h3 style="font-size:17px;font-weight:800;margin-bottom:8px">${esc(title)}</h3>
      <p style="font-size:13px;color:var(--muted);line-height:1.8">${esc(detail)}</p>
    </div>`;
  }

  /* ---------------------------------------------------------------- render */
  function summaryCard(d) {
    const paras = d.summary_h
      .split(/<br\s*\/?>\s*<br\s*\/?>/)
      .map((p) => `<p class="body-text">${p}</p>`)
      .join("");
    return `<section class="card sec" style="margin-bottom:18px">
      <header class="sec-head"><span class="sec-no">📌</span>
        <div class="sec-title-wrap"><h2 class="sec-title">오늘의 요약</h2>
        <div class="sec-sub">메일 본문 요약 · 전문은 아래 섹션에 이어집니다</div></div>
      </header>${paras}</section>`;
  }

  function render(d) {
    renderTape(d);
    renderJumps(d);
    const parts = [hero(d)];
    if (!(d.bullets || []).length && d.summary_h) parts.push(summaryCard(d));
    d.sections.forEach((sec) => parts.push(renderSection(sec, d)));
    $("#app").innerHTML = parts.join("");
  }

  function renderTape(d) {
    const items = (d.tape || []).map(
      (t) =>
        `<span class="t-item"><span class="t-label">${esc(t.label)}</span><span class="t-val ${esc(
          t.tone || ""
        )}">${esc(t.value)}</span></span>`
    );
    if (d.script30) {
      // 테이프 끝에 현재 기준일 표시
    }
    $("#tape").innerHTML =
      items.length
        ? `<span class="t-item"><span class="t-label">기준</span><span class="t-val">${esc(d.date)}</span></span><span class="t-sep">|</span>${items.join(
            '<span class="t-sep">·</span>'
          )}`
        : `<span class="t-item"><span class="t-val">${esc(d.date)} 시황</span></span>`;
  }

  function renderJumps(d) {
    const seen = new Set();
    const jumps = [];
    d.sections.forEach((sec, i) => {
      const key = sec.kind;
      if (seen.has(key)) return;
      seen.add(key);
      jumps.push(
        `<a class="jump" href="#sec-${i + 1}">${esc(KIND_LABEL[key] || sec.title)}</a>`
      );
    });
    $("#jumps").innerHTML = jumps.join("");
  }

  function hero(d) {
    const headline = d.headline_h || firstSentence(d.summary_h) || "오늘의 시황 브리핑";
    const tags = (d.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("");
    const bullets = (d.bullets || []).map((b) => b.replace(/^(\s*(?:<[^>]+>)*\s*)[·•]\s*/, "$1"));
    const checks = bullets.length
      ? `<div class="checkpoints">
           <div class="cp-label">오늘의 체크포인트</div>
           <ul>${bullets.map((b) => `<li>${b}</li>`).join("")}</ul>
         </div>`
      : "";
    const flow = d.market_flow || [];
    const flowHtml = flow.length
      ? `<div class="market-flow">
           <div class="cp-label">${esc(d.market_flow_title || "간밤 미 증시 마감 시황 · 핵심 흐름")}</div>
           <ul>${flow
             .map((x) => `<li>${x.h || `<strong>${esc(x.label || "")}</strong> — ${esc(x.text || "")}`}</li>`)
             .join("")}</ul>
         </div>`
      : "";

    return `<section class="hero" id="top">
      <div class="hero-top">
        <span class="hero-date">${esc(d.date.replace(/-/g, "."))} <span class="wd">${esc(d.weekday)}</span></span>
        ${d.as_of ? `<span class="hero-asof">${esc(d.as_of)}</span>` : ""}
      </div>
      <div class="hero-kicker">GLOBAL MORNING BRIEF</div>
      <h2>${headline}</h2>
      ${tags ? `<div class="tags">${tags}</div>` : ""}
      ${checks}
      ${flowHtml}
    </section>`;
  }

  function firstSentence(h) {
    const t = strip(h);
    if (!t) return "";
    const m = t.match(/^(.{15,190}?(?:습니다|합니다|됩니다|입니다|보입니다|습니다)[.!]?)\s/);
    if (m) return m[1];
    return t.length > 150 ? t.slice(0, 150).replace(/[\s,·]+$/, "") + "…" : t;
  }

  function secHead(sec, i, extra = "") {
    return `<header class="sec-head">
      <span class="sec-no">${esc(sec.no)}</span>
      <div class="sec-title-wrap">
        <h2 class="sec-title">${esc(sec.title)}</h2>
        ${extra ? `<div class="sec-sub">${extra}</div>` : ""}
      </div>
    </header>`;
  }

  function renderSection(sec, d) {
    const i = d.sections.indexOf(sec) + 1;
    const insBlocks = (d.insight && d.insight.blocks && d.insight.blocks[sec.no]) || [];
    const before = insBlocks.filter((b) => (b.pos || "after") === "before").map(insightBlock);
    const after = insBlocks.filter((b) => (b.pos || "after") === "after").map(insightBlock);
    const wrap = (inner) => `<section class="card sec" id="sec-${i}" data-kind="${esc(sec.kind)}">${inner}</section>`;

    switch (sec.kind) {
      case "indices":
        return wrap(indicesSection(sec, d, before, after));
      case "macro":
        return wrap(macroSection(sec, before, after));
      case "stocks":
        return wrap(stocksSection(sec, d, before, after));
      case "top3":
        return wrap(top3Section(sec, d, before, after));
      case "korea":
        return wrap(koreaSection(sec, d, before, after));
      case "calendar":
        return wrap(calendarSection(sec, d, before, after));
      default:
        return wrap(`${secHead(sec, i)}${before.join("")}${renderBlocks(sec.blocks)}${after.join("")}`);
    }
  }

  /* ---------------------------------------------------------------- indices */
  function indicesSection(sec, d, before, after) {
    const idx = d.indices;
    let grid = "";
    if (idx && idx.rows && idx.rows.length) {
      grid = `<div class="kpi-grid">${idx.rows
        .map(
          (r) => `<article class="kpi">
            <div class="k-name">${esc(r.name)}</div>
            <div class="k-close">${esc(r.close)}</div>
            <span class="k-d1 ${esc(r.d1_tone || toneOf(r.d1))}">${esc(r.d1)}</span>
            <div class="k-foot">
              <span>12월 <b class="${esc(r.mtd_tone || toneOf(r.mtd))}">${esc(r.mtd)}</b></span>
              <span>YTD <b class="${esc(r.ytd_tone || toneOf(r.ytd))}">${esc(r.ytd)}</b></span>
            </div>
          </article>`
        )
        .join("")}</div>`;
    }

    const flows =
      idx && idx.notes && idx.notes.length
        ? `<div class="flows">${idx.notes
            .map(
              (n) =>
                `<div class="flow-row"><div class="fl">${esc(n.label)}</div><div class="fv">${
                  n.h || esc(n.t)
                }</div></div>`
            )
            .join("")}</div>`
        : "";

    const extras = [];
    (sec.blocks || []).forEach((b) => {
      if (b.t !== "p") return;
      const plain = strip(b.h);
      if (!plain) return;
      if (/^출처/.test(plain)) extras.push(`<p class="srcline">${b.h}</p>`);
      else if (/^※/.test(plain)) extras.push(`<p class="footnote">${b.h}</p>`);
      else if (/ETF/.test(plain)) extras.push(`<div class="mark-line">${b.h}</div>`);
      else extras.push(`<p class="body-text">${b.h}</p>`);
    });

    return `${secHead(sec, 0, "1D · 12월(MTD) · YTD 성과를 한 카드에")}
      ${extras.filter((x) => x.includes("srcline")).join("")}
      ${grid}
      ${flows}
      ${before.join("")}
      ${extras.filter((x) => !x.includes("srcline")).join("")}
      ${after.join("")}`;
  }

  /* ---------------------------------------------------------------- macro */
  function macroSection(sec, before, after) {
    const parts = [secHead(sec, 0, "금리 · 원자재 · 가상자산과 수급 맥락")];
    parts.push(before.join(""));

    (sec.blocks || []).forEach((b) => {
      if (b.t === "p") parts.push(`<p class="body-text">${b.h}</p>`);
      else if (b.t === "panel") parts.push(panelBlock(b));
      else if (b.t === "chips") parts.push(chipsBlock(b));
      else if (b.t === "table") parts.push(macroTable(b.table));
    });

    parts.push(after.join(""));
    return parts.join("");
  }

  function macroTable(tbl) {
    const rows = tbl.rows || [];
    const cells = [];
    rows.forEach((r) => {
      (r.cells || []).forEach((c) => {
        if (c.label && c.lines && c.lines.length) cells.push(c);
        else if (!c.label && c.t && c.t.length > 2 && rows.length <= 2) {
          // 라벨 구조가 없는 경우(구버전 메일) 통짜 텍스트 카드
          cells.push({ label: "", lines: c.t.split("\n") });
        }
      });
    });
    if (!cells.length) return "";
    return `<div class="macro-grid">${cells
      .map(
        (c) => `<div class="macro-cell">
          ${c.label ? `<div class="mc-label">${esc(c.label)}</div>` : ""}
          <div class="mc-body">${(c.lines || []).join("<br>")}</div>
        </div>`
      )
      .join("")}</div>`;
  }

  /* ---------------------------------------------------------------- stocks */
  function stocksSection(sec, d, before, after) {
    const st = d.stocks;
    const parts = [
      secHead(sec, 0, st ? `${st.items.length}개 섹터 · 대표 종목과 등락 사유` : "대표 종목과 등락 사유"),
    ];
    parts.push(before.join(""));

    if (st && st.items.length) {
      const sectors = st.items.map((x) => x.sector);
      const total = st.items.reduce((n, x) => n + x.entries.length, 0);
      parts.push(`<div class="stocks-head">
          <label class="search"><span class="mag" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.6-3.6"></path></svg></span>
            <input id="stockSearch" type="search" placeholder="종목·티커 검색 (예: NVDA, 마이크론, 반도체)" autocomplete="off" aria-label="종목 검색" />
          </label>
          <span class="stock-count" id="stockCount">${total}개 종목</span>
        </div>
        <div class="sector-chips" id="sectorChips">
          <button class="schip active" data-sector="전체">전체</button>
          ${sectors.map((s) => `<button class="schip" data-sector="${esc(s)}">${esc(s)}</button>`).join("")}
        </div>
        <div class="sector" id="sectorList">
          ${st.items
            .map(
              (s, si) => `<article class="sector-card" data-sector="${esc(s.sector)}" data-idx="${si}">
                <div class="sector-top">
                  <span class="sector-name">${esc(s.sector)}</span>
                  <span class="sector-tag">${s.entries.length}종목</span>
                </div>
                <div class="entries">
                  ${s.entries
                    .map(
                      (e) => `<div class="entry" data-search="${esc(
                        (e.name + " " + e.ticker + " " + s.sector + " " + (e.close || "") + " " + (e.mcap || "")).toLowerCase()
                      )}">
                        <div class="e-top">
                          <span class="e-name">${esc(e.name)}</span>
                          ${e.ticker ? `<span class="e-tk">${esc(e.ticker)}</span>` : ""}
                          <span class="e-chg ${esc(e.tone || "")} ${
                          e.badge ? "badge " + (e.tone || "") : ""
                        }">${esc(e.chg)}</span>
                        </div>
                        ${e.close || e.mcap ? `<div class="e-meta">${esc([e.close, e.mcap ? "시총 " + e.mcap : ""].filter(Boolean).join(" · "))}</div>` : ""}
                      </div>`
                    )
                    .join("")}
                </div>
                ${s.note ? `<div class="sector-note">${s.note}</div>` : ""}
              </article>`
            )
            .join("")}
        </div>`);
    } else {
      // 구버전 메일(표 구조가 아닌 경우)은 원문 블록 그대로
      parts.push(renderBlocks(sec.blocks));
    }

    // ''±10% 이상 강조'' 안내 등 원문 각주
    (sec.blocks || []).forEach((b) => {
      if (b.t === "p" && /^※/.test(strip(b.h))) parts.push(`<p class="footnote">${b.h}</p>`);
    });

    parts.push(after.join(""));
    return parts.join("");
  }

  /* ---------------------------------------------------------------- top3 */
  function top3Section(sec, d, before, after) {
    const items = d.top3 || [];
    const parts = [secHead(sec, 0, items.length ? "오늘 반드시 확인할 종목·이벤트" : "")];
    parts.push(before.join(""));
    if (items.length) {
      parts.push(
        `<div class="t3">${items
          .map((t, idx) => {
            let head = esc(t.head);
            if (t.chg) {
              head = head.replace(esc(t.chg), `<span class="chg ${esc(t.tone || "")}">${esc(t.chg)}</span>`);
            }
            return `<article class="t3-card">
              <div class="t3-rank">${esc(t.no)}</div>
              <div>
                <div class="t3-head">${head}${t.close || t.mcap ? `<span class="t3-meta">${esc([t.close, t.mcap ? "시총 " + t.mcap : ""].filter(Boolean).join(" · "))}</span>` : ""}</div>
                ${t.sub ? `<div class="t3-sub">${esc(t.sub)}</div>` : ""}
                ${t.body ? `<div class="t3-body">${esc(t.body)}</div>` : ""}
              </div>
            </article>`;
          })
          .join("")}</div>`
      );
    } else {
      parts.push(renderBlocks(sec.blocks));
    }
    parts.push(after.join(""));
    return parts.join("");
  }

  /* ---------------------------------------------------------------- korea */
  function koreaSection(sec, d, before, after) {
    const parts = [secHead(sec, 0, "국내 지수·수급과 ETF 관점 정리")];
    parts.push(before.join(""));

    (sec.blocks || []).forEach((b) => {
      if (b.t === "p") parts.push(`<p class="body-text">${b.h}</p>`);
      else if (b.t === "panel") {
        const label = b.label || "";
        if (/30초/.test(label) || /체크 테마/.test(label)) return; // 아래에서 전용 UI로 렌더
        parts.push(panelBlock(b));
      } else if (b.t === "chips") parts.push(chipsBlock(b));
      else if (b.t === "table") parts.push(tableBlock(b.table));
    });

    if (d.script30) {
      parts.push(`<div class="script">
        <div class="script-top">
          <span class="st-l">🎤 30초 고객 멘트</span>
          <button class="mini-btn copy-inline" data-copy="script">📋 복사</button>
        </div>
        <div class="script-body">${esc(d.script30)}</div>
      </div>`);
    }

    if (d.themes && d.themes.length) {
      parts.push(`<div class="chips">${d.themes.map((t) => `<span class="chip blue">${esc(t)}</span>`).join("")}</div>`);
    }

    parts.push(after.join(""));
    return parts.join("");
  }

  /* ---------------------------------------------------------------- calendar */
  function calendarSection(sec, d, before, after) {
    const cal = d.calendar;
    const parts = [secHead(sec, 0, cal ? `${cal.items.length}개 일정 · KST 기준` : "KST 기준")];
    parts.push(before.join(""));

    if (cal && cal.items.length) {
      const hasHl = cal.items.some((x) => x.hl);
      parts.push(`<div class="cal">${cal.items
        .map(
          (it) => `<div class="cal-row ${it.hl ? "hl" : ""}">
            <div class="cal-when">${esc(it.when)}</div>
            <div class="cal-ev">${it.event}</div>
            <div class="cal-note">${esc(it.note)}</div>
          </div>`
        )
        .join("")}</div>
        <p class="cal-legend">${
          hasHl
            ? "※ 붉게 표시된 일정은 오늘 밤·내일 새벽 등 단기 대응이 필요한 항목입니다."
            : "※ 일시는 모두 한국시간(KST) 기준입니다."
        }</p>`);
    } else {
      parts.push(renderBlocks(sec.blocks));
    }
    parts.push(after.join(""));
    return parts.join("");
  }

  /* ---------------------------------------------------------------- blocks */
  function renderBlocks(blocks) {
    return (blocks || [])
      .map((b) => {
        if (b.t === "p") {
          const plain = strip(b.h);
          if (/^출처/.test(plain)) return `<p class="srcline">${b.h}</p>`;
          if (/^※/.test(plain)) return `<p class="footnote">${b.h}</p>`;
          return `<p class="body-text">${b.h}</p>`;
        }
        if (b.t === "table") return tableBlock(b.table);
        if (b.t === "panel") return panelBlock(b);
        if (b.t === "chips") return chipsBlock(b);
        return "";
      })
      .join("");
  }

  function panelBlock(b) {
    return `<div class="panel"><div class="panel-label">${esc(b.label || "")}</div>${renderBlocks(
      b.blocks
    )}</div>`;
  }

  function chipsBlock(b) {
    return `<div class="chips">${(b.items || []).map((t) => `<span class="chip">${esc(t)}</span>`).join("")}</div>`;
  }

  function tableBlock(tbl) {
    const rows = tbl.rows || [];
    if (!rows.length) return "";
    const head = rows[0].header
      ? `<thead><tr>${rows[0].cells
          .map(
            (c) =>
              `<th colspan="${c.colspan}" class="${
                c.align === "right" ? "r" : c.align === "center" ? "c" : ""
              }">${esc(c.t)}</th>`
          )
          .join("")}</tr></thead>`
      : "";
    const body = rows
      .slice(rows[0].header ? 1 : 0)
      .map(
        (r) =>
          `<tr class="${r.hl ? "hl" : ""}">${r.cells
            .map(
              (c) =>
                `<td colspan="${c.colspan}" class="${
                  c.align === "right" ? "r" : c.align === "center" ? "c" : ""
                }">${c.h || esc(c.t)}</td>`
            )
            .join("")}</tr>`
      )
      .join("");
    return `<div class="table-wrap"><table class="dt">${head}<tbody>${body}</tbody></table></div>`;
  }

  /* ---------------------------------------------------------------- insight blocks */
  function insightBlock(b) {
    const head = (eyebrow = true) =>
      `${eyebrow ? '<span class="eyebrow">BOARD INSIGHT</span>' : ""}
       <div class="ins-title">${esc(b.title || "")}</div>
       ${b.sub ? `<div class="ins-sub">${esc(b.sub)}</div>` : ""}`;

    switch (b.type) {
      case "statgrid":
        return `<div class="insight">${head()}
          <div class="statgrid">${(b.items || [])
            .map(
              (it) => `<div class="stat ${esc(it.tone || "")}">
                <div class="s-label">${esc(it.label)}</div>
                <div class="s-value ${esc(it.tone === "flat" ? "" : it.tone || "")}">${esc(it.value)}</div>
                ${it.sub ? `<div class="s-sub">${esc(it.sub)}</div>` : ""}
              </div>`
            )
            .join("")}</div>
          ${b.note ? `<div class="ins-note">${esc(b.note)}</div>` : ""}
        </div>`;

      case "curve":
        return `<div class="insight">${head()}
          <div class="curve-box">
            ${curveSVG(b.points || [])}
            <div class="curve-meta">
              ${
                b.spread
                  ? `<div class="spread-card">
                      <div class="sp-l">${esc(b.spread.label)}</div>
                      <div class="sp-v">${esc(b.spread.value)}</div>
                      <div class="sp-d">전일 ${esc(b.spread.prev || "-")} · ${esc(
                      b.spread.delta || ""
                    )}</div>
                    </div>`
                  : ""
              }
              <div class="curve-legend">${(b.points || [])
                .map((p) => `${esc(p.label)} ${p.value.toFixed(3)}%`)
                .join(" · ")}</div>
            </div>
          </div>
          ${b.note ? `<div class="ins-note">${esc(b.note)}</div>` : ""}
        </div>`;

      case "bars":
        return `<div class="insight">${head()}
          <div class="bars">${barsHTML(b)}</div>
          ${b.note ? `<div class="ins-note">${esc(b.note)}</div>` : ""}
        </div>`;

      case "flowbar":
        return `<div class="insight">${head()}
          <div class="flowbar">${flowBarsHTML(b)}</div>
          ${b.note ? `<div class="ins-note">${esc(b.note)}</div>` : ""}
        </div>`;

      case "notecard":
        return `<div class="insight">${head()}
          <div class="notecard">${(b.items || [])
            .map(
              (it) => `<div class="nc-item"><div class="nc-l">${esc(it.label)}</div><div>${esc(it.body)}</div></div>`
            )
            .join("")}</div>
        </div>`;

      case "futures":
        return `<div class="insight">${head()}
          <div class="futures">${(b.stats || [])
            .map(
              (s) => `<div class="fut">
                <div class="f-l">${esc(s.label)}</div>
                <div class="f-v">${esc(s.value || s.chg)}</div>
                ${s.value ? `<div class="f-c ${esc(s.tone || "")}">${esc(s.chg)}</div>` : ""}
              </div>`
            )
            .join("")}</div>
          ${b.note ? `<div class="ins-note">${esc(b.note)}</div>` : ""}
        </div>`;

      case "list":
        return `<div class="insight">${head()}
          <div class="list-grid">${(b.items || [])
            .map(
              (it, i) => `<div class="list-item">
                <div class="li-no">${i + 1}</div>
                <div><div class="li-t">${esc(it.title)}</div><div class="li-b">${esc(it.body)}</div></div>
              </div>`
            )
            .join("")}</div>
        </div>`;

      case "callout":
        return `<div class="insight">${head(false)}<div class="mark-line">${esc(b.body || "")}</div></div>`;

      default:
        return "";
    }
  }

  function barsHTML(b) {
    const vals = (b.items || []).map((x) => Number(x.value) || 0);
    const max = b.max || Math.max(...vals.map(Math.abs), 0.01);
    return (b.items || [])
      .map((x) => {
        const v = Number(x.value) || 0;
        const w = Math.max(2, (Math.abs(v) / max) * 48);
        const left = v >= 0 ? 50 : 50 - w;
        return `<div class="bar-row">
          <div class="b-name"><span class="b-tk">${esc(x.label)}</span><span class="b-nm">${esc(x.name || "")}</span></div>
          <div class="bar-track"><div class="bar-fill ${v < 0 ? "down" : ""}" style="left:${left}%;width:${w}%"></div></div>
          <div class="bar-val ${v >= 0 ? "up" : "down"}">${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}${esc(
          b.unit || "%"
        )}</div>
        </div>`;
      })
      .join("");
  }

  function flowBarsHTML(b) {
    const vals = (b.items || []).map((x) => Number(x.value) || 0);
    const max = Math.max(...vals.map(Math.abs), 1);
    return (b.items || [])
      .map((x) => {
        const v = Number(x.value) || 0;
        const w = Math.max(1.5, (Math.abs(v) / max) * 48);
        const left = v >= 0 ? 50 : 50 - w;
        const txt = `${v >= 0 ? "+" : "−"}${Math.abs(v).toLocaleString("ko-KR")}${b.unit || ""}`;
        return `<div class="fb-row">
          <div class="fb-label">${esc(x.label)}</div>
          <div class="fb-track"><div class="fb-fill ${v < 0 ? "down" : ""}" style="left:${left}%;width:${w}%"></div></div>
          <div class="fb-val ${v >= 0 ? "up" : "down"}">${txt}</div>
        </div>`;
      })
      .join("");
  }

  function curveSVG(points) {
    if (!points.length) return "";
    const W = 330, H = 132, L = 42, R = 18, T = 26, B = 30;
    const vals = points.map((p) => p.value);
    const lo = Math.min(...vals) - 0.08;
    const hi = Math.max(...vals) + 0.08;
    const x = (i) => L + (i * (W - L - R)) / Math.max(1, points.length - 1);
    const y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);
    const pts = points.map((p, i) => [x(i), y(p.value)]);
    const line = pts.map((p) => p.join(",")).join(" ");
    const area = `${L},${H - B} ${line} ${W - R},${H - B}`;
    const grid = [0, 0.5, 1]
      .map((t) => {
        const gy = T + t * (H - T - B);
        const gv = hi - t * (hi - lo);
        return `<line x1="${L}" x2="${W - R}" y1="${gy}" y2="${gy}" stroke="#E6ECF6" stroke-width="1" stroke-dasharray="3 4"/>
                <text x="${L - 8}" y="${gy + 3.5}" text-anchor="end" font-size="9" fill="#94A3B8">${gv.toFixed(2)}</text>`;
      })
      .join("");
    const dots = points
      .map(
        (p, i) => `<circle cx="${x(i)}" cy="${y(p.value)}" r="4" fill="#fff" stroke="#1D4ED8" stroke-width="2.5"/>
        <text x="${x(i)}" y="${y(p.value) - 10}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#0F172A">${p.value.toFixed(3)}%</text>
        <text x="${x(i)}" y="${H - 10}" text-anchor="middle" font-size="10" font-weight="700" fill="#64748B">${esc(
          p.label
        )}</text>`
      )
      .join("");
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="미 국채 커브">
      <defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1D4ED8" stop-opacity=".18"/>
        <stop offset="100%" stop-color="#1D4ED8" stop-opacity="0"/>
      </linearGradient></defs>
      ${grid}
      <polygon points="${area}" fill="url(#cg)"/>
      <polyline points="${line}" fill="none" stroke="#1D4ED8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      ${dots}
    </svg>`;
  }

  /* ---------------------------------------------------------------- helpers */
  function toneOf(v) {
    const s = String(v || "");
    if (s.startsWith("+")) return "up";
    if (s.startsWith("-") || s.startsWith("−")) return "down";
    return "";
  }

  /* ---------------------------------------------------------------- events */
  document.addEventListener("click", (e) => {
    const chip = e.target.closest(".date-chip");
    if (chip) {
      loadDate(chip.dataset.date);
      return;
    }
    const copyBtn = e.target.closest("[data-copy]");
    if (copyBtn) {
      handleCopy(copyBtn.dataset.copy);
      return;
    }
    if (e.target.closest("#captureBtn")) {
      captureBoard();
      return;
    }
    if (e.target.closest("#pdfBtn")) {
      downloadReportPdf();
      return;
    }
    const schip = e.target.closest(".schip");
    if (schip) {
      state.sector = schip.dataset.sector;
      document.querySelectorAll(".schip").forEach((s) => s.classList.toggle("active", s === schip));
      applyStockFilter();
    }
  });

  document.addEventListener("change", (e) => {
    if (e.target.id === "dateSelect") loadDate(e.target.value);
  });

  document.addEventListener("input", (e) => {
    if (e.target.id === "stockSearch") {
      state.q = e.target.value.trim().toLowerCase();
      applyStockFilter();
    }
  });

  function applyStockFilter() {
    const cards = document.querySelectorAll(".sector-card");
    if (!cards.length) return;
    let shown = 0;
    cards.forEach((card) => {
      const secMatch = state.sector === "전체" || card.dataset.sector === state.sector;
      const entries = card.querySelectorAll(".entry");
      let localShown = 0;
      entries.forEach((en) => {
        const text = en.dataset.search || "";
        const ok = secMatch && (!state.q || text.includes(state.q));
        en.style.display = ok ? "" : "none";
        if (ok) localShown++;
      });
      card.classList.toggle("hidden", localShown === 0);
      shown += localShown;
    });
    const count = $("#stockCount");
    if (count) count.textContent = `${shown}개 종목`;
    let empty = document.querySelector(".stock-empty");
    if (!shown) {
      if (!empty) {
        empty = el('<div class="empty stock-empty">조건에 맞는 종목이 없습니다. 검색어나 섹터를 바꿔 보세요.</div>');
        $("#sectorList").appendChild(empty);
      }
    } else if (empty) {
      empty.remove();
    }
  }

  async function handleCopy(kind) {
    const d = state.data;
    if (!d) return;
    let text = "";
    if (kind === "link") {
      text = `${location.origin === "null" ? "" : location.origin}${location.pathname}?date=${state.date}`;
    } else if (kind === "script") {
      text = d.script30 || "";
      if (!text) return toast("이 날짜에는 30초 멘트가 없습니다.");
    } else if (kind === "summary") {
      text = d.summary_text || "";
    }
    try {
      await copyText(text);
      toast(
        kind === "link" ? "링크를 복사했습니다." : kind === "script" ? "30초 멘트를 복사했습니다." : "전체 요약을 복사했습니다."
      );
    } catch (err) {
      console.error(err);
      toast("복사에 실패했습니다. 브라우저 권한을 확인해 주세요.");
    }
  }

  /* ------------------------------------------------- 전체 캡처·공유 */
  const INAPP_UA_RE = /KAKAOTALK|NAVER|FBAN|FBAV|FB_IAB|Instagram|Line\//i;

  function isInAppBrowser() {
    return INAPP_UA_RE.test(navigator.userAgent || "");
  }

  async function captureBoard() {
    const btn = $("#captureBtn");
    if (!btn || btn.disabled) return;
    if (typeof html2canvas !== "function") {
      toast("캡처 라이브러리를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
      return;
    }
    const label = btn.querySelector(".btn-label");
    const originalLabel = label ? label.textContent : "";
    const scrollY = window.scrollY;
    btn.disabled = true;
    btn.classList.add("capturing");
    if (label) label.textContent = "캡처 중…";
    document.documentElement.classList.add("capture-mode");
    window.scrollTo(0, 0);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    try {
      const docEl = document.documentElement;
      const shotOpts = (scale) => ({
        scale,
        useCORS: true,
        logging: false,
        backgroundColor: "#F2F5FA",
        width: docEl.clientWidth,
        height: document.body.scrollHeight,
        windowWidth: docEl.clientWidth,
        windowHeight: document.body.scrollHeight,
        scrollX: 0,
        scrollY: 0,
      });
      let canvas;
      try {
        canvas = await html2canvas(document.body, shotOpts(2));
      } catch (firstErr) {
        // 긴 페이지에서 메모리가 부족한 브라우저는 1배율로 한 번 더 시도한다.
        console.warn("2배율 캡처 실패 — 1배율로 재시도합니다.", firstErr);
        canvas = await html2canvas(document.body, shotOpts(1));
      }
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("canvas.toBlob returned null");
      const date = state.date || new Date().toISOString().slice(0, 10);
      const filename = `briefing-${date}.png`;
      const title = `데일리 글로벌 & 국내 시황 보드 · ${date}`;
      const file = new File([blob], filename, { type: "image/png" });
      const inApp = isInAppBrowser();

      // 인앱 브라우저(카카오톡·네이버·인스타 등)는 공유·다운로드가 막히므로
      // 바로 전체 화면 미리보기 모달로 안내한다.
      if (inApp) {
        openCaptureModal(canvas.toDataURL("image/png"), /KAKAOTALK/i.test(navigator.userAgent || ""));
        toast("이미지를 준비했어요. 길게 눌러 저장하세요!");
        return;
      }

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title, text: title });
          toast("공유 시트를 열었습니다.");
          return;
        } catch (err) {
          if (err && err.name === "AbortError") {
            toast("공유를 취소했습니다.");
            return;
          }
          console.warn("공유에 실패해 이미지 미리보기로 전환합니다.", err);
          openCaptureModal(canvas.toDataURL("image/png"), false);
          toast("공유가 막혀 이미지를 띄웠어요. 길게 눌러 저장하세요!");
          return;
        }
      }
      try {
        downloadBlob(blob, filename);
        toast(`PNG 이미지로 저장했습니다. (${filename})`);
      } catch (err) {
        console.warn("다운로드에 실패해 이미지 미리보기로 전환합니다.", err);
        openCaptureModal(canvas.toDataURL("image/png"), false);
        toast("다운로드가 막혀 이미지를 띄웠어요. 길게 눌러 저장하세요!");
      }
    } catch (err) {
      console.error(err);
      toast("캡처에 실패했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      document.documentElement.classList.remove("capture-mode");
      window.scrollTo(0, scrollY);
      btn.disabled = false;
      btn.classList.remove("capturing");
      if (label) label.textContent = originalLabel || "전체 캡처";
    }
  }

  /* ------------------------------------------------- A4 1장 PDF 리포트 */
  async function downloadReportPdf() {
    const btn = $("#pdfBtn");
    if (!btn || btn.disabled) return;
    if (!state.data) {
      toast("시황 데이터를 아직 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
      return;
    }
    const label = btn.querySelector(".btn-label");
    const original = label ? label.textContent : "";
    btn.disabled = true;
    btn.classList.add("capturing");
    if (label) label.textContent = "PDF 만드는 중…";
    toast("A4 1장 리포트 PDF를 만드는 중…");
    try {
      if (!window.PickleReport) throw new Error("리포트 모듈을 불러오지 못했습니다.");
      const { blob, filename } = await window.PickleReport.generate(state.data);
      if (!blob || !blob.size) throw new Error("PDF 파일이 비어 있습니다.");
      if (isInAppBrowser()) {
        openPdfModal(blob, filename, /KAKAOTALK/i.test(navigator.userAgent || ""));
        toast("PDF를 만들었어요. 저장 버튼을 눌러 주세요!");
        return;
      }
      downloadBlob(blob, filename);
      toast(`A4 1장 PDF로 저장했어요. (${filename})`);
    } catch (err) {
      console.error(err);
      toast(err && err.message ? `PDF 생성 실패 · ${err.message}` : "PDF 생성에 실패했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      btn.disabled = false;
      btn.classList.remove("capturing");
      if (label) label.textContent = original || "1장 PDF";
    }
  }

  function openPdfModal(blob, filename, kakao) {
    closeCaptureModal();
    const url = URL.createObjectURL(blob);
    const kb = Math.round((blob.size / 1024) * 10) / 10;
    const modal = el(
      '<div id="pickle-capture-modal" role="dialog" aria-modal="true" aria-label="1장 PDF 리포트 저장">' +
        '<div class="pcm-hd"><strong>📄 1장 PDF 리포트</strong>' +
        '<button class="pcm-x" id="pcmClose" type="button" aria-label="닫기">✕</button></div>' +
        '<p class="pcm-guide">PDF 파일이 준비됐어요 (' + kb + 'KB)<br>아래 버튼을 누르면 <b>저장/공유</b> 화면이 열립니다</p>' +
        '<a class="pcm-ext" href="' + url + '" download="' + filename + '">📄 ' + filename + ' 저장</a>' +
        (kakao
          ? '<a class="pcm-ext" href="kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href) + '">🌐 외부 브라우저로 열어 저장</a>'
          : "") +
        "</div>"
    );
    document.body.appendChild(modal);
    requestAnimationFrame(() => modal.classList.add("open"));
    document.body.style.overflow = "hidden";
    modal.querySelector("#pcmClose").addEventListener("click", closeCaptureModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeCaptureModal();
    });
  }

  /* ------------------------------------------------- 캡처 미리보기 모달 (인앱 브라우저 폴백) */
  function openCaptureModal(dataUrl, kakao) {
    closeCaptureModal();
    const modal = el(
      '<div id="pickle-capture-modal" role="dialog" aria-modal="true" aria-label="보드 캡처 미리보기">' +
        '<div class="pcm-hd"><strong>보드 캡처</strong>' +
        '<button class="pcm-x" id="pcmClose" type="button" aria-label="닫기">✕</button></div>' +
        '<p class="pcm-guide">이미지를 <b>길게 눌러 저장</b>하거나 카톡으로 바로 보낼 수 있어요</p>' +
        '<div class="pcm-body"><img alt="시황 보드 캡처 이미지" src="' + dataUrl + '" /></div>' +
        (kakao
          ? '<a class="pcm-ext" href="kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href) + '">🌐 외부 브라우저로 열기</a>'
          : "") +
        "</div>"
    );
    document.body.appendChild(modal);
    requestAnimationFrame(() => modal.classList.add("open"));
    document.body.style.overflow = "hidden";
    modal.querySelector("#pcmClose").addEventListener("click", closeCaptureModal);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeCaptureModal();
    });
  }

  function closeCaptureModal() {
    const modal = document.getElementById("pickle-capture-modal");
    if (modal) modal.remove();
    document.body.style.overflow = "";
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-1000px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    if (!ok) throw new Error("copy failed");
  }

  let toastTimer = null;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  init();
})();
