#!/usr/bin/env python3
"""
build_briefings.py — 매일 아침 시황 메일 HTML(downloads/morning-briefing-card-YYYY-MM-DD.html)을
파싱해 market-briefing-board/data/ 아래 날짜별 JSON + index.json 으로 구조화한다.

사용법:
    python3 scripts/build_briefings.py                 # downloads/ 전체 스캔 (기본)
    python3 scripts/build_briefings.py --date 2026-12-09   # 특정 날짜만 갱신
    python3 scripts/build_briefings.py --src /path/to/downloads --out data

규칙:
- 메일 원문에 있는 수치·문구만 구조화한다. 없는 값을 만들지 않는다.
- 대외 공유용이므로 금지어(scripts/banned_terms.txt, 로컬 전용)가 발견되면 실패한다.
"""
import argparse
import html
import json
import re
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

from bs4 import BeautifulSoup, NavigableString
from bs4.element import Tag

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC = ROOT.parent / "downloads"
DEFAULT_OUT = ROOT / "data"

# 금지어 목록은 로컬 파일에서 읽는다(저장소에 올리지 않음).
BANNED_FILE = Path(__file__).resolve().parent / "banned_terms.txt"
# 직위명으로 쓰인 복합어는 오탐이므로 검사 전에 제거한다.
ALLOW_COMPOUNDS = ["상무장관"]
KST = timezone(timedelta(hours=9))

WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"]


# ---------------------------------------------------------------- text utils
def clean(text: str) -> str:
    text = text.replace("\u00a0", " ")
    text = re.sub(r"[ \t]+", " ", text)
    lines = [ln.strip() for ln in text.split("\n")]
    out, prev_blank = [], False
    for ln in lines:
        if not ln:
            if out and not prev_blank:
                pass
            prev_blank = True
            continue
        out.append(ln)
        prev_blank = False
    return "\n".join(out)


def tone_of(style: str):
    if "#D93025" in style:
        return "up"
    if "#1D4ED8" in style:
        return "down"
    if "#0F766E" in style or "#991B1B" in style:
        return "accent"
    return None


def badge_of(style: str):
    if "#FEE2E2" in style:
        return "up"
    if "#DBEAFE" in style:
        return "down"
    return None


BLOCK_TAGS = {"div", "p", "li", "ul", "tr", "table"}


def serialize(node: Tag) -> str:
    """허용 태그(strong/b/em/br/span[class])만 남긴 안전한 HTML 조각으로 직렬화."""
    parts = []
    for ch in node.children:
        if isinstance(ch, NavigableString):
            txt = html.escape(str(ch))
            txt = re.sub(r"\s+", " ", txt)
            parts.append(txt)
        elif isinstance(ch, Tag):
            if ch.name in ("script", "style"):
                continue
            if ch.name == "br":
                parts.append("<br>")
                continue
            inner = serialize(ch)
            if not inner.strip():
                continue
            if ch.name in ("strong", "b"):
                parts.append(f"<strong>{inner.strip()}</strong>")
            elif ch.name in ("em", "i"):
                parts.append(f"<em>{inner.strip()}</em>")
            else:
                style = ch.get("style", "")
                tone = tone_of(style)
                badge = badge_of(style)
                cls = []
                if badge:
                    cls.append(f"badge badge-{badge}")
                elif tone in ("up", "down"):
                    cls.append(f"num {tone}")
                if ch.name in BLOCK_TAGS:
                    body = inner.strip()
                    parts.append(f"\n{body}\n")
                elif cls:
                    parts.append(f'<span class="{" ".join(cls)}">{inner.strip()}</span>')
                else:
                    parts.append(inner)
    return "".join(parts)


def text_of(node: Tag) -> str:
    return clean(BeautifulSoup(serialize(node).replace("<br>", "\n"), "lxml").get_text(""))


