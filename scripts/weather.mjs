export const cities = [
  ['서울','11B10101','11B10102'], ['인천','11B20201'], ['수원','11B20601'],
  ['춘천','11D10301'], ['원주','11D10401'], ['강릉','11D20501'], ['대전','11C20401'],
  ['세종','11C20404'], ['청주','11C10301'], ['광주','11F20501'], ['전주','11F10201'],
  ['부산','11H20201'], ['울산','11H20101'], ['대구','11H10701'], ['제주','11G00201']
];
const stations = [['서울',108],['인천',112],['대전',133],['광주',156],['대구',143],['울산',152],['부산',159]];

export function kstStamp(time) {
  return new Date(time.getTime() + 9 * 3600000).toISOString().replace(/\D/g,'').slice(0,12);
}

function temperature(value) {
  if (!/^-?\d+(\.\d+)?$/.test(value ?? '')) return null;
  const n = Number(value);
  return n > -90 && n < 65 ? n : null;
}

export function observations(raw, stamp) {
  const rows = raw.trim().split(/\r?\n/).map(line => line.trim().split(/\s+/));
  const values = stations.map(([name,id]) => {
    const row = rows.find(fields => fields[0] === stamp && Number(fields[1]) === id);
    const ta = temperature(row?.[11]);
    if (ta === null) throw Error(name + ' 관측값 누락');
    return [name,ta];
  });
  return {stamp,values};
}

export function cityObservationsXml(raw) {
  const attr = (tag,name) => tag?.match(new RegExp('\\b'+name+'="([^"]+)"'))?.[1] ?? '';
  const header = raw.match(/<weather\b[^>]*>/)?.[0];
  const stamp = attr(header,'year')+['month','day','hour'].map(key => attr(header,key).padStart(2,'0')).join('')+'00';
  if (!/^\d{12}$/.test(stamp)) throw Error('날씨누리 관측 시각 누락');
  const locals = raw.match(/<local\b[^>]*>/g) ?? [];
  const values = stations.map(([name,id]) => {
    const tag = locals.find(local => Number(attr(local,'stn_id')) === id);
    const value = temperature(attr(tag,'ta'));
    if (value === null) throw Error(name+' 날씨누리 관측값 누락');
    return [name,value];
  });
  return {stamp,values};
}

