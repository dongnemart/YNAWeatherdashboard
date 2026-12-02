import { kstStamp } from './weather.mjs';

// 날씨누리 대체 조회에만 사용하는 각 예보구역의 대표 지점이다.
const locations = {
  '11B10101':['1111053000',37.571,126.966],
  '11B10102':['1168058000',37.514,127.049],
  '11B20201':['2820051000',37.456,126.705],
  '11B20601':['4111566000',37.2636,127.0286],
  '11D10301':['5111052000',37.8813,127.7298],
  '11D10401':['5113051500',37.3422,127.9202],
  '11D20501':['5115055000',37.7519,128.8761],
  '11C20401':['3017063000',36.3504,127.3845],
  '11C20404':['3611056500',36.480,127.289],
  '11C10301':['4311152500',36.6424,127.489],
  '11F20501':['1224000000',35.149483,126.89341],
  '11F10201':['5211151000',35.8242,127.148],
  '11H20201':['2600000000',35.1796,129.0756],
  '11H20101':['3114056000',35.5395,129.311],
  '11H10701':['2711051700',35.8714,128.6014],
  '11G00201':['5011059000',33.4996,126.5312]
};

export function websiteTemperatureRows(html,regId,now) {
  const raw = html.match(/const rawDailyItems = (.+);/)?.[1];
  if (!raw) throw Error(regId+' 날씨누리 일별 예보 누락');
  const clocks = [
    html.match(/단기예보\(현재부터[\s\S]{0,90}?<b>(\d\d)\.(\d\d)\.\([^)]*\)\s*(\d\d):(\d\d)/),
    html.match(/class="midterm-updated">(\d\d)\.(\d\d)\.\([^)]*\)\s*(\d\d):(\d\d)/)
  ];
  const stamps = clocks.map(clock => {
    if (!clock) return '';
    const [,month,day,hour,minute] = clock;
    const published = [0,1,2].map(offset => kstStamp(new Date(+now-offset*86400000)).slice(0,8))
      .find(date => date.slice(4) === month+day);
    return published ? published+hour+minute : '';
  });
  return JSON.parse(raw).filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && !row.duplicated).flatMap(row => {
    const date = row.date.replaceAll('-','');
    const stamp = stamps[Number(row.midtermForecast)] ?? '';
    return [
      [regId,date,'min',row.tmnText?.replace('℃',''),stamp,0],
      [regId,date,'max',row.tmxText?.replace('℃',''),stamp,0]
    ];
  });
}

export async function websiteTemperatures(now,codes) {
  const result = [];
  const signal = AbortSignal.timeout(9000);
  async function read(regId) {
    const [code,lat,lon] = locations[regId];
    const query = new URLSearchParams({code,lat,lon,hr1:'Y',unit:'m/s'});
    const response = await fetch('https://www.weather.go.kr/w/wnuri-fct2021/main/digital-forecast.do?'+query,{signal});
    if (!response.ok) throw Error(regId+' 날씨누리 HTTP '+response.status);
    return websiteTemperatureRows(await response.text(),regId,now);
  }
  const regions = [...codes];
  for (let i=0;i<regions.length && !signal.aborted;i+=4) {
    const batch = await Promise.allSettled(regions.slice(i,i+4).map(regId =>
      read(regId).catch(() => read(regId))
    ));
    for (const part of batch) if (part.status === 'fulfilled') result.push(...part.value);
  }
  return result;
}
