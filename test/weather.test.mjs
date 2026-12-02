import test from 'node:test';
import assert from 'node:assert/strict';
import {cities,cityObservationsXml,forecast,observations,latestReport} from '../scripts/weather.mjs';
import {decodeKma} from '../scripts/kma.mjs';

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
