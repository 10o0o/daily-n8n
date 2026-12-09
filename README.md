# daily-n8n

로컬에서 n8n 워크플로우를 개발·Git 버전 관리하고, `my-cloud` 서버(`https://n8n.oraeweb.com`)의 Docker 스택과 동기화하는 프로젝트입니다.

## 아키텍처

- **스택:** `docker.n8n.io/n8nio/n8n:3.4.5` (버전 핀 고정) + `postgres:16-alpine`
- **운영 서버:** `my-cloud:/opt/daily-n8n` (5678 외부 포트 차단, 기존 `oraeweb-caddy`를 통해 `https://n8n.oraeweb.com` 자동 HTTPS)
- **운영 안전장치:** 실행 로그 30일 자동 정리(`EXECUTIONS_DATA_MAX_AGE=720`), 매일 새벽 4시 Postgres 자동 백업(최근 7일 보관), 노드 내 `$env` 접근 허용
- **동기화 정책:** n8n Public REST API 안전 Upsert (Diff 출력 → `.backups/` 스냅샷 백업 → 이름 기준 Credential ID 자동 치환 → 배포, Git 미등록 운영 워크플로우는 기본 보존)

---

## 1. 최초 1회 설정

### A. 운영 API 키 연결 (`.env.prod`)
1. `https://n8n.oraeweb.com` 접속 후 소유자(Owner) 계정 생성
2. 좌하단 **Settings → n8n API → Create an API key**
3. 로컬 프로젝트 루트에 `.env.prod`를 만들고 아래 2줄만 입력 (`deploy:infra`는 기본적으로 서버의 `/opt/daily-n8n/.env` 시크릿을 덮어쓰지 않고 보존합니다):
   ```env
   PROD_N8N_URL=https://n8n.oraeweb.com
   PROD_N8N_API_KEY=<발급받은_운영_API_키>
   ```

### B. 로컬 개발 환경 실행 (Docker Desktop WSL2 통합 필요)
1. Windows Docker Desktop → **Settings → Resources → WSL Integration**에서 현재 WSL 배포판 활성화
2. 로컬 `.env` 생성:
   ```bash
   cp .env.example .env
   # N8N_ENCRYPTION_KEY, POSTGRES_PASSWORD를 openssl rand -hex 32 등으로 채워 넣기
   ```
3. 로컬 스택 기동:
   ```bash
   npm run local:up
   ```
4. `http://localhost:5678` 접속 → 계정 생성 → **Settings → n8n API** 키 발급 → `.env`의 `LOCAL_N8N_API_KEY`에 입력

---

## 2. 일상 개발 → 배포 워크플로우

```bash
# 1) 로컬 n8n UI(http://localhost:5678)에서 워크플로우 편집 및 테스트
# 2) 로컬 n8n -> workflows/*.json 추출 & 정규화
npm run wf:pull-local

# 3) 변경 확인 및 Git 커밋
git diff workflows/
git add workflows/ && git commit -m "feat: add morning briefing workflow"

# 4) 운영 배포 전 Diff 및 Credential 매핑 사전 검증 (Dry Run)
npm run wf:diff

# 5) 운영 반영 (인프라 + 워크플로우)
npm run deploy
# 또는 워크플로우만 빠르게 반영:
npm run wf:deploy
```

### Credentials 주의사항
- API 키·OAuth Secret은 Git에 올라가지 않습니다.
- 로컬과 운영 n8n UI 각각에 **정확히 동일한 이름**으로 Credential을 1회 등록해 두면, `npm run wf:deploy`가 운영 DB의 `id/name/type` 메타데이터만 조회해 Credential ID를 자동 치환합니다.

### 유용한 명령어
| 명령어 | 설명 |
| :--- | :--- |
| `npm run check` | 전체 Fast Check (`lint:repo` + `test`) — 커밋·PR 전 기본 검증 |
| `npm run lint:repo` | `.mjs` 문법 검사 + `workflows/*.json` 정규화·시크릿 검사 |
| `npm test` | 단위·통합 테스트 (`node --test`) |
| `npm run hooks:install` | `.githooks/pre-commit` 훅 활성화 (시크릿 스테이징 차단 + `npm run check`) |
| `npm run wf:pull-local` | 로컬 n8n → `workflows/*.json` 추출 |
| `npm run wf:pull-prod` | 운영 n8n → `workflows/*.json` 역동기화 (운영 UI 긴급 수정 회수) |
| `npm run wf:push-local` | `workflows/*.json` → 로컬 n8n 반영 |
| `npm run wf:diff` | 운영 반영 전 Diff & Credential 누락 사전 검증 (`--dry-run`) |
| `npm run wf:deploy` | 워크플로우만 운영에 반영 (`--prune` 추가 시 Git에 없는 운영 워크플로우 정리) |
| `npm run deploy:infra` | `docker-compose` / 백업 스크립트 / `.env.prod`만 `my-cloud`에 배포 |
| `npm run deploy` | 인프라 + 워크플로우 통합 배포 |
| `npm run backup:prod` | 운영 Postgres 즉시 백업 |
