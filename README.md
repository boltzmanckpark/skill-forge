# SkillForge ⚒️

**에이전트 스킬(SKILL.md)의 원본은 GitHub에, 발견·다운로드·리뷰·의견은 한곳에서.**
`skills.sh` · `smithery.ai` · `skillsmp.com` 을 참고해 만든 커뮤니티형 Agent Skill 허브입니다.
외부 npm 패키지 0개(순수 HTML/CSS/ES Modules + Vercel Serverless Functions).

- 데모: `vercel deploy --temporary` 로 만든 임시 주소 (약 1시간 유효)
- 원본 데이터: GitHub Public API + `raw.githubusercontent.com`
- 실행: `node server.js` → http://localhost:8793

---

## 1. 무엇을 하는가

| 기능 | 내용 |
| --- | --- |
| 🔍 탐색 | 이름·설명·태그·작성자 검색, 카테고리 7종, 지원 에이전트 5종 필터, 5가지 정렬(추천·다운로드·GitHub 스타·최신·의견) |
| 📦 상세 | SKILL.md frontmatter 카드 + Markdown 본문 렌더, 저장소 파일 트리(클릭 미리보기), 설치 명령 복사 |
| ⬇ 다운로드 | `SKILL.md` 단건, 표준 `.zip` 번들(`{slug}/SKILL.md` + `README.md` + `install.sh`) — CRC32 포함 실제 ZIP |
| ⬆ 등록 | ① GitHub URL/`owner/repo` 실시간 임포트 ② 웹 에디터 작성 → 즉시 등록·`.zip`·PR/Issue 링크·`gh` 명령·PAT 직접 커밋 |
| 💬 커뮤니티 | 스킬별 의견·별점·추천, 라운지(스킬 요청/후기/프롬프트 팁) 글·댓글 |
| ⚙️ GitHub 백엔드 | `skills/{slug}/SKILL.md` 폴더 규격, GitHub Actions 인덱싱 워크플로(`skills-index.json`) 원클릭 복사, 저장소 연결 점검 |
| 🎨 UX | 다크/라이트, 390×844 모바일 대응, 1080×1350 공유 카드 PNG, 북마크·내 등록 보관함 |

## 2. 구조

```
public/
  index.html          # 5개 뷰(탐색·등록·라운지·백엔드·보관함)
  css/style.css       # 숯+잉걸불 테마, 다크/라이트
  js/
    app.js            # 부트·라우팅·테마
    explore.js        # 검색·필터·정렬·카드
    detail.js         # 상세 시트(SKILL.md·파일·설치·의견)
    upload.js         # 임포트 + 에디터 + GitHub 제출
    lounge.js         # 커뮤니티 라운지
    backend.js        # GitHub 저장소·워크플로 가이드
    library.js        # 보관함
    markdown.js       # GFM 서브셋 렌더러(이스케이프 후 파싱)
    sharecard.js      # 1080×1350 Canvas PNG
    store.js          # localStorage
    api.js            # 서버 API 래퍼
    state.js, util.js
api/
  skills.js           # GET 목록·상세(+live=1 실시간)
  import.js           # POST GitHub URL/owner/repo/raw → 파싱·검증
  readme.js           # 파일·트리·index·repo 메타 조회
  zip.js              # GET/POST 표준 ZIP 번들
lib/
  frontmatter.js      # YAML 서브셋 파서
  github.js           # GitHub API/raw 접근(캐시·한도 대응)
  catalog.js          # 스냅샷 조회·검색·정렬
  zip.js              # CRC32 + ZIP 바이너리 생성/판독
  bundle.js           # SKILL.md·README·install.sh 조립
  http.js
data/catalog.js       # 실제 GitHub에서 구운 카탈로그 스냅샷(35종)
scripts/
  build-catalog.js    # 스냅샷 재생성
  verify.js           # 단위·통합 검증 83건
  e2e.js              # 헤드리스 Chrome E2E 40건
```

## 3. 데이터 출처와 폴백

- **카탈로그**: `scripts/build-catalog.js` 가 실제 공개 저장소 7곳에서 repo 메타(스타·포크·라이선스·최근 푸시)와 `SKILL.md` 원문을 받아 `data/catalog.js` 로 굽습니다. 기준시각은 화면 배지에 표시됩니다.
- **상세**: `GET /api/skills?slug=…&live=1` 이 `raw.githubusercontent.com` 에서 원문을 다시 읽어 파싱합니다. 실패하면 스냅샷 본문으로 대체하고 배지에 `스냅샷` 으로 표시합니다.
- **임포트**: 주소를 받으면 GitHub에서 SKILL.md 를 실시간으로 읽어 파싱·검증합니다.
- 한도 대응: 익명 GitHub API 는 시간당 60회라, 메타 조회가 403/429 면 **원문(raw)만으로** 임포트·상세·다운로드를 계속하고 스타 수치는 `–` 로 표시합니다. `.zip` 번들은 원문을 우선 쓰고 실패 시 스냅샷으로 만듭니다(응답 헤더 `X-SkillForge-Source`).

## 4. 커뮤니티 데이터의 위치

이 허브에는 외부 DB가 없습니다. 추천·다운로드 횟수·의견·라운지 글·북마크·내 등록은 **이 브라우저의 `localStorage`** 에만 남고, 화면에도 그렇게 표시됩니다.
기본 라운지 글 5건은 기능을 보여 주기 위한 **예시**이며 `예시` 표시가 붙습니다. 보관함 탭의 `JSON으로 내보내기/가져오기` 로 백업·이전할 수 있습니다.

스킬 자체의 영속 저장소는 GitHub이며, `/api/import` 는 읽기만 합니다. PAT 직접 커밋은 브라우저가 `api.github.com` 과 직접 통신하고 토큰을 **서버로 보내지 않으며 저장하지도 않습니다**(입력 필드는 커밋 후 비워집니다).

## 5. API

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/api/skills` | 목록(+`q`·`category`·`agent`·`sort`), `facets`, `stats` |
| GET | `/api/skills?slug=docx&live=1` | 상세(원문 재조회) |
| POST | `/api/import` | `{url}` 또는 `{raw}`, `{validateOnly:true}` |
| GET | `/api/readme?mode=file\|tree\|index\|repo` | 원문·파일목록·`skills-index.json`·저장소 메타 |
| GET | `/api/zip?slug=docx[&format=md]` | ZIP 번들 / SKILL.md |
| POST | `/api/zip` | `{slug,name,skillMarkdown,files[]}` → ZIP |

## 6. 검증

```bash
node scripts/verify.js   # 83 통과 (파서·ZIP·카탈로그·API·프라이버시)
node scripts/e2e.js      # 40 통과 · screenshots/ 17장 (1920×1200, 390×844)
BASE_URL=https://… node scripts/e2e.js   # 라이브 검증
```

ZIP 은 자체 CRC32 검사 + `python3 -m zipfile` 무결성 검사를 통과합니다.

## 7. 개인정보

예시 데이터·문서·코드 어디에도 실명·생년월일·개인 이메일·전화번호를 넣지 않았고, `verify.js` 가 저장소 전체를 스캔해 확인합니다.
