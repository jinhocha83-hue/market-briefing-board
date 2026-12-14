# 🌅 데일리 글로벌 & 국내 시황 보드

매일 아침 발송하는 시황 메일을 웹 보드로 옮긴 페이지입니다. 메일에는 담기 어려운 커브·수급·ETF 비교와
30초 고객 멘트 복사와 보드 전체 이미지 캡처(공유·저장) 기능을 더했고, 화면 하단 독에서 다른 보드로 바로 이동할 수 있습니다.

- **주소**: https://jinhocha83-hue.github.io/market-briefing-board/
- **기준일**: 아카이브 2026-12-02 ~ 2026-12-15 (총 12일)
- **데이터 원본**: `downloads/morning-briefing-card-YYYY-MM-DD.html`

## 화면 구성

| 영역 | 내용 |
| --- | --- |
| 상단 바 | 보드 제목 · 기준일 · 최근 날짜 칩 + 전체 날짜 선택 · `🔗 링크 복사` `📸 전체 캡처` `📄 1장 PDF` `📋 전체 요약` |
| 마켓 테이프 | 미 10년/2년 금리, VIX, DXY, 원/달러, WTI |
| 히어로 | 핵심 헤드라인 · 해시태그 · 오늘의 체크포인트 3줄 |
| 01 지수 | 글로벌·한국 지수 KPI (1D / 12월 / YTD) + 수급·금리·야간선물 요약 |
| 02 매크로 | (12/09) 생산성·비용·수요 지표 카드, 미 국채 커브, 주체별 순매수, 야간선물·환율, 포지셔닝 메모 + 메일 본문 |
| 03 섹터·종목 | 종목·티커 검색, 섹터 필터, ±10% 배지 강조, 섹터별 등락 사유 |
| 04 TOP 3 | 오늘의 관심 종목 3선 + 국내 ETF·자산관리 관점 |
| 05 한국·ETF | 국내 수급 해석, 30초 고객 멘트(복사 버튼), 체크 테마 |
| 06 일정 | 금주 경제지표·실적 캘린더 (KST), 오늘 밤·내일 새벽 강조 |
| 하단 독 | 시황 보드 · 서학개미 TOP10 · ETF 개인순매수 · 커버드콜 · 머니마켓·채권 · 발행어음 · 전체 허브 |

`📸 전체 캡처`는 상단 바·하단 독을 걷어낸 현재 날짜 보드 전체를 html2canvas(2배율)로 PNG 캡처합니다. 모바일은 OS 공유 시트(카카오톡 등), PC는 `briefing-YYYY-MM-DD.png` 다운로드로 저장됩니다. 카카오톡·네이버 등 인앱 브라우저에서는 공유·다운로드가 막히므로 전체 화면 미리보기 모달(이미지 길게 눌러 저장 안내)로 폴백하고, 카카오톡에서는 `🌐 외부 브라우저로 열기` 버튼도 함께 제공합니다.

`📄 1장 PDF`는 그날 시황의 핵심만 추린 **A4 세로 1장** 리포트를 PDF로 만듭니다(`assets/report-pdf.js`).
794×1123px(96dpi A4 비율) 오프스크린 DOM을 증권사 데일리 리포트 스타일로 그린 뒤 html2canvas(2배율) → jsPDF로 변환하고
`데일리_시황_리포트_YYYY-MM-DD.pdf`로 내려받습니다. 내용은 ① 헤더(기준일·작성시각) ② 핵심 요약(헤드라인 + 체크포인트 3)
③ 핵심 지표 12종(다우·나스닥·S&P500·필반·KOSPI·KOSDAQ·원/달러·미10년·VIX·WTI·BTC·DXY) ④ 섹터 8개(등락 폭 순, 대표 종목 3~4개)
⑤ 관심 종목 TOP 3 ⑥ 30초 멘트·체크 테마·금주 일정 4~5 ⑦ 출처·투자권유 아님. 글이 길면 글자 크기를 1.16→0.82배로 자동
줄여 **항상 1페이지**에 담고, 인앱 브라우저는 저장 모달로 폴백합니다. (미니앱 `아침 시황 브리핑`은 같은 구성을 백엔드
`api/pdf`에서 reportlab으로 생성합니다.)

## 데이터 파이프라인

```bash
# 1) 아침 시황 메일 HTML이 downloads/ 에 생성된 뒤
python3 scripts/build_briefings.py

# 특정 날짜만 갱신
python3 scripts/build_briefings.py --date 2026-12-09

# 다른 경로의 원본을 쓸 때
python3 scripts/build_briefings.py --src ~/Downloads --out data
```

- `scripts/build_briefings.py`가 메일 HTML의 카드(01~08)를 파싱해 `data/YYYY-MM-DD.json`과
  `data/index.json`을 다시 씁니다. 날짜별로 `-v3`처럼 버전 파일이 있으면 가장 높은 버전을 씁니다.
- 메일보다 깊은 내용(커브·수급·ETF 스냅샷 등)은 `data/insights/YYYY-MM-DD.json`에 두면
  해당 날짜의 섹션에 `BOARD INSIGHT` 블록으로 끼워집니다. 없으면 메일 본문만으로 렌더링됩니다.
- 파서는 원문에 있는 수치·문구만 구조화합니다. 계산이 필요한 값(스프레드, 합계 등)은
  인사이트 파일에 근거와 함께 직접 적습니다.

### 대외 공유 규칙

- 대외 공유 금지어 목록은 저장소에 올리지 않고 `scripts/banned_terms.txt`(로컬 전용)에서 읽습니다.
  목록에 있는 단어가 데이터에 들어가면 빌드가 실패합니다. `상무장관`(미 상무부 직위)은 예외입니다.
- 투자권유·단정 표현 대신 "점검", "변수", "참고"로 씁니다. 모든 화면 하단에 투자 참고용 안내가 있습니다.

## 로컬 미리보기

```bash
python3 -m http.server 8137
# http://127.0.0.1:8137/index.html
```

`file://`로 열면 `fetch()`가 막히므로 반드시 서버로 엽니다.

## 배포

GitHub Pages(`main` 브랜치 루트) 정적 호스팅. 별도 빌드 없이 HTML/CSS/JS/JSON만 올리면 됩니다.

```
index.html
assets/styles.css, assets/app.js
data/index.json, data/YYYY-MM-DD.json, data/insights/*.json
scripts/build_briefings.py, scripts/verify_ui.py, scripts/check_dates.py
```

## 검증

```bash
python3 scripts/verify_ui.py   # 데스크톱/모바일 렌더·콘솔 오류·복사·필터·스크린샷
python3 scripts/check_dates.py # 전 날짜 순회 렌더 점검
```

두 스크립트는 로컬 서버(8137)가 떠 있는 상태에서 실행합니다.