def cell_obj(td: Tag) -> dict:
    style = td.get("style", "")
    h = serialize(td).strip()
    h = re.sub(r"\s*\n\s*", " ", h)
    h = re.sub(r"\s{2,}", " ", h)
    label, lines = None, []
    divs = td.find_all("div", recursive=False)
    if divs:
        st0 = divs[0].get("style", "")
        if ("font-size:11px" in st0 or "font-size:11.5px" in st0) and "border-radius" not in st0:
            cand = text_of(divs[0])
            if cand and len(cand) <= 40:
                label = cand
                for d in divs[1:]:
                    for seg in re.split(r"<br\s*/?>", serialize(d)):
                        seg = seg.strip()
                        if seg:
                            lines.append(seg)
    obj = {
        "h": h,
        "t": text_of(td),
        "tone": tone_of(style),
        "colspan": int(td.get("colspan", 1) or 1),
        "align": td.get("align", ""),
    }
    if not obj["h"]:
        obj.pop("h")
    if label:
        obj["label"] = label
        obj["lines"] = lines
    return obj


def parse_table(tbl: Tag) -> dict:
    rows = []
    for tr in tbl.find_all("tr"):
        if tr.find_parent("table") is not tbl:
            continue
        cells = tr.find_all(["td", "th"], recursive=False)
        if not cells:
            continue
        rows.append(
            {
                "header": all(c.name == "th" for c in cells),
                "hl": bool(re.search(r"background-color:#F(EF2F2|FF7ED|0FDFA)", tr.get("style", ""))),
                "cells": [cell_obj(c) for c in cells],
            }
        )
    return {"rows": rows}


def chip_block(el: Tag):
    spans = [s for s in el.find_all("span", recursive=False) if s.get_text(strip=True)]
    if len(spans) >= 2 and all("border-radius:999px" in s.get("style", "") for s in spans):
        items = [text_of(s) for s in spans]
        items = [i for i in items if i]
        if items:
            return {"t": "chips", "items": items}
    return None


def small_label(el: Tag):
    first = el.find(["div", "span"], recursive=False)
    if first is None:
        return None
    style = first.get("style", "")
    txt = text_of(first)
    if not txt or len(txt) > 40:
        return None
    if "font-size:11px" in style or "font-size:11.5px" in style:
        if "letter-spacing" in style or "font-weight:800" in style or "font-weight:700" in style:
            return txt
    return None


def walk_blocks(el: Tag, depth=0) -> list:
    out = []
    for ch in el.children:
        if isinstance(ch, NavigableString):
            txt = clean(str(ch))
            if txt:
                out.append({"t": "p", "h": html.escape(txt)})
            continue
        if not isinstance(ch, Tag):
            continue
        if ch.name == "table":
            out.append({"t": "table", "table": parse_table(ch)})
            continue
        if ch.name == "p":
            h = serialize(ch).strip()
            if h:
                out.append({"t": "p", "h": h})
            continue
        if ch.name in ("div", "ul", "li", "tr"):
            chip = chip_block(ch)
            if chip:
                out.append(chip)
                continue
            has_block = ch.find(["table", "p", "div", "ul"], recursive=False) is not None
            if has_block:
                label = small_label(ch)
                sub = walk_blocks(ch, depth + 1)
                if not sub:
                    continue
                if label and len(sub) >= 1 and depth < 4:
                    s0 = sub[0]
                    if s0["t"] == "p" and text_of(BeautifulSoup(s0["h"], "lxml")).strip() == label:
                        sub = sub[1:]
                    if sub:
                        out.append({"t": "panel", "label": label, "blocks": sub})
                else:
                    out.extend(sub)
            else:
                h = serialize(ch).strip()
                if h:
                    out.append({"t": "p", "h": h})
            continue
        h = serialize(ch).strip()
        if h:
            out.append({"t": "p", "h": h})
    return out


def is_card(td: Tag) -> bool:
    style = td.get("style", "")
    if "border-radius:14px" not in style and "border-radius:16px" not in style:
        return False
    for div in td.find_all("div", recursive=False):
        for span in div.find_all("span", recursive=False):
            if re.match(r"^\s*\d{1,2}\s*$", span.get_text(strip=True) or ""):
                return True
    return False


