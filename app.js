const $ = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('[role=tab]')];
function activate(tab) {
  for (const item of tabs) {
    const selected = item === tab;
    item.setAttribute('aria-selected',selected);
    item.tabIndex = selected ? 0 : -1;
    $(item.getAttribute('aria-controls')).hidden = !selected;
  }
  if (tab.id === 'dust-tab') loadDust();
}
for (const [i,tab] of tabs.entries()) {
  tab.onclick = () => activate(tab);
  tab.onkeydown = e => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault();
    const step = e.key === 'ArrowLeft' ? -1 : 1;
    const next = tabs[e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length-1 : (i+step+tabs.length)%tabs.length];
    activate(next);
    next.focus();
  };
}
function element(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

// 원본의 텍스트와 표 병합 구조만 복사한다.
function dustTable(source) {
  const wrap = element('div','','scroll');
  const table = document.createElement('table');
  table.createCaption().textContent = source.caption?.textContent.trim() || '지역별 미세먼지 예보';
  for (const group of [source.tHead,...source.tBodies].filter(Boolean)) {
    const section = table.appendChild(document.createElement(group.localName));
    for (const original of group.rows) {
      const row = section.insertRow();
      for (const cell of original.cells) {
        const copy = element(cell.localName,cell.textContent.trim());
        copy.rowSpan = cell.rowSpan;
        copy.colSpan = cell.colSpan;
        row.append(copy);
      }
    }
  }
  wrap.append(table);
  return wrap;
}

let dustLoading = false;
let dustLoadedAt = 0;
async function loadDust() {
  if (dustLoading || Date.now()-dustLoadedAt < 300000) return;
  dustLoading = true;
  const status = $('dust-status');
  const previousStatus = status.textContent;
  status.textContent = '에어코리아 예보를 불러오는 중입니다.';
  try {
    // Worker 프록시를 먼저 쓰고, 실패하면 제3자 프록시로 넘어간다.
    const sources = [
      weatherApi && [weatherApi+'/dust',{signal:AbortSignal.timeout(20000)}],
      ['https://r.jina.ai/https://airkorea.or.kr/web/dustForecast?pMENU_NO=113',
        {headers:{'X-Respond-With':'html'}, signal:AbortSignal.timeout(45000), credentials:'omit'}]
    ].filter(Boolean);
    let html;
    for (const [url,options] of sources) {
      try {
        const response = await fetch(url,options);
        if (response.ok) { html = await response.text(); break; }
      } catch { /* 다음 경로로 넘어간다. */ }
    }
    if (!html) throw Error('예보 조회 실패');
    const template = document.createElement('template');
    template.innerHTML = html;
    const doc = template.content;
    let day = doc.querySelector('#dustContent');
    const days = document.createDocumentFragment();
    for (const label of ['오늘','내일','모레']) {
      const date = day?.querySelector('.isanghanUI')?.textContent.trim();
      if (!date?.startsWith(label)) break;
      const description = day.querySelector('.sulmyung');
      if (!description || (label !== '모레' && !description.querySelector('table')))
        throw Error('예보 본문 또는 표 누락');
      days.append(element('h3',date));
      for (const block of description.children) {
        const table = block.querySelector('table');
        if (table) days.append(dustTable(table));
        else if (block.matches('p,strong')) days.append(element(block.matches('strong')?'h4':'p',block.textContent.trim()));
      }
      day = day.nextElementSibling;
    }
    if (!days.childElementCount) throw Error('예보 본문 누락');
    const issue = doc.querySelector('.whiteBlueBox')?.textContent.match(/\d{4}년\s*\d+월\s*\d+일\s*\d+시/)?.[0];
    $('dust-days').replaceChildren(days);
    status.textContent = issue ? issue+' 발표 · 에어코리아' : '에어코리아 발표';
    dustLoadedAt = Date.now();
  } catch {
    status.textContent = dustLoadedAt ? previousStatus : '예보를 불러오지 못했습니다.';
    const retry = element('button','다시 조회','copy');
    retry.onclick = loadDust;
    status.append(retry);
  } finally {
    dustLoading = false;
  }
}
function stamp(s) {
  return Number(s.slice(4,6))+'월 '+Number(s.slice(6,8))+'일 '+s.slice(8,10)+':'+s.slice(10,12);
}
function dateOf(s) {
  return new Date(s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6,8)+'T00:00:00+09:00');
}

