import test from 'node:test';
import assert from 'node:assert/strict';
import {cities,cityObservationsXml,commentaryPage,forecast,midTermPage,observations,latestReport,preferFresh,shortTermPage} from '../scripts/weather.mjs';
import {decodeKma} from '../scripts/kma.mjs';
import {govShortTemperatures,govMidTemperatures} from '../scripts/govdata.mjs';
import {websiteTemperatureRows} from '../scripts/website-temperature.mjs';

test('토요일 기준 월요일부터 연도를 넘기는 닷새 · 서울 코드 · 결측값 처리',()=>{
  const now = new Date('2026-12-25T15:00:00Z');
  const dates = ['20261228','20261229','20261230','20261231','20270101'];
  const mid = [], short = [];
  for (const [,low,high=low] of cities) {
    for (const day of dates) {
      mid.push([low,'202612260600',day+'0000','A01',108,2,-2,7].join(','));
      if (high!==low) mid.push([high,'202612260600',day+'0000','A01',108,2,-1,8].join(','));
    }
  }
  for (const [hour,ta] of [['0000',0],['1200',-99]]) {
    short.push(['11B10101','202612261700',dates[0]+hour,'A02',1,108,2,'id','name','N',1,'S',ta].join(','));
  }
  const result = forecast(short.join('\n'),mid.join('\n'),now);
  assert.deepEqual(result.dates,dates);
  assert.deepEqual(result.rows[0],['서울','0/8','-2/8','-2/8','-2/8','-2/8']);
  assert.equal(result.rows.length,15);
  assert.deepEqual(forecast(short.join('\n'),mid.map(row=>row.replaceAll(',','   ')).join('\n'),now),result);
  const first = dates[0];
  const low = '11B10101';
  const preferred = govShortTemperatures([{regId:low,announceTime:202612260500,numEf:4,ta:'-3'}]);
  assert.deepEqual(preferred[0].slice(0,4),[low,first,'min','-3']);
  assert.equal(forecast(short.join('\n'),mid.join('\n'),now,preferred).rows[0][1],'-3/8');
  const high = govMidTemperatures({regId:'11B10102',taMax3:12},'202612250600');
  assert.equal(forecast(short.join('\n'),mid.join('\n'),now,high).rows[0][1],'0/12');
  const website = websiteTemperatureRows('const rawDailyItems = [{"date":"2026-12-28","tmnText":"-9℃","tmxText":"10℃","midtermForecast":false}];',low,now);
  assert.equal(forecast(short.join('\n'),mid.join('\n'),now,[],website).rows[0][1],'0/8');
});

test('UTF-8과 기상청 CP949 응답을 같은 한글로 읽는다',()=>{
  assert.equal(decodeKma(new TextEncoder().encode('날씨')),'날씨');
  assert.equal(decodeKma(Uint8Array.of(0xb3,0xaf,0xbe,0xbe)),'날씨');
});

test('최신 전국 발표문 선택과 결측 관측 검출',()=>{
  const raw = '$0#108#202612011700#\n$1#\n최신#\n=\n$0#108#202612010500#\n$1#\n이전#\n=';
  assert.equal(latestReport(raw).body,'최신');
  assert.throws(()=>observations('', '202612011200'),/관측값 누락/);
});

test('단기 개황의 강수량을 보존하고 후속 필드 구분자를 제거한다',()=>{
  const raw = '$0#108#202612011700#\r\n$1#\r\n* 예상 강수량\r\n제주도: 5~20mm#\r\n$2#\r\n#\r\n$3#\r\n=';
  assert.equal(latestReport(raw).body,'* 예상 강수량\n제주도: 5~20mm');
});

test('API 실패 시 기상청 페이지의 개황과 해설을 읽는다',()=>{
  const brief = shortTermPage('<div id="after-dfs-forecast"><div class="cmp-view-announce"><span>2026년 12월 02일 (수)요일 05:00 발표</span></div><p class="summary"><span class="depth_1">□ (종합) 비</span><span class="depth_2">○ (오늘) 흐림<br />낮 비</span></p></div>');
  assert.equal(brief.stamp,'202612020500');
  assert.equal(brief.body,'□ (종합) 비\n○ (오늘) 흐림\n낮 비');
  const outlook = midTermPage('<span>2026년 12월 01일 (화)요일 18:00</span><div class="box-summary"><ul class="txt"><li>○ (강수) 비<br />○ (기온) 높음</li></ul></div>');
  assert.equal(outlook.stamp,'202612011800');
  assert.equal(outlook.body,'○ (강수) 비\n○ (기온) 높음');
  const comment = commentaryPage('<div class="cmp-view-announce"><span>2026년 12월 02일 10시 10분</span></div><div class="cmp-view-content"><p>&lt;중점 사항&gt;<br />○ 건조</p></div>');
  assert.equal(comment.stamp,'202612021010');
  assert.equal(comment.body,'<중점 사항>\n○ 건조');
  assert.throws(()=>shortTermPage('<p class="summary">없음</p>'),/누락/);
  const older = {stamp:'202612020440',body:'과거'};
  const newer = {stamp:'202612021010',body:'최신'};
  assert.equal(preferFresh(older,newer),newer);
  assert.equal(preferFresh(newer,older),newer);
  assert.equal(preferFresh(null,older),older);
});

test('날씨누리 XML의 관측 시각과 지정한 일곱 관측소를 읽는다',()=>{
  const ids = [108,112,133,156,143,152,159];
  const xml = '<weather year="2026" month="12" day="2" hour="8">'+ids
    .map((id,i) => '<local ta="'+i+'" stn_id="'+id+'">관측소</local>').join('')+'</weather>';
  const obs = cityObservationsXml(xml);
  assert.equal(obs.stamp,'202612020800');
  assert.equal(obs.values.length,7);
  assert.deepEqual(obs.values[3],['광주',3]);
  assert.throws(()=>cityObservationsXml(xml.replace('stn_id="156"','stn_id="157"')),/광주/);
});
