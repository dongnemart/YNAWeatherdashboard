# YNAWeatherdashboard

페이지를 열면 Cloudflare Worker의 `/weather`에서 관측과 예보를 조회합니다. 정상 수집 자료는 50분간 캐시합니다. **주요 도시 현재 기온 → 갱신**은 `/observations`에서 관측값만 다시 조회합니다.

Worker와 GitHub Actions는 `scripts/kma.mjs`를 공유합니다. Worker 수정은 `npx wrangler deploy`로 배포합니다. 기상청 예보 API가 응답하지 않으면 기존 GitHub Pages 예보와 새로 조회한 관측값을 함께 표시합니다.
