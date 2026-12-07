'use strict';
// 아침 스캔 전에 RS 사이트가 직전 미국 세션으로 갱신될 때까지 기다린다.
//
// 배경 (2026-09-30 · 10-01 실제 발생): 수집 cron 은 06:50 KST 지만 GitHub 예약 실행이 매일 3~4시간 밀려
//   실제 갱신은 09:30~10:50 KST 였다. 07:10 에 그냥 돌면 하루 전 데이터로 관심 목록이 만들어지고,
//   밤 루프는 "관심 목록 기준일 ≠ 직전 세션"으로 이틀 밤 내내 새로 사지 않았다.
//
//   node scripts/wait-rs-fresh.js    갱신되면 종료 0 · 6시간 넘으면 텔레그램 알리고 종료 1
//
// 2026-12-01 사고: 예약 실행 지연이 4~8시간으로 늘었고, 이날은 예약 실행이 아예 안 떴다(깃허브는 예약을 보장하지 않음).
//   6시간을 다 기다린 뒤 낡은 자료로 1팀·팀2가 돌았다. 수동 실행(workflow_dispatch)은 몇 초 만에 시작된다.
//   → 사이트가 낡았고 진행·대기 중인 실행이 없으면 맥미니가 직접 수동 실행을 건다(처음 한 번 + 이후 1시간마다 다시 확인).
//   같은 직렬화 그룹(rs-investment-data)이라 나중에 예약 실행이 떠도 겹치지 않고 뒤에 줄 선다.
const { loadEnv, say } = require('./lib/util');
const cal = require('./lib/market-calendar');

const URL = 'https://305rhfueo-ui.github.io/RS_Investment/static/result.json';
const EVERY_MIN = 5;
const MAX_HOURS = 6;
const KICK_EVERY_MIN = 60;
const REPO = '305rhfueo-ui/RS_Investment', WF = 'update_data.yml';
const { execFileSync } = require('child_process');
const fs = require('fs');
const GH = ['/opt/homebrew/bin/gh', '/usr/local/bin/gh'].find((p) => fs.existsSync(p)) || 'gh';
const gh = (args) => execFileSync(GH, args, { encoding: 'utf8', timeout: 60e3, stdio: ['ignore', 'pipe', 'pipe'] });

// 진행·대기 중인 갱신 실행이 없으면 수동 실행을 건다. 반환: 'kicked' | 'running' | 'fail:<이유>'
function kick() {
  try {
    const runs = JSON.parse(gh(['run', 'list', '-R', REPO, '-w', WF, '-L', '5', '--json', 'status']));
    if (runs.some((r) => r.status !== 'completed')) return 'running';
    gh(['workflow', 'run', WF, '-R', REPO, '--ref', 'main']);
    return 'kicked';
  } catch (e) { return 'fail:' + String(e.stderr || e.message).split('\n')[0].slice(0, 120); }
}

async function rsSession() {
  try {
    // 이 파일에는 NaN 이 섞여 있어 JSON.parse 가 실패한다 — 필요한 last_updated 하나만 뽑는다
    const r = await fetch(`${URL}?t=${Date.now()}`, { cache: 'no-store' });
    const m = (await r.text()).match(/"last_updated"\s*:\s*"([^"]+)"/);
    return m ? cal.sessionDateFromUtc(m[1]) : null;
  } catch (e) {
    return null;   // 네트워크 실패는 "아직 안 됨"으로 보고 다시 시도한다
  }
}

(async () => {
  loadEnv();
  const want = cal.sessionDateFromUtc(new Date().toISOString());   // 지금 기준 마지막으로 끝난 미국 세션
  const until = Date.now() + MAX_HOURS * 3600e3;
  let nextKick = 0, kickFailTold = false;
  for (;;) {
    const got = await rsSession();
    if (got === want) { say('SYSTEM', `RS 사이트 갱신 확인 — 세션 ${got}`); return; }
    if (got && Date.now() >= nextKick) {   // got 이 null(접속 실패)일 땐 걸지 않는다
      nextKick = Date.now() + KICK_EVERY_MIN * 60e3;
      const k = kick();
      say('SYSTEM', `RS 갱신 실행 확인: ${k}`);
      if (k === 'kicked') await require('./lib/notify').notify(`🔄 RS 사이트가 아직 ${got} 이라 갱신 작업을 직접 실행했습니다 (기다리는 세션 ${want}) — 보통 20~60분`, { status: true });
      else if (k.startsWith('fail') && !kickFailTold) { kickFailTold = true; await require('./lib/notify').notify(`⚠️ RS 갱신 작업을 직접 실행하지 못했습니다 (${k}) — 깃허브 Actions 에서 Update RS Data 를 수동 실행해 주세요`, { status: true }); }
    }
    if (Date.now() > until) {
      const msg = `⚠️ RS 사이트가 ${MAX_HOURS}시간 넘게 갱신되지 않았습니다 (지금 ${got || '?'} · 기다린 세션 ${want}). 낡은 데이터로 스캔하고, 밤 루프는 오늘 새로 사지 않습니다.`;
      say('WARN', msg);
      await require('./lib/notify').notify(msg, { status: true });
      process.exit(1);
    }
    say('SYSTEM', `RS 사이트 아직 ${got || '?'} (기다리는 세션 ${want}) — ${EVERY_MIN}분 뒤 다시`);
    await new Promise((r) => setTimeout(r, EVERY_MIN * 60e3));
  }
})();