export function latestReport(raw) {
  const reports = [];
  for (const record of raw.split(/^\$0#/m).slice(1)) {
    const [header, ...lines] = record.trim().split(/\r?\n/);
    const [station, stamp] = header.split('#');
    // 기상청 응답에서 $1 본문은 다음 필드나 레코드 끝에서 종료된다.
    const body = lines.join('\n')
      .replace(/^\$1#[ \t]*/, '')
      .split(/^(?:\$\d+#|=[ \t]*$|#7777END\b)/m, 1)[0]
      .trim().replace(/#$/, '').trim();
    if (station === '108' && /^\d{12}$/.test(stamp) && body) reports.push({stamp, body});
  }
  const report = reports.sort((a,b) => b.stamp.localeCompare(a.stamp))[0];
  if (!report) throw Error('전국 발표자료 누락');
  return report;
}

export function forecastDates(now) {
  return Array.from({length:5}, (_,i) => kstStamp(new Date(+now + (i+2)*86400000)).slice(0,8));
}

export function forecast(short, mid, now, preferred = [], website = []) {
  const dates = forecastDates(now);
  const cells = new Map();
  function put(region, day, side, raw, stamp, priority, source = 1) {
    const value = temperature(String(raw ?? '').trim());
    if (value === null || !dates.includes(day)) return;
    const key = [region, day, side].join('/');
    const prev = cells.get(key);
    if (!prev || source > prev.source || (source === prev.source &&
        (stamp > prev.stamp || (stamp === prev.stamp && priority > prev.priority))))
      cells.set(key,{value,stamp,priority,source});
  }
  for (const [region,day,side,value,stamp,priority] of website) put(region,day,side,value,stamp,priority,0);
  for (const [region,day,side,value,stamp,priority] of preferred) put(region,day,side,value,stamp,priority,2);
  for (const [source, isShort] of [[mid,false],[short,true]]) {
    for (const line of source.split(/\r?\n/)) {
      const columns = isShort || line.includes(',') ? line.split(',') : line.trim().split(/\s+/);
      const [reg,stamp,effective,mod,...fields] = columns;
      if (!/^\d{12}$/.test(stamp ?? '') || !effective) continue;
      const day = effective.slice(0,8);
      if (isShort && mod === 'A02') {
        const hour = effective.slice(8,10);
        if (hour === '00' || hour === '12') put(reg,day,hour === '00' ? 'min':'max',fields[8],stamp,1);
      } else if (!isShort && mod === 'A01') {
        put(reg,day,'min',fields[2],stamp,0);
        put(reg,day,'max',fields[3],stamp,0);
      }
    }
  }
  const used = new Set();
  const missing = new Set();
  const rows = cities.map(([name,low,high=low]) => [name,...dates.map(day => {
    const pair = [[low,'min'],[high,'max']].map(([code,side]) => cells.get([code,day,side].join('/')));
    if (!pair[0]) missing.add(low);
    if (!pair[1]) missing.add(high);
    if (pair.some(x => !x)) return '';
    pair.forEach(x => { if (x.stamp) used.add(x.stamp); });
    return pair.map(x => x.value).join('/');
  })]);
  if (missing.size) throw Object.assign(Error('기온 예보 누락: '+[...missing].join(', ')),{missing});
  return {dates,rows,stamps:[...used].sort()};
}

// ponytail: 기상청 페이지는 서버가 그린 고정 클래스 HTML이라 정규식으로 읽는다. 중첩이 깨지면 DOM 파서로 바꾼다.
function pageStamp(text) {
  const marks = text.matchAll(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일[\s\S]{0,40}?(\d{1,2})\s*[:시]\s*(\d{2})/g);
  const found = [...marks].at(-1);
  if (!found) return '';
  return found[1] + found.slice(2).map(value => value.padStart(2,'0')).join('');
}

function pageText(html) {
  return html
    .replace(/<br\s*\/?>/gi,'\n')
    .replace(/<\/(?:span|p|li|div)>/gi,'\n')
    .replace(/<[^>]+>/g,'')
    .replace(/&nbsp;/g,' ')
    .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&')
    .replace(/&#(\d+);/g,(_, code) => String.fromCharCode(Number(code)))
    .split('\n').map(line => line.replace(/[ \t]+/g,' ').trim()).filter(Boolean)
    .join('\n');
}

function pageRegion(html, marker) {
  const start = html.indexOf(marker);
  if (start < 0) throw Error('기상청 페이지 영역 누락');
  return html.slice(start);
}

export function shortTermPage(html) {
  const region = pageRegion(html,'id="after-dfs-forecast"');
  const summary = region.match(/<p class="summary">([\s\S]*?)<\/p>/);
  const stamp = pageStamp(region.slice(0, summary?.index ?? 0).match(/class="cmp-view-announce"([\s\S]*?)<\/div>/)?.[1] ?? '');
  if (!summary || !stamp) throw Error('단기 개황 누락');
  return {stamp, body:pageText(summary[1])};
}

export function midTermPage(html) {
  const start = html.indexOf('class="box-summary"');
  if (start < 0) throw Error('중기 개황 누락');
  const item = html.slice(start).match(/<ul class="txt">\s*<li>([\s\S]*?)<\/li>/);
  const stamp = pageStamp(html.slice(Math.max(0, start - 1000), start));
  if (!item || !stamp) throw Error('중기 개황 누락');
  return {stamp, body:pageText(item[1])};
}

export function preferFresh(next, prev) {
  if (!next) return prev;
  if (!prev?.stamp || !next.stamp) return next;
  return next.stamp >= prev.stamp ? next : prev;
}

export function commentaryPage(html) {
  const start = html.indexOf('class="cmp-view-content"');
  if (start < 0) throw Error('날씨 해설 누락');
  const head = html.slice(Math.max(0, start - 1200), start);
  const announce = head.match(/class="cmp-view-announce"([\s\S]*?)<\/div>/)?.[1] ?? '';
  const paragraph = html.slice(start).match(/<p>([\s\S]*?)<\/p>/);
  const stamp = pageStamp(announce);
  if (!paragraph || !stamp) throw Error('날씨 해설 누락');
  return {stamp, body:pageText(paragraph[1])};
}
