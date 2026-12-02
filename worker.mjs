import { collectObservations, collectWeather } from './scripts/kma.mjs';
import { kstStamp } from './scripts/weather.mjs';

const origin = 'https://dongnemart.github.io';
const ttl = 50 * 60;
const hold = 6 * 3600;

function reply(data, status = 200) {
  return Response.json(data,{
    status,
    headers:{'Access-Control-Allow-Origin':origin,'Cache-Control':'no-store'}
  });
}

function save(cache, key, data, lifetime = ttl) {
  return cache.put(key,Response.json(data,{headers:{'Cache-Control':'max-age='+lifetime}}));
}

function ageSeconds(snapshot) {
  if (Number.isFinite(snapshot.cachedAt)) return (Date.now() - snapshot.cachedAt) / 1000;
  const stamp = snapshot.updated;
  if (!/^\d{12}$/.test(stamp ?? '')) return Infinity;
  const parsed = Date.parse(`${stamp.slice(0,4)}-${stamp.slice(4,6)}-${stamp.slice(6,8)}T${stamp.slice(8,10)}:${stamp.slice(10,12)}:00+09:00`);
  return Number.isFinite(parsed) ? (Date.now() - parsed) / 1000 : Infinity;
}

async function publishedWeather() {
  const published = await fetch(origin+'/YNAWeatherdashboard/weather-data.js',{
    cache:'no-store',signal:AbortSignal.timeout(8000)
  });
  if (!published.ok) throw Error('마지막 배포 자료 조회 실패');
  const script = await published.text();
  const prefix = 'window.weatherData = ';
  if (!script.startsWith(prefix)) throw Error('마지막 배포 자료 형식 오류');
  return JSON.parse(script.slice(prefix.length).trim().replace(/;$/,''));
}

function withManual(snapshot, manual) {
  if (!manual) return snapshot;
  if (manual.stamp > snapshot.obs.stamp || manual.stamp === snapshot.obs.stamp) snapshot.obs = manual;
  return snapshot;
}

export default {
  async fetch(request, env, ctx) {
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
      const key = new URL('/_cache/weather-v3/'+kstStamp(now).slice(0,8),url).href;
      const [cached,manualResponse] = await Promise.all([cache.match(key),cache.match(obsKey)]);
      const manual = manualResponse ? await manualResponse.json() : null;
      const refresh = async previous => {
        const next = await collectWeather(now,previous ? async () => previous : publishedWeather);
        next.cachedAt = Date.now();
        await save(cache,key,structuredClone(next),hold);
        return next;
      };
      if (cached) {
        const snapshot = await cached.json();
        const freshFor = snapshot.fallback ? 120 : ttl;
        if (ageSeconds(snapshot) >= freshFor)
          ctx?.waitUntil(refresh(structuredClone(snapshot)).catch(error => console.error('백그라운드 갱신 실패', error.message)));
        return reply(withManual(snapshot,manual));
      }
      const snapshot = await refresh(null);
      return reply(withManual(snapshot,manual));
    } catch (error) {
      console.error('기상청 자료 조회 실패', error.message);
      return reply({error:'Weather data unavailable'},502);
    }
  }
};
