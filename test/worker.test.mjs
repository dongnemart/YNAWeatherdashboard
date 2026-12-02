import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';
import { kstStamp } from '../scripts/weather.mjs';

test('자동 조회는 저장한 자료를 쓰고 수동 갱신은 관측 API를 다시 호출한다',async t => {
  const origin = 'https://dongnemart.github.io';
  const stamp = kstStamp(new Date()).slice(0,10)+'00';
  const data = {updated:stamp,cachedAt:Date.now(),obs:{stamp,values:[['서울',3]]}};
  const entries = new Map();
  const before = globalThis.caches;
  globalThis.caches = {default:{
    match:async key => key.includes('/weather-v3/') ? Response.json(data) : entries.get(key)?.clone(),
    put:async (key,response) => {
      assert.equal(response.headers.get('Cache-Control'),'max-age=3000');
      entries.set(key,response);
    }
  }};
  t.after(() => { globalThis.caches = before; });
  const fetch = t.mock.method(globalThis,'fetch',async url => {
    assert.equal(url.pathname,'/api/typ01/url/kma_sfctm2.php');
    const rows = [108,112,133,156,143,152,159].map(station =>
      [url.searchParams.get('tm'),station,...Array(9).fill(0),7.5].join(' '));
    return new Response(rows.join('\n'));
  });
  const call = (path,method='GET') => worker.fetch(new Request('https://example.test/'+path,{method,headers:{Origin:origin}}));
  const cached = await call('weather');
  assert.equal((await cached.json()).obs.values[0][1],3);
  assert.equal(fetch.mock.callCount(),0);
  const manual = await call('observations','POST');
  assert.equal((await manual.json()).values[0][1],7.5);
  assert.equal(fetch.mock.callCount(),1);
  const reloaded = await call('weather');
  assert.equal((await reloaded.json()).obs.values[0][1],7.5);
  assert.equal(fetch.mock.callCount(),1);
});
