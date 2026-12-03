# YNAWeatherdashboard

페이지를 열면 단기 개황·중기 개황·도시 기온 표를 브라우저가 공공데이터포털에서 직접 가져옵니다. 받은 자료는 항목별로 표시하며 50분 이내의 캐시는 새 발표 시간이 되기 전까지 재사용합니다. Cloudflare Worker의 `/weather`는 현재 관측·날씨 해설과 직접 조회에서 빠진 예보를 보완합니다. **주요 도시 현재 기온 → 갱신**은 `/observations`에서 관측값만 다시 조회합니다.

Worker와 GitHub Actions는 `scripts/kma.mjs`를 공유합니다. Worker 수정은 `npx wrangler deploy`로 배포합니다. 기상청 예보 API가 응답하지 않으면 기존 GitHub Pages 예보와 새로 조회한 관측값을 함께 표시합니다.
