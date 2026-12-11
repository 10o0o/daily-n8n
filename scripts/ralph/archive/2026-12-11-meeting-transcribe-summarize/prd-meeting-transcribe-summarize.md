# PRD: 긴 회의 녹음 자동 전사·요약 n8n 워크플로우 (`02-meeting-transcribe-summarize`)

## 1. 개요

15분에서 1시간 이상에 이르는 실제 업무 회의 녹음 파일을 Google Drive `회의_녹음/inbox/` 폴더에 업로드하면, 로컬·운영 `daily-n8n` 스택의 순수 n8n 워크플로우가 이를 자동으로 감지·처리하여 **화자 익명화 및 PII 마스킹이 적용된 통합 마크다운 회의록**을 `outputs/` 폴더에 저장하고 원본 녹음을 `processed/` 폴더로 이동하는 자동화 파이프라인을 구축합니다.

기존 커뮤니티 템플릿(단일 동기 호출 + 인라인 바이너리 전달 + 단순 폴링)은 1시간 이상 장시간 업무 녹음에서 다음 네 가지 장애를 일으킵니다.
1. 대용량 오디오 인라인(Base64) 전달로 인한 n8n 메모리 급증 및 요청 크기 초과
2. 동기 HTTP 요청 타임아웃(60초+) 및 장시간 단일 전사 시 출력 잘림·반복 루프
3. 처리 소요 시간(수 분) 중 다음 폴링이 동일 파일을 재수집하거나 재업로드 파일을 중복 과금하는 멱등성 부재
4. Gemini Files API(기본 48시간)·Interactions API(Paid 기본 55일)·n8n 실행 로그(30일)에 민감 회의 데이터 잔류

본 PRD는 추가 Docker 컨테이너(`ffmpeg` 워커 등) 없이 기존 `n8n:3.4.5` + `n8n-runners:3.4.5` 및 기존 등록 Credential(`Google Drive account`, `Gemini API Key`, `Discord Webhook account`)만을 활용해 **최신 Gemini REST API(Files API + Interactions API `background: true`, 2026-12 공식 스펙 기준)** 기반의 2단계 모델 분리(`gemini-4-hydrogen` → `gemini-4-neon`), 결정론적 프라이버시 마스킹, Drive 상태 폴더 + `md5Checksum` 기반 멱등성 파이프라인을 정의합니다.

---

## 2. 목표

- **무중단 장시간 처리**: 15분~1시간 이상(최대 2GB, 최대 9.5시간 입력 지원) 오디오 파일을 HTTP 타임아웃이나 전사 잘림 없이 끝까지 전사·요약한다.
- **2단계 모델 분리**: Step 1 전사는 `gemini-4-hydrogen` (`thinking_level: "low"`, Long Decode 지원), Step 2 요약·구조화는 `gemini-4-neon` (`thinking_level: "medium"`, Structured JSON Output)으로 역할을 분리해 품질과 비용(1시간 기준 약 USD 0.45~0.50, Paid Tier 전제)을 최적화한다.
- **다층 프라이버시 보호**: 화자 익명화(`화자 A/B/...`), Step 1→Step 2 사이 결정론적 정규식 PII 마스킹 + 선택적 커스텀 치환 사전(`masking-rules.json`), Gemini 업로드 파일·Interaction 레코드 즉시 `DELETE`, n8n 성공 실행 본문 미저장(`saveDataSuccessExecution: "none"`)을 적용한다.
- **완전한 멱등성 및 상태 가시화**: `inbox/` → `processing/` 선점 이동 → 성공 시 `processed/` / 실패 시 `failed/` 상태 머신과 `md5Checksum` ↔ `outputs/` `appProperties(sourceMd5)` 대조로 동시 폴링 및 재업로드 중복 처리를 원천 차단한다.
- **기존 인프라·GitOps 호환**: 추가 컨테이너·추가 DB Credential 없이 기존 `npm run check` (`lint:repo` + `test`) 및 `wf:push-local` / `wf:diff` / `wf:deploy` 파이프라인에 완벽히 호환되도록 구성한다.

---

## 3. 사용자 스토리

