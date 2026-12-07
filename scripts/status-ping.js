'use strict';
// 1팀 텔레그램은 이것 한 통만 (2026-12-07 사용자: "RS 사이트 업데이트와 브레이크아웃팀1 업데이트 여부만 알려줘").
// 정기 알림은 state/tg-mute 로 꺼 두고, 이 메시지만 { status: true } 로 보낸다. morning.sh 에서 run-breakout 다음에 돈다.
const { loadEnv } = require('./lib/util');
const cal = require('./lib/market-calendar');
const RS = 'https://305rhfueo-ui.github.io/RS_Investment/static/result.json';
const T1 = 'https://305rhfueo-ui.github.io/breakout-team/dashboard/data/team1.js';

async function grab(url, re) {
  try { const m = (await (await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(30000) })).text()).match(re); return m ? m[1] : null; }
  catch (e) { return null; }
}
const kst = (utc) => { const d = new Date(String(utc).replace(' UTC', 'Z').replace(' ', 'T')); if (isNaN(d)) return '?'; const k = new Date(d.getTime() + 9 * 3600e3).toISOString(); return `${+k.slice(5, 7)}/${+k.slice(8, 10)} ${k.slice(11, 16)}`; };

function message(want, rsUtc, t1) {
  const rs = rsUtc ? cal.sessionDateFromUtc(rsUtc) : null;
  const line = (name, got, extra) => got === want ? `✅ ${name}: ${want} 장 갱신${extra ? ` (${extra})` : ''}` : `❌ ${name}: 아직 ${got || '확인 불가'} — 기다리는 장 ${want}`;
  return [`📡 브레이크아웃팀1 상태 · ${want} 장`, line('RS 사이트', rs, rsUtc && `${kst(rsUtc)} KST`), line('브레이크아웃팀1', t1)].join('\n');
}

if (require.main === module) (async () => {
  loadEnv();
  const want = cal.sessionDateFromUtc(new Date().toISOString());
  // 사이트 배포(Pages)가 1~2분 늦을 수 있어 1팀은 최대 5분 다시 본다
  let t1 = null;
  for (let i = 0; i < 10 && t1 !== want; i++) { if (i) await new Promise((r) => setTimeout(r, 30000)); t1 = await grab(T1, /"sessionDate"\s*:\s*"([^"]+)"/); }
  const msg = message(want, await grab(RS, /"last_updated"\s*:\s*"([^"]+)"/), t1);
  console.log(msg);
  if (!process.argv.includes('--no-tg')) await require('./lib/notify').notify(msg, { status: true });
})();

module.exports = { message };
