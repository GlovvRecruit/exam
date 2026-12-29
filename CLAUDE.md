# CLAUDE.md

이 파일은 Claude Code가 이 프로젝트에서 작업할 때 참고하는 컨텍스트 문서입니다.

## 프로젝트 개요

**Glovv Manager 시험 웹앱 (v3)** — Manager 응시자 10명 내외용 온라인 시험 시스템.

- **스택**: 순수 HTML/CSS/JS (프레임워크 없음) + Supabase (DB) + GitHub Pages (호스팅)
- **UI 언어**: 한국어
- **응시자 흐름**: `index.html`(시험 선택) → `exam-*.html`(이름 입력 후 응시) → 자동 제출
- **채점자 흐름**: `admin.html` → Supabase Auth 이메일 로그인 → 응시자 목록·자동채점 결과 확인 → 수동 가산점 입력
- **중복 응시 방지**: `(name, exam_date, exam_type)` UNIQUE 제약. 같은 사람이 다른 시험은 응시 가능.

## 시험 4종 구성 (각 100점 만점)

| 시험 | exam_type | 분량 | 시간 | 채점 방식 |
|---|---|---|---|---|
| 온보딩 | `onboarding` | 서술식 50문항 | **90분** | 키워드 자동 + 수동 가산점 |
| 세일즈 스크립트 | `sales` | 서술식 22문항 | **90분** | 키워드 자동 + 수동 가산점 |
| 피드백 미팅 | `feedback` | 서술식 13문항 | **30분** | 키워드 자동 + 수동 가산점 |
| 메타 광고 노하우 | `meta-ads` | 객관식 10 + 단답 10 + 서술 5 + 스토리라인 1 | **90분** | 객·단 자동 + 서·스토리 수동 |
| 플릭스 온라인 미팅 | `flixx` | **백지 1영역** (미팅 스크립트 + FAQ 통합) | **120분** | 키워드 자동 (자체 완결형) |

> 주의: `exam-feedback.html`만 30분이고 온보딩/메타광고는 90분.
> `exam-flixx.html`은 세일즈처럼 **백지(blank) 자체 완결형** — 페이지 안에 `FLIXX_ITEMS`와 채점 로직이 들어있고 제출 시 `auto_score`를 계산해 저장한다. `exam-data-flixx.js`는 admin 동적 로드 404 방지용으로만 남아있는 stale 파일(응시 페이지는 사용 안 함). 문항 수가 적어서 의도된 차이로 보이지만, 일괄 변경 작업 시 빼먹기 쉬움.

## 파일 구조

```
index.html                ← 시험 선택 메인
exam-onboarding.html      ← 온보딩 응시 페이지
exam-sales.html           ← 세일즈 응시 페이지
exam-feedback.html        ← 피드백 응시 페이지
exam-meta-ads.html        ← 메타광고 응시 페이지 (객·단·서·스토리)

rubrics.js                ← ★ 백지 시험(온보딩·세일즈·플릭스) 채점 기준 — 응시 페이지·admin 공유. 답안지 교체 시 여기 수정
exam-data-onboarding.js   ← (구) 온보딩 문항형 데이터 — 예전 q1.. 형식 응시 기록 채점 화면용
exam-data-sales.js        ← (구) 세일즈 문항형 데이터 — 위와 동일
exam-data-feedback.js     ← 피드백 문제 데이터
exam-data-meta-ads.js     ← 메타광고 문제 데이터 (MCQ/SHORT/ESSAY/STORYLINE)

admin.html                ← 채점 어드민 (4종 대응, 시험별 필터, Supabase Auth 로그인)
config.js                 ← Supabase URL / anon key / EXAM_DURATION_MIN (어드민 비번 X)
schema.sql                ← Supabase 테이블/RLS 생성 SQL (초기 1회)
rls-admin-auth.sql        ← admin auth용 RLS 정책 — schema.sql 후 수동 적용
references.sql            ← 정답 자료(답안지 원문) 테이블 + 비공개 Storage 버킷 — admin 「정답 자료 관리」용, 수동 적용
README.md                 ← 셋업 가이드 (응시자 안내용 아님)
```

데이터 파일은 IIFE로 감싸 `window.examDataOnboarding` 등으로 노출됨. 각 `exam-*.html`은 `<script src="exam-data-*.js">` 다음 인라인 스크립트에서 `_data = window.examDataXxx`로 받아 씀.

## DB 스키마 핵심

테이블 1개: `exam_attempts`. 답안은 jsonb 컬럼에 저장.

- `mcq_answers`, `short_answers`, `essay_answers` (jsonb) / `storyline_answer` (text)
- `auto_score` (자동) + `essay_score` + `storyline_score` (수동) = `total_score` (generated 컬럼). 모두 `numeric(6,2)` — 소수점 채점 가능 (예: 85.5). 운영 DB에 v3 초창기 `int`로 만들어진 게 있으면 schema.sql 하단 마이그레이션 블록 참고
- `essay_status`, `storyline_status`: `'pending'` → 채점 후 변경
- RLS (`rls-admin-auth.sql` 적용 후):
  - **anon**: INSERT / SELECT 가능. UPDATE는 `submitted_at IS NULL`일 때 + 답안/제출/auto_score/status 컬럼만 (essay_score · storyline_score · essay_grading · storyline_grading · graded_at 은 anon 차단)
  - **authenticated (어드민)**: 모든 row · 모든 컬럼
  - ⚠️ 알려진 한계: anon이 `auto_score`는 여전히 쓸 수 있음. exam-*.html이 client-side로 계산해서 제출 시 같이 보내는 구조 때문. 완전 차단하려면 server-side 채점(트리거/Edge Function) 필요. SQL 파일 상단 코멘트 참고