### US-001: 오디오 수집 필터·중복 검사(멱등성) 모듈 및 Drive 상태 폴더 구성
**Tier:** standard
**Description:** 사용자로서 `inbox/`에 업로드된 회의 녹음 중 업로드가 완료된 오디오 파일만 안전하게 1건씩 선점하고, 이미 처리된 동일 파일의 재업로드는 AI 과금 없이 자동 스킵하고 싶다.

**Acceptance Criteria:**
- [ ] Google Drive `회의_녹음` (`1fLuUdVGyAmhUF5bBZJbMiGr5uxlVO0PS`) 하위 폴더 계약(`inbox/`, `processing/`, `outputs/`, `processed/`, `failed/`)과 폴더 ID 환경변수/설정 오버라이드 구조를 정의한다 (`processing/`, `failed/` 미존재 시 자동 생성 또는 1회 준비 스크립트 제공).
- [ ] 순수 ESM 모듈에서 `inbox/` 목록 필터링 로직을 구현한다:
  - 지원 오디오 MIME(`audio/*`) 및 확장자(`.mp3`, `.m4a`, `.wav`, `.ogg`, `.flac`, `.aac`, `.webm`)만 허용
  - `modifiedTime`이 현재 시각 기준 60초(설정 가능) 미만인 업로드 진행 중 파일 제외
  - 조건을 만족하는 파일 중 `modifiedTime` 오름차순으로 가장 오래된 **1건만 선택**
- [ ] `outputs/` 기존 파일 목록의 `appProperties`(`sourceMd5`, `sourceFileId`)와 대상 파일의 `md5Checksum`·`id`를 대조해 `SKIP_DUPLICATE` 또는 `CLAIM_NEW` 판정 결과를 반환한다 (`md5Checksum` 누락 시 `sourceFileId`로 안전 폴백).
- [ ] `node:test` 단위 테스트가 지원/미지원 파일 필터, 60초 쿨다운 경계값, 1건 선택 정렬, 동일 MD5 재업로드(다른 `fileId`) 스킵, 동일 `fileId` 스킵, 빈 목록 처리 케이스를 검증한다.
- [ ] `npm run check` (`lint:repo` + `test`) 통과

### US-002: Gemini Files API 업로드 및 Step 1 장시간 전사(`gemini-4-hydrogen`) 분할·병합 모듈
**Tier:** hard
**Description:** 사용자로서 1시간이 넘는 긴 회의 녹음도 HTTP 타임아웃이나 중간 잘림·반복 없이 안정적으로 전체 전사본을 얻고, 처리 후 서버 잔류 데이터를 즉시 삭제하고 싶다.

**Acceptance Criteria:**
- [ ] Files API 2단계 Resumable Upload 요청 빌더(`POST /upload/v1beta/files` start 헤더 생성, `PUT <upload_url>` finalize 헤더 생성), 상태 폴링 판정(`ACTIVE` / `PROCESSING` / `FAILED`), 즉시 삭제 요청 빌더(`DELETE /v1beta/{file.name}`)를 순수 모듈로 구현한다.
- [ ] Interactions API Step 1 전사 요청 빌더(`POST /v1beta/interactions`, `Api-Revision: 2026-05-20`, `model: "gemini-4-hydrogen"`, `background: true`, `generation_config: { thinking_level: "low", max_output_tokens: 131072 }`, Structured JSON `response_format` 스키마)를 구현한다.
- [ ] REST 응답 파서가 `steps[]` 내 모든 `type === "model_output"`의 `text` 파트를 순서대로 결합하고(SDK 전용 `output_text`에 의존하지 않음), `status`(`in_progress` / `queued` / `completed` / `incomplete` / `failed` / `cancelled`)별 분기 및 폴링 타임아웃 시 `POST .../cancel` + `DELETE` 정리 동작을 정의한다.
- [ ] 장시간 녹음 끊김 방지 커서·병합 로직을 구현한다:
  - 기본 임계값(예: 추정 길이 30분 초과 또는 1차 호출 응답에서 `reached_end === false` / `status === "incomplete"`) 시 동일 `file_uri`에 대해 **25분 윈도우 + 30초 오버랩**(`00:00~25:00`, `24:30~49:30`, ...) 구간 프롬프트를 순차 생성하고 `reached_end === true` 또는 최대 윈도우 수 도달 시 종료한다.
  - 구간 병합기가 오버랩 30초 경계의 중복 발화를 타임스탬프·텍스트 유사도 기준으로 제거하고 전체 타임스탬프를 단조 증가 순으로 정렬한다.
  - 화자 라벨을 `화자 A`, `화자 B`, ... 형식으로 일관되게 정규화한다.
