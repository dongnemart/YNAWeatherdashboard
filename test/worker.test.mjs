import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import { collectWeather } from '../scripts/kma.mjs';
import { kstStamp } from '../scripts/weather.mjs';

const stations = [108,112,133,156,143,152,159];
function observationResponse(url) {
  const rows = stations.map(station => [url.searchParams.get('tm'),station,...Array(9).fill(0),7.5].join(' '));
  return new Response(rows.join('\n'));
}
function kv(entries) {
  const store = new Map(Object.entries(entries).map(([key,value]) => [key,JSON.stringify(value)]));
  return {store,get:async key => store.has(key) ? JSON.parse(store.get(key)) : null,put:async (key,value) => { store.set(key,value); }};
}

test('방문자 요청은 KV만 읽고 수동 갱신은 관측 API를 다시 호출한다',async t => {
  const origin = 'https://dongnemart.github.io';
  const stamp = kstStamp(new Date()).slice(0,10)+'00';
  const env = {WEATHER:kv({
    live:{updated:stamp,cachedAt:Date.now(),obs:{stamp,values:[['서울',3]]}},
    forecast:{updated:stamp,cachedAt:Date.now(),brief:{stamp,body:'개황'}}
  })};
  const fetch = t.mock.method(globalThis,'fetch',async url => {
    assert.equal(url.pathname,'/api/typ01/url/kma_sfctm2.php');
    return observationResponse(url);
  });
  const call = (path,method='GET',headers={Origin:origin}) => worker.fetch(new Request('https://example.test/'+path,{method,headers}),env);
  const cached = await (await call('weather')).json();
  assert.equal(cached.obs.values[0][1],3);
  assert.equal(cached.brief.body,'개황');
  assert.equal(fetch.mock.callCount(),0);
  assert.equal((await (await call('observations','POST')).json()).values[0][1],7.5);
  assert.equal(fetch.mock.callCount(),1);
  assert.equal((await (await call('weather')).json()).obs.values[0][1],7.5);
  assert.equal(fetch.mock.callCount(),1);
  assert.equal((await call('weather','GET',{})).status,403);
  const health = await call('health','GET',{});
  assert.equal(health.status,200);
  assert.equal((await health.json()).live.ok,true);
});

test('일부 항목이 실패하면 직전 값으로 채우고 실패 원인을 남긴다',async t => {
  t.mock.method(globalThis,'fetch',async input => {
    const url = new URL(input);
    return url.pathname === '/api/typ01/url/kma_sfctm2.php' ? observationResponse(url) : new Response('',{status:503});
  });
  const previous = {updated:'202612040000',comment:{stamp:'202612040000',body:'이전 해설'}};
  const snapshot = await collectWeather(new Date(),async () => previous,['obs','comment']);
  assert.equal(snapshot.fallback,true);
  assert.equal(snapshot.obs.values[0][1],7.5);
  assert.equal(snapshot.comment.body,'이전 해설');
  assert.match(snapshot.errors.comment,/503/);
  assert.equal(snapshot.errors.obs,undefined);
  assert.equal('table' in snapshot,false);
});
