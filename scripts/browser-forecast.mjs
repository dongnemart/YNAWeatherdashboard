import { govBrief, govOutlook, govTemperatures } from './govdata.mjs';
import { forecast, kstStamp } from './weather.mjs';

const key = 'yna-gov-forecast-v1';
const ttl = 50 * 60 * 1000;

export async function loadBrowserForecast(now = new Date()) {
  const day = kstStamp(now).slice(0,8);
  let parts = {};
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.day === day) parts = saved.parts ?? {};
  } catch {
    // 저장소 접근이 제한돼도 직접 조회한다.
  }
  const loaders = {
    brief: govBrief,
    outlook: () => govOutlook(now),
    table: async () => forecast('','',now,await govTemperatures(now))
  };
  const results = await Promise.allSettled(Object.entries(loaders).map(async ([name,load]) => {
    const saved = parts[name];
    const age = +now-saved?.at;
    if (age >= 0 && age < ttl && saved.value) return [name,saved.value];
    const value = await load();
    parts[name] = {at:+now,value};
    return [name,value];
  }));
  const successful = results.filter(result => result.status === 'fulfilled').map(result => result.value);
  if (successful.length) {
    try { localStorage.setItem(key,JSON.stringify({day,parts})); }
    catch { /* 저장소가 없어도 이번 조회 결과는 표시한다. */ }
  }
  return Object.fromEntries(successful);
}