- [ ] JSON 스키마 파싱 실패 시 원문 텍스트 보존 기반의 안전 Fallback 또는 명시적 구조화 오류를 반환한다.
- [ ] `node:test` 단위 테스트가 다중 hop `steps` 결합, 25분+30초 오버랩 중복 발화 병합, `reached_end: false` 커서 진행, `incomplete`/`failed` 오류 처리, 깨진 JSON Fallback을 검증한다.
- [ ] `npm run check` 통과

### US-003: 결정론적 프라이버시 마스킹 계층 (화자 익명화 · 정규식 PII · 커스텀 사전)
**Tier:** standard
**Description:** 사용자로서 실제 회의 녹음의 개인정보와 사내 민감 고유명사가 Step 2 요약 모델과 최종 마크다운 파일에 노출되지 않도록 Step 1 직후 결정론적으로 마스킹하고 싶다.

**Acceptance Criteria:**
- [ ] Step 1 전사 결과(세그먼트 배열 및 텍스트)를 입력받아 Step 2 요약 모델 호출 **이전**에 실행되는 결정론적 마스킹 함수를 구현한다.
- [ ] 화자 익명화 검증: 세그먼트의 `speaker`가 `화자 A`~`화자 Z` 형식이 아닌 실명·직급 형태인 경우 등장 순서대로 `화자 A`, `화자 B`, ...로 강제 재매핑한다.
- [ ] 정규식 기반 PII 자동 마스킹을 적용한다:
  - 한국 휴대폰 번호(`010-XXXX-XXXX` 등) 및 유선전화 → `[PHONE]`
  - 이메일 주소 → `[EMAIL]`
  - 주민등록번호(13자리 패턴) 및 사업자등록번호(`XXX-XX-XXXXX`) → `[ID_NUM]`
  - 계좌번호·신용카드 번호 패턴 → `[ACCOUNT]`
  - API 키·Bearer 토큰·시크릿 패턴(`AIza...`, `sk-...`, `ghp_...`, `Bearer ...`) → `[SECRET]`
  - 사설/공인 IPv4 주소 → `[IP]`
- [ ] 선택적 커스텀 치환 사전(`masking-rules.json` 스키마: `{ "replacements": [{ "from": "...", "to": "..." }] }`) 파서 및 적용기를 구현한다:
  - 파일이 없거나 비어 있으면 경고 없이 정규식 마스킹만 수행
  - 긴 문자열(`from.length` 내림차순) 우선 치환으로 부분 문자열 충돌 방지
  - 잘못된 JSON/스키마인 경우 크래시 대신 경고 플래그를 남기고 정규식 마스킹으로 안전 폴백
- [ ] 마스킹 결과 메타데이터에는 **유형별 치환 건수 통계만** 기록하고 원본 민감 문자열은 절대 포함하지 않는다.
- [ ] `node:test` 단위 테스트가 각 PII 유형, 복합 패턴, 화자 실명 재매핑, 커스텀 사전 우선순위, 빈/손상 사전 폴백, 원본 미잔류 불변 조건을 검증한다.
- [ ] `npm run check` 통과

### US-004: Step 2 요약(`gemini-4-neon`), 통합 마크다운 렌더링 및 Discord 메타 알림
**Tier:** standard
**Description:** 사용자로서 마스킹된 전사본을 바탕으로 구조화된 회의록과 전체 전사록이 담긴 단일 마크다운 파일을 `outputs/`에 얻고, 처리 완료/실패 여부를 민감 내용 유출 없이 Discord로 알림받고 싶다.

