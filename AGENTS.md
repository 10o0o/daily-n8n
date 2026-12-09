# Project Agent Guidelines (`AGENTS.md`)

## Repository Scope
- **`daily-n8n`**은 로컬에서 n8n 워크플로우와 보조 서비스(워커 API/스크립트)를 개발·Git 버전 관리하고, Docker 기반 운영 서버(`my-cloud`)와 동기화하는 저장소입니다.
- 워크플로우 JSON은 `workflows/`, 동기화·검증 CLI는 `scripts/`, 보조 워커 서비스는 `services/`, 단위·통합 테스트는 `tests/`, 인프라 설정은 `infra/`에 둡니다.

## Standard Commands
- **Fast Check (권장 기본 검증)**: `npm run check` (`lint:repo` + `test`)
- **Repo & Workflow Hygiene Check**: `npm run lint:repo` (`.mjs` 문법 검사 + `workflows/*.json` 정규화·시크릿 검사)
- **Unit / Integration Tests**: `npm test` (`node --test "tests/**/*.test.mjs"`)
- **Pre-commit Hook 활성화**: `npm run hooks:install`
- **n8n GitOps 동기화**:
  - 로컬 추출/반영: `npm run wf:pull-local`, `npm run wf:push-local`
  - 운영 사전 Diff 확인(읽기 전용): `npm run wf:diff`
  - 운영 반영(명시적 요청 시에만): `npm run wf:deploy`, `npm run deploy`

## Engineering & Security Guardrails
1. **Minimal Dependencies (Node.js 22+ ESM)**:
   - 외부 패키지를 무분별하게 추가하지 말고 Node.js 표준 모듈(`node:http`, `node:fs`, `node:path`, `node:child_process`, `node:test`, built-in `fetch`)을 우선 사용합니다.
2. **Secrets & Environment Safety**:
   - `.env`, `.env.prod`, API 키, OAuth 토큰 등 비밀값은 절대 읽거나 로그에 출력하거나 Git에 커밋하지 않습니다.
   - n8n 워크플로우 JSON에는 환경별 Credential ID나 하드코딩된 키를 넣지 않고 `{ "name": "<Credential Name>" }` 또는 `{{ $env.* }}` 표현식만 사용합니다.
3. **Subprocess & Path Safety**:
   - 외부 바이너리나 시스템 명령을 호출할 때는 셸 문자열 조합(`exec`)을 피하고 반드시 인자 배열 기반(`execFile` / `spawn`)을 사용합니다.
   - 사용자 입력 파일 경로나 출력 디렉터리는 기준 디렉터리 탈출(path traversal)을 차단하고 유효성을 검증합니다.
4. **Testable Architecture**:
   - 순수 파싱·판단·변환 로직(`lib/`)과 HTTP·파일시스템·외부 프로세스 I/O를 분리합니다.
   - 핵심 로직 변경 시 정상 케이스뿐 아니라 경계 조건·오류/장애 Fallback 케이스를 `node:test` 단위 테스트로 먼저 검증합니다.
5. **AI & External Workflow Resilience**:
   - LLM 호출이나 외부 API 연동 노드는 출력 스키마 검증과 실패 시 안전한 Fallback(또는 명시적 오류 처리)을 함께 설계합니다.
   - 신규 워크플로우 템플릿은 검증 완료 전까지 `active: false`를 기본으로 둡니다.
6. **Production Safety & Verification**:
   - 사용자가 명시적으로 요청하지 않은 한 운영 배포(`wf:deploy`, `deploy`, `deploy:infra`)나 원격 서버 변경을 실행하지 않습니다.
   - 커밋/PR 전 반드시 `npm run check`를 실행해 최신 통과 결과를 확인합니다.