def card_title(td: Tag):
    """번호 배지를 포함한 제목 div에서 (번호, 제목)을 뽑는다."""
    for div in td.find_all("div", recursive=False):
        badge = None
        for span in div.find_all("span", recursive=False):
            if re.match(r"^\s*\d{1,2}\s*$", span.get_text(strip=True) or ""):
                badge = span.get_text(strip=True)
                break
        if badge:
            full = text_of(div)
            title = re.sub(r"^\s*" + badge + r"\s*", "", full).strip()
            return badge, title
    return None, None


# ---------------------------------------------------------------- sections
def kind_of(no: str, title: str, blocks: list) -> str:
    t = title or ""
    if "지수" in t:
        return "indices"
    if "매크로" in t:
        return "macro"
    if "섹터" in t:
        return "stocks"
    if "TOP 3" in t or "체크포인트" in t or "관심 종목" in t:
        return "top3"
    if "한국 증시" in t or "국내 증시" in t:
        return "korea"
    if "경제지표" in t or "캘린더" in t:
        return "calendar"
    return "generic"


def parse_calendar(block_table: dict):
    rows = block_table["rows"]
    if not rows:
        return None
    headers = [c["t"] for c in rows[0]["cells"]]
    if not any(("일시" in h) or ("일정" in h) for h in headers):
        return None
    items = []
    for r in rows[1:]:
        cells = r["cells"]
        if len(cells) < 2:
            continue
        when = cells[0]["t"]
        event = cells[1]["t"]
        note = cells[2]["t"] if len(cells) > 2 else ""
        if not when and not event:
            continue
        items.append({"when": when, "event": event, "note": note, "hl": r["hl"]})
    return {"headers": headers, "items": items}


# 종목별 종가 · 시총 메타 줄을 '종목명 (티커) · 등락률'과 구분한다.
# 카드 03표는 종목 뒤에 '$141.83 · 시총 3.4T' 같은 회색 줄을 붙이고,
# ' · '로 쪼개지므로 여기서는 종가 토큰과 시총 토큰을 직전 종목 entry에 붙인다.
CLOSE_META_RE = re.compile(r"^\$[\d,]+(?:\.\d+)?$|^[\d,]+원$")
MCAP_META_RE = re.compile(r"^(?:시총\s*)?[\d,.]+(?:\.\d+)?(?:[TBM]|조)$")