**Acceptance Criteria:**
- [ ] Step 2 Interactions API 요청 빌더(`model: "gemini-4-neon"`, `background: true`, `thinking_level: "medium"`, `Api-Revision: 2026-05-20`, Structured JSON `response_format`)를 구현하며, 입력에는 **마스킹된 전사 텍스트만** 포함하고 원본 오디오 `file_uri`는 전달하지 않는다.
- [ ] Step 2 응답 스키마(`title`, `executive_summary`, `agenda_items[]`, `decisions[]`, `action_items[{ owner_speaker, task, due_date, priority }]`, `open_issues[]`, `keywords[]`) 검증기를 구현하고, 파싱 실패 시 "요약 자동 생성 실패 — 마스킹된 원문 전사록만 보존됨" 경고 섹션으로 안전 Fallback한다.
- [ ] 통합 마크다운 렌더러를 구현한다:
  - 안전한 파일명 규칙: `YYYY-MM-DD_<sanitized_basename>.md` (경로 탈출 문자 및 금지 기호 제거)
  - YAML Frontmatter: `title`, `date`, `source_file`, `source_file_id`, `source_md5`, `transcribe_model`, `summary_model`, `masking_applied`, `masked_counts`, `summary_fallback`, `keywords`
  - 상단 본문: 핵심 요약, 안건별 논의, 결정 사항, 액션 아이템 표(담당 화자·내용·기한·우선순위), 미결/오픈 이슈
  - 하단 본문(`---` 구분선 이후): 익명화·마스킹된 타임스탬프 전체 전사록(`[MM:SS] **화자 A**: ...`)
  - Drive 업로드 메타데이터 생성기: `appProperties: { sourceFileId, sourceMd5, processedAt, pipelineVersion }`
- [ ] Discord 알림 페이로드 빌더(완료 / 중복 스킵 / 실패 3종)를 구현하며, **전사 원문·요약 내용·마스킹 전 원본 문자열이 절대 포함되지 않음**을 계약 테스트로 검증한다(파일명, 상태, 소요 시간, 마스킹 건수, Drive 링크, 실패 단계/코드만 포함).
- [ ] `node:test` 단위 테스트가 정상 렌더링, 요약 실패 Fallback 렌더링, 파일명 새니타이징, Discord 민감정보 비노출 불변 조건을 검증한다.
- [ ] `npm run check` 통과

### US-005: n8n 워크플로우 조립(`workflows/02-meeting-transcribe-summarize.json`), 정리 경로 및 로컬 E2E 검증
**Tier:** hard
**Description:** 운영자로서 단위 테스트된 모든 로직이 반영된 정규화 n8n 워크플로우 JSON을 생성·관리하고, 로컬 n8n에서 샘플 녹음 파일로 전체 파이프라인과 에러/정리 경로를 검증하고 싶다.

**Acceptance Criteria:**
- [ ] 결정론적 워크플로우 생성/동기화 스크립트(예: `scripts/build-meeting-workflow.mjs`)로 `workflows/02-meeting-transcribe-summarize.json`을 생성·갱신하며, 모든 Code 노드는 `n8n-runners`에서 외부 패키지 없이 실행 가능한 self-contained JS로 구성한다.
- [ ] 워크플로우 JSON이 아래 저장소·보안 규약을 모두 충족한다:
  - `active: false` 기본값
  - `settings`: `{ "executionOrder": "v1", "binaryMode": "separate", "saveDataSuccessExecution": "none", "saveDataErrorExecution": "all" }`
  - Credential 참조는 ID 없이 `{ "name": "Google Drive account" }`, `{ "name": "Gemini API Key" }`, `{ "name": "Discord Webhook account" }`만 사용
  - 하드코딩된 API 키·토큰·환경별 Credential ID 없음 (`validateWorkflowJson` 0건 오류)
