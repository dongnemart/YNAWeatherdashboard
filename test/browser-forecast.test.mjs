import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBrowserForecast } from '../scripts/browser-forecast.mjs';

test('백업은 성공한 항목만 반환하고 50분간 재사용한다',async t => {
  const cache = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key => cache.get(key) ?? null,
    setItem:(key,value) => cache.set(key,value)
  }});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis,'localStorage',previous);
    else delete globalThis.localStorage;
  });
  let briefCalls = 0;
  t.mock.method(globalThis,'fetch',async url => {
    if (!String(url).includes('getWthrSituation')) return new Response('',{status:503});
    briefCalls++;
    return Response.json({response:{
      header:{resultCode:'00'},
      body:{items:{item:[{tmFc:202612021700,wfSv1:'전국 단기 개황'}]}}
    }});
  });
  const now = new Date('2026-12-02T10:00:00Z');
  const delivered = [];
  const result = await loadBrowserForecast(now,(name,value) => delivered.push([name,value]));
  assert.deepEqual(result,{brief:{stamp:'202612021700',body:'전국 단기 개황'}});
  assert.deepEqual(delivered,Object.entries(result));
  assert.deepEqual(await loadBrowserForecast(new Date(+now+49*60000)),result);
  assert.equal(briefCalls,1);
  await loadBrowserForecast(new Date(+now+50*60000));
  assert.equal(briefCalls,2);
  const before11 = new Date('2026-12-03T01:55:00Z');
  await loadBrowserForecast(before11);
  await loadBrowserForecast(new Date(+before11+6*60000));
  assert.equal(briefCalls,4);
});