def parse_stocks(block_table: dict):
    rows = block_table["rows"]
    if not rows:
        return None
    headers = [c["t"] for c in rows[0]["cells"]]
    if not any("섹터" in h for h in headers):
        return None
    items = []
    for r in rows[1:]:
        cells = r["cells"]
        if len(cells) < 2:
            continue
        if len(cells) == 2:
            # rowspan으로 섹터 셀이 생략된 이어지는 행
            if not items:
                continue
            names_html = cells[0].get("h", "")
            note = cells[1].get("h", "")
            sector = items[-1]["sector"]
        else:
            sector = cells[0]["t"]
            names_html = cells[1].get("h", "")
            note = cells[2].get("h", "") if len(cells) > 2 else ""
        sector = re.sub(r"\s*\n\s*", " ", sector).strip(" ·\u00b7")
        entries, tails = [], []
        # 한 줄에 여러 종목이 ' · '로 이어지기도 하고, <br>로 나뉘기도 한다.
        for seg in re.split(r"<br\s*/?>|\s·\s", names_html):
            plain_seg = clean(BeautifulSoup(seg, "lxml").get_text(""))
            plain_seg = re.sub(r"\s+", " ", plain_seg).strip()
            if not plain_seg:
                continue
            if entries and (CLOSE_META_RE.match(plain_seg) or MCAP_META_RE.match(plain_seg)):
                last = entries[-1]
                if CLOSE_META_RE.match(plain_seg):
                    last["close"] = plain_seg
                else:
                    last["mcap"] = re.sub(r"^시총\s*", "", plain_seg)
                continue
            m = re.search(r"\(([A-Za-z0-9\.\-]{1,10})\)\s*([+\-]\d+(?:\.\d+)?%)", plain_seg)
            if m:
                prefix = plain_seg[: m.start()]
                # '쿼티넬(비상장) +12.19%의 디웨이브 퀀텀 (QBTS) +6.59%' 처럼 한 토막에 두 종목이 붙은 경우
                head_cuts = list(re.finditer(r"([+\-]\d+(?:\.\d+)?%)", prefix))
                if head_cuts:
                    hc = head_cuts[-1]
                    head_name = prefix[: hc.start()].strip(" ·\u00b7")
                    if head_name:
                        hv = float(hc.group(1).replace("%", "").replace("+", ""))
                        entries.append(
                            {
                                "name": head_name,
                                "ticker": "",
                                "chg": hc.group(1),
                                "chg_val": hv,
                                "badge": abs(hv) >= 10,
                                "tone": "up" if hv > 0 else "down" if hv < 0 else "",
                            }
                        )
                    prefix = prefix[hc.end() :]
                name = re.sub(r"^(?:외|및|그리고)\s+", "", prefix.strip(" ·\u00b7의,에"))
                ticker, chg = m.group(1), m.group(2)
                tail = plain_seg[m.end() :].strip(" ·\u00b7")
                if tail:
                    tails.append(tail)
            else:
                m2 = re.search(r"([+\-]\d+(?:\.\d+)?%)\s*$", plain_seg)
                if m2:
                    name, ticker, chg = plain_seg[: m2.start()].strip(" ·\u00b7"), "", m2.group(1)
                else:
                    name, ticker, chg = plain_seg, "", ""
            chg_val = float(chg.replace("%", "").replace("+", "")) if chg else None
            if chg_val is None and not ticker:
                tails.append(plain_seg)
                continue
            entries.append(
                {
                    "name": name.strip(),
                    "ticker": ticker,
                    "chg": chg,
                    "chg_val": chg_val,
                    "badge": bool(chg_val is not None and abs(chg_val) >= 10),
                    "tone": "up" if (chg_val or 0) > 0 else "down" if (chg_val or 0) < 0 else "",
                }
            )
        if not entries:
            continue
        if tails:
            note = (note + "<br>" + " ".join(tails)).strip()
        if len(cells) == 2 and items:
            items[-1]["entries"].extend(entries)
            if note:
                items[-1]["note"] = (items[-1]["note"] + "<br>" + note).strip()
            continue
        items.append({"sector": sector, "entries": entries, "note": note})
    return {"items": items} if items else None


def parse_indices(block_table: dict):
    rows = block_table["rows"]
    if not rows:
        return None
    headers = [c["t"] for c in rows[0]["cells"]]
    if not any("종가" in h for h in headers):
        return None
    rows_out, notes = [], []
    for r in rows[1:]:
        cells = r["cells"]
        if len(cells) >= 5:
            rows_out.append(
                {
                    "name": cells[0]["t"],
                    "close": cells[1]["t"],
                    "d1": cells[2]["t"],
                    "d1_tone": cells[2]["tone"],
                    "mtd": cells[3]["t"],
                    "mtd_tone": cells[3]["tone"],
                    "ytd": cells[4]["t"],
                    "ytd_tone": cells[4]["tone"],
                }
            )
        elif cells and cells[0]["colspan"] >= 2:
            notes.append({"label": cells[0]["t"], "h": cells[0].get("h", "")})
        elif len(cells) == 2:
            notes.append({"label": cells[0]["t"], "h": cells[1].get("h", "")})
    return {"headers": headers, "rows": rows_out, "notes": notes}


# TOP3 헤더에 꼽인 종가 · 시총 메타 (예: '$760.19 · 시총 860B', '183,900원 · 시총 1,075조')
TOP3_META_RE = re.compile(
    r"(\$?[\d,]+(?:\.\d+)?원?)\s*·\s*시총\s*([\d.,]+(?:\.\d+)?(?:[TBM]|조))"
)