- [ ] 전체 노드 그래프가 다음 제어 흐름과 정리(`finally`) 보장을 포함한다:
  - 트리거: `Schedule Trigger` (5분 주기) + `Manual Trigger` 병행
  - 정상 경로: `Config` → `inbox 조회/필터` → `outputs 중복 검사` → (중복 시 `processed/` 이동 + Discord 스킵 알림) → `processing/` 선점 이동 → `Drive 다운로드` → `Files API Resumable Upload` → `ACTIVE 폴링` → `Step 1 전사 루프(background: true + 폴링 + Interaction DELETE)` → `선택적 masking-rules.json 로드 + PII/사전 마스킹` → `Step 2 요약(background: true + 폴링 + Interaction DELETE)` → `통합 MD 렌더링 & outputs/ 업로드(appProperties 포함)` → `processing/ → processed/ 이동` → `Files API DELETE` → `Discord 완료 알림`
  - 실패 경로: 다운로드 이후 오류 발생 시 `processing/ → failed/` 이동 + 업로드된 `gemini_file_name` 존재 시 `DELETE /v1beta/{file.name}` 정리 + 활성 Interaction 존재 시 `cancel`/`DELETE` 시도 + `Discord 실패 알림`
- [ ] `npm run check` (`lint:repo` + `test`) 및 `npm run wf:push-local -- --dry-run`이 오류 없이 통과한다.
- [ ] 로컬 n8n(`http://localhost:5678`)에 `npm run wf:push-local`로 반영 후 `회의_녹음/inbox/`의 샘플 녹음(`모델 벤치마크 테스트 및 파인튜닝 계획(5).mp3`)으로 수동 실행 E2E 검증 절차를 문서화하거나 실행 확인한다(운영 `wf:deploy`는 본 스토리에서 실행하지 않음).

---

## 4. 기능 요구사항

