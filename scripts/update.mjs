import { writeFile, rename } from 'node:fs/promises';
import { collectWeather } from './kma.mjs';

const snapshot = await collectWeather();
const target = new URL('../weather-data.js',import.meta.url);
const tmp = new URL(target.href+'.'+process.pid+'.tmp');
await writeFile(tmp,'window.weatherData = '+JSON.stringify(snapshot)+';\n');
await rename(tmp,target);
console.log('자료 갱신 완료', snapshot.updated, snapshot.table.rows.length, '개 도시');
