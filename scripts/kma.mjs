import iconv from 'iconv-lite';
import { Buffer } from 'node:buffer';
import { govBrief, govOutlook, govTemperatures } from './govdata.mjs';
import { websiteTemperatures } from './website-temperature.mjs';
import { cityObservationsXml, commentaryPage, forecast, forecastDates, kstStamp, latestReport, midTermPage, observations, preferFresh, shortTermPage } from './weather.mjs';

const endpoints = {
  observations: 'https://apihub.kma.go.kr/api/typ01/url/kma_sfctm2.php?stn=0&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  commentary: 'https://apihub.kma.go.kr/api/typ01/url/wthr_cmt_rpt.php?stn=108&subcd=0&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  brief: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_ds.php?stn=108&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  outlook: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_ws.php?stn=108&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  short: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_dl2.php?disp=1&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  mid: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_wc.php?disp=0&help=0&authKey=GMwu51MqTs2MLudTKr7NxA'
};
const pages = {
  comment: ['https://www.weather.go.kr/w/special-report/list.do', commentaryPage],
  brief: ['https://www.weather.go.kr/w/forecast/overall/short-term.do', shortTermPage],
  outlook: ['https://www.weather.go.kr/w/forecast/overall/mid-term.do', midTermPage]
};

export function decodeKma(bytes) {
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch { return iconv.decode(Buffer.from(bytes),'cp949'); }
}

export function parseSnapshot(script) {
  const prefix = 'window.weatherData = ';
  if (!script.startsWith(prefix)) throw Error('마지막 배포 자료 형식 오류');
  return JSON.parse(script.slice(prefix.length).trim().replace(/;$/,''));
}

async function read(endpoint, times = {}) {
  const url = new URL(endpoint);
  for (const [name, value] of Object.entries(times)) url.searchParams.set(name, value);
  const res = await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if (!res.ok) throw Error(url.pathname+' HTTP '+res.status);
  return decodeKma(await res.arrayBuffer());
}
export async function collectObservations(now = new Date()) {
  // 정시 직후에는 관측소별 전송이 끝나지 않을 수 있다.
  let hubError;
  for (const hoursAgo of [0,1]) {
    const tm = kstStamp(new Date(+now - hoursAgo*3600000)).slice(0,10)+'00';
    try { return observations(await read(endpoints.observations,{tm}),tm); }
    catch (error) { hubError = error; }
  }
  try {
    const raw = await read('https://www.kma.go.kr/XML/weather/sfc_web_map.xml');
    const obs = cityObservationsXml(raw);
    if (obs.stamp >= kstStamp(new Date(+now - 2*3600000)) && obs.stamp <= kstStamp(new Date())) return obs;
  } catch {
    // 공개 실황도 사용할 수 없을 때 API허브 오류를 남긴다.
  }
  throw hubError;
}
function orPage(request, key) {
  const [url, parse] = pages[key];
  const backup = read(url).then(parse);
  return Promise.allSettled([request, backup]).then(([api, page]) => {
    const chosen = preferFresh(api.status === 'fulfilled' ? api.value : null, page.status === 'fulfilled' ? page.value : null);
    if (!chosen) throw api.reason;
    return chosen;
  });
}

async function preferredReport(primary, endpoint, period, key) {
  try { return await primary(); }
  catch {
    try { return latestReport(await read(endpoint,period)); }
    catch {
      const [url,parse] = pages[key];
      return parse(await read(url));
    }
  }
}

async function temperatureTable(now,period,dates,website) {
  const preferred = await govTemperatures(now).catch(() => []);
  try { return forecast('','',now,preferred); }
  catch {
    const [short,mid] = await Promise.all([
      read(endpoints.short,period).catch(() => ''),
      read(endpoints.mid,{...period,tmef1:dates[0],tmef2:dates.at(-1)}).catch(() => '')
    ]);
    try { return forecast(short,mid,now,preferred); }
    catch (error) {
      // 날씨누리 16구역 재조회는 외부 요청이 많아 Actions에서만 쓴다.
      if (!error.missing || !website) throw error;
      return forecast(short,mid,now,preferred,await websiteTemperatures(now,error.missing));
    }
  }
}

export const groups = {live:['obs','comment'],forecast:['brief','outlook','table']};

// Worker는 무료 플랜 외부 요청 한도(호출당 50건) 때문에 groups 묶음별로 나눠 수집한다.
export async function collectWeather(now = new Date(), loadPrevious, keys = [...groups.live,...groups.forecast], website = true) {
  const start = kstStamp(new Date(+now - 48*3600000));
  const end = kstStamp(now);
  const period = {tmfc1:start.slice(0,10),tmfc2:end.slice(0,10)};
  const dates = forecastDates(now);
  const requests = {
    obs: () => collectObservations(now),
    comment: () => orPage(read(endpoints.commentary,{tmfc1:start,tmfc2:end}).then(latestReport),'comment'),
    brief: () => preferredReport(govBrief,endpoints.brief,period,'brief'),
    outlook: () => preferredReport(() => govOutlook(now),endpoints.outlook,period,'outlook'),
    table: () => temperatureTable(now,period,dates,website)
  };
  const results = await Promise.allSettled(keys.map(key => requests[key]()));
  const failed = results.find(result => result.status === 'rejected');
  if (failed && !loadPrevious) throw failed.reason;
  const previous = failed ? await loadPrevious() : null;
  const snapshot = {updated:previous ? previous.updated : end,fallback:Boolean(previous)};
  if (failed) snapshot.errors = Object.fromEntries(keys.flatMap((key,i) =>
    results[i].status === 'rejected' ? [[key,String(results[i].reason?.message ?? results[i].reason)]] : []));
  keys.forEach((key,i) => {
    const picked = results[i].status === 'fulfilled' ? results[i].value : previous?.[key];
    snapshot[key] = previous ? preferFresh(picked, previous[key]) : picked;
  });
  return snapshot;
}