- **FR-1 (트리거 및 동시성 제어):** 워크플로우는 `Schedule Trigger`(기본 5분 간격)와 `Manual Trigger`를 병행 지원하며, 1회 실행당 `inbox/`에서 조건을 만족하는 가장 오래된 오디오 파일 **1건만** 처리한다.
- **FR-2 (오디오 필터 및 업로드 안정화):** `inbox/` 내 `trashed = false` 항목 중 지원 오디오 MIME(`audio/*`) 또는 허용 확장자(`.mp3`, `.m4a`, `.wav`, `.ogg`, `.flac`, `.aac`, `.webm`)에 해당하고, `modifiedTime`이 현재 시각으로부터 60초 이상 경과한 파일만 처리 대상으로 선정한다.
- **FR-3 (콘텐츠 해시 멱등성):** 선점 전 `outputs/` 폴더를 조회해 `appProperties.sourceMd5 == file.md5Checksum`(또는 `appProperties.sourceFileId == file.id`)인 마크다운이 이미 존재하면 Gemini API를 호출하지 않고 원본 파일을 `processed/`로 이동한 뒤 Discord에 중복 스킵 메타 알림을 전송한다.
- **FR-4 (즉시 선점 및 상태 전이):** 신규 파일로 판정되면 다운로드 전에 즉시 Google Drive `PATCH /drive/v3/files/{fileId}`로 부모 폴더를 `inbox/` → `processing/`으로 이동해 다음 폴링의 중복 수집을 차단한다. 완료 시 `processing/` → `processed/`, 실패 시 `processing/` → `failed/`로 이동한다.
- **FR-5 (Files API Resumable Upload):** 다운로드된 바이너리 오디오는 Base64 인라인 대신 Gemini Files API Resumable Upload(`POST /upload/v1beta/files` start → `PUT <upload_url>` upload, finalize)로 업로드하고 `GET /v1beta/{file.name}` 폴링을 통해 `state === "ACTIVE"` 확인 후 전사 단계로 진행한다 (`state === "FAILED"` 시 즉시 실패 분기).
- **FR-6 (Step 1 장시간 무중단 전사):** `gemini-4-hydrogen` 모델로 Interactions API(`POST /v1beta/interactions`, `Api-Revision: 2026-05-20`, `background: true`, `thinking_level: "low"`, `max_output_tokens: 131072`)를 호출하고 `GET /v1beta/interactions/{id}` 폴링으로 결과를 수집한다. 추정 길이 30분 초과이거나 응답이 `reached_end: false` / `status: "incomplete"`인 경우 동일 `file_uri`를 재사용해 25분 윈도우·30초 오버랩 타임스탬프 분할 루프를 실행하고 중복 경계 발화를 제거·병합한다.
- **FR-7 (결정론적 화자 익명화 및 PII 마스킹):** Step 1 완료 후 Step 2 호출 전에 Code 노드에서 (1) 화자 라벨 `화자 A/B/...` 강제 정규화, (2) 전화번호·이메일·주민/사업자번호·계좌/카드·시크릿/토큰·IP 정규식 마스킹, (3) `회의_녹음/masking-rules.json` 존재 시 긴 문자열 우선 커스텀 치환을 결정론적으로 수행한다.
- **FR-8 (Step 2 구조화 요약 및 Fallback):** 마스킹 완료된 전사 텍스트만 `gemini-4-neon`(`background: true`, `thinking_level: "medium"`, Structured JSON `response_format`)에 전달해 핵심 요약·안건·결정 사항·액션 아이템·오픈 이슈를 추출한다. 스키마 파싱 실패 시에도 마스킹된 전사록이 유실되지 않도록 경고 배너를 포함한 Fallback 마크다운을 생성한다.
- **FR-9 (통합 마크다운 저장):** 결과 파일은 `YYYY-MM-DD_<안전한_원본명>.md` 형식으로 `outputs/`에 업로드하며, YAML Frontmatter + 구조화 회의록 + `---` + 익명화 타임스탬프 전사록을 단일 파일로 구성하고 Drive `appProperties`(`sourceFileId`, `sourceMd5`, `processedAt`, `pipelineVersion`)를 기록한다.
- **FR-10 (서버 잔류 데이터 즉시 정리):** 각 Interactions API 호출 완료(또는 폴링 타임아웃 취소) 직후 `DELETE /v1beta/interactions/{id}`를 호출하고, 워크플로우 성공·실패 모든 종료 경로(`finally`)에서 `DELETE /v1beta/{file.name}`을 호출해 업로드 오디오를 즉시 삭제한다.
- **FR-11 (프라이버시 준수 Discord 알림):** 처리 완료·중복 스킵·실패 시 `Discord Webhook account`로 파일명, 처리 상태, 소요 시간, 마스킹 건수, Drive 결과/원본 링크, 실패 단계만 전송하며 회의 본문·요약·PII 원문은 절대 포함하지 않는다.
- **FR-12 (설정 오버라이드):** 폴더 ID(`inbox`, `processing`, `outputs`, `processed`, `failed`, `root`), 전사/요약 모델명, 쿨다운 초, 분할 윈도우 길이는 상단 `Config` 노드에서 `$env.MEETING_*` 표현식으로 오버라이드할 수 있으며 기본값을 내장한다.

---

## 5. 비목표 (Out of Scope)

- `ffmpeg` 등 별도 오디오 트랜스코딩/물리 청킹 Docker 서비스(`services/`) 추가 (순수 n8n으로 우선 구축)
- 전용 STT 모델(`gemini-3.5-transcribe`) 연동 (화자분리 30분 하드 리밋으로 인해 물리 청킹 도입 시 후속 과제로 분리)
- 실시간 스트리밍 회의 녹음/전사 (`gemini-3.5-transcribe-live` / Live API)
- Postgres 전용 상태 테이블 추가 및 Postgres Credential 신규 등록
- Google Docs 네이티브 변환, Notion/Slack/이메일 등 외부 협업 툴 멀티 배포
- 운영 서버(`my-cloud`) 자동 배포 (`wf:deploy`, `deploy`) — 로컬 E2E 검증 완료 후 사용자 명시 요청 시 별도 실행
- 음성 지문(Voiceprint) 기반 화자 실명 자동 식별

---

## 6. 설계 및 아키텍처 고려사항

