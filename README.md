# YNAWeatherdashboard

페이지를 열면 단기 개황·중기 개황·도시 기온 표를 브라우저가 공공데이터포털에서 직접 가져옵니다. 받은 자료는 항목별로 표시하며 50분 이내의 캐시는 새 발표 시간이 되기 전까지 재사용합니다.

Cloudflare Worker(무료 플랜)는 cron으로 자료를 모아 KV에 저장하고, 방문자 요청에는 KV만 읽어 응답합니다. 호출당 외부 요청 한도(50건) 때문에 cron을 둘로 나눕니다.

| cron | 수집 항목 | KV 키 |
|---|---|---|
| `*/10 * * * *` | 현재 관측, 날씨 해설(단기) | `live` |
| `7,37 * * * *` | 단기·중기 개황, 날씨 해설(중기), 기상 속보(기상정보문), 기온 표 (직접 조회 보완용) | `forecast` |

- `/weather`: `live`와 `forecast`를 합쳐 반환합니다.
- `/observations` (POST): 관측값만 다시 조회합니다. **주요 도시 현재 기온 → 갱신** 버튼이 씁니다.
- `/dust`: 에어코리아 미세먼지 예보 HTML을 1시간 캐시합니다. 실패하면 브라우저가 r.jina.ai로 넘어갑니다.
- `/health`: KV 자료의 경과 시간과 실패 원인을 반환합니다. 오래되면 503입니다. 외부 감시용이라 Origin 검사를 하지 않습니다.

GitHub Actions는 Pages의 `weather-data.js` 백업 스냅샷을 만듭니다. Worker secret `GITHUB_TOKEN`(fine-grained PAT, 이 저장소의 Actions 쓰기 권한)이 있으면 Worker가 매시 07분에 workflow_dispatch로 실행합니다. 매시 23분 schedule은 예비용입니다.

Worker와 GitHub Actions는 `scripts/kma.mjs`를 공유합니다. Worker 수정은 `npx wrangler deploy`로 배포합니다.
