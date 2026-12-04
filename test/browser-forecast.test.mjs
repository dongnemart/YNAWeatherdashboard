import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBrowserForecast } from '../scripts/browser-forecast.mjs';
import { govBrief, govInfo, govTemperatures } from '../scripts/govdata.mjs';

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

test('중기 기온은 연도 경계에서도 가장 최근 18시 발표부터 요청한다',async t => {
  const issues = [];
  t.mock.method(globalThis,'fetch',async url => {
    const address = new URL(url);
    if (address.pathname.endsWith('/getMidTa')) issues.push(address.searchParams.get('tmFc'));
    return new Response('',{status:503});
  });
  await assert.rejects(govTemperatures(new Date('2027-01-01T08:59:00Z')));
  assert.deepEqual(issues,['202612311800','202612301800']);
  issues.length = 0;
  await assert.rejects(govTemperatures(new Date('2027-01-01T09:00:00Z')));
  assert.deepEqual(issues,['202701011800','202612311800']);
});

test('공공데이터포털 XML 오류 응답의 원인 코드를 남긴다',async t => {
  t.mock.method(globalThis,'fetch',async () => new Response('<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>'));
  await assert.rejects(govBrief(),/getWthrSituation 공공데이터포털 오류 30/);
});

test('기상정보문은 최근 사흘 중 가장 늦은 발표를 고른다',async t => {
  const fetch = t.mock.method(globalThis,'fetch',async () => Response.json({response:{header:{resultCode:'00'},body:{items:{item:[
    {tmFc:202612031730,tmSeq:5,t1:'이전'},{tmFc:202612040620,tmSeq:6,t1:' 최신 '}
  ]}}}}));
  assert.deepEqual(await govInfo(new Date('2026-12-04T03:00:00Z')),{stamp:'202612040620',body:'최신',seq:6});
  const url = new URL(fetch.mock.calls[0].arguments[0]);
  assert.equal(url.pathname,'/1360000/WthrWrnInfoService/getWthrInfo');
  assert.deepEqual([url.searchParams.get('fromTmFc'),url.searchParams.get('toTmFc')],['20261202','20261204']);
});
