---
date: 2026-12-11
branch: ralph/meeting-transcribe-summarize
status: active
tags: [meeting, transcribe, summarize, type, build-meeting-workflow, step]
---

# Compound Learnings — ralph/meeting-transcribe-summarize

- **Date:** 2026-12-11
- **Branch:** `ralph/meeting-transcribe-summarize`

## Codebase Patterns
- Gemini Interactions REST API (`Api-Revision: 2026-05-20`): AudioContent는 `{ type: "audio", uri, mime_type }`, Structured Output은 `response_format: { type: "text", mime_type: "application/json", schema }`, 텍스트 추출은 `output_text` 대신 `steps[]`의 모든 `type === "model_output"` 텍스트 파트를 순서대로 결합
- n8n Code 노드 조립(`scripts/build-meeting-workflow.mjs`): `scripts/lib/meeting/*.mjs`를 의존성 순서대로 IIFE 격리 번들링 + 결정론적 SHA-256 UUIDv5로 생성하면 `n8n-runners` 외부 의존성 없이 단위 테스트 로직과 100% 일치하고 Git diff가 결정론적으로 유지됨

## Story Learnings
- **US-001**: Drive v3 files.list 쿼리 조합 시 폴더 ID/이름에 escapeDriveQueryValue를 적용하고, MD5 비교는 대소문자 정규화(.toLowerCase())로 일관성 보장
- **US-002**: `status === "incomplete"` 응답은 JSON 내부 `reached_end` 값과 무관하게 `reachedEnd: false`로 강제해 분할 루프가 이어지도록 보장하며, 오버랩 중복 제거 시 한국어 띄어쓰기 편차는 공백 제거 character-bigram Dice 유사도로 안정적으로 흡수
- **US-003**: 정규식 PII 적용 순서를 secret → email → id_num → phone → account(카드/은행 계좌 10~14자리 검증) → ip → custom(단일 패스 alternation)으로 고정하면 패턴 간 오탐·연쇄 치환 충돌을 방지할 수 있음
- **US-004**: Discord 알림 빌더는 허용 목록(allowlist) 필드만 직렬화하고 짧은 오류 코드·파일명 필드에도 `maskPiiText`를 이중 적용해 업스트림 오류 메시지의 PII 누출을 원천 차단
- **US-005**: n8n 폴링/윈도우 루프에서 HTTP 응답이 `$input`을 덮어쓰므로 직전 `Wait` 노드의 `.last().json`에서 상태를 복구하고, 실패 정리 시 `Init Step 1 Poll`과 `Advance Step 1 Window`의 `collectedWindows.length`를 비교해야 이미 삭제된 이전 윈도우 Interaction 재삭제를 방지할 수 있음 (수동 로컬 E2E: 로컬 n8n에 `npm run wf:push-local` 반영 후 `회의_녹음/inbox/` 샘플 녹음으로 수동 실행 검증 권장)

## Evaluator Findings
- **[Minor][quality] `scripts/build-meeting-workflow.mjs (워크플로우 전체 그래프)`** — n8n 프로세스가 크래시 나거나 재시작되면 processing/ 폴더에 남은 파일을 다시 처리하거나 failed로 옮기는 경로가 없어, 파일이 그대로 방치될 수 있습니다. PRD 범위 밖이라 판정에는 반영하지 않았습니다. -> 후속 작업으로, 일정 시간 이상 processing/에 머문 파일을 감지해 failed로 옮기거나 알림을 보내는 기능을 검토합니다.

## AGENTS.md Promotion Candidates
- [ ] Gemini Interactions REST API (`Api-Revision: 2026-05-20`): AudioContent는 `{ type: "audio", uri, mime_type }`, Structured Output은 `response_format: { type: "text", mime_type: "application/json", schema }`, 텍스트 추출은 `output_text` 대신 `steps[]`의 모든 `type === "model_output"` 텍스트 파트를 순서대로 결합
- [ ] n8n Code 노드 조립(`scripts/build-meeting-workflow.mjs`): `scripts/lib/meeting/*.mjs`를 의존성 순서대로 IIFE 격리 번들링 + 결정론적 SHA-256 UUIDv5로 생성하면 `n8n-runners` 외부 의존성 없이 단위 테스트 로직과 100% 일치하고 Git diff가 결정론적으로 유지됨