def parse_top3(blocks: list):
    items, pending = [], None
    for b in blocks:
        if b["t"] != "p":
            continue
        txt = plain(b.get("h", ""))
        m = re.match(r"^(?:([1-9])[.\)]|([1-9])\ufe0f\u20e3)\s*(.+)$", txt, re.S)
        if m:
            no = m.group(1) or m.group(2)
            rest = m.group(3).strip()
            lines = [ln for ln in rest.split("\n") if ln.strip()]
            head_line = lines[0] if lines else ""
            body_lines = lines[1:]
            close, mcap = "", ""
            mm = TOP3_META_RE.search(head_line)
            if mm:
                close, mcap = mm.group(1), mm.group(2)
                head_line = (head_line[: mm.start()] + head_line[mm.end() :]).strip()
            head, sub = head_line, ""
            if "·" in head_line:
                i = head_line.index("·")
                head, sub = head_line[:i].strip(" ·\u00b7\t"), head_line[i + 1 :].strip()
            cur = {
                "no": no,
                "head": head,
                "sub": sub,
                "body": re.sub(r"^[·\u00b7]\s*", "", " ".join(body_lines).strip()),
                "chg": "",
                "tone": "",
            }
            if close:
                cur["close"] = close
                cur["mcap"] = mcap
            mc = re.search(r"([+\-]\d+(?:\.\d+)?)%", head)
            if mc:
                cur["chg"] = mc.group(0)
                cur["tone"] = "up" if not mc.group(0).startswith("-") else "down"
            cur["name"] = re.sub(r"\s*[+\-]\d+(?:\.\d+)?%.*$", "", head).strip()
            items.append(cur)
            pending = cur
        elif pending is not None and not pending["body"]:
            pending["body"] = txt
            pending = None
    for it in items:
        it.pop("body_h", None)
        it.pop("head_h", None)
    return items or None


def parse_summary(td: Tag):
    label = None
    headline_h = ""
    summary_h = ""
    tags = []
    bullets = []
    for div in td.find_all("div"):
        txt = text_of(div)
        if txt.startswith("📌"):
            label = txt
        if not headline_h and ("font-size:15px" in div.get("style", "") or "font-size:16px" in div.get("style", "")):
            if txt and not txt.startswith("📌") and len(txt) > 10:
                headline_h = serialize(div).strip()
        if not summary_h and re.search(r"font-size:1[34](?:\.5)?px", div.get("style", "")):
            if not txt.startswith("📌") and not txt.startswith("#") and div.find("div") is None and len(txt) > 40:
                summary_h = serialize(div).strip()
    for span in td.find_all("span"):
        t = span.get_text(strip=True)
        if t.startswith("#") and t not in tags:
            tags.append(t)
    for div in td.find_all("div"):
        txt = text_of(div)
        if not txt.startswith("·"):
            continue
        # 상위 래퍼 div(내부에 또 '·' div를 가진 것)는 건너뛴다
        if any(text_of(sub).startswith("·") for sub in div.find_all("div")):
            continue
        h = serialize(div).strip()
        bullets.append(h)
    # 중첩 div로 인한 중복 제거
    uniq = []
    for b in bullets:
        if b not in uniq:
            uniq.append(b)
    return label, headline_h, tags, uniq, summary_h


def parse_market_flow(soup):
    """EXECUTIVE SUMMARY 카드 안의 '간밤 미 증시 마감 시황 · 핵심 흐름' 블록을 뽑는다.

    구조: 바깥 div > 제목 div + 본문 div > 항목 div(<strong>라벨</strong> — 본문).
    없는 옛 카드(12/12~12/19 등)는 ("", [])를 돌려준다.
    """
    for div in soup.find_all("div"):
        kids = div.find_all("div", recursive=False)
        if len(kids) < 2:
            continue
        head = text_of(kids[0])
        if "핵심 흐름" not in head or "미 증시" not in head:
            continue
        title = re.sub(r"^[^\w가-힣]+", "", head).strip()
        items = []
        for d in div.find_all("div"):
            if d is kids[0] or d.find("div") is not None:
                continue
            st = d.find("strong")
            if st is None:
                continue
            label = text_of(st).strip()
            full = text_of(d)
            body = full[len(label):].strip() if full.startswith(label) else full
            body = re.sub(r"^[\s—–\-·:]+\s*", "", body).strip()
            if not label or not body:
                continue
            h = re.sub(r"\s*\n\s*", " ", serialize(d)).strip()
            h = re.sub(r"\s{2,}", " ", h)
            items.append({"label": label, "text": body, "h": h})
        if items:
            return title, items
    return "", []


