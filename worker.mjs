import { collectObservations, collectWeather } from './scripts/kma.mjs';
import { kstStamp } from './scripts/weather.mjs';

const origin = 'https://dongnemart.github.io';
const ttl = 50 * 60;

function reply(data, status = 200) {
  return Response.json(data,{
    status,
    headers:{'Access-Control-Allow-Origin':origin,'Cache-Control':'no-store'}
  });
}

function save(cache, key, data, lifetime = ttl) {
  return cache.put(key,Response.json(data,{headers:{'Cache-Control':'max-age='+lifetime}}));
}

async function weatherWithFallback(now) {
  const current = collectObservations(now);
  try {
    return await collectWeather(now,current);
  } catch (error) {
    console.warn('마지막 배포 예보 사용',error.message);
    const [published,obs] = await Promise.all([
      fetch(origin+'/YNAWeatherdashboard/weather-data.js',{cache:'no-store',signal:AbortSignal.timeout(8000)}),
      current
    ]);
    if (!published.ok) throw error;
    const script = await published.text();
    const prefix = 'window.weatherData = ';
    if (!script.startsWith(prefix)) throw error;
    const snapshot = JSON.parse(script.slice(prefix.length).trim().replace(/;$/,''));
    return {...snapshot,obs,fallback:true};
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get('Origin') !== origin) return reply({error:'Origin not allowed'},403);
    const cache = caches.default;
    const obsKey = new URL('/_cache/observation',url).href;
    try {
      if (url.pathname === '/observations' && request.method === 'POST') {
        const obs = await collectObservations();
        await save(cache,obsKey,obs);
        return reply(obs);
      }
      if (url.pathname !== '/weather' || request.method !== 'GET')
        return reply({error:'Not found'},404);

      const now = new Date();
      const key = new URL('/_cache/weather/'+kstStamp(now).slice(0,8),url).href;
      const [cached,manual] = await Promise.all([cache.match(key),cache.match(obsKey)]);
      const snapshot = cached ? await cached.json() : await weatherWithFallback(now);
      // 예보 API가 복구되면 정상 자료를 일찍 다시 조회한다.
      if (!cached) await save(cache,key,snapshot,snapshot.fallback ? 120 : ttl);
      if (manual) {
        const obs = await manual.json();
        if (obs.stamp > snapshot.obs.stamp || (cached && obs.stamp === snapshot.obs.stamp))
          snapshot.obs = obs;
      }
      return reply(snapshot);
    } catch (error) {
      console.error('기상청 자료 조회 실패', error.message);
      return reply({error:'Weather data unavailable'},502);
    }
  }
};
