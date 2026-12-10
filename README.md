# 폰용 OKF 지식위키 — 설정·배포 안내

<!-- eg:skip: 조작 매뉴얼 — 주장하는 문서가 아님 -->

기존 조회 홈페이지(`wiki_portal/`, PC 8080)와 별개의 폰 전용 화면이다. 데이터는 본인 구글 드라이브(비공개)에서만 읽는다.
배경·범위: `docs/intents/2026-11-30-안드로이드폰-조회홈페이지.md`

## 구조

| 위치 | 내용 |
|---|---|
| `wiki_mobile/` | 화면(정적 HTML/JS). GitHub Pages 로 배포. 데이터·키 없음 |
| `gdrive:OKF_mobile/okf_index.json.gz` | 색인(정본 전체 — 제목·요약·스니펫·태그·관련문서, 약 6MB) |
| `gdrive:OKF_mobile/shards/sNNNN.json.gz` | 본문 묶음 4,096개(문서를 열 때 그 묶음만 받는다) |
| `gdrive:OKF_mobile_inbox/` | 폰이 만든 등록 폴더. PC 가 들여오면 `done/` 으로 옮긴다 |
| `_tools/mobile_sync.py` | `pack` · `push` · `inbox` (inbox 는 02 배치 [2-0m], push 는 `refresh.py` 끝·포털 감시기 색인 뒤에 자동, 담당 PC 는 `_config/mobile_sync.json`) |

## 1회 설정 — Google Cloud OAuth 클라이언트 (사용자가 직접)

1. https://console.cloud.google.com 에서 새 프로젝트(예: `okf-mobile`)
2. **API 및 서비스 → 라이브러리 → Google Drive API → 사용**
3. **OAuth 동의 화면**: 사용자 유형 「외부」, 앱 이름 `OKF 지식위키`, 게시 상태는 **테스트** 그대로 → 테스트 사용자에 본인 구글 계정 추가
   - 범위: `.../auth/drive.readonly`, `.../auth/drive.file`
4. **사용자 인증 정보 → OAuth 클라이언트 ID → 웹 애플리케이션**
   - 승인된 JavaScript 원본: `https://<GitHub계정>.github.io` , `http://localhost:8090`
5. 만든 클라이언트 ID 를 `wiki_mobile/config.js` 의 `clientId` 에 넣는다(비밀 값 아님)

테스트 상태 앱이라 첫 로그인 때 「Google 에서 확인하지 않은 앱」 경고가 한 번 나온다 → 고급 → 계속.

## 배포 — GitHub Pages

`wiki_mobile/` 안의 파일(`_local` 제외)을 별도 저장소 루트에 올리고 Settings → Pages → `main` 브랜치 루트.
화면을 고친 뒤 배포: `python -X utf8 _tools/deploy_mobile.py -m "<커밋 메시지>"` (`--dry-run` 은 바뀐 파일만 본다). 반영 1~2분.
배색·글꼴은 PC 포털(`wiki_portal/style.css`·`index.html` 색표)과 같다 — 한쪽을 바꾸면 다른 쪽도 맞출 것. 아이콘은 포털 로고(`logo.svg` = `wiki_portal/assets/favicon.svg` 사본)에서 만든 PNG.
접속 주소: `https://<GitHub계정>.github.io/<저장소>/`

## 폰에서 쓰기

1. 위 주소 접속 → 구글 로그인(본인 계정)
2. 처음 한 번 색인(약 6MB)을 받아 폰에 저장 — 이후엔 PC 가 새로 올렸을 때만 다시 받는다
3. 「설정」에서 Gemini API 키 입력(그 폰 브라우저에만 저장). AI 질문은 문서마다 「AI에게 묻기」 단추로 한다 — 포털 「AI 연계 분석」 형식 프롬프트(이 문서 요약·본문 6천 자 + 관련 문서 요약 3건)를 미리 채워 Gemini 로 보내거나 복사해 다른 LLM 에 붙여 넣는다(내부문서 포함·경고 문구 — 2026-12-07 사용자 결정). 화면 위 검색(돋보기)·설정(조절 막대) 아이콘, 등록·내 등록은 설정 안에 있다. 첫 화면은 한 줄 통계 → 검색 → 분야 칸 → 최근 문서(12-08), 분야 칸은 `#/cat/<분야>` 로 열려 뒤로 버튼으로 돌아온다
4. 도식(12-08): 본문 ```mermaid 블록은 그림으로, mindmap 은 세로 접기 목록으로 보인다(Mermaid 는 그 문서를 열 때만 CDN 에서 받음, 오프라인이면 코드로). PC 포털이 만들어 둔 마인드맵·도식화(`_diagram_cache.json`)·archify SVG(`_archify/`)는 색인 `diagrams` 에 실려 문서 위 「🧠 마인드맵 · 🔀 도식 · 🏛️ 아키파이」 단추로 연다 — 폰은 새로 만들지 못하고 저장본만 본다(PC 에서 만든 뒤 다음 push 때 반영)
5. 책장(12-10): 「도서분석」은 문서 목록 대신 책 단위로 보인다 — 책 카드(가진 자료: 요약·한눈에 보기·마인드맵·장별·Q&A·원문) → 책 한 권 화면(개요 · 구조 · 장별 · 깊이). 책 묶음은 색인 행 13(책 이름 = frontmatter `project`, 원문은 `_book_ledger.json` 원천 파일 이름으로 연결, 띄어쓰기만 다른 이름은 한 책)과 `books`(저자). 없는 자료의 탭은 숨는다
6. 크롬 메뉴 → 「앱 설치」(또는 「홈 화면에 추가」) — 아이콘으로 바로 열린다. 로그인은 그 폰에 남고, 1시간 지나면 「계속하기」 한 번

## PC 쪽 점검

```powershell
python -X utf8 _tools/mobile_sync.py push --dry-run
python -X utf8 _tools/mobile_sync.py inbox --dry-run
Get-Content _logs/mobile_sync.log -Tail 5
```

로컬 시험(드라이브 없이): `wiki_mobile/_local` 이 `_logs/mobile_pack` 정션 → `http://localhost:8090/?local=1`
(`.claude/launch.json` 의 `mobile`). 로컬 모드의 등록은 그 브라우저 localStorage 에만 남는다.