def parse_file(path: Path) -> dict:
    md = re.search(r"(\d{4}-\d{2}-\d{2})", path.name)
    date = md.group(1)
    soup = BeautifulSoup(path.read_text(encoding="utf-8"), "lxml")

    title_tag = soup.find("title")
    page_title = clean(title_tag.get_text()) if title_tag else ""

    # 헤더 카드 (제목/기준일)
    header_title = ""
    as_of = ""
    for td in soup.find_all("td"):
        st = td.get("style", "")
        if "linear-gradient" in st or ("border-radius:16px" in st):
            txt = text_of(td)
            if "BRIEF" in txt.upper() or "PREVIEW" in txt.upper() or "MORNING" in txt.upper():
                lines = [ln for ln in txt.split("\n") if ln]
                if len(lines) >= 2:
                    header_title = lines[1]
                for ln in lines:
                    if "작성" in ln and "KST" in ln:
                        as_of = ln
                break

    summary = {"headline_h": "", "tags": [], "bullets": []}
    sections = []
    for td in soup.find_all("td"):
        txt = text_of(td)
        if not (is_card(td) or txt.strip().startswith("📌")):
            continue
        if txt.startswith("📌"):
            lab, hl, tags, bullets, summary_h = parse_summary(td)
            summary = {"label": lab, "headline_h": hl, "tags": tags, "bullets": bullets, "summary_h": summary_h}
            continue
        no, title = card_title(td)
        if no is None:
            continue
        clone = BeautifulSoup(str(td), "lxml").find("td")
        tdiv = None
        for div in clone.find_all("div", recursive=False):
            if div.find("span", string=re.compile(r"^\s*" + no + r"\s*$")):
                tdiv = div
                break
        if tdiv is not None:
            tdiv.decompose()
        blocks = walk_blocks(clone)
        sections.append({"no": no, "title": title, "kind": kind_of(no, title, blocks), "blocks": blocks})

    # 구조화 데이터 추출
    indices = stocks = calendar = top3 = None
    for sec in sections:
        for b in sec["blocks"]:
            if b["t"] != "table":
                continue
            if indices is None:
                indices = parse_indices(b["table"])
            if stocks is None:
                stocks = parse_stocks(b["table"])
            if calendar is None:
                calendar = parse_calendar(b["table"])
        if sec["kind"] == "top3" and top3 is None:
            top3 = parse_top3(sec["blocks"])
        sec["table_parsed"] = True

    dt = datetime.strptime(date, "%Y-%m-%d")
    data = {
        "date": date,
        "weekday": WEEKDAYS[dt.weekday()],
        "label": f"{dt.month}/{dt.day}",
        "title": header_title or page_title,
        "page_title": page_title,
        "as_of": as_of,
        "headline_h": summary.get("headline_h", ""),
        "summary_h": summary.get("summary_h", ""),
        "tags": summary.get("tags", []),
        "bullets": summary.get("bullets", []),
        "indices": indices,
        "stocks": stocks,
        "calendar": calendar,
        "top3": top3,
        "sections": sections,
        "source": f"downloads/{path.name}",
    }
    flow_title, flow_items = parse_market_flow(soup)
    if flow_items:
        data["market_flow_title"] = flow_title
        data["market_flow"] = flow_items
    return data


# ---------------------------------------------------------------- analysis helpers
def strip_tags(h: str) -> str:
    return re.sub(r"<[^>]+>", "", h or "")


def plain(h: str) -> str:
    soup = BeautifulSoup(h or "", "lxml")
    for br in soup.find_all("br"):
        br.replace_with("\n")
    return clean(soup.get_text(""))


