import { govBrief, govInfo, govOutlook, govTemperatures } from './govdata.mjs?v=20261204-info';
import { forecast, kstStamp } from './weather.mjs';

const key = 'yna-gov-forecast-v1';
const ttl = 50 * 60 * 1000;

export async function loadBrowserForecast(now = new Date(), onPart = () => {}) {
  const stamp = kstStamp(now);
  const day = stamp.slice(0,8);
  const hour = Number(stamp.slice(8,10));
  const short = [5,11,17].filter(time => hour >= time).length;
  const mid = [6,18].filter(time => hour >= time).length;
  // 기상정보문은 발표 시각이 정해져 있지 않아 10분 단위로 다시 조회한다.
  const cycles = {brief:String(short),outlook:String(mid),info:stamp.slice(8,11),table:short+'-18-'+Number(hour >= 18)};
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
    info: () => govInfo(now),
    table: async () => forecast('','',now,await govTemperatures(now))
  };
  const results = await Promise.allSettled(Object.entries(loaders).map(async ([name,load]) => {
    const saved = parts[name];
    const age = +now-saved?.at;
    const cycle = cycles[name];
    const cached = age >= 0 && age < ttl && saved.cycle === cycle && saved.value;
    const value = cached || await load();
    if (!cached) parts[name] = {at:+now,cycle,value};
    onPart(name,value);
    return [name,value];
  }));
  const successful = results.filter(result => result.status === 'fulfilled').map(result => result.value);
  if (successful.length) {
    try { localStorage.setItem(key,JSON.stringify({day,parts})); }
    catch { /* 저장소가 없어도 이번 조회 결과는 표시한다. */ }
  }
  return Object.fromEntries(successful);
}
