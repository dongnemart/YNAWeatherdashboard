import { cityObservationsXml, forecast, kstStamp, latestReport, observations } from './weather.mjs';

const endpoints = {
  observations: 'https://apihub.kma.go.kr/api/typ01/url/kma_sfctm2.php?stn=0&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  commentary: 'https://apihub.kma.go.kr/api/typ01/url/wthr_cmt_rpt.php?stn=108&subcd=0&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  brief: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_ds.php?stn=108&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  outlook: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_ws.php?stn=108&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  short: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_dl2.php?disp=1&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  mid: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_wc.php?disp=1&help=0&authKey=GMwu51MqTs2MLudTKr7NxA'
};

async function read(endpoint, times = {}) {
  const url = new URL(endpoint);
  for (const [name, value] of Object.entries(times)) url.searchParams.set(name, value);
  const res = await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(12000)});
  if (!res.ok) throw Error(url.pathname + ' HTTP ' + res.status);
  const bytes = await res.arrayBuffer();
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch { return new TextDecoder('euc-kr').decode(bytes); }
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
export async function collectWeather(now = new Date(), current = collectObservations(now)) {
  const start = kstStamp(new Date(+now - 48*3600000));
  const end = kstStamp(now);
  const period = {tmfc1:start.slice(0,10),tmfc2:end.slice(0,10)};
  const [obs, comment, brief, outlook, short, mid] = await Promise.all([
    current,
    read(endpoints.commentary,{tmfc1:start,tmfc2:end}),
    read(endpoints.brief,period), read(endpoints.outlook,period),
    read(endpoints.short,period), read(endpoints.mid,period)
  ]);
  return {updated:end,obs,comment:latestReport(comment),
    brief:latestReport(brief),outlook:latestReport(outlook),table:forecast(short,mid,now)};
}