def build_summary_text(d: dict) -> str:
    """'전체 요약 복사' 버튼용 텍스트."""
    lines = [f"🌅 {d['date']}({d['weekday']}) 데일리 시황", ""]
    if d.get("headline_h"):
        lines += [plain(d["headline_h"]), ""]
    elif d.get("summary_h"):
        lines += [plain(d["summary_h"]), ""]
    if d.get("tags"):
        lines += [" ".join(d["tags"]), ""]
    if d.get("bullets"):
        for b in d["bullets"]:
            lines.append(plain(b))
        lines.append("")
    if d.get("market_flow"):
        lines.append(d.get("market_flow_title") or "간밤 미 증시 마감 시황 · 핵심 흐름")
        for it in d["market_flow"]:
            lines.append(f"· {it.get('label', '')} — {it.get('text', '')}")
        lines.append("")
    if d.get("indices"):
        for r in d["indices"]["rows"]:
            lines.append(f"· {r['name']}: {r['close']} ({r['d1']})")
        lines.append("")
    if d.get("top3"):
        lines.append("오늘의 관심 종목")
        for t in d["top3"]:
            meta = " · ".join(x for x in (t.get("close") or "", ("시총 " + t["mcap"]) if t.get("mcap") else "") if x)
            lines.append(f"{t['no']}. {t['head']}" + (f" ({meta})" if meta else ""))
    return "\n".join(lines).strip()


def build_script(d: dict) -> str:
    """30초 멘트 추출."""
    for sec in d["sections"]:
        if sec["kind"] != "korea":
            continue
        blocks = sec["blocks"]
        for i, b in enumerate(blocks):
            h = b.get("h", "") or b.get("label", "")
            if b["t"] == "panel" and "30초" in b.get("label", ""):
                parts = [plain(x.get("h", "")) for x in b["blocks"] if x["t"] == "p"]
                parts = [p for p in parts if p and "30초" not in p]
                if parts:
                    return " ".join(parts)
            if b["t"] == "p" and "30초" in h:
                if i + 1 < len(blocks) and blocks[i + 1]["t"] == "p":
                    return plain(blocks[i + 1]["h"])
    return ""


def collect_themes(d: dict):
    themes = []

    def scan(blocks):
        for b in blocks:
            if b["t"] == "chips":
                for it in b["items"]:
                    if it not in themes:
                        themes.append(it)
            elif b["t"] == "panel":
                scan(b["blocks"])

    for sec in d["sections"]:
        scan(sec["blocks"])
    return themes


def extract_tape(d: dict):
    """상단 마켓 테이프: 원문 텍스트에서 검증 가능한 수치만 정규식으로 뽑는다."""
    chunks = []
    for sec in d["sections"]:
        if sec["kind"] not in ("indices", "macro"):
            continue
        for b in sec["blocks"]:
            if b["t"] == "p":
                chunks.append(plain(b.get("h", "")))
            elif b["t"] == "table":
                for r in b["table"]["rows"]:
                    chunks.append(" ".join(c["t"] for c in r["cells"]))
            elif b["t"] == "panel":
                for x in b["blocks"]:
                    if x["t"] == "p":
                        chunks.append(plain(x.get("h", "")))
    text = "\n".join(chunks)
    text = text.replace("\n", " ")

    specs = [
        ("미 10년물", r"미\s*10년물?\s*([0-9]+\.[0-9]+%)"),
        ("미 2년물", r"미\s*2년물?\s*([0-9]+\.[0-9]+%)"),
        ("VIX", r"VIX\s*([0-9]+\.[0-9]+)"),
        ("DXY", r"DXY\s*([0-9]+\.[0-9]+)"),
        ("원/달러", r"(?:서울|원/달러)[^0-9]{0,20}(1,?[0-9]{3}\.[0-9]{2})"),
        ("KOSPI 야간선물", r"야간선물?\s*(?:<|\()?\s*([+\-]?[0-9]+\.[0-9]+%)"),
        ("WTI", r"WTI\s*\$?([0-9]+\.[0-9]+)"),
    ]
    tape = []
    for label, pat in specs:
        m = re.search(pat, text)
        if not m:
            continue
        val = m.group(1)
        tone = ""
        if val.startswith("+"):
            tone = "up"
        elif val.startswith("-"):
            tone = "down"
        tape.append({"label": label, "value": val, "tone": tone})
    return tape


