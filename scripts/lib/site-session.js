'use strict';
// RS 사이트 자료의 '장 날짜'와 전날 장 볼린저 폭(BBWTHD) — 하율(14팀)·팀2 공용 (2026-12-02).
// 사이트 last_updated·히스토리 파일 이름은 UTC 실행일이다.
//  ① 21:50 UTC 정시 실행·수동 실행이면 날짜표 = 그 장 날짜라, 'barDateET < 날짜표' 로 자르면 오늘 장을 버린다
//     (12-02 아침 하율·팀2 가 12-01 장 대신 11-30 장을 판정).
//  ② 같은 UTC 날짜에 두 번 돌면 히스토리 파일이 덮여 앞 장이 사라진다
//     (result_2026-12-01 = 10:28 UTC 11-30 장 → 22:26 UTC 12-01 장).
// 그래서 장 날짜는 last_updated 시각으로 정하고(1팀 run-breakout 과 같은 sessionDateFromUtc),
// 폭은 장 날짜를 열쇠로 보관한다. 덮인 파일은 사이트 저장소의 지난 커밋에서 찾는다.
const cal = require('./market-calendar');
const cache = require('./cache');
const REPO = '305rhfueo-ui/RS_Investment', FILE = (l) => `static/history/result_${l}.json`;
const NS = 'siteBbwBySession';

const sessionOf = (meta) => cal.sessionDateFromUtc(meta && meta.last_updated);
const bbwMap = (rows) => { const m = {}; for (const r of rows || []) if (r.Ticker && r.BBWTHD != null) m[r.Ticker] = r.BBWTHD; return m; };
const remember = (session, rows) => { if (session && rows && rows.length) cache.set(NS, session, bbwMap(rows)); };

async function prevBbw(session) {
  const want = cal.prevTradingDay(session);
  const hit = cache.get(NS, want, Infinity);
  if (hit && Object.keys(hit).length) return { date: want, map: hit };
  const { fetchText, parseLooseJson } = require('../fetch-rs-data');
  const tryUrl = async (url) => { try { const j = parseLooseJson(await fetchText(url, 40000)); return sessionOf(j) === want ? bbwMap(j.data || j) : null; } catch (e) { return null; } };
  for (let k = 0; k <= 4; k++) {   // 파일 이름(UTC 실행일) = 장 날짜 ~ +4일 (주말·지연)
    const l = cal.addDays(want, k);
    let m = await tryUrl(`https://305rhfueo-ui.github.io/RS_Investment/${FILE(l)}`);
    if (!m) {
      try {
        const cs = await (await fetch(`https://api.github.com/repos/${REPO}/commits?path=${FILE(l)}&per_page=6`, { signal: AbortSignal.timeout(15000) })).json();
        for (const c of Array.isArray(cs) ? cs : []) if ((m = await tryUrl(`https://raw.githubusercontent.com/${REPO}/${c.sha}/${FILE(l)}`))) break;
      } catch (e) { /* 못 찾음 */ }
    }
    if (m && Object.keys(m).length) { cache.set(NS, want, m); return { date: want, map: m }; }
  }
  return null;
}

module.exports = { sessionOf, remember, prevBbw };
