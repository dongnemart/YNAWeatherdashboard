import { cities, kstStamp } from './weather.mjs';

const base = 'https://apis.data.go.kr/1360000/';
const key = '0d9fc28c2bdc5f654115e885c2d52abc96f0596638295b306ea97c61389c0fe1';
const services = {getLandFcst:'VilageFcstMsgService',getWthrSituation:'VilageFcstMsgService',getWthrInfo:'WthrWrnInfoService'};
const codes = [...new Set(cities.flatMap(city => city.slice(1)))];

async function items(operation, params, signal = AbortSignal.timeout(8000)) {
  const query = new URLSearchParams({...params, ServiceKey:key, pageNo:1, numOfRows:30, dataType:'JSON'});
  const service = services[operation] ?? 'MidFcstInfoService';
  const response = await fetch(base+service+'/'+operation+'?'+query,{signal});
  if (!response.ok) throw Error(operation+' HTTP '+response.status);
  const text = await response.text();
  let data;
  try { data = JSON.parse(text).response; }
  catch {
    // 키 만료·한도 초과 등은 JSON 요청에도 XML(OpenAPI_ServiceResponse)로 온다.
    const code = text.match(/<returnReasonCode>([^<]*)/)?.[1] ?? text.match(/<resultCode>([^<]*)/)?.[1] ?? '형식 오류';
    throw Error(operation+' 공공데이터포털 오류 '+code);
  }
  const rows = data?.body?.items?.item;
  if (data?.header?.resultCode !== '00' || !Array.isArray(rows) || !rows.length)
    throw Error(operation+' 예보 자료 누락');
  return rows;
}

function report(stamp, body) {
  if (!/^\d{12}$/.test(stamp) || typeof body !== 'string' || !body.trim())
    throw Error('공공데이터포털 발표문 누락');
  return {stamp:String(stamp),body:body.trim()};
}

export async function govBrief() {
  const [row] = await items('getWthrSituation',{stnId:108});
  return report(row.tmFc,row.wfSv1);
}

// 기상정보문: 최근 사흘 중 가장 늦은 발표 하나.
export async function govInfo(now = new Date()) {
  const day = time => kstStamp(time).slice(0,8);
  const rows = await items('getWthrInfo',{stnId:108,fromTmFc:day(new Date(+now-2*86400000)),toTmFc:day(now)});
  const row = rows.reduce((a,b) => String(b.tmFc) > String(a.tmFc) ? b : a);
  return {...report(String(row.tmFc),row.t1),seq:row.tmSeq};
}

function midIssue(now) {
  const time = new Date(+now-6*3600000);
  const stamp = kstStamp(time);
  return stamp.slice(0,8)+(Number(stamp.slice(8,10)) >= 12 ? '1800' : '0600');
}

export async function govOutlook(now) {
  for (const time of [now,new Date(+now-12*3600000)]) {
    const tmFc = midIssue(time);
    try {
      const [row] = await items('getMidFcst',{stnId:108,tmFc});
      return report(tmFc,row.wfSv);
    } catch (error) { if (time !== now) throw error; }
  }
}

function midnight(stamp) {
  return Date.parse(stamp.slice(0,4)+'-'+stamp.slice(4,6)+'-'+stamp.slice(6,8)+'T00:00:00+09:00');
}

export function govShortTemperatures(rows) {
  return rows.flatMap(({announceTime,numEf,regId,ta}) => {
    const stamp = String(announceTime);
    if (!/^\d{12}$/.test(stamp) || !Number.isInteger(numEf) || numEf < 0) return [];
    // 05시 발표의 발효번호 0은 00시, 11시·17시 발표는 12시다.
    const step = numEf+(Number(stamp.slice(8,10)) >= 11 ? 1 : 0);
    const date = kstStamp(new Date(midnight(stamp)+step*12*3600000)).slice(0,8);
    return [[regId,date,step%2 ? 'max' : 'min',ta,stamp,1]];
  });
}

export function govMidTemperatures(row, stamp) {
  return Array.from({length:8},(_,i) => i+3).flatMap(offset => {
    const date = kstStamp(new Date(midnight(stamp)+offset*86400000)).slice(0,8);
    return [['min','Min'],['max','Max']].map(([side,field]) => [
      row.regId,date,side,row['ta'+field+offset],stamp,0
    ]);
  });
}

export async function govTemperatures(now) {
  const signal = AbortSignal.timeout(12000);
  const firstRegion = codes[0];
  const evening = new Date(+now-18*3600000);
  const mid = (async () => {
    for (const time of [evening,new Date(+evening-86400000)]) {
      const tmFc = kstStamp(time).slice(0,8)+'1800';
      try {
        const [row] = await items('getMidTa',{regId:firstRegion,tmFc},signal);
        return {tmFc,row};
      } catch { if (signal.aborted) break; }
    }
    return null;
  })();
  // 브라우저 호스트당 동시 연결(6개)에 맞춰 세 도시(요청 6건)씩 조회한다.
  const result = [];
  for (let i=0;i<codes.length && !signal.aborted;i+=3) {
    const batch = await Promise.allSettled(codes.slice(i,i+3).flatMap(regId => [
      items('getLandFcst',{regId},signal).then(govShortTemperatures),
      mid.then(async issue => {
        if (!issue) return [];
        const {tmFc,row} = issue;
        const data = regId === firstRegion ? row : (await items('getMidTa',{regId,tmFc},signal))[0];
        return govMidTemperatures(data,tmFc);
      })
    ]));
    for (const part of batch) if (part.status === 'fulfilled') result.push(...part.value);
    if (i === 0 && !result.length) throw Error('공공데이터포털 기온예보 응답 없음');
  }
  return result;
}
