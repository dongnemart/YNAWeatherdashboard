import { collectObservations, collectWeather, groups, parseSnapshot } from './scripts/kma.mjs';

const origin = 'https://dongnemart.github.io';
const crons = {'*/10 * * * *':'live','7,37 * * * *':'forecast'};
// /health가 실패로 보는 경과 시간(분)이다.
const stale = {live:30,forecast:90};
const dustUrl = 'https://airkorea.or.kr/web/dustForecast?pMENU_NO=113';
const cors = {'Access-Control-Allow-Origin':origin,'Cache-Control':'no-store'};

function reply(data, status = 200) {
  return Response.json(data,{status,headers:cors});
}

async function publishedWeather() {
  const published = await fetch(origin+'/YNAWeatherdashboard/weather-data.js',{
    cache:'no-store',signal:AbortSignal.timeout(8000)
  });
  if (!published.ok) throw Error('마지막 배포 자료 조회 실패');
  return parseSnapshot(await published.text());
}

// 묶음 하나를 수집해 KV에 저장한다. 실패한 항목은 직전 KV 값, 없으면 Pages 스냅샷으로 채운다.
async function collect(env, name) {
  const previous = await env.WEATHER.get(name,'json');
  const next = await collectWeather(new Date(),async () => previous ?? publishedWeather(),groups[name],false);
  next.cachedAt = Date.now();
  await env.WEATHER.put(name,JSON.stringify(next));
  return next;
}

// Pages 백업 스냅샷을 만드는 Actions를 정시 cron 대신 Worker에서 1시간마다 깨운다.
function dispatchSnapshot(env) {
  return fetch('https://api.github.com/repos/dongnemart/YNAWeatherdashboard/actions/workflows/weather.yml/dispatches',{
    method:'POST',
    headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,Accept:'application/vnd.github+json','User-Agent':'yna-weather-worker'},
    body:JSON.stringify({ref:'main'})
  }).then(res => { if (!res.ok) throw Error('Actions 호출 HTTP '+res.status); });
}

async function dust(env) {
  const saved = await env.WEATHER.get('dust','json');
  if (saved && Date.now()-saved.at < 3600000) return saved.html;
  try {
    const res = await fetch(dustUrl,{signal:AbortSignal.timeout(15000)});
    if (!res.ok) throw Error('에어코리아 HTTP '+res.status);
    const html = await res.text();
    if (!html.includes('id="dustContent"')) throw Error('에어코리아 본문 누락');
    await env.WEATHER.put('dust',JSON.stringify({at:Date.now(),html}));
    return html;
  } catch (error) {
    if (saved) return saved.html;
    throw error;
  }
}

async function health(env) {
  const report = {};
  for (const name of Object.keys(stale)) {
    const data = await env.WEATHER.get(name,'json');
    const age = data ? Math.round((Date.now()-data.cachedAt)/60000) : null;
    report[name] = {ageMinutes:age,ok:age !== null && age < stale[name],errors:data?.errors};
  }
  const ok = Object.values(report).every(part => part.ok);
  return Response.json(report,{status:ok ? 200 : 503,headers:{'Cache-Control':'no-store'}});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return health(env);
    if (request.headers.get('Origin') !== origin) return reply({error:'Origin not allowed'},403);
    try {
      if (url.pathname === '/observations' && request.method === 'POST') {
        const obs = await collectObservations();
        const live = await env.WEATHER.get('live','json');
        if (live && obs.stamp >= (live.obs?.stamp ?? '')) {
          live.obs = obs;
          await env.WEATHER.put('live',JSON.stringify(live)).catch(error => console.error('수동 관측 저장 실패', error.message));
        }
        return reply(obs);
      }
      if (url.pathname === '/dust' && request.method === 'GET')
        return new Response(await dust(env),{headers:{...cors,'Content-Type':'text/html; charset=utf-8'}});
      if (url.pathname !== '/weather' || request.method !== 'GET')
        return reply({error:'Not found'},404);

      // 방문자 요청은 KV만 읽는다. 첫 배포 직후 live가 비어 있을 때만 직접 수집한다.
      const [live,forecast] = await Promise.all([
        env.WEATHER.get('live','json').then(data => data ?? collect(env,'live')),
        env.WEATHER.get('forecast','json')
      ]);
      return reply({...forecast,...live,fallback:Boolean(live.fallback || forecast?.fallback)});
    } catch (error) {
      console.error('기상청 자료 조회 실패', error.message);
      return reply({error:'Weather data unavailable'},502);
    }
  },

  async scheduled(controller, env, ctx) {
    const name = crons[controller.cron];
    if (!name) return console.error('알 수 없는 cron', controller.cron);
    ctx.waitUntil(collect(env,name).catch(error => console.error(name+' 수집 실패', error.message)));
    if (name === 'forecast' && env.GITHUB_TOKEN && new Date(controller.scheduledTime).getUTCMinutes() < 30)
      ctx.waitUntil(dispatchSnapshot(env).catch(error => console.error(error.message)));
  }
};