### 6.1 Google Drive 폴더 토폴로지 (`회의_녹음`, `1fLuUdVGyAmhUF5bBZJbMiGr5uxlVO0PS`)
```text
회의_녹음/ (1fLuUdVGyAmhUF5bBZJbMiGr5uxlVO0PS)
├── inbox/              (1GU1T9gTxUcKlZD5ICYkr8egzStJokmYC)  # 원본 녹음 업로드 진입점
├── processing/         (신규 생성 필요)                      # 실행 선점(Claim) 락 폴더
├── outputs/            (1S-MXxMir-nVmF4WDQQz9EcSwYko7v6PL)  # 통합 마크다운 저장 + appProperties
├── processed/          (1FqlwhCZsxdvVFO0XK2dff0f6JILUamSg)  # 완료/중복 스킵 원본 이동
├── failed/             (신규 생성 필요)                      # 오류 격리 (inbox 재이동 시 재시도)
└── masking-rules.json  (선택 파일, 미존재 시 빈 사전 기본)   # 사내 실명·고객사 커스텀 치환 규칙
```

### 6.2 `masking-rules.json` 스키마 예시 (선택)
```json
{
  "replacements": [
    { "from": "홍길동", "to": "[구성원_A]" },
    { "from": "알파고객사", "to": "[고객사_1]" }
  ]
}
```

### 6.3 출력 통합 마크다운 템플릿 구조
```markdown
---
title: "회의 제목"
date: "2026-12-11"
source_file: "모델 벤치마크 테스트 및 파인튜닝 계획(5).mp3"
source_file_id: "1V2yQffE_xz_EqGjGzA3t85WYKDah19Xa"
source_md5: "..."
transcribe_model: "gemini-4-hydrogen"
summary_model: "gemini-4-neon"
masking_applied: true
masked_counts:
  phone: 0
  email: 0
  id_num: 0
  account: 0
  secret: 0
  ip: 0
  custom: 0
summary_fallback: false
keywords: ["벤치마크", "파인튜닝"]
---

# 회의 제목

## 핵심 요약
...

## 안건별 논의
...

## 결정 사항
...

## 액션 아이템
| 담당 화자 | 할 일 | 기한 | 우선순위 |
| :--- | :--- | :--- | :--- |
| 화자 A | ... | 미정 | 높음 |

## 오픈 이슈 / 확인 필요
...

---

## 전체 전사록 (익명화·마스킹 적용)
- `[00:00]` **화자 A**: ...
- `[00:18]` **화자 B**: ...
```

---

## 7. 기술 고려사항

### 7.1 최신 Gemini REST API 계약 (2026-12 공식 문서 검증)
- **인증**: 로컬 n8n에 이미 등록된 `Gemini API Key` (`httpHeaderAuth`, `x-goog-api-key`)를 `HTTP Request` 노드에서 그대로 재사용한다.
- **API 버전 및 리비전 헤더**: Interactions API 호출 시 `https://generativelanguage.googleapis.com/v1beta/interactions`와 헤더 `Api-Revision: 2026-05-20`을 명시한다.
- **REST 응답 추출 주의**: REST 응답에는 SDK 편의 필드(`output_text`)가 없다. 반드시 `steps[]` 배열에서 `step.type === "model_output"`인 항목의 `content[]` 중 `type === "text"`의 `text`를 모두 결합해야 Long Decode 다중 hop 응답이 누락되지 않는다.
- **Files API 사양**: 최대 2GB 업로드, 오디오 입력 최대 9.5시간/프롬프트(32 tokens/sec, 1시간 ≈ 115,200 입력 토큰). 기본 48시간 보관되므로 반드시 `DELETE /v1beta/{file.name}` 호출을 종료 경로에 둔다.
- **Background Execution & 프라이버시 트레이드오프**: `background: true`는 공식 스펙상 `store: true`가 필수(`store: false` 동시 지정 시 `400` 오류)이며 Paid Tier 기본 55일 보관된다. 따라서 결과 수신(또는 취소) 직후 `DELETE /v1beta/interactions/{id}` 호출을 필수화하고, Google AI Studio Logs Settings에서 프로젝트 기본 보관 기간을 최소(7일)로 낮추는 것을 권장한다.
- **API 티어 전제**: 공식 Pricing 정책상 Paid Tier만 입력 데이터가 Google 제품 학습에 사용되지 않으며, `gemini-4-neon`은 Paid Tier 전용이다.
- **예상 비용 (Paid Tier 기준, 1시간 녹음 1건)**:
  - Step 1 `gemini-4-hydrogen`: 입력 ~115K × USD 1.50/1M (~USD 0.17) + 출력 ~20K × USD 7.50/1M (~USD 0.15) ≈ **USD 0.32**
  - Step 2 `gemini-4-neon`: 입력 ~20K × USD 3.00/1M (~USD 0.06) + 출력 ~4K × USD 15.00/1M (~USD 0.06) ≈ **USD 0.12**
  - 합계: **약 USD 0.45~0.50 / 1시간 회의** (장시간 분할 시 오버랩 입력분 소폭 추가)

