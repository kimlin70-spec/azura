/* 브라우저에서 GPS를 흉내 내어 거리 표시, 측정, 자동 홀 넘김, CSV, 좌표 파서를 검증한다.
   실행: node tests/e2e.cjs  (Chromium + Playwright 필요) */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const {chromium} = require('playwright');
const root = path.resolve(__dirname, '..');
const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png'};
const shotDir = process.env.SHOT_DIR || '';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
    fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, {'content-type': types[path.extname(p)] || 'application/octet-stream'}); res.end(d); });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;

  const G = {lat: -17.68, lon: 49.5};                 // 1번홀 그린 중앙
  const TEE = {lat: -17.683, lon: 49.5};              // 약 333.6 m
  const P2 = {lat: -17.6815, lon: 49.5};              // 드라이버 끝 ≈ 166.8 m
  const P3 = {lat: -17.68055, lon: 49.5};             // 벌타 뒤 드롭
  const P4 = {lat: -17.68002, lon: 49.50001};         // 첫 퍼트 위치
  const browser = await chromium.launch();
  const ctx = await browser.newContext({viewport: {width: 360, height: 740}, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    geolocation: {latitude: TEE.lat, longitude: TEE.lon, accuracy: 4}, permissions: ['geolocation'], serviceWorkers: 'block', locale: 'ko-KR'});
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/navigator\.vibrate/.test(m.text())) errors.push(m.text()); });   // 새로 뜬 직후(터치 전) 진동은 브라우저가 막고 알림만 남긴다
  const setPos = async (p, acc = 4) => { await ctx.setGeolocation({latitude: p.lat, longitude: p.lon, accuracy: acc}); await sleep(250); };
  const text = sel => page.locator(sel).innerText();
  const num = async sel => parseFloat((await text(sel)).replace(/[^\d.]/g, ''));
  const hav = (a, b) => page.evaluate(([a, b]) => window.__azura.distM(a, b), [a, b]);

  await page.goto(base);
  // 코스 데이터 심기: 1번홀 파4, 2번홀 좌표
  await page.evaluate(([G]) => { const s = window.__azura.state; s.settings.course.holes[0].par = 4; s.settings.course.holes[0].center = {lat: G.lat, lon: G.lon, src: 'manual', t: 'x'};
    s.settings.course.holes[0].front = {lat: G.lat - 0.0001, lon: G.lon, src: 'manual', t: 'x'}; s.settings.course.holes[1].par = 3; s.settings.course.holes[1].center = {lat: -17.676, lon: 49.502, src: 'manual', t: 'x'}; s.ui.holeSince = Date.now(); window.__azura.save(); }, [G]);
  await page.reload(); await sleep(600);

  // 1) 거리 표시
  const d0 = await hav(TEE, G);
  ok(near(await num('#distblock .num'), Math.round(d0), 1), `티에서 그린 거리 표시 ${Math.round(d0)} m`);
  ok((await text('#gpsText')).includes('±4 m'), 'GPS 정확도 표시');
  ok((await text('#distblock .fb')).startsWith('앞 '), '앞 거리 표시');
  if (shotDir) await page.screenshot({path: path.join(shotDir, 'play-before.png')});

  // 2) 티에서 거리: 티 좌표가 없으면 기록 버튼, 그린 근처에서는 거부, 기록하면 "티에서 N m"가 늘 보임
  const vis = () => page.evaluate(() => ({measuring: document.body.classList.contains('measuring'), save: getComputedStyle(document.getElementById('saveBtn')).display, end: getComputedStyle(document.getElementById('endBtn')).display, btn: document.getElementById('measureBtn').textContent, lab: (document.querySelector('#markline .lab') || {}).textContent || ''}));
  const jit = (p, k) => ({lat: p.lat + k * 0.00001, lon: p.lon});
  await page.evaluate(() => { const h = window.__azura.state.settings.course.holes; h[0].tee = null; h[2].tee = null; window.__azura.AUTO.dwellMs = 1000; window.__azura.save(); window.__azura.renderPlay(); });
  let v0 = await vis();
  ok(!v0.measuring && v0.save === 'none' && v0.end === 'none' && v0.btn === '여기서 측정' && (await page.locator('#clubs').count()) === 0 && (await page.locator('#score').count()) === 0, `처음 화면: 큰 버튼 "여기서 측정" 하나, 저장 버튼·클럽 그리드·타수 줄 없음 ${JSON.stringify(v0)}`);
  ok((await text('#markline')) === '여기를 1번홀 티로 기록', '티 좌표가 없는 홀: "여기를 1번홀 티로 기록" 버튼');
  await setPos(P4); await page.locator('#teeHere').click(); await sleep(200);
  ok(/그린 근처입니다/.test(await text('#toast')) && (await page.evaluate(() => window.__azura.state.settings.course.holes[0].tee)) === null, '그린 60 m 안에서는 티로 기록하지 않음(홀 번호 착오 방지)');
  await setPos(TEE); await page.locator('#teeHere').click(); await sleep(250);
  const tee1 = await page.evaluate(() => window.__azura.state.settings.course.holes[0].tee);
  v0 = await vis();
  ok(tee1 && tee1.src === 'gps' && near(tee1.lat, TEE.lat, 1e-9) && v0.lab === '티에서' && (await num('#markline b')) === 0 && !v0.measuring && v0.save === 'none', `티에 서서 한 번 누르면 기록, "티에서 0 m" 표시(저장 버튼은 여전히 없음) ${JSON.stringify(v0)}`);
  await setPos(P2);
  const d1 = await hav(TEE, P2);
  ok((await vis()).lab === '티에서' && (await num('#markline b')) === Math.round(d1) && near(await num('#distblock .num'), Math.round(await hav(P2, G)), 1), `걸어가면 티에서 ${Math.round(d1)} m, 그린 거리도 함께`);

  // 2b) 여기서 측정: 기준점을 지금 자리로 → 저장(클럽) → 그 자리가 다음 기준점, 되돌리기, 클럽 없이 저장, 측정 끝이면 다시 티 기준
  await setPos(TEE);
  await page.locator('#measureBtn').click(); await sleep(250);
  v0 = await vis();
  ok(v0.measuring && v0.save !== 'none' && v0.end !== 'none' && v0.btn === '여기서 다시' && v0.lab === '기준점에서' && (await num('#markline b')) === 0, `측정 시작: 기준점에서 0 m, 저장·측정 끝 버튼 표시 ${JSON.stringify(v0)}`);
  await setPos(P2);
  ok((await num('#markline b')) === Math.round(d1), `걸어가면 기준점에서 ${Math.round(d1)} m 실시간 표시`);
  await page.locator('#saveBtn').click(); await sleep(250);
  ok((await text('#modal')).includes(`${Math.round(d1)} m 저장`) && (await page.locator('#modal .clubpick button').count()) === 11 && /클럽 없이 저장/.test(await text('#modal')), '저장 창: 거리, 클럽 11개, 클럽 없이 저장');
  await page.getByRole('button', {name: '드라이버', exact: true}).click(); await sleep(300);
  let ev = await page.evaluate(() => { const r = window.__azura.state.rounds; return {n: r.length, evs: r[0] ? r[0].events : []}; });
  const e0 = ev.evs[0];
  ok(ev.n === 1 && ev.evs.length === 1 && e0.type === 'measure' && e0.club === '드라이버' && e0.hole === 1 && near(e0.dist, d1, 0.1) && near(e0.lat0, TEE.lat, 1e-9) && near(e0.lat, P2.lat, 1e-9) && near(e0.dtg0, d0, 0.1) && near(e0.dtg, await hav(P2, G), 0.1), `저장 한 줄: 클럽, 시작점·끝점, 거리, 칠 때·끝난 뒤 그린 거리 ${JSON.stringify(e0)}`);
  ok((await text('#last')) === `직전 저장 드라이버 ${Math.round(d1)} m` && (await num('#markline b')) === 0 && (await vis()).measuring, '저장 뒤: 직전 저장 표시, 그 자리가 다음 기준점(0 m)');
  await page.getByRole('button', {name: '되돌리기', exact: true}).click(); await sleep(250);
  ok((await page.evaluate(() => window.__azura.state.rounds[0].events.length)) === 0 && (await num('#markline b')) === Math.round(d1) && (await text('#last')) === '', '되돌리기: 기록 삭제, 기준점 원래대로');
  await page.locator('#saveBtn').click(); await sleep(200); await page.getByRole('button', {name: '클럽 없이 저장', exact: true}).click(); await sleep(300);
  ok((await page.evaluate(() => window.__azura.state.rounds[0].events[0].club)) === null && (await text('#last')) === `직전 저장 클럽 없음 ${Math.round(d1)} m`, '클럽 없이 저장');
  await page.locator('#saveBtn').click(); await sleep(200); await page.getByRole('button', {name: '취소', exact: true}).click(); await sleep(200);
  ok((await page.evaluate(() => window.__azura.state.rounds[0].events.length)) === 1, '저장 창 취소 → 기록 안 생김');
  await page.locator('#endBtn').click(); await sleep(200);
  v0 = await vis();
  ok(!v0.measuring && v0.lab === '티에서' && (await num('#markline b')) === Math.round(d1) && (await page.evaluate(() => window.__azura.state.ui.mark)) === null, '측정 끝 → 다시 티에서 거리');
  await setPos(P2, 30);
  await page.locator('#measureBtn').click(); await sleep(200);
  ok(!(await vis()).measuring && /정확도 ±30 m/.test(await text('#toast')), 'GPS 정확도 30 m면 측정 시작 거부');
  if (shotDir) { await setPos(P2, 4); await page.screenshot({path: path.join(shotDir, 'play-idle.png')}); await page.locator('#measureBtn').click(); await setPos(P3); await page.screenshot({path: path.join(shotDir, 'play-mid.png')}); await page.locator('#endBtn').click(); }

  // 3) 자동 홀 넘김 ① 그린에 머문 뒤(퍼팅) 다음 홀 티 도착. 머문 증거가 없으면 티에 서도 넘기지 않는다 (검사에서는 머무는 시간을 1초로 줄임)
  const T2 = {lat: -17.67964, lon: 49.5};              // 2번홀 티: 1번홀 그린에서 약 40 m (그린을 떠났다고 보는 45 m 안쪽)
  await page.evaluate(([T2]) => { const s = window.__azura.state; s.settings.course.holes[1].tee = {lat: T2.lat, lon: T2.lon, src: 'manual', t: 'x'}; window.__azura.save(); }, [T2]);
  await setPos(P2, 4); await setPos(T2); await setPos(jit(T2, 1)); await setPos(jit(T2, 2));
  ok((await text('#holeBtn')).startsWith('1번홀'), '그린에 머문 적 없이 다음 티에 서면 넘기지 않음');
  for (let k = 0; k < 6; k++) await setPos(jit(P4, k));                           // 그린 위에서 1.5초 → 홀을 끝낸 증거
  ok((await text('#holeBtn')).startsWith('1번홀'), '그린 위에 있는 동안은 그대로');
  await page.locator('#measureBtn').click(); await sleep(200);                   // 측정 중이던 기준점은 넘어갈 때 지워진다
  await setPos(T2);
  ok((await text('#holeBtn')).startsWith('1번홀'), '티 위치 한 번으로는 아직 안 넘김');
  await setPos(jit(T2, 1));
  v0 = await vis();
  ok((await text('#holeBtn')).startsWith('2번홀') && /2번홀로 넘어감/.test(await text('#toast')) && !v0.measuring && v0.lab === '티에서', `티에 도착(연속 두 번) → 2번홀로 넘어감, 기준은 2번홀 티 (${await text('#holeBtn')}, ${v0.lab} ${await text('#markline b')})`);
  await page.getByRole('button', {name: '되돌리기', exact: true}).click(); await sleep(200);
  ok((await text('#holeBtn')).startsWith('1번홀') && (await vis()).measuring, '되돌리기 → 1번홀, 기준점 복구');
  await setPos(jit(T2, 2)); await setPos(jit(T2, 3)); await setPos(jit(T2, 4));
  ok((await text('#holeBtn')).startsWith('1번홀'), '되돌린 홀에서는 다시 자동으로 넘기지 않음');
  await page.locator('#nextHole').click(); await sleep(200);
  ok((await text('#holeBtn')).startsWith('2번홀') && !(await vis()).measuring, '▶ 수동 넘김 → 기준점은 새 홀 티로');

  // 4) 자동 홀 넘김 ② 다음 홀 티 좌표가 없으면 그린에 머문 뒤 45 m 넘게 떠날 때
  const G2 = {lat: -17.676, lon: 49.502}, AWAY = {lat: -17.6768, lon: 49.502};  // AWAY: 그린에서 약 89 m
  await setPos(G2); await setPos(AWAY); await setPos(jit(AWAY, 1)); await setPos(jit(AWAY, 2));
  ok((await text('#holeBtn')).startsWith('2번홀'), '그린을 스치기만 하면(머문 시간 부족) 넘기지 않음');
  for (let k = 0; k < 6; k++) await setPos(jit(G2, k));
  await setPos(AWAY);
  await setPos(jit(AWAY, 1));
  ok((await text('#holeBtn')).startsWith('3번홀') && /3번홀로 넘어감/.test(await text('#toast')), `그린에 머문 뒤 45 m 넘게 떠남 → 3번홀 (${await text('#holeBtn')})`);

  // 4b) 자동 홀 넘김 ③ 화면이 꺼져 있다가 다음 티에서 켠 경우(위치가 끊겼다 들어옴): 이 홀이 된 지 3분이 지났으면 넘김
  const T3 = {lat: -17.6775, lon: 49.502};             // 3번홀 티: 2번홀 그린에서 약 167 m, 2번홀 티와도 멀다
  const setHole2 = sinceAgoMs => page.evaluate(([T3, ago]) => { const s = window.__azura.state; s.ui.hole = 2; s.ui.holeSince = Date.now() - ago; s.settings.course.holes[2].tee = {lat: T3.lat, lon: T3.lon, src: 'manual', t: 'x'}; window.__azura.save(); window.__azura.renderPlay(); }, [T3, sinceAgoMs]);
  await setHole2(240000);
  await setPos(AWAY); await setPos(T3); await setPos(jit(T3, 1)); await setPos(jit(T3, 2));
  ok((await text('#holeBtn')).startsWith('2번홀'), '계속 추적 중이면 그린에 머문 증거 없이 티에 서도 넘기지 않음');
  await page.evaluate(() => { window.__azura.AUTO.gapMs = 1000; });
  await setHole2(0);
  await sleep(1300); await setPos(jit(T3, 3)); await setPos(jit(T3, 4)); await setPos(jit(T3, 5));
  ok((await text('#holeBtn')).startsWith('2번홀'), '위치가 끊겼다 들어와도 이 홀이 된 지 3분 안이면 넘기지 않음');
  await setHole2(240000);
  await sleep(1300); await setPos(jit(T3, 6));
  ok((await text('#holeBtn')).startsWith('2번홀'), '켠 직후 한 번으로는 아직 안 넘김');
  await setPos(jit(T3, 7));
  ok((await text('#holeBtn')).startsWith('3번홀') && /3번홀로 넘어감/.test(await text('#toast')), `화면이 꺼져 있다가 다음 티에서 켬 → 3번홀 (${await text('#holeBtn')})`);
  // 꺼 두면 넘기지 않음
  await page.evaluate(() => { const s = window.__azura.state; window.__azura.AUTO.gapMs = 60000; s.settings.autoHole = false; s.settings.course.holes[2].tee = null; s.ui.hole = 2; window.__azura.save(); window.__azura.renderPlay(); });
  for (let k = 0; k < 6; k++) await setPos(jit(G2, k));
  await setPos(AWAY); await setPos(jit(AWAY, 1)); await setPos(jit(AWAY, 2));
  ok((await text('#holeBtn')).startsWith('2번홀'), '자동 홀 넘김을 끄면 넘기지 않음');

  // 4c) 다음 홀 티 좌표가 있으면 그린에서 80 m 넘게 떠나야 넘김(그린 옆 어프로치로는 안 넘어감). 창이 떠 있는 동안은 미룬다
  const MID = {lat: -17.67655, lon: 49.502};           // 2번홀 그린에서 약 61 m
  await page.evaluate(() => { window.__azura.state.settings.autoHole = true; });
  await setHole2(0);
  for (let k = 0; k < 6; k++) await setPos(jit(G2, k));
  await setPos(MID); await setPos(jit(MID, 1)); await setPos(jit(MID, 2));
  ok((await text('#holeBtn')).startsWith('2번홀'), '다음 티 좌표가 있으면 그린에서 61 m 떨어져도 넘기지 않음');
  await page.locator('#holeBtn').click(); await sleep(200);
  await setPos(AWAY); await setPos(jit(AWAY, 1)); await setPos(jit(AWAY, 2));
  ok((await page.evaluate(() => window.__azura.state.ui.hole)) === 2, '홀 선택 창이 떠 있는 동안에는 넘기지 않음');
  await page.getByRole('button', {name: '닫기', exact: true}).click(); await sleep(200);
  await setPos(jit(AWAY, 3));
  ok((await text('#holeBtn')).startsWith('3번홀') && /3번홀로 넘어감/.test(await text('#toast')), `창을 닫으면 넘김: 그린에서 89 m → 3번홀 (${await text('#holeBtn')})`);

  // 4d) 정확도가 나쁜 위치는 머문 시간에 세지 않음
  await setHole2(0);
  for (let k = 0; k < 6; k++) await setPos(jit(G2, k), 16);
  await setPos(AWAY); await setPos(jit(AWAY, 1)); await setPos(jit(AWAY, 2));
  ok((await text('#holeBtn')).startsWith('2번홀'), '정확도 16 m 위치로는 그린에 머문 것으로 치지 않음');

  // 4e) 끝내지 않고 둔 기준점은 3시간 뒤 버림
  await page.evaluate(([AWAY]) => { const s = window.__azura.state; s.ui.mark = {lat: AWAY.lat, lon: AWAY.lon, acc: 4, t: new Date(Date.now() - 4 * 3600000).toISOString(), hole: 2, dtg: 89}; window.__azura.save(); window.__azura.renderPlay(); }, [AWAY]);
  ok((await vis()).measuring, '기준점이 있으면 측정 중 화면');
  await setPos(jit(AWAY, 4));
  ok(!(await vis()).measuring && (await page.evaluate(() => window.__azura.state.ui.mark)) === null, '4시간 지난 기준점은 다음 위치에서 버림 → 티에서 거리로');
  await page.evaluate(() => { const s = window.__azura.state; s.settings.autoHole = false; s.settings.course.holes[2].tee = null; s.ui.hole = 2; window.__azura.save(); window.__azura.renderPlay(); });
  await page.locator('#nextHole').click(); await sleep(200);                    // 이후 검사는 3번홀, 자동 넘김 끈 상태

  // 5) CSV: 측정 한 줄 + 예전 방식 라운드는 같은 표로 변환
  await page.evaluate(() => { const s = window.__azura.state; s.rounds.push({id: 'legacy', startedAt: '2026-11-28T11:34:00.000Z', endedAt: '2026-11-28T15:00:00.000Z', startHole: 1, events: [
    {id: 'a', t: '2026-11-28T11:34:03.000Z', hole: 1, type: 'shot', club: '드라이버', lat: -17.683, lon: 49.5, acc: 4.9, dtg: 333.6},
    {id: 'b', t: '2026-11-28T11:36:22.000Z', hole: 1, type: 'shot', club: '7번 아이언', lat: -17.6815, lon: 49.5, acc: 3, dtg: 166.8},
    {id: 'c', t: '2026-11-28T11:37:00.000Z', hole: 1, type: 'penalty'},
    {id: 'd', t: '2026-11-28T11:38:50.000Z', hole: 1, type: 'shot', club: '퍼터', lat: -17.68002, lon: 49.50001, acc: 3.4, dtg: 2},
    {id: 'e', t: '2026-11-28T11:40:53.000Z', hole: 1, type: 'holeout', lat: -17.68, lon: 49.5, acc: 4}]}); window.__azura.save(); });
  const csv = await page.evaluate(() => window.__azura.csvText(window.__azura.state.rounds));
  const rows = csv.replace(/^﻿/, '').trim().split('\r\n').map(l => l.split(','));
  const col = (row, name) => row[rows[0].indexOf(name)];
  ok(csv.charCodeAt(0) === 0xFEFF && rows[0].length === 16 && rows[0].join(',') === '날짜,시각,홀,파,클럽,시작위도,시작경도,시작정확도m,끝위도,끝경도,끝정확도m,거리m,칠때그린거리m,끝난뒤그린거리m,걸린시간초,비고', 'CSV 머리글 16열, BOM');
  const r = rows.slice(1);
  ok(r.length === 2 && r.every(x => x.length === 16), `CSV 줄 수: 측정 1 + 예전 방식 샷 1 (${r.length})`);
  ok(col(r[0], '클럽') === '' && col(r[0], '홀') === '1' && col(r[0], '파') === '4' && near(parseFloat(col(r[0], '거리m')), d1, 0.2) && col(r[0], '시작위도') === TEE.lat.toFixed(6) && col(r[0], '끝위도') === P2.lat.toFixed(6) && near(parseFloat(col(r[0], '칠때그린거리m')), d0, 0.2) && col(r[0], '비고') === '', 'CSV 측정 줄: 시작·끝 좌표, 거리, 그린 거리');
  ok(col(r[1], '클럽') === '드라이버' && near(parseFloat(col(r[1], '거리m')), d1, 0.2) && col(r[1], '걸린시간초') === '139' && col(r[1], '비고') === '예전 방식 기록', 'CSV 예전 라운드: 다음 탭까지를 한 줄로(벌타 앞 샷과 퍼터는 제외)');

  // 5b) 측정 기록 화면
  await page.locator('#menuBtn').click(); await page.getByRole('button', {name: '측정 기록', exact: true}).click(); await sleep(300);
  ok((await page.locator('#roundsBody .card').count()) === 2 && /기록 1개/.test(await text('#roundsBody')), '측정 기록 화면: 날짜별 카드 2개');
  await page.locator('#roundsBody .card').first().getByRole('button', {name: '기록 보기', exact: true}).click(); await sleep(150);
  ok(/드라이버|—/.test(await page.locator('#roundsBody .card').first().locator('table').innerText()), '기록 보기: 홀·클럽·거리 표');
  await page.locator('#s-rounds [data-nav="play"]').click(); await sleep(150);

  // 6) 좌표 파서
  const P = async (s, box) => page.evaluate(([s, box]) => window.__azura.parseCoord(s, box), [s, box || null]);
  const box = {latMin: -26, latMax: -11, lonMin: 42, lonMax: 51};
  const exp = {lat: -17.6812333, lon: 49.5034556};
  const cases = [['-17.6812333, 49.5034556', 0], ['17°40\'52.44"S 49°30\'12.44"E', 0.00001], ['17 40 52.44 S, 49 30 12.44 E', 0.00001], ['S17°40.874\' E49°30.207\'', 0.0001], ['-17.6812333 49.5034556', 0], ['49.5034556,-17.6812333,0', 0], ['17.6812333°S, 49.5034556°E', 0], ['49.5034556, -17.6812333', 0]];
  for (const [s, tol] of cases) { const p = await P(s, box); ok(!p.error && near(p.lat, exp.lat, tol || 1e-9) && near(p.lon, exp.lon, tol || 1e-9), `파서: ${s} → ${p.error || p.lat.toFixed(6) + ', ' + p.lon.toFixed(6)}${p.note ? ' [' + p.note + ']' : ''}`); }
  let p = await P('17.6812333, 49.5034556', box); ok(!p.error && p.lat > 0 && /위도가 양수/.test(p.note), '파서: 부호 빠진 위도는 경고');
  p = await P('abc', box); ok(!!p.error, '파서: 쓸모없는 입력은 오류');
  p = await P('17 70 10 S 49 30 10 E', box); ok(!!p.error, '파서: 분이 60 이상이면 오류');

  // 7) 설정 화면 입력과 오타 검사 (3번홀 앞·뒤는 빈 칸에서 시작)
  await page.evaluate(() => { const h = window.__azura.state.settings.course.holes[2]; h.front = null; h.back = null; window.__azura.save(); });
  await page.locator('#menuBtn').click(); await page.getByRole('button', {name: '설정', exact: true}).click(); await sleep(300);
  const rowsEl = page.locator('#holes .holerow');
  await rowsEl.nth(2).locator('[data-f="center"]').fill('17°40\'48.0"S 49°30\'00.0"E'); await rowsEl.nth(2).locator('[data-f="par"]').focus(); await sleep(150);
  ok((await rowsEl.nth(2).locator('[data-f="center"]').inputValue()) === '-17.680000, 49.500000', '설정: 도분초 입력이 십진수로 저장');
  await rowsEl.nth(3).locator('[data-f="center"]').fill('-17.90, 49.50'); await rowsEl.nth(3).locator('[data-f="par"]').focus(); await sleep(150);
  ok(/떨어짐/.test(await rowsEl.nth(3).locator('[data-w]').innerText()), '설정: 동떨어진 좌표 경고');
  await rowsEl.nth(3).locator('[data-f="center"]').fill(''); await rowsEl.nth(3).locator('[data-f="par"]').focus(); await sleep(150);
  ok((await rowsEl.nth(3).locator('[data-w]').innerText()) === '', '설정: 비우면 경고 사라짐');
  // 7b) 설정의 📍 버튼: 현재 위치를 칸에 넣고, 토스트로 되돌리기
  const PF = {lat: -17.7075, lon: 49.5102};
  await setPos(PF, 4);
  await rowsEl.nth(2).locator('[data-gps="front"]').click(); await sleep(250);
  ok((await rowsEl.nth(2).locator('[data-f="front"]').inputValue()) === '-17.707500, 49.510200', '📍 앞: 현재 위치가 칸에 들어감');
  ok(/앞 GPS/.test(await rowsEl.nth(2).locator('[data-src]').innerText()), '📍 앞: 출처 표시');
  ok(/3번홀 그린 앞 기록 ±4 m/.test(await text('#toast')), '📍 앞: 토스트');
  await page.getByRole('button', {name: '이전 값으로', exact: true}).click(); await sleep(200);
  ok((await rowsEl.nth(2).locator('[data-f="front"]').inputValue()) === '', '📍 되돌리기 → 빈 칸');
  await setPos(PF, 20);
  await rowsEl.nth(2).locator('[data-gps="back"]').click(); await sleep(250);
  ok((await rowsEl.nth(2).locator('[data-f="back"]').inputValue()) === '' && /정확도 ±20 m/.test(await text('#toast')), '📍 정확도 20 m면 거부');
  ok(/±20 m/.test(await text('#gpsSetText')), '설정 화면 GPS 상태줄');
  if (shotDir) await page.screenshot({path: path.join(shotDir, 'settings.png')});

  // 7c) 플레이 메뉴에서 앞·중앙·뒤 선택 기록
  await page.locator('#s-settings [data-nav="play"]').click(); await sleep(200);
  await setPos(PF, 3);
  await page.evaluate(() => { const st = window.__azura.state; const h = st.settings.course.holes[st.ui.hole - 1]; h.back = null; h.tee = null; window.__azura.save(); });
  await page.locator('#menuBtn').click(); await page.getByRole('button', {name: '그린·티 좌표를 현재 위치로 기록', exact: true}).click(); await sleep(200);
  ok(/GPS 정확도 ±3 m/.test(await text('#modal')) && /뒤 · 아직 없음/.test(await text('#modal')) && /티 · 아직 없음/.test(await text('#modal')), '메뉴 기록창: 정확도와 현재 값 표시, 티 항목');
  await page.getByRole('button', {name: /^뒤 · /}).click(); await sleep(250);
  const back3 = await page.evaluate(() => window.__azura.state.settings.course.holes[2].back);
  ok(back3 && near(back3.lat, PF.lat, 1e-9) && near(back3.lon, PF.lon, 1e-9) && back3.src === 'gps', '메뉴 기록: 3번홀 뒤 좌표 저장');
  ok(/뒤 \d+/.test(await text('#distblock .fb')), '플레이 화면에 뒤 거리 표시');

  // 7d) 클럽 목록: 저장 버튼, 타이핑 자동 저장, 기본 목록 복원은 확인창
  await page.locator('#menuBtn').click(); await page.getByRole('button', {name: '설정', exact: true}).click(); await sleep(300);
  await page.locator('#clubsTa').fill('드라이버\n7번 아이언\n퍼터'); await sleep(900);
  ok((await page.evaluate(() => window.__azura.state.settings.clubs.join('|'))) === '드라이버|7번 아이언|퍼터', '클럽: 타이핑 뒤 자동 저장');
  await page.locator('#clubsTa').fill('드라이버\n5번 우드\n7번 아이언\n퍼터');
  await page.getByRole('button', {name: '저장', exact: true}).click(); await sleep(200);
  ok((await page.evaluate(() => window.__azura.state.settings.clubs.length)) === 4 && /클럽 목록 저장/.test(await text('#toast')), '클럽: 저장 버튼');
  await page.getByRole('button', {name: '기본 목록으로', exact: true}).click(); await sleep(200);
  ok(/처음 목록으로 되돌립니다/.test(await text('#modal')), '클럽: 기본 목록 복원은 확인창');
  await page.getByRole('button', {name: '취소', exact: true}).click(); await sleep(150);
  ok((await page.evaluate(() => window.__azura.state.settings.clubs.length)) === 4, '클럽: 취소하면 그대로');
  await page.locator('#s-settings [data-nav="play"]').click(); await sleep(200);
  await setPos(PF, 4); await page.locator('#measureBtn').click(); await sleep(150); await page.locator('#saveBtn').click(); await sleep(200);
  ok((await page.locator('#modal .clubpick button').count()) === 4, '저장 창의 클럽이 4개로 바뀜');
  await page.getByRole('button', {name: '취소', exact: true}).click(); await sleep(150);
  await page.locator('#menuBtn').click(); await page.getByRole('button', {name: '설정', exact: true}).click(); await sleep(300);
  await page.getByRole('button', {name: '기본 목록으로', exact: true}).click(); await page.getByRole('button', {name: '되돌리기', exact: true}).click(); await sleep(200);
  ok((await page.evaluate(() => window.__azura.state.settings.clubs.length)) === 11, '클럽: 기본 11개로 복원');
  await page.locator('#s-settings [data-nav="play"]').click(); await sleep(200);

  // 7e) 웹앱: 잠금화면 메뉴 항목 없음(안드로이드 앱 전용), 위쪽 줄 홀 이름은 한 줄
  {
    await page.locator('#menuBtn').click(); await sleep(200);
    const menu = await text('#modal');
    ok(!/잠금/.test(menu) && /화면 켜두기/.test(menu), '웹앱 메뉴에는 잠금화면 항목이 없고 화면 켜두기는 있음');
    await page.getByRole('button', {name: '닫기', exact: true}).click(); await sleep(150);
    await page.evaluate(() => { window.__azura.state.ui.hole = 12; window.__azura.state.settings.course.holes[11].par = 5; window.__azura.save(); window.__azura.renderPlay(); });
    const hb = await page.evaluate(() => { const b = document.getElementById('holeBtn'); const r = b.getBoundingClientRect(); return {text: b.textContent, h: Math.round(r.height), lines: Math.round(r.height / parseFloat(getComputedStyle(b).lineHeight || '24')), topbar: Math.round(document.querySelector('#s-play .topbar').getBoundingClientRect().height)}; });
    ok(hb.text === '12번홀 · 파5' && hb.topbar <= 64, `위쪽 줄 "12번홀 · 파5"가 한 줄 (줄 높이 ${hb.topbar}px)`);
    await page.evaluate(() => { window.__azura.state.ui.hole = 3; window.__azura.save(); window.__azura.renderPlay(); });
  }

  // 8) 백업 JSON 가져오기 병합
  const bk = await page.evaluate(() => JSON.parse(window.__azura.backupJson()));
  const res = await page.evaluate(([bk]) => { bk.rounds.push({id: 'other', startedAt: '2026-01-01T00:00:00Z', endedAt: '2026-01-01T04:00:00Z', startHole: 1, events: []}); return window.__azura.importData(bk, 'rounds'); }, [bk]);
  ok(res && res.added === 1 && res.replaced === 0, '가져오기: 새 라운드 1 추가, 기존 유지');
  await page.locator('#menuBtn').click(); await page.getByRole('button', {name: '측정 기록', exact: true}).click(); await sleep(300);
  ok((await page.locator('#roundsBody .card').count()) === 2, '측정 기록 화면: 기록이 0개인 날은 보이지 않음');
  await page.locator('#s-rounds [data-nav]').first().click(); await sleep(200);
  const oldTee = await page.evaluate(([bk]) => { delete bk.settings.course.holes[3].tee; bk.settings.course.holes[5].tee = null; bk.settings.course.holes[7].tee = null; bk.settings.course.holes[13].tee = {lat: -17.7, lon: 49.5, src: 'gps', t: 'x'}; bk.settings.course.holes[1].center = {lat: 1, lon: 2, src: 'default', t: 'old'}; delete bk.settings.autoHole; window.__azura.importData(bk, 'all'); const st = window.__azura.state.settings; return {t4: st.course.holes[3].tee, t6: st.course.holes[5].tee, t8: st.course.holes[7].tee, t1: st.course.holes[13].tee, c2: st.course.holes[1].center, auto: st.autoHole}; }, [bk]);
  ok(oldTee.t4 && oldTee.t4.src === 'default' && oldTee.t6 && oldTee.t6.src === 'default' && oldTee.t8 && oldTee.t8.src === 'default' && oldTee.auto === true, '예전 백업(티 칸이 없거나 비어 있음) 가져오기: 기본 티가 채워짐');
  ok(oldTee.t1.src === 'gps' && oldTee.t1.lat === -17.7 && near(oldTee.c2.lat, -17.709098537957725, 1e-9), '직접 기록한 좌표는 그대로, 예전 기본값은 새 기본값으로 바뀜');

  // 9) 새로고침 뒤 홀·기준점 유지
  await page.reload(); await sleep(500);
  ok((await text('#holeBtn')).startsWith('3번홀') && (await page.evaluate(() => document.body.classList.contains('measuring'))) && (await num('#markline b')) === 0, '새로고침 뒤 홀과 측정 기준점 유지');

  // 10) 홀이 3시간 넘게 그대로였으면(새 라운드) 1번이나 10번 티에 서 있을 때 그 홀로 맞춤. 새로고침 없이도, 첫 홀을 넘기기 전에는 다시 맞춤
  const T10 = {lat: -17.6837, lon: 49.5};              // 10번홀 티: 1번홀 티에서 약 78 m
  await setPos(P2);
  await page.evaluate(([T10]) => { const s = window.__azura.state; s.settings.autoHole = true; s.settings.course.holes[9].tee = {lat: T10.lat, lon: T10.lon, src: 'manual', t: 'x'}; s.ui.hole = 7; s.ui.mark = null; s.ui.holeSince = Date.now() - 4 * 3600000; window.__azura.save(); window.__azura.renderPlay(); }, [T10]);
  await setPos(T10);
  ok((await text('#holeBtn')).startsWith('10번홀') && /10번홀 티입니다/.test(await text('#toast')), `홀이 4시간 그대로였고 10번 티에 섬 → 10번홀 (${await text('#holeBtn')})`);
  await setPos(TEE);
  ok((await text('#holeBtn')).startsWith('1번홀') && /1번홀 티입니다/.test(await text('#toast')), `첫 홀을 넘기기 전 1번 티로 옮겨 서면 1번홀로 다시 맞춤 (${await text('#holeBtn')})`);
  await page.locator('#nextHole').click(); await sleep(200);
  await setPos(T10); await setPos(jit(T10, 1));
  ok((await text('#holeBtn')).startsWith('2번홀'), '라운드 중(홀을 바꾼 지 3시간 안)에는 1번·10번 티를 지나가도 그대로');
  // 11) 앱이 새로 뜬 직후 다음 홀 티에 서 있으면 넘김(볼 때마다 다시 뜨는 웹앱). 이 홀이 된 지 3분 안이면 그대로
  const bootAt = async ago => { await page.evaluate(([T3, ago]) => { const s = window.__azura.state; s.settings.course.holes[2].tee = {lat: T3.lat, lon: T3.lon, src: 'manual', t: 'x'}; s.ui.hole = 2; s.ui.holeSince = Date.now() - ago; window.__azura.save(); }, [T3, ago]);
    await ctx.setGeolocation({latitude: T3.lat, longitude: T3.lon, accuracy: 4}); await page.reload(); await sleep(700); await setPos(jit(T3, 1)); await setPos(jit(T3, 2)); };
  await bootAt(0);
  ok((await text('#holeBtn')).startsWith('2번홀'), '새로 뜬 직후 다음 티여도 이 홀이 된 지 3분 안이면 그대로');
  await bootAt(240000);
  ok((await text('#holeBtn')).startsWith('3번홀'), `새로 뜬 직후 다음 티에 서 있음 → 3번홀 (${await text('#holeBtn')})`);

  // 12) 주머니에서 꺼낼 때 엉뚱한 숫자가 뜨지 않음: 부정확한 위치(기지국)나 밀려 있던 옛 위치로는 숫자를 바꾸지 않는다
  await page.evaluate(() => { localStorage.clear(); }); await ctx.setGeolocation({latitude: -17.7085, longitude: 49.5105, accuracy: 4}); await page.reload(); await sleep(600);
  await page.evaluate(() => { const D = Date.now.bind(Date); let off = 0; Date.now = () => D() + off; window.__shift = ms => { off += ms; };
    let vis = 'visible'; Object.defineProperty(document, 'visibilityState', {get: () => vis}); window.__vis = v => { vis = v; document.dispatchEvent(new Event('visibilitychange')); };
    const s = window.__azura.state; s.ui.hole = 4; s.ui.holeSince = Date.now(); window.__azura.save(); window.__azura.renderPlay(); });
  const fix = (p, acc = 4, ago = 0) => page.evaluate(([p, acc, ago]) => window.__azura.onFix({coords: {latitude: p.lat, longitude: p.lon, accuracy: acc}, timestamp: Date.now() - ago}), [p, acc, ago]);
  const shift = ms => page.evaluate(ms => { window.__shift(ms); window.__azura.renderPlay(); }, ms);
  const numTxt = () => page.evaluate(() => document.querySelector('#distblock .num').textContent.replace(/[^\d—]/g, ''));
  const grey = () => page.evaluate(() => document.getElementById('distblock').classList.contains('stale'));
  const T4 = {lat: -17.708084, lon: 49.510368}, G4 = {lat: -17.7113541, lon: 49.5111665}, T5 = {lat: -17.711287, lon: 49.511465}, G5 = {lat: -17.7081135, lon: 49.5114299};
  const along = (a, b, k) => ({lat: a.lat + (b.lat - a.lat) * k, lon: a.lon + (b.lon - a.lon) * k});
  const A4 = along(T4, G4, 0.55), FAR = {lat: -17.70, lon: 49.52};
  await fix(A4); const nA = Math.round(await hav(A4, G4));
  ok((await numTxt()) === String(nA) && !(await grey()) && (await numTxt()) !== '—', `정확한 새 위치: ${nA} m 검은 글자`);
  await fix(FAR, 1500);
  ok((await numTxt()) === String(nA) && /±4 m/.test(await text('#gpsText')), '기지국 위치(±1500 m, 1.6 km 밖)가 들어와도 숫자는 그대로');
  await fix(T4, 4, 90000);
  ok((await numTxt()) === String(nA), '밀려 있던 90초 전 위치가 들어와도 숫자는 그대로');
  await page.evaluate(() => window.__vis('hidden')); await shift(300000); await page.evaluate(() => window.__vis('visible'));
  ok((await numTxt()) === '—' && /갱신 대기/.test(await text('#gpsText')), `5분 꺼졌다 켜짐: 옛 숫자 대신 — (${await text('#gpsText')})`);
  await fix(FAR, 1500);
  ok((await numTxt()) === '—' && /정확도 낮음/.test(await text('#gpsText')), `켜진 직후 기지국 위치: 숫자 없이 "정확도 낮음" (${await text('#gpsText')})`);
  await page.locator('#measureBtn').click(); await sleep(150);
  ok(/정확도 ±1500 m/.test(await text('#toast')) && !(await page.evaluate(() => window.__azura.state.ui.mark)), '부정확한 위치로는 측정을 시작하지 않고 이유를 알림');
  await fix(A4);
  ok((await numTxt()) === String(nA) && !(await grey()), '정확한 위치가 오면 바로 숫자 표시');
  await fix(FAR, 1500); await shift(7000);
  ok((await numTxt()) !== String(nA) && (await numTxt()) !== '—' && (await grey()), `정확한 위치가 6초 넘게 안 오면 있는 위치라도 회색으로 표시 (${await numTxt()})`);
  await fix(A4);
  ok((await numTxt()) === String(nA) && !(await grey()), '다시 정확한 위치 → 검은 숫자');

  // 13) 자동 홀 넘김 ④ 따라잡기: 티에서 폰을 안 꺼내고 다음 홀 세컨샷 자리에서 꺼냄 (기본 좌표의 4번·5번홀)
  const holeNo = async () => parseInt(await text('#holeBtn'), 10);
  const B5 = along(T5, G5, 0.55);
  const setup = ago => page.evaluate(ago => { const s = window.__azura.state; s.settings.autoHole = true; s.ui.hole = 4; s.ui.mark = null; s.ui.holeSince = Date.now() - ago; window.__azura.save(); window.__azura.renderPlay(); }, ago);
  await setup(600000); await fix(A4); await shift(360000); await fix(B5); await shift(1000); await fix(jit(B5, 1));
  ok((await holeNo()) === 5, `4번홀 세컨샷 뒤 6분 끊겼다가 5번홀 페어웨이에서 꺼냄 → 5번홀 (${await holeNo()})`);
  await shift(1000); await fix(jit(B5, 2)); await shift(1000); await fix(jit(B5, 3));
  ok((await holeNo()) === 5, '한 번에 한 홀만 넘김');
  await setup(240000); await shift(360000 * 0 + 70000); await fix(B5); await shift(1000); await fix(jit(B5, 1));
  ok((await holeNo()) === 4, '이 홀이 된 지 8분 안이고 그린 쪽으로 간 적도 없으면 옆 홀 페어웨이여도 그대로(공이 넘어간 경우)');
  await setup(600000); await shift(70000); await fix(A4); await shift(1000); await fix(jit(A4, 1));
  ok((await holeNo()) === 4, '지금 홀 페어웨이에서 꺼내면 그대로');
  await setup(240000); await shift(70000); await fix(along(T4, G4, 0.9)); await shift(70000); await fix(B5); await shift(1000); await fix(jit(B5, 1));
  ok((await holeNo()) === 5, '그린 가까이 갔다가 다시 멀어져 다음 홀 선 위에 있으면 8분 전이어도 넘김');
  await page.evaluate(() => { const s = window.__azura.state; s.settings.course.holes[4].tee = null; window.__azura.save(); }); await setup(600000); await shift(70000); await fix(B5); await shift(1000); await fix(jit(B5, 1));
  ok((await holeNo()) === 4, '다음 홀 티 좌표가 없으면 따라잡기는 하지 않음');

  // 14) 연습 코스: 켜면 빈 18홀, 실제 코스는 보관. 새로고침해도 기본값이 연습 코스에 채워지지 않고, 끄면 실제 코스가 돌아옴
  await page.evaluate(() => window.__azura.setPractice(true)); await sleep(200);
  const pr1 = await page.evaluate(() => { const st = window.__azura.state.settings; return {p: st.practice, tee: st.course.holes[0].tee, c: st.course.holes[0].center, real: st.courseAlt.holes[3].center.lat, hole: window.__azura.state.ui.hole}; });
  ok(pr1.p === true && pr1.tee === null && pr1.c === null && near(pr1.real, -17.7113541, 1e-9) && pr1.hole === 1 && (await text('#holeBtn')).startsWith('연습 1번홀') && /좌표가 없습니다/.test(await text('#distblock')), `연습 코스 켬: 빈 홀, 실제 코스 보관, 화면에 "연습" 표시 (${await text('#holeBtn')})`);
  await page.evaluate(() => { const h = window.__azura.state.settings.course.holes[0]; h.tee = {lat: -17.7085, lon: 49.5105, src: 'gps', t: 'x'}; window.__azura.save(); });
  await page.reload(); await sleep(600);
  const pr2 = await page.evaluate(() => { const st = window.__azura.state.settings; return {p: st.practice, tee: st.course.holes[0].tee, c: st.course.holes[0].center, t2: st.course.holes[1].tee}; });
  ok(pr2.p === true && pr2.tee && pr2.tee.src === 'gps' && pr2.c === null && pr2.t2 === null, '새로고침 뒤에도 연습 코스 그대로(기본값이 채워지지 않음)');
  await page.locator('#menuBtn').click(); await page.getByRole('button', {name: '설정', exact: true}).click(); await sleep(300);
  await page.getByRole('button', {name: '연습 코스 끄기(실제 코스로)', exact: true}).click(); await sleep(300);
  const pr3 = await page.evaluate(() => { const st = window.__azura.state.settings; return {p: st.practice, c4: st.course.holes[3].center.lat, alt: st.courseAlt.holes[0].tee}; });
  ok(pr3.p === false && near(pr3.c4, -17.7113541, 1e-9) && pr3.alt && pr3.alt.src === 'gps' && (await page.locator('#practiceBtn').innerText()) === '연습 코스 켜기', '설정에서 끄면 실제 코스가 돌아오고, 찍어 둔 연습 좌표는 다음을 위해 남음');
  ok((await page.locator('#menuBtn').count()) === 1 && !(await page.evaluate(() => !!window.AzuraNative)), '브라우저(웹앱)에는 음성 안내가 없음');
  ok(await page.evaluate(() => document.getElementById('compass').hidden === true && window.__azura.bearing({lat: 0, lon: 0}, {lat: 1, lon: 0}) < 1e-6 && Math.abs(window.__azura.bearing({lat: 0, lon: 0}, {lat: 0, lon: 1}) - 90) < 1e-6 && Math.abs(window.__azura.bearing({lat: -17.71, lon: 49.51}, {lat: -17.72, lon: 49.51}) - 180) < 1e-6), '브라우저에는 그린 방향 화살표가 없음, 방위 계산은 북 0·동 90·남 180');

  // 15) 홀 그림: 티와 그린 좌표가 있는 홀에서 버튼 → 그린·벙커·내 위치가 그려진 그림, 누르면 닫힘. 좌표가 없으면 버튼 없음
  await page.locator('#s-settings [data-nav="play"]').click(); await sleep(200);
  await page.evaluate(() => { const s = window.__azura.state; s.ui.hole = 4; s.ui.holeSince = Date.now(); window.__azura.save(); window.__azura.renderPlay(); });
  await fix(A4); await sleep(100);
  ok(!(await page.evaluate(() => document.getElementById('mapBtn').hidden)) && (await page.evaluate(() => document.getElementById('holemap').hidden)), '티·그린 좌표가 있는 홀: 홀 그림 버튼 보임, 그림은 닫혀 있음');
  await page.locator('#mapBtn').click(); await sleep(150);
  const hm = await page.evaluate(() => { const el = document.getElementById('holemap'); const q = s => el.querySelectorAll(s).length; return {open: !el.hidden, g: q('polygon.mg'), b: q('polygon.mb'), w: q('polygon.mw'), t: q('polygon.mt'), go: q('polygon.mgo'), lab: [...el.querySelectorAll('text.mn')].map(x => x.textContent).join(' '), me: q('circle.me'), head: el.querySelector('.maphead span').textContent, foot: el.querySelector('.mapfoot').textContent, n: window.__azura.MAP.g.length}; });
  ok(hm.open && hm.g === 1 && hm.b >= 5 && hm.w >= 1 && hm.t === 1 && hm.me === 1 && hm.n === 15 && hm.go >= 3 && /T16/.test(hm.lab) && /T5/.test(hm.lab) && /(^| )15( |$)/.test(hm.lab) && /^4번홀 · 파4 · 373 m$/.test(hm.head) && hm.foot.startsWith(`그린 ${nA} m · 티에서 `), `홀 그림: 그린 1, 벙커 ${hm.b}, 물 ${hm.w}, 티 1, 내 위치 1 · "${hm.head}" · "${hm.foot}"`);
  await fix(along(T4, G4, 0.7)); await sleep(100);
  ok((await page.evaluate(() => document.querySelector('#holemap .mapfoot').textContent)) !== hm.foot, '열려 있는 동안 위치가 바뀌면 그림도 바뀜');
  await fix({lat: -17.70, lon: 49.52}); await sleep(100);
  ok((await page.evaluate(() => document.querySelectorAll('#holemap circle.me').length)) === 0 && /위치 표시 없음/.test(await page.evaluate(() => document.querySelector('#holemap .mapfoot').textContent)), '홀에서 멀리 떨어져 있으면 내 위치 점은 그리지 않음');
  // 전체 약도 → 홀 번호 → 그 홀 그림(지금 홀은 그대로). 3번과 18번은 꺾인 길
  await page.locator('#holemap [data-all]').click(); await sleep(150);
  const all = await page.evaluate(() => { const el = document.getElementById('holemap'); return {n: el.querySelectorAll('g.mh').length, cur: el.querySelector('g.mh.cur text').textContent, head: el.querySelector('.maphead').textContent, lines: el.querySelectorAll('polyline.ml').length}; });
  ok(all.n === 18 && all.cur === '4' && all.lines === 18 && /코스 전체/.test(all.head), `전체 약도: 홀 번호 ${all.n}개, 지금 홀 ${all.cur}번 강조`);
  await page.locator('#holemap g.mh[data-hole="18"]').click(); await sleep(150);
  const h18 = await page.evaluate(() => { const el = document.getElementById('holemap'); return {head: el.querySelector('.maphead span').textContent, pts: el.querySelector('polyline.ml').getAttribute('points').split(' ').length, hint: el.querySelector('.maphint').textContent, hole: window.__azura.state.ui.hole, vb: el.querySelector('svg').getAttribute('viewBox')}; });
  ok(/^18번홀 · 파4 · 34[5-7] m$/.test(h18.head) && h18.pts === 3 && /지금 홀은 4번/.test(h18.hint) && h18.hole === 4, `전체에서 18번을 누르면 18번 그림(꺾인 길 3점), 지금 홀은 4번 그대로 · "${h18.head}"`);
  await page.locator('#holemap [data-all]').click(); await sleep(100); await page.locator('#holemap g.mh[data-hole="3"]').click(); await sleep(150);
  const h3 = await page.evaluate(() => { const el = document.getElementById('holemap'); const q = s => el.querySelectorAll(s).length; return {head: el.querySelector('.maphead span').textContent, pts: el.querySelector('polyline.ml').getAttribute('points').split(' ').length, tr: q('polygon.mtr'), ct: q('polygon.mct'), flag: q('polygon.mfl')}; });
  ok(/^3번홀 · 파4 · 2(39|40|41) m$/.test(h3.head) && h3.pts === 3 && h3.tr >= 18 && h3.ct === 3 && h3.flag === 1, `3번 그림: 꺾인 길, 나무 ${h3.tr}곳, 테니스 코트 3, 깃발 · "${h3.head}"`);
  const inside = await page.evaluate(() => { const A = window.__azura, bad = []; for (let h = 1; h <= 18; h++) { A.state.ui.hole = h; A.renderPlay(); document.getElementById('mapBtn').click(); const el = document.getElementById('holemap'), pl = el.querySelector('polyline.ml'), fl = el.querySelector('circle.mc'); const pts = pl.getAttribute('points').split(' ').map(p => p.split(',').map(Number)).concat([[+fl.getAttribute('cx'), +fl.getAttribute('cy')]]); if (pts.some(p => !(p[0] >= 10 && p[0] <= 350 && p[1] >= 10 && p[1] <= 590))) bad.push(h); } A.state.ui.hole = 4; A.renderPlay(); return bad; });
  ok(inside.length === 0, `18홀 모두 티와 그린이 그림 안에 들어옴${inside.length ? ' (밖: ' + inside.join(',') + ')' : ''}`);
  const flags = await page.evaluate(() => { const A = window.__azura, r = {}; for (const h of [4, 16]) { A.state.ui.hole = h; A.renderPlay(); document.getElementById('mapBtn').click(); r[h] = A.state.settings.practice ? null : document.querySelectorAll('#holemap polygon.mg').length; } A.state.ui.hole = 4; A.renderPlay(); document.getElementById('mapBtn').click(); return r; });
  ok(flags[4] === 1 && flags[16] === 1, '같이 쓰는 그린(4·16번)은 두 홀 모두에서 진하게 그려짐');
  await page.locator('#holemap svg').click({position: {x: 5, y: 5}}); await sleep(150);
  ok(await page.evaluate(() => document.getElementById('holemap').hidden), '그림을 누르면 닫힘');
  await page.evaluate(() => window.__azura.setPractice(true)); await sleep(200);
  ok(await page.evaluate(() => document.getElementById('mapBtn').hidden), '좌표가 없는 홀(연습 코스의 빈 홀)에는 버튼 없음');
  await page.evaluate(() => window.__azura.setPractice(false)); await sleep(200);

  // 16) 절전 화면과 터치 잠금: 화면 켜두기를 켜고 손대지 않으면 검은 화면(홀·거리만), 터치는 막히고 손잡이를 끝까지 밀어야 풀림
  await page.evaluate(() => { const A = window.__azura; A.state.ui.hole = 4; A.renderPlay(); });
  await fix(A4); await sleep(100);
  await page.evaluate(() => { const A = window.__azura; A.SLEEP.idleMs = 600; });
  await sleep(1300);
  ok(!(await page.evaluate(() => window.__azura.sleeping)), '화면 켜두기가 꺼져 있으면 절전 화면으로 가지 않음');
  await page.evaluate(() => { window.__azura.state.settings.keepAwake = true; });
  await sleep(1500);
  const sl = await page.evaluate(() => { const el = document.getElementById('sleep'); return {on: window.__azura.sleeping, shown: !el.hidden, hole: el.querySelector('.sl-hole').textContent, num: el.querySelector('.sl-num').textContent, sub: el.querySelector('.sl-sub').textContent}; });
  ok(sl.on && sl.shown && sl.hole === '4번홀' && sl.num === `${nA}m` && /±\d+ m/.test(sl.sub), `20초(시험은 0.6초) 손대지 않으면 절전 화면: ${JSON.stringify(sl)}`);
  await page.mouse.click(180, 200); await sleep(200);
  ok((await page.evaluate(() => window.__azura.sleeping && document.getElementById('sleep').classList.contains('peek'))) && (await page.evaluate(() => window.__azura.state.ui.hole)) === 4, '화면을 눌러도 풀리지 않고 잠깐 밝아지기만 함');
  await fix(along(T4, G4, 0.8)); await sleep(700);
  ok((await page.evaluate(() => document.querySelector('#sleep .sl-num').textContent)) !== sl.num, '절전 화면에서도 거리는 계속 바뀜');
  const kb = await page.locator('#sleep .sl-knob').boundingBox();
  await page.mouse.move(kb.x + kb.width / 2, kb.y + kb.height / 2); await page.mouse.down(); await page.mouse.move(kb.x + kb.width / 2 + 60, kb.y + kb.height / 2, {steps: 4}); await page.mouse.up(); await sleep(200);
  ok(await page.evaluate(() => window.__azura.sleeping), '손잡이를 조금만 밀면 풀리지 않음');
  await page.mouse.move(kb.x + kb.width / 2, kb.y + kb.height / 2); await page.mouse.down(); await page.mouse.move(kb.x + kb.width / 2 + 260, kb.y + kb.height / 2, {steps: 8}); await page.mouse.up(); await sleep(200);
  ok(!(await page.evaluate(() => window.__azura.sleeping)) && (await page.evaluate(() => document.getElementById('sleep').hidden)), '손잡이를 끝까지 밀면 풀림');
  await page.evaluate(() => { const A = window.__azura; A.SLEEP.idleMs = 20000; A.state.settings.keepAwake = false; });

  // 17) 진단 기록: 위치 개수와 끊긴 시간을 화면 상태별로 남기고 설정과 백업에 보여 줌
  const dg = await page.evaluate(async () => {
    const A = window.__azura, real = Date.now; let t = real();
    for (const k of Object.keys(A.diag)) delete A.diag[k];
    Date.now = () => t;
    const push = acc => A.onFix({coords: {latitude: -17.7098, longitude: 49.5107, accuracy: acc}, timestamp: t});
    push(4); t += 1000; push(4); t += 1000; push(30); t += 40000; push(4); t += 1000; push(4);
    Date.now = real;
    const day = A.diag[Object.keys(A.diag)[0]];
    return {v: day.v, list: day.list, text: A.diagText(), inBackup: !!JSON.parse(A.backupJson()).diag};
  });
  ok(dg.v.n >= 5 && dg.v.bad >= 1 && dg.v.max === 40 && dg.v.gaps === 1 && dg.list.length === 1 && dg.list[0].s === 40 && dg.list[0].m === 'v', `진단: 위치 ${dg.v.n}개, 부정확 ${dg.v.bad}, 최대 끊김 ${dg.v.max}초, 15초 넘게 ${dg.v.gaps}번`);
  ok(/화면 켬 .*가장 길게 끊김 40초, 15초 넘게 끊김 1번/.test(dg.text) && /길게 끊긴 때: \d\d:\d\d:\d\d 화면 켬 40초/.test(dg.text) && dg.inBackup, `진단 요약과 백업 포함: ${dg.text.replace(/\n/g, ' / ')}`);

  ok(errors.length === 0, `페이지 오류 없음 ${errors.length ? JSON.stringify(errors) : ''}`);
  await browser.close(); server.close();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