def extract_tape_wrap(d):
    return extract_tape(d)


# ---------------------------------------------------------------- insights merge
def load_insights(out_dir: Path):
    res = {}
    idir = out_dir / "insights"
    if not idir.exists():
        return res
    for f in sorted(idir.glob("*.json")):
        try:
            obj = json.loads(f.read_text(encoding="utf-8"))
            res[obj["date"]] = obj
        except Exception as e:  # noqa: BLE001
            print(f"[warn] insight load failed {f}: {e}", file=sys.stderr)
    return res


# ---------------------------------------------------------------- main
def pick_sources(src: Path):
    """날짜별로 가장 최신/완성본 HTML 한 개를 고른다."""
    candidates = {}
    for f in src.glob("morning-briefing-card-*.html"):
        m = re.match(r"morning-briefing-card-(\d{4}-\d{2}-\d{2})(-v(\d+))?\.html$", f.name)
        if not m:
            continue
        date, ver = m.group(1), int(m.group(3) or 1)
        if date not in candidates or ver > candidates[date][0]:
            candidates[date] = (ver, f)
    return {d: v[1] for d, v in sorted(candidates.items())}


def load_banned():
    if not BANNED_FILE.exists():
        return []
    terms = []
    for line in BANNED_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            terms.append(line)
    return terms


BANNED = load_banned()


def lint(text: str, where: str):
    probe = text
    for comp in ALLOW_COMPOUNDS:
        probe = probe.replace(comp, "")
    hits = [w for w in BANNED if w in probe]
    return hits


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default=str(DEFAULT_SRC))
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    ap.add_argument("--date", default=None)
    args = ap.parse_args(argv)

    src = Path(args.src)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    sources = pick_sources(src)
    if args.date:
        sources = {k: v for k, v in sources.items() if k == args.date}
    if not sources:
        print("[fail] 파싱할 morning-briefing-card-*.html 이 없습니다.", file=sys.stderr)
        return 1

    insights = load_insights(out)
    index = []
    errors = []

    for date, path in sources.items():
        try:
            d = parse_file(path)
        except Exception as e:  # noqa: BLE001
            errors.append(f"{date}: {e}")
            print(f"[fail] {date} parse error: {e}", file=sys.stderr)
            continue

        d["script30"] = build_script(d)
        d["themes"] = collect_themes(d)
        d["tape"] = extract_tape(d)
        d["summary_text"] = build_summary_text(d)
        ins = insights.get(date)
        if ins:
            d["insight"] = ins

        blob = json.dumps(d, ensure_ascii=False)
        banned = lint(blob, date)
        if banned:
            errors.append(f"{date}: 금지어 발견 {banned}")
            print(f"[fail] {date} 금지어 발견: {banned}", file=sys.stderr)
            continue

        (out / f"{date}.json").write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
        index.append(
            {
                "date": date,
                "weekday": d["weekday"],
                "label": d["label"],
                "title": d["title"],
                "headline": plain(d.get("headline_h") or d.get("summary_h", ""))[:160],
                "tags": d["tags"][:6],
                "has_insight": bool(ins),
            }
        )
        print(
            f"[ok] {date}  sections={len(d['sections'])}  indices={len((d.get('indices') or {}).get('rows', []))}"
            f"  stocks={len((d.get('stocks') or {}).get('items', []))}  top3={len(d.get('top3') or [])}"
            f"  calendar={len((d.get('calendar') or {}).get('items', []))}  script={bool(d['script30'])}"
        )

    index.sort(key=lambda x: x["date"])
    idx = {
        "generated_at": datetime.now(KST).isoformat(timespec="seconds"),
        "count": len(index),
        "latest": index[-1]["date"] if index else None,
        "dates": index,
    }
    (out / "index.json").write_text(json.dumps(idx, ensure_ascii=False, indent=1), encoding="utf-8")

    if errors:
        print("[warn] errors:\n - " + "\n - ".join(errors), file=sys.stderr)
    print(f"[done] {len(index)}개 날짜 → {out}/index.json")
    return 0 if index else 1


if __name__ == "__main__":
    raise SystemExit(main())
