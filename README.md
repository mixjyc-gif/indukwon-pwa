# 일광읍 대시보드 (Ilgwang Dashboard)

부산광역시 기장군 일광읍(35.2639, 129.2323) 생활 정보를 한 화면에 모은 **모바일 우선 PWA**입니다.
서버·빌드 도구 없이 정적 파일만으로 동작하며, GitHub Pages에 그대로 올려 쓸 수 있습니다.

- 기준 지역: 부산광역시 기장군 일광읍 — 기상청 단기예보 격자 nx 101, ny 78 / 에어코리아 `sidoName=부산`, 측정소 기장읍
- 날씨·미세먼지: Open-Meteo (키 불필요) / 공공데이터포털 키가 있으면 기상청 단기예보 + 에어코리아로 자동 전환
- 뉴스: Google 뉴스 한국어 RSS (rss2json → CORS 프록시 + XML 파싱 폴백), 주요·경제·기술·세계·스포츠
- 정부지원사업: 행정안전부 보조금24 OpenAPI (`api.odcloud.kr/api/gov24/v3/serviceList`)
- AI 비서: 사용자가 입력한 OpenAI API 키로 `chat/completions` 직접 호출, 현재 날씨·미세먼지·뉴스·지원사업과 기준 지역을 시스템 프롬프트에 자동 주입
- 추세 알림: PM2.5·PM10·일교차·강수확률 기준 초과 시 홈 상단 배지 + Service Worker 알림(하루 1회)
- 라이트/다크 자동 테마, `env(safe-area-inset-*)` safe-area 대응, 하단 5탭(홈·뉴스·지원사업·비서·설정)

## 파일 구성

| 파일 | 역할 |
| --- | --- |
| `index.html` | 앱 셸, 5개 뷰, 설정 화면 |
| `styles.css` | 모바일 우선 스타일, 다크 모드, safe-area |
| `app.js` | 데이터 연동·렌더링·알림·AI 비서 (ES2017 이하 문법), 기준 지역 상수 `LOCATION` |
| `sw.js` | 정적 자산 캐시(`ilgwang-pwa-v1.1.0`), `showNotification`, 알림 클릭 처리 |
| `manifest.webmanifest` | PWA 설치 메타데이터 |
| `icon.svg` | 앱 아이콘 (any / maskable) |
| `.nojekyll` | GitHub Pages Jekyll 처리 비활성화 |

## 기준 지역 바꾸기

지역 관련 값은 `app.js` 상단에 모여 있습니다.

| 항목 | 위치 | 현재 값 |
| --- | --- | --- |
| 이름·좌표 | `app.js` `LOCATION` | `부산광역시 기장군 일광읍`, 35.2639 / 129.2323 |
| 기상청 격자 | `latLonToGrid(LOCATION.lat, LOCATION.lon)` 자동 계산 | nx 101, ny 78 |
| 에어코리아 | `loadAirKorea()` `sidoName` | `부산` |
| 에어코리아 측정소 우선순위 | `pickAirStation()` | 일광 → 기장 → 용수리 → 좌동 … |

좌표를 바꾸면 격자도 함께 계산되지만, 캐시된 화면이 남지 않도록 `sw.js`의 `CACHE_NAME` 버전을 함께 올려 주세요.

## GitHub Pages 배포

1. 이 저장소의 **Settings → Pages** 로 이동
2. **Build and deployment → Source: Deploy from a branch**
3. Branch: `main`, Folder: `/ (root)` 선택 후 **Save**
4. 1~2분 뒤 `https://mixjyc-gif.github.io/indukwon-pwa/` 접속
5. Android Chrome에서 메뉴 → **홈 화면에 추가** (알림은 홈 화면 앱으로 설치한 뒤 동작)

> 저장소 이름(`indukwon-pwa`)과 Pages 경로는 v1.0.0과 동일하게 유지합니다. `start_url`/`scope`가 상대 경로(`./`)라 그대로 동작합니다.
> 커스텀 도메인이 아니어도 HTTPS가 제공되므로 Service Worker와 알림을 쓸 수 있습니다.

## API 키 설정 (모두 선택)

| 키 | 발급처 | 없을 때 동작 |
| --- | --- | --- |
| 공공데이터포털 인증키 | [data.go.kr 15113968](https://www.data.go.kr/data/15113968/openapi.do) (자동 승인) | Open-Meteo 값 사용, 지원사업은 예시 카드 + 발급 안내 |
| OpenAI API 키 | platform.openai.com | AI 비서 비활성(설정 안내 표시) |

- 키는 **브라우저 `localStorage`에만** 저장되며 저장소·서버로 전송되지 않습니다.
- 설정 저장 키(`indukwon.settings.v1`)는 v1.0.0과 같아서, 이전에 저장한 키·설정·대화가 그대로 이어집니다.
- 설정 화면 입력은 `type="password"`, 저장 후에는 `sk-a••••••••1234` 형태로만 표시합니다.
- data.go.kr 인증키는 **Encoding/Decoding 어느 형식이든** 붙여넣으면 됩니다
  (값에 `%`가 있으면 그대로, 없으면 `encodeURIComponent`로 인코딩해 `serviceKey`에 전달).
- AI 비서의 API 사용료는 사용자의 OpenAI 계정으로 청구됩니다.

## 검증

`pwa-app-verify/` 의 스크립트로 아래 항목을 실제 실행해 확인했습니다.

| 검사 | 스크립트 | 결과 |
| --- | --- | --- |
| ES2017 이하 문법/API (app.js, sw.js) | `check_es2017.py` | 통과 |
| HTML id ↔ JS 참조 대조 | `check_ids.py` | 누락 0건 |
| CSS 파싱 오류·`[hidden]` 규칙 | `check_css.py` | 오류 0건 |
| 실제 API 응답 필드 매핑 (live 호출) | `check_api_fields.py` | 통과 |
| 로직 단위 테스트 (quickjs 실행) | `run_app_tests.py` | 통과 |
| 화면 렌더링 테스트 (가짜 DOM + 픽스처) | `run_ui_tests.py` | 통과 |
| 파일 구성·비밀키 미포함·PWA 요소 | `check_pwa.py` | 통과 |

## 알려진 제약

- 공공데이터포털·에어코리아 실데이터는 인증키가 있어야 호출되므로, 키 없이 검증 가능한 범위(응답 스키마·오류 형식)까지만 자동 검증했습니다.
- 일광읍에는 에어코리아 측정소가 없어, 가장 가까운 **기장읍** 측정소(기장초등학교 옥상, 약 5km) 값을 표시합니다. 인증키가 없으면 Open-Meteo 좌표 기반 값을 사용합니다.
- 보조금24 API는 서버 측 `cond[...]` 필터가 신뢰할 수 없어, 최근 300건을 받아 브라우저에서 필터링합니다. 지역 사업은 검색어(예: `기장`)로 좁혀 볼 수 있습니다.
- 뉴스 원문 XML 폴백은 공개 CORS 프록시 상태에 따라 실패할 수 있습니다(1차 경로 rss2json 사용).
- 이 앱은 정보 표시용이며, 지원사업 신청 전 공고 원문 확인이 필요합니다.

## 변경 이력

- **v1.1.0 (2026-12-05)** — 기준 지역을 인덕원(경기 안양)에서 부산광역시 기장군 일광읍으로 변경. 기상청 격자 101/78, 에어코리아 `부산`·기장읍 측정소, 화면 문구·매니페스트·AI 비서 프롬프트 반영, 서비스 워커 캐시 `ilgwang-pwa-v1.1.0`으로 갱신.
- **v1.0.0 (2026-12-04)** — 최초 버전.
