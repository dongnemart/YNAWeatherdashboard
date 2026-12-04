import { readFile, writeFile, rename } from 'node:fs/promises';
import { collectWeather, parseSnapshot } from './kma.mjs';

const target = new URL('../weather-data.js',import.meta.url);
// 일부 항목이 실패하면 직전 스냅샷 값으로 채워 나머지 항목은 갱신한다.
const snapshot = await collectWeather(new Date(),async () => parseSnapshot(await readFile(target,'utf8')));
const tmp = new URL(target.href+'.'+process.pid+'.tmp');
await writeFile(tmp,'window.weatherData = '+JSON.stringify(snapshot)+';\n');
await rename(tmp,target);
console.log('자료 갱신 완료', snapshot.updated, snapshot.table?.rows.length, '개 도시', snapshot.errors ?? '');