const specialDayMonths = new Map();
function specialDaysForMonth(month) {
  if (!specialDayMonths.has(month)) {
    const operations = ['getHoliDeInfo','getRestDeInfo','getAnniversaryInfo','get24DivisionsInfo','getSundryDayInfo'];
    const query = new URLSearchParams({
      ServiceKey:'0d9fc28c2bdc5f654115e885c2d52abc96f0596638295b306ea97c61389c0fe1',
      solYear:month.slice(0,4), solMonth:month.slice(4), pageNo:'1', numOfRows:'100'
    });
    const pending = Promise.all(operations.map(async operation => {
      const response = await fetch('https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/'+operation+'?'+query,{
        signal:AbortSignal.timeout(10000)
      });
      if (!response.ok) throw Error('특일 API HTTP '+response.status);
      const xml = new DOMParser().parseFromString(await response.text(),'application/xml');
      if (xml.querySelector('resultCode')?.textContent.trim() !== '00') throw Error('특일 API 응답 오류');
      return [...xml.querySelectorAll('items > item')].map(item => ({
        date:item.querySelector('locdate')?.textContent.trim(),
        name:item.querySelector('dateName')?.textContent.trim()
      }));
    })).then(results => results.flat()).catch(error => {
      specialDayMonths.delete(month);
      throw error;
    });
    specialDayMonths.set(month,pending);
  }
  return specialDayMonths.get(month);
}

async function renderSpecialDays(now) {
  const dayStamp = date => date.toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'}).replaceAll('-','');
  const today = dayStamp(now);
  const tomorrow = dayStamp(new Date(+now+86400000));
  const status = $('special-days');
  status.dataset.date = today;
  try {
    const names = await Promise.all([today,tomorrow].map(async date => {
      const records = await specialDaysForMonth(date.slice(0,6));
      return [...new Set(records.filter(row => row.date === date && row.name).map(row => row.name))].join('·');
    }));
    if (status.dataset.date !== today) return;
    const [todayName,tomorrowName] = names;
    const tomorrowPrefix = todayName || tomorrowName ? '내일은' : '내일도';
    status.textContent = '오늘은 '+(todayName || '보통날')+'입니다. '+tomorrowPrefix+' '+(tomorrowName || '보통날')+'입니다';
  } catch {
    if (status.dataset.date === today) status.textContent = '특일 정보를 불러오지 못했습니다.';
  }
}

function report(id,title,icon,data, published = stamp(data.stamp)+' 발표') {
  const card = $(id);
  const open = card.querySelector('.expand')?.getAttribute('aria-expanded') === 'true';
  card.innerHTML = '<div class="report-title"><span class="report-icon"><svg class="icon" aria-hidden="true"><use href="#'+icon+'"/></svg></span></div>';
  card.firstChild.append(element('h2',title));
  const body = element('p',data.body.replace(/[ \t]+/g,' '),'body');
  card.append(element('small',published),body);
  if (id === 'outlook') return;
  const button = element('button','','expand');
  const toggle = expanded => {
    body.classList.toggle('clamped',!expanded);
    button.setAttribute('aria-expanded',expanded);
    button.textContent = expanded ? '접기  −' : '전체 보기  ＋';
  };
  toggle(open);
  button.onclick = () => toggle(button.getAttribute('aria-expanded') !== 'true');
  card.append(button);
}