## 자주 수정하는 부분

### 1. 시험 시간 변경
각 `exam-*.html`의 인라인 `<script>` 상단에 **파일마다 따로** 선언됨:
```js
const EXAM_DURATION = 90;  // 분 단위, 0이면 시간 제한 없음
```
- `exam-onboarding.html:200`, `exam-sales.html:200`, `exam-feedback.html:200`, `exam-meta-ads.html:224`
- ⚠️ `config.js`의 `EXAM_DURATION_MIN`은 **사용되지 않음** (legacy). 여기 고쳐도 반영 안 됨.
- ⚠️ `exam-onboarding.html` 등에 `<b id="exam-duration-display">60분</b>` 같은 하드코딩 텍스트가 있지만 JS가 로드되면서 실제 값으로 덮어쓰므로 무시해도 됨.

### 2. 문제 추가/수정
- 객·단·서 문제: `exam-data-*.js`의 배열(`ESSAY_QUESTIONS`, `MCQ`, `SHORT`, `ESSAY` 등) 수정
- 서술식 키워드 채점: 문항의 `keywords: [[그룹1], [그룹2], ...]` 배열
  - 그룹 내부 = OR (동의어 묶음), 그룹 간 = AND
  - 매칭 비율 → 점수: 60%↑ 만점 / 50~60% 80% / 40~50% 60% / 30~40% 30% / 30%↓ 0점
- `points` 필드로 문항 배점 조정 (합계 100 유지)

### 3. Supabase 키 / 어드민 계정
- `config.js`에 있는 것: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `EXAM_DURATION_MIN`. **어드민 비번은 없음** — Supabase Auth로 대체됨.
- 어드민 계정 추가/삭제/리셋: Supabase Dashboard → **Authentication** → **Users**
- Email confirm 토글: Authentication → Providers → Email → "Confirm email"
- 비번 분실 시: 해당 User 삭제 후 재생성 또는 "Send password recovery"

### 4. 새 시험 종류 추가 시 체크리스트
1. `exam-data-신규.js` 작성 (`window.examData신규`로 노출)
2. `exam-신규.html` 작성 — 기존 파일 복사 후 `EXAM_TYPE`, `EXAM_DURATION`, `_data` 참조만 교체
3. `index.html`에 카드 추가
4. `admin.html`의 시험별 필터·렌더링에 `exam_type` 분기 추가
5. `schema.sql`의 `exam_type` 코멘트 갱신 (DB는 free-form text라 변경 불필요)

## 알아두면 좋은 동작

- **자동 저장**: 답안 입력 시 1.5초 디바운스로 Supabase update. 새로고침해도 답 안 날아감.
- **타이머 종료**: 시간 다 되면 자동 제출 (`submitted_at` 채워짐 → 이후 update 불가).
- **창 닫기 경고**: `beforeunload`로 막지만 답안은 이미 자동저장돼 있음.
- **무료 인프라**: Supabase free tier (500MB / 무제한 API), GitHub Pages. 응시자 10명 × 4종 = 40 row 수준.

## 작업 시 유의사항

- 응시 페이지 로직(`exam-*.html`의 인라인 `<script>`)은 4파일이 거의 동일한 구조라 한 곳 고치면 나머지도 함께 봐야 함.
- README.md는 약간 stale함 (시험 시간 30분으로 적혀있는 부분 등). 코드가 source of truth.

## 답안지 · 채점 기준 관리

- 채점 기준은 `rubrics.js` 한 곳. 응시 페이지(`exam-onboarding.html`, `exam-sales.html`)와 `admin.html`이 같이 로드한다.
- 기본 기준 출처 (2026-12-29): 온보딩 ← 「온보딩1. 진행」(26.12.02)+「온보딩2. 방어 스크립트」 / 세일즈 전화 ← 「세일즈2. 전화」 / 세일즈 미팅 ← 「세일즈1. 온라인 미팅」(26.11.20 버전)
- admin 「정답 자료 관리」: 슬롯별 PDF 교체(텍스트 추출 → `exam_references`, 원본 → Storage `exam-references`), 원본/텍스트/채점기준 CSV 다운로드, 새 원문에 없는 채점 항목 표시.
- 백지 시험(온보딩·세일즈·플릭스)은 답안지를 교체하면 AI(Edge Function `generate-rubric`)가 바뀐 채점 항목 초안을 만들고, admin 에서 「적용」을 누르면 `exam_rubrics` 표에 저장돼 다음 응시부터 쓰인다. 저장된 점수는 바뀌지 않는다.
- ⚠️ `exam_rubrics` 에 행이 있는 영역은 `rubrics.js` 를 고쳐도 반영되지 않는다(표가 우선). `rubrics.js` 로 돌아가려면 그 행을 지운다.
- 설치(1회): `rubrics.sql` 실행 → Edge Function `generate-rubric` 배포(`supabase/functions/generate-rubric/index.ts`) → 시크릿 `ANTHROPIC_API_KEY`. Authentication 의 신규 가입(Allow new users to sign up)은 꺼 둘 것 — 로그인 사용자 = 어드민 권한이다.
- 원문 PDF에 내부 계정·비밀번호가 있으므로 `rubrics.js`(공개 저장소)에 절대 넣지 말 것.
- 한국어 UI라 변수명·문자열에 한글 다수 포함. 인코딩 UTF-8 유지.
