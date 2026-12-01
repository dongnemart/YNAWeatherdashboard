import { writeFile, rename } from 'node:fs/promises';
import { forecast, kstStamp, latestReport, observations } from './weather.mjs';

const endpoints = {
  observations: 'https://apihub.kma.go.kr/api/typ01/url/kma_sfctm2.php?stn=0&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  commentary: 'https://apihub.kma.go.kr/api/typ01/url/wthr_cmt_rpt.php?stn=108&subcd=0&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  brief: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_ds.php?stn=108&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  outlook: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_ws.php?stn=108&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  short: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_dl2.php?disp=1&help=0&authKey=GMwu51MqTs2MLudTKr7NxA',
  mid: 'https://apihub.kma.go.kr/api/typ01/url/fct_afs_wc.php?disp=1&help=0&authKey=GMwu51MqTs2MLudTKr7NxA'
};
const now = new Date();
const start = kstStamp(new Date(+now - 48*3600000));
const end = kstStamp(now);

async function read(endpoint, times = {}) {
  const url = new URL(endpoint);
  for (const [name, value] of Object.entries(times)) url.searchParams.set(name, value);
  const res = await fetch(url,{signal:AbortSignal.timeout(40000)});
  if (!res.ok) throw Error(url.pathname + ' HTTP ' + res.status);
  const bytes = await res.arrayBuffer();
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch { return new TextDecoder('euc-kr').decode(bytes); }
}
async function current() {
  // 정시 직후에는 관측소별 전송이 끝나지 않을 수 있다.
  for (const hoursAgo of [0,1]) {
    const tm = kstStamp(new Date(+now - hoursAgo*3600000)).slice(0,10)+'00';
    const raw = await read(endpoints.observations,{tm});
    try { return observations(raw,tm); }
    catch (error) { if (hoursAgo === 1) throw error; }
  }
}
const period = {tmfc1:start.slice(0,10),tmfc2:end.slice(0,10)};
const [obs, comment, brief, outlook, short, mid] = await Promise.all([
  current(),
  read(endpoints.commentary,{tmfc1:start,tmfc2:end}),
  read(endpoints.brief,period), read(endpoints.outlook,period),
  read(endpoints.short,period), read(endpoints.mid,period)
]);
const snapshot = {updated:end,obs,comment:latestReport(comment),
  brief:latestReport(brief),outlook:latestReport(outlook),table:forecast(short,mid,now)};
const target = new URL('../weather-data.js',import.meta.url);
const tmp = new URL(target.href+'.'+process.pid+'.tmp');
await writeFile(tmp,'window.weatherData = '+JSON.stringify(snapshot)+';\n');
await rename(tmp,target);
console.log('자료 갱신 완료', end, snapshot.table.rows.length, '개 도시');