function loadForecaster() {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.setAttribute('sandbox','allow-scripts');
  // 외부 스크립트는 격리된 프레임에서 실행하고 필요한 값만 받는다.
  frame.srcdoc = '<meta charset="utf-8"><script src="https://www.kma.go.kr/kma/wtouch/wtouchQListJs.jsp" charset="utf-8"></script><script>' +
    'const item = window.wtouchqlist?.list?.find(row => typeof row.content === "string" && row.content.includes("예보관리포트"));' +
    'parent.postMessage(item ? {content:item.content, video:item.video, pubDate:item.pubDate} : null,"*");</script>';
  function cleanup() {
    clearTimeout(timeout);
    window.removeEventListener('message',receive);
    frame.remove();
  }
  function fail() {
    cleanup();
    $('forecaster-status').textContent = '최신 리포트를 불러오지 못했습니다.';
  }
  function receive(event) {
    if (event.source !== frame.contentWindow || event.origin !== 'null') return;
    const item = event.data;
    if (typeof item?.content !== 'string' || !item.content.trim()) return fail();
    cleanup();
    const template = document.createElement('template');
    template.innerHTML = item.content.replace(/<br\s*\/?>/gi,'\n');
    const body = template.content.textContent.trim();
    const published = typeof item.pubDate === 'string' ? item.pubDate.slice(0,16)+' 게시 · 기상청 옙TV' : '기상청 옙TV';
    report('forecaster','예보관 리포트','doc',{body},published);
    const match = /^https:\/\/(?:youtu\.be\/|(?:www\.)?youtube\.com\/(?:watch\?v=|embed\/))([\w-]{11})(?:[?&#].*)?$/.exec(item.video);
    if (!match) return;
    const link = element('a','유튜브에서 보기');
    link.href = 'https://www.youtube.com/watch?v='+match[1];
    $('forecaster').append(link);
  }
  const timeout = setTimeout(fail,15000);
  window.addEventListener('message',receive);
  document.body.append(frame);
}

let latestWeather;
let workerUnavailable = false;
let browserForecastShown = false;
let manualObservation;
function renderObservation(obs) {
  $('copy-sentence').disabled = false;
  $('observed').textContent = stamp(obs.stamp)+' 관측 · °C';
  const hour = Number(obs.stamp.slice(8,10));
  const parts = obs.values.map(([city,temp]) => city+' '+temp+'도');
  $('sentence').textContent = (hour<12?'오전 ':'오후 ')+(hour%12 || 12)+'시 현재 주요 도시 기온은 '+parts.join(', ')+'다.';
  $('cities').replaceChildren(...obs.values.map(([city,temp]) => {
    const cell = element('div',city,'city');
    const value = element('strong',temp);
    value.append(element('sup','°'));
    cell.append(value);
    return cell;
  }));
}

function newerPart(current, incoming) {
  if (!current) return incoming;
  if (!incoming?.stamp || !current.stamp) return incoming || current;
  return incoming.stamp >= current.stamp ? incoming : current;
}
function mergeWeather(current, incoming) {
  if (!current) return incoming;
  if (!incoming) return current;
  const merged = {...current,...incoming};
  for (const key of ['info','comment','commentMid','brief','outlook','obs']) merged[key] = newerPart(current[key], incoming[key]);
  const currentDay = current.table?.dates[0] ?? '';
  const incomingDay = incoming.table?.dates[0] ?? '';
  if (currentDay > incomingDay || (currentDay === incomingDay &&
      (current.table?.stamps?.at(-1) ?? '') > (incoming.table?.stamps?.at(-1) ?? ''))) merged.table = current.table;
  merged.updated = [current.updated, incoming.updated].filter(Boolean).sort().at(-1);
  return merged;
}
function render(data) {
  const today = new Date();
  $('day').textContent = today.toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric',weekday:'long'});
  renderSpecialDays(today);
  const warning = $('problem');
  warning.hidden = false;
  if (!data) {
    warning.textContent = '기상 자료를 불러오지 못했습니다. 잠시 뒤 다시 접속해 주세요.';
    $('copy-table').disabled = true;
    $('copy-sentence').disabled = !manualObservation;
    return;
  }
  latestWeather = data;
  const obs = manualObservation?.stamp >= (data.obs?.stamp ?? '') ? manualObservation : data.obs;
  const age = obs ? (+today - +dateOf(obs.stamp))/3600000 - Number(obs.stamp.slice(8,10)) : 0;
  warning.textContent = age >= 2 ? '관측 자료 갱신이 지연되고 있습니다. 각 자료의 기준 시각을 확인해 주세요.' : '';
  if (!warning.textContent && data.fallback)
    warning.textContent = '일부 자료의 조회가 지연되어 마지막 정상 자료를 함께 표시합니다.';
  const expectedStart = new Date(+today + (48+9)*3600000).toISOString().slice(0,10).replaceAll('-','');
  if (data.table && data.table.dates[0] !== expectedStart)
    warning.textContent = '이전 날짜에 수집한 자료입니다. 오늘 기준 예보표가 갱신되기 전까지 마지막 발표 자료를 표시합니다.';
  if (workerUnavailable) {
    const message = browserForecastShown
      ? '예보는 공공데이터포털 자료를 표시합니다. 실시간 서버 연결이 지연되어 관측 시각을 확인해 주세요.'
      : '실시간 서버에 연결할 수 없어 마지막 정상 자료를 표시합니다.';
    warning.textContent = [message,warning.textContent].filter(Boolean).join(' ');
  }
  warning.hidden = !warning.textContent;
  $('copy-table').disabled = !data.table;
  $('copy-sentence').disabled = !obs;
  $('updated').textContent = data.updated ? stamp(data.updated)+' 전체 갱신' : '';
  if (obs) renderObservation(obs);
  const cards = [
    ['info','info','기상 속보','doc'],
    ['brief','brief','단기 개황','wind'],
    ['comment','comment','날씨 해설 (단기)','doc'],
    ['outlook','outlook','중기 개황','wind'],
    ['comment-mid','commentMid','날씨 해설 (중기)','doc']
  ];
  for (const [id,key,title,icon] of cards) {
    $(id).hidden = !data[key];
    if (!data[key]) continue;
    const seq = data[key].seq ? ' · 제'+data[key].seq+'호' : '';
    report(id,title,icon,data[key],stamp(data[key].stamp)+' 발표'+seq);
  }
  const table = document.querySelector('#week table');
  table.closest('.table-box').hidden = !data.table;
  if (!data.table) return;
  table.replaceChildren();
  const header = table.createTHead().insertRow();
  const labels = data.table.dates.map(d => {
    const dow = dateOf(d).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',weekday:'short'});
    return Number(d.slice(6,8))+'일('+dow+')';
  });
  for (const label of ['도시',...labels]) {
    const th = element('th',label);
    th.scope = 'col';
    header.append(th);
  }
  const body = table.createTBody();
  for (const [city,...values] of data.table.rows) {
    const row = body.insertRow();
    const name = element('th',city);
    name.scope = 'row';
    row.append(name,...values.map(value => element('td',value)));
  }
  $('range').textContent = '최저/최고기온 (°C) · '+data.table.stamps.map(stamp).join(', ')+' 발표';
}
let timer;
function notify(value) {
  $('notice').textContent = value;
  clearTimeout(timer);
  timer = setTimeout(() => $('notice').textContent = '',3500);
}
async function copy(tableMode) {
  const table = document.querySelector('table');
  const text = tableMode ? [...table.rows].map(row => [...row.cells].map(c => c.textContent).join('\t')).join('\n') : $('sentence').textContent;
  const html = tableMode ? table.outerHTML : '';
  try {
    if (tableMode) await navigator.clipboard.write([new ClipboardItem({
      'text/plain':new Blob([text],{type:'text/plain'}),
      'text/html':new Blob([html],{type:'text/html'})
    })]);
    else await navigator.clipboard.writeText(text);
  } catch {
    function onCopy(e) {
      e.preventDefault();
      e.clipboardData.setData('text/plain',text);
      if (tableMode) e.clipboardData.setData('text/html',html);
    }
    document.addEventListener('copy',onCopy);
    let ok;
    try { ok = document.execCommand('copy'); }
    finally { document.removeEventListener('copy',onCopy); }
    if (!ok) return notify('복사 권한을 확인해 주세요.');
  }
  notify(tableMode ? '기온 표를 복사했습니다.' : '기온 문장을 복사했습니다.');
}
$('copy-table').onclick = () => copy(true);
$('copy-sentence').onclick = () => copy(false);

const weatherApi = document.querySelector('meta[name=weather-api]')?.content;
const refreshButton = $('refresh-observations');
async function liveWeather(path,method = 'GET') {
  const res = await fetch(weatherApi+path,{method,signal:AbortSignal.timeout(45000)});
  if (!res.ok) throw Error('기상청 자료 요청 실패');
  return res.json();
}

refreshButton.onclick = async () => {
  refreshButton.disabled = true;
  refreshButton.textContent = '갱신 중…';
  try {
    const obs = await liveWeather('/observations','POST');
    const previous = manualObservation?.stamp >= (latestWeather?.obs.stamp ?? '') ? manualObservation : latestWeather?.obs;
    if (!previous || obs.stamp >= previous.stamp) manualObservation = obs;
    if (latestWeather) render(latestWeather);
    else renderObservation(manualObservation);
    notify(stamp(obs.stamp)+' 관측 자료를 확인했습니다.');
  } catch {
    notify('현재 기온을 실시간으로 조회할 수 없습니다. 기존 관측 시각을 확인해 주세요.');
  } finally {
    refreshButton.disabled = false;
    refreshButton.textContent = '갱신';
  }
};

render(window.weatherData);
loadForecaster();
if (location.protocol.startsWith('http')) {
  async function refreshLive() {
    const shownDirectly = new Set();
    const direct = import('./scripts/browser-forecast.mjs?v=20261204-info')
      .then(module => module.loadBrowserForecast(new Date(),(name,value) => {
        shownDirectly.add(name);
        browserForecastShown = true;
        render(mergeWeather(latestWeather,{[name]:value}));
      }))
      .catch(() => {});
    try {
      const data = await liveWeather('/weather');
      workerUnavailable = false;
      // 같은 발표분이면 브라우저에서 이미 표시한 자료를 유지한다.
      for (const name of shownDirectly) {
        const current = latestWeather?.[name];
        if (name === 'table') {
          if (current?.dates[0] === data.table?.dates[0] &&
              current?.stamps.at(-1) === data.table?.stamps.at(-1)) delete data.table;
        } else if (current?.stamp === data[name]?.stamp) delete data[name];
      }
      render(mergeWeather(latestWeather,data));
    } catch {
      workerUnavailable = true;
      render(latestWeather);
    }
    await direct;
  }
  function refresh() {
    if (document.hidden) return;
    const script = document.createElement('script');
    script.src = 'weather-data.js?t='+Date.now();
    script.onload = () => {
      render(mergeWeather(window.weatherData, latestWeather));
      script.remove();
    };
    script.onerror = () => script.remove();
    document.head.append(script);
  }
  if (weatherApi) {
    refreshButton.hidden = false;
    refreshLive();
  }
  setInterval(refresh,300000);
  document.addEventListener('visibilitychange',refresh);
}
