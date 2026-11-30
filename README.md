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
| `_tools/mobile_sync.py` | `pack` · `push` · `inbox` (02 배치 [2-0m]·[4-c] 가 부른다, 담당 PC 는 `_config/mobile_sync.json`) |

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
접속 주소: `https://<GitHub계정>.github.io/<저장소>/`

## 폰에서 쓰기

1. 위 주소 접속 → 구글 로그인(본인 계정)
2. 처음 한 번 색인(약 6MB)을 받아 폰에 저장 — 이후엔 PC 가 새로 올렸을 때만 다시 받는다
3. 「설정」에서 Gemini API 키 입력(그 폰 브라우저에만 저장). AI 질문은 검색 상위 6건 발췌를 Gemini 로 보낸다(내부문서 포함 — 2026-11-30 사용자 결정)
4. 크롬 메뉴 → 「홈 화면에 추가」로 앱처럼 쓸 수 있다

## PC 쪽 점검

```powershell
python -X utf8 _tools/mobile_sync.py push --dry-run
python -X utf8 _tools/mobile_sync.py inbox --dry-run
Get-Content _logs/mobile_sync.log -Tail 5
```

로컬 시험(드라이브 없이): `wiki_mobile/_local` 이 `_logs/mobile_pack` 정션 → `http://localhost:8090/?local=1`
(`.claude/launch.json` 의 `mobile`). 로컬 모드의 등록은 그 브라우저 localStorage 에만 남는다.