### 7.2 n8n 런타임 및 저장소 제약 (`daily-n8n`)
- **런타임**: `docker.n8n.io/n8nio/n8n:3.4.5`, `n8nio/runners:3.4.5`, `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, `binaryMode: "separate"`.
- **Google Drive API 호출**: 기존 `Google Drive account` (`googleDriveOAuth2Api`)를 `HTTP Request` 노드의 Predefined Credential Type(`googleDriveOAuth2Api`)과 함께 사용해 `md5Checksum`, `appProperties`, multipart 마크다운 업로드, `addParents`/`removeParents` 원자 이동을 정확히 제어한다.
- **대용량 바이너리 메모리 주의**: `binaryMode: "separate"`를 유지해 n8n 워크플로우 JSON 메모리 적재를 방지하고, 1회 실행당 1파일만 순차 처리한다.
- **저장소 검증 명령어**:
  - Fast Check: `npm run check` (`npm run lint:repo && npm test`)
  - 로컬 동기화 사전 검증: `npm run wf:push-local -- --dry-run`
- **문서 소유권**: 구현 중 새로운 환경변수나 최상위 디렉터리 변경이 실제로 발생하지 않는 한 `README.md`를 불필요하게 수정하지 않는다. 필요한 워크플로우/운영 세부 가이드는 별도 계약 문서(`docs/`)에만 제한적으로 기록한다.

---

## 8. 성공 지표

- **무중단 완료율**: 15분~1시간+ 오디오 파일 처리 시 HTTP 타임아웃 또는 64K 출력 절단으로 인한 중도 잘림 0건.
- **멱등성 보장**: 5분 주기 폴링 중 실행 시간 > 5분인 장시간 파일의 중복 처리 0건, 동일 `md5Checksum` 파일 재업로드 시 중복 Gemini 호출 0건.
- **프라이버시 잔류 0건**: 정상·실패 모든 실행 종료 후 Gemini Files API 임시 파일 잔류 0건, Interactions API 레코드 즉시 삭제 성공, Discord 알림 내 회의 본문/PII 노출 0건.
- **검증 통과**: `npm run check` (`lint:repo` + `node:test` 전체 스위트) 100% 통과 및 로컬 n8n에서 샘플 녹음(`모델 벤치마크 테스트 및 파인튜닝 계획(5).mp3`) End-to-End 성공.

---

## 9. 미결 사항

- **오래된 `processing/` 고아 파일 복구 정책**: n8n 컨테이너가 처리 도중 강제 재시작되어 `processing/`에 2시간 이상 멈춘 파일이 남을 경우, 1차 버전에서는 수동으로 `inbox/`로 옮겨 재시도하는 것으로 충분한지, 추후 자동 경보/복구 스케줄이 필요한지 여부.
- **사전(`masking-rules.json`) 초기 항목**: 실제 실무 적용 시 등록할 초기 사내 구성원·고객사·프로젝트 치환 목록은 사용자가 `회의_녹음/masking-rules.json`에 직접 작성(Git 비포함).
- **운영 배포 시점**: 로컬 n8n에서 샘플 파일 및 1시간 이상 실제 녹음 1건으로 품질·비용·프라이버시 검증을 마친 뒤, 사용자가 명시적으로 요청할 때 `processing/`·`failed/` 설정 및 `active: true` 전환과 `npm run wf:deploy`를 진행한다.
