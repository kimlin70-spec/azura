'use strict';
/* Azura Golf GPS — 개인용 거리·샷 기록 앱. 외부 라이브러리 없음. */
const STORE_KEY = 'azura.gps.v1';
const CLUBS_DEFAULT = ['드라이버','5번 우드','4번 유틸','5번 아이언','7번 아이언','8번 아이언','9번 아이언','P','A','S','퍼터'];
const YD = 1.0936133;
/* 안드로이드 APK 안에서 돌 때만 apk/native.js가 window.AzuraNative를 만든다.
   브라우저에서는 undefined라서 아래 분기들은 전부 기존 동작 그대로다. */
const nativeApp = () => window.AzuraNative || null;
/* Azura Golf Resort 18홀 기본값. 2026-12-07 백업(현장에서 GPS로 기록한 값) 기준.
   한 줄: 파, 그린 중앙, 그린 앞, 그린 뒤, 티. 없는 값은 null.
   그린 중앙 1·7·8·12·14번은 구글어스 초기값이다. 티 1·6·14·17번은 현장 GPS, 2·3·4·5·7·9·10·12번은 11-28 라운드 첫 샷 위치(GPS),
   8·11·13·15·16·18번은 구글 지도에서 찍은 값이다 */
const COURSE_DEFAULT = [
  [4, [-17.711233825767014, 49.5068720819999], null, null, [-17.709783, 49.5092034]],
  [4, [-17.7092056, 49.5081614], null, [-17.7091054, 49.5080947], [-17.710804, 49.506626]],
  [4, [-17.7077245, 49.5102821], [-17.7077242, 49.5101954], [-17.7077314, 49.5103181], [-17.708418, 49.508274]],
  [4, [-17.7113541, 49.5111665], [-17.7113098, 49.5111682], [-17.7114435, 49.511191], [-17.708084, 49.510368]],
  [4, [-17.7081135, 49.5114299], [-17.7081638, 49.5114639], [-17.7081107, 49.5113603], [-17.711287, 49.511465]],
  [4, [-17.7110922, 49.5128989], [-17.7110206, 49.51291], [-17.7111506, 49.5128895], [-17.7078767, 49.511955]],
  [5, [-17.712600771311173, 49.50751864595869], null, null, [-17.71218, 49.51116]],
  [3, [-17.71167726533459, 49.50697574944839], null, [-17.7116156, 49.5069492], [-17.712436535529626, 49.50726790781267]],
  [3, [-17.7109557, 49.5085664], null, [-17.7109416, 49.5086313], [-17.711531, 49.507438]],
  [4, [-17.7112845, 49.5068859], null, [-17.7113147, 49.5068239], [-17.710182, 49.509752]],
  [3, [-17.7095336, 49.508597], [-17.7096022, 49.5085267], [-17.7094743, 49.5086426], [-17.710142239994738, 49.507413455932806]],
  [5, [-17.707505620227366, 49.51192819143154], null, null, [-17.708437, 49.508344]],
  [5, [-17.7109729, 49.5130778], [-17.7109922, 49.5130697], [-17.7110269, 49.5130929], [-17.70745858075515, 49.5122025034539]],
  [3, [-17.71066296698997, 49.5120429846026], null, null, [-17.7120394, 49.5117129]],
  [4, [-17.7082807, 49.5109514], null, null, [-17.711090235749225, 49.51137935968677]],
  [4, [-17.7113677, 49.5109998], [-17.7113116, 49.5109463], [-17.7113918, 49.5110056], [-17.70829884612317, 49.51043234645481]],
  [5, [-17.7124571, 49.5079428], null, null, [-17.7119246, 49.5119686]],
  [4, [-17.7099996, 49.5094803], [-17.7100802, 49.5094376], [-17.7099282, 49.5095375], [-17.712236950091302, 49.50752423682647]]
];
const DEFAULT_T = '2026-12-07';
function defaultPoint(i, k){ const a = COURSE_DEFAULT[i][k]; return a ? {lat: a[0], lon: a[1], src: 'default', t: DEFAULT_T} : null; }
function defaultTee(i){ return defaultPoint(i, 4); }
function defaultHole(i){ return {no: i + 1, par: COURSE_DEFAULT[i][0], center: defaultPoint(i, 1), front: defaultPoint(i, 2), back: defaultPoint(i, 3), tee: defaultTee(i)}; }
/* 저장된 좌표 중 직접 기록하지 않은 것(비어 있거나 예전 기본값)은 지금 기본값으로 맞춘다. 직접 기록한 값(GPS·수동)은 건드리지 않는다 */
const POINT_KEYS = ['center', 'front', 'back', 'tee'];
function fillDefaults(h, i){
  POINT_KEYS.forEach((k, n) => { const d = defaultPoint(i, n + 1); if (d && (!h[k] || h[k].src === 'default')) h[k] = d; });
}
function emptyCourse(){ return {name: '연습 코스', holes: Array.from({length: 18}, (_, i) => ({no: i + 1, par: null, center: null, front: null, back: null, tee: null}))}; }
const $ = s => document.querySelector(s);

/* ---------- 상태 ---------- */
function defaultState(){
  return {
    schema: 1,
    settings: {
      units: 'm', keepAwake: false, lockShow: true, lockNotice: false, autoHole: true, voice: false, clubs: CLUBS_DEFAULT.slice(), testPos: null,
      practice: false, courseAlt: null,      // 연습 코스를 쓰는 동안 courseAlt에 실제 코스를 넣어 둔다(끄면 서로 바꾼다)
      course: { name: 'Azura Golf Resort', holes: Array.from({length: 18}, (_, i) => defaultHole(i)) }
    },
    rounds: [], activeRoundId: null, ui: {hole: 1, mark: null, holeSince: 0}
  };
}
let state = load();
function load(){
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaultState();
    return normalize(JSON.parse(raw));
  } catch (e) { console.error(e); return defaultState(); }
}
/* 예전 버전이 저장한 상태나 예전 백업에 빠진 설정·코스·클럽·티를 기본값으로 채운다 */
function normalize(s){
  const d = defaultState();
  s.settings = Object.assign(d.settings, s.settings || {});
  const okCourse = c => !!c && Array.isArray(c.holes) && c.holes.length === 18;
  const st = s.settings; st.practice = !!st.practice;
  if (st.practice) { if (!okCourse(st.course)) st.course = emptyCourse(); if (!okCourse(st.courseAlt)) st.courseAlt = d.settings.course; }
  else { if (!okCourse(st.course)) st.course = d.settings.course; if (!okCourse(st.courseAlt)) st.courseAlt = null; }
  if (!Array.isArray(s.settings.clubs) || !s.settings.clubs.length) s.settings.clubs = CLUBS_DEFAULT.slice();
  (st.practice ? st.courseAlt : st.course).holes.forEach((h, i) => { if (h.par == null && !h.center) Object.assign(h, defaultHole(i)); if (h.tee === undefined) h.tee = null; fillDefaults(h, i); });
  s.rounds = Array.isArray(s.rounds) ? s.rounds : [];
  s.ui = Object.assign(d.ui, s.ui || {});
  return s;
}
function save(){ try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { console.error(e); toast('저장 실패: 저장공간을 확인하세요'); } }
function uid(){ return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10)); }
function pad(n){ return String(n).padStart(2, '0'); }
function fmtDate(d){ return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function fmtTime(d){ return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; }
function today(){ return fmtDate(new Date()); }
function median(a){ const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

/* ---------- 거리 ---------- */
function distM(a, b){
  const R = 6371008.8, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/* 점 p에서 선분 a–b까지의 거리(m). 코스 크기에서는 평면으로 봐도 오차가 없다 */
function segDist(p, a, b){
  const k = 6371008.8 * Math.PI / 180, kx = k * Math.cos(a.lat * Math.PI / 180);
  const px = (p.lon - a.lon) * kx, py = (p.lat - a.lat) * k, bx = (b.lon - a.lon) * kx, by = (b.lat - a.lat) * k;
  const L = bx * bx + by * by; const t = L ? Math.max(0, Math.min(1, (px * bx + py * by) / L)) : 0;
  return Math.hypot(px - t * bx, py - t * by);
}
function unitLabel(){ return state.settings.units === 'yd' ? 'yd' : 'm'; }
function fmtNum(m){ return state.settings.units === 'yd' ? Math.round(m * YD) : Math.round(m); }
function fmtDist(m){ if (m == null || !isFinite(m)) return '—'; return `${fmtNum(m)} ${unitLabel()}`; }

/* ---------- GPS ---------- */
let watchId = null, lastFix = null, geoError = null, testTimer = null;
function startGeo(){
  stopGeo();
  const tp = state.settings.testPos;
  bgMode = wantBg();
  if (nativeApp() && !tp) { nativeApp().geo.start(onFix, onGeoErr, {background: bgMode}); return; }
  if (tp) {
    const push = () => onFix({coords: {latitude: tp.lat, longitude: tp.lon, accuracy: 3}, timestamp: Date.now()});
    push(); testTimer = setInterval(push, 1000); return;
  }
  if (!navigator.geolocation) { geoError = '이 브라우저는 위치를 지원하지 않습니다'; renderGps(); return; }
  watchId = navigator.geolocation.watchPosition(onFix, onGeoErr, {enableHighAccuracy: true, maximumAge: 0, timeout: 30000});
}
function stopGeo(){
  if (nativeApp()) nativeApp().geo.stop();
  if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  if (testTimer) { clearInterval(testTimer); testTimer = null; }
}
/* 화면에 쓰는 위치는 "믿을 만한" 것만: 6초 안에 잡힌 것이고 정확도 50 m 이하.
   주머니에서 꺼낸 직후에는 기지국 위치(오차 수백 m 이상)나 밀려 있던 옛 위치가 먼저 들어와 엉뚱한 숫자가 잠깐 보였다.
   그런 위치는 held에 따로 두고 숫자는 바꾸지 않는다. 6초가 지나도 믿을 만한 위치가 안 오면 그제야 held를 쓴다(회색, "정확도 낮음"). */
const FRESH_MS = 6000, ACC_SHOW = 50;
let holdFrom = Date.now(), held = null, away = false;
const holdOver = now => now < holdFrom || now - holdFrom > FRESH_MS;
function onFix(p){
  geoError = null;
  const now = Date.now(), t = Math.min(p.timestamp || now, now), a = p.coords.accuracy;
  const f = {lat: p.coords.latitude, lon: p.coords.longitude, acc: (a == null || a < 0 ? 99 : a), t};
  f.ok = now - t <= FRESH_MS && f.acc <= ACC_SHOW;
  if (f.ok) { lastFix = f; held = null; holdFrom = now; } else held = f;
  const near = distM(f, courseCenter()) <= (onCourse ? 1800 : 1500);    // 경계에서 워처가 켜졌다 꺼졌다 하지 않게 여유를 둔다
  if (near || f.ok) onCourse = near;                                    // 부정확한 위치 하나로 "코스 밖"이 되어 GPS가 꺼지지 않게 한다
  const m = state.ui.mark; if (m && !(now - new Date(m.t) < LONG_MS)) endMeasure();   // 끝내지 않고 둔 기준점은 3시간 뒤 버린다
  if (f.ok) { startTeeCheck(f); autoHoleCheck(f); voiceCheck(f); startCompass(f); }
  syncGeoMode();
  renderGps();
}
/* 화면이 꺼져도 GPS를 유지할 조건(앱 전용): 잠금화면 거리 알림을 켰거나,
   측정 중이거나 자동 홀 넘김·음성 안내가 켜진 채 코스 안(1.5 km)에 있으면서 화면이 켜져 있거나 꺼진 지 90분이 안 됐을 때.
   조건이 바뀌면 워처를 바꾼다. 위치가 안 들어와도 꺼지도록 0.5초 타이머에서도 확인한다. */
const LONG_MS = 3 * 3600000;      // 이만큼 지난 기준점은 버리고, 홀이 이만큼 그대로였으면 새 라운드로 본다
let bgMode = false, onCourse = false, lastActive = Date.now();
function wantBg(){
  const st = state.settings;
  const recent = document.visibilityState === 'visible' || Date.now() - lastActive < 90 * 60000;
  return !!(st.lockNotice || (recent && (state.ui.mark || ((st.autoHole || st.voice) && onCourse))));
}
function syncGeoMode(){ if (!nativeApp() || state.settings.testPos) return; if (wantBg() !== bgMode) startGeo(); }
function courseCenter(){
  const cs = state.settings.course.holes.filter(h => h.center).map(h => h.center);
  return cs.length ? {lat: median(cs.map(c => c.lat)), lon: median(cs.map(c => c.lon))} : {lat: COURSE_DEFAULT[0][1][0], lon: COURSE_DEFAULT[0][1][1]};
}
document.addEventListener('pointerdown', () => { lastActive = Date.now(); }, true);
function onGeoErr(e){
  geoError = e.code === 1 ? '위치 권한이 거부됨. 브라우저 설정에서 위치를 허용하세요' : e.code === 2 ? 'GPS 신호 없음' : 'GPS 응답 지연';
  renderGps();
}
function fixAge(){ return lastFix ? Math.max(0, Date.now() - lastFix.t) : Infinity; }
function freshFix(maxAge){ return (lastFix && lastFix.ok && !lastFix.gone && fixAge() <= (maxAge || FRESH_MS)) ? lastFix : null; }
/* 기록에 쓸 위치. 없으면 이유를 알리고 null */
function needFix(){
  const f = freshFix(); if (f) return f;
  const b = held || lastFix;
  toast(b && b.acc > ACC_SHOW && Date.now() - b.t <= FRESH_MS ? `GPS 정확도 ±${Math.round(b.acc)} m. 더 좋아질 때까지 기다리세요` : 'GPS 위치가 아직 없습니다. 잠시 기다리세요');
  return null;
}
document.addEventListener('visibilitychange', () => { lastActive = Date.now(); if (document.visibilityState === 'visible') { startGeo(); requestWake(); } renderGps(); });

let wakeLock = null;
async function requestWake(){
  if (nativeApp()) { nativeApp().keepAwake(!!state.settings.keepAwake); return; }
  if (!state.settings.keepAwake || !('wakeLock' in navigator)) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* 무시 */ }
}
function releaseWake(){ if (nativeApp()) { nativeApp().keepAwake(false); return; } if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }
function vibrate(p){ try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* 무시 */ } }

/* ---------- 라운드: 하루에 하나. 처음 저장할 때 자동으로 만들고, 날짜가 바뀌면 새로 만든다 ---------- */
function activeRound(){
  const r = state.rounds.find(x => x.id === state.activeRoundId) || null;
  if (r && fmtDate(new Date(r.startedAt)) !== today()) { const le = r.events[r.events.length - 1]; r.endedAt = r.endedAt || (le ? le.t : r.startedAt); state.activeRoundId = null; return null; }
  return r;
}
function ensureRound(){
  let r = activeRound(); if (r) return r;
  r = {id: uid(), startedAt: new Date().toISOString(), endedAt: null, startHole: state.ui.hole, events: []};
  state.rounds.push(r); state.activeRoundId = r.id; return r;
}
function hole(no){ return state.settings.course.holes[no - 1]; }
function holeCenter(no){ const h = hole(no); return h && h.center ? h.center : null; }
function isPutter(c){ return !!c && /퍼터|putter|^pt$/i.test(c); }
const r1 = v => Math.round(v * 10) / 10;
/* 예전 방식(클럽 탭) 기록의 샷 거리 = 같은 홀의 다음 위치 이벤트까지. CSV에서 예전 라운드를 같은 표로 내보낼 때만 쓴다. */
function shotDistance(round, ev){
  const none = {dist: null, end: null};
  if (ev.type !== 'shot' || ev.lat == null || isPutter(ev.club)) return none;
  const evs = round.events; const i = evs.indexOf(ev);
  for (let j = i + 1; j < evs.length; j++) {
    const n = evs[j]; if (n.hole !== ev.hole) continue;
    if (n.type === 'penalty' || n.type === 'missed') return none;
    if (n.type === 'shot' || n.type === 'holeout') return n.lat == null ? none : {dist: distM(ev, n), end: n};
  }
  return none;
}

/* ---------- 기준점에서 거리 ----------
   평소 기준점은 지금 홀의 티다("티에서 213 m"가 늘 보인다). "여기서 측정"을 누르면 그 자리가 기준점이 되고,
   그동안만 "저장"으로 클럽을 골라 한 줄 남길 수 있다(시작점·끝점·거리). 저장하면 그 자리가 다음 기준점이 된다.
   "측정 끝"을 누르거나 홀이 바뀌면 기준점은 다시 티로 돌아간다. */
function startMeasure(){
  const f = needFix(); if (!f) return;
  if (f.acc > 15) { toast(`GPS 정확도 ±${Math.round(f.acc)} m. 더 좋아질 때까지 기다리세요`); return; }
  const h = state.ui.hole; const c = holeCenter(h);
  state.ui.mark = {lat: f.lat, lon: f.lon, acc: r1(f.acc), t: new Date().toISOString(), hole: h, dtg: c ? r1(distM(f, c)) : null};
  save(); vibrate([40]); lastNoticeAt = 0; syncGeoMode(); renderPlay();
}
function endMeasure(){ state.ui.mark = null; save(); lastNoticeAt = 0; syncGeoMode(); renderPlay(); }
function saveMeasure(){
  const m = state.ui.mark; if (!m) return;
  const f = needFix(); if (!f) return;
  const d = distM(m, f);
  pickClub({title: `${fmtDist(d)} 저장`, body: '클럽을 고르면 기록에 남습니다.', none: '클럽 없이 저장'}).then(club => {
    if (club === null) return;
    const round = ensureRound(); const c = holeCenter(m.hole);
    const ev = {id: uid(), t: new Date().toISOString(), type: 'measure', hole: m.hole, club: club || null,
      lat0: m.lat, lon0: m.lon, acc0: m.acc, t0: m.t, dtg0: m.dtg, lat: f.lat, lon: f.lon, acc: r1(f.acc), dist: r1(d), dtg: c ? r1(distM(f, c)) : null};
    round.events.push(ev);
    const h = state.ui.hole; const hc = holeCenter(h);
    state.ui.mark = {lat: f.lat, lon: f.lon, acc: r1(f.acc), t: ev.t, hole: h, dtg: hc ? r1(distM(f, hc)) : null};   // 공 자리가 다음 기준점
    save(); vibrate([40]); lastNoticeAt = 0; renderPlay();
    toast(`저장: ${club || '클럽 없음'} ${fmtDist(d)}`, {label: '되돌리기', fn: () => {
      round.events = round.events.filter(x => x.id !== ev.id); state.ui.mark = m; save(); renderPlay();
    }});
  });
}
function measuresOf(round){ return (round.events || []).filter(e => e.type === 'measure'); }

/* ---------- 자동 홀 넘김 ----------
   이 코스는 그린과 티를 여러 홀이 같이 쓰므로 "가장 가까운 홀"로 고르지 않고, 현재 홀에서 다음 홀로만 넘긴다.
   ① 홀을 끝냈다는 증거: 그린 30 m 안에 1분 넘게 머묾(퍼팅). 그 뒤 다음 홀 티 20 m 안에 들어오면 넘긴다.
      티에 들르지 않아도 그린에서 80 m 넘게 멀어지면 넘긴다(다음 홀 티 좌표가 없으면 45 m).
   ② 그린에 머문 것을 못 봤을 때(화면이 꺼져 있었거나 앱이 새로 뜸): 1분 넘게 위치가 끊겼다가 다시 들어온 뒤 2분 안에
      다음 홀 티 20 m 안에 서 있으면 넘긴다. 단 이 홀이 된 지 3분이 지났어야 한다.
   공통: GPS 정확도 15 m 이하인 새 위치만 쓰고, 티 판정은 그린 30 m 밖에서만, 조건이 연속 두 번 맞아야 넘긴다.
   창(클럽 고르기·메뉴)이 떠 있는 동안에는 넘기지 않는다. 넘긴 뒤 되돌리면 그 홀에서는 다시 넘기지 않는다. */
const AUTO = {teeR: 20, dwellR: 30, dwellMs: 60000, leaveR: 45, leaveFarR: 80, gapMs: 60000, wakeMs: 120000, minHoleMs: 180000, accMax: 15,
  lineR: 30, lineFarR: 60, farC: 150, lineGap: 40, backR: 40, catchMs: 480000, lineHits: 5};
let auto = null, prevFixT = null;
function autoReset(){ auto = {hole: state.ui.hole, dwell: 0, lastNear: false, wake: null, teeHits: 0, leaveHits: 0, lineHits: 0, minG: null, blocked: false}; }
function autoHoleCheck(f){
  if (!auto || auto.hole !== state.ui.hole) autoReset();
  if (f.acc > AUTO.accMax || (prevFixT != null && f.t <= prevFixT)) return;   // 부정확하거나 같은 위치가 다시 온 것은 없는 셈 친다
  const gap = prevFixT == null ? Infinity : f.t - prevFixT; prevFixT = f.t;
  if (gap >= AUTO.gapMs) auto.wake = f.t;                              // 위치가 오래 끊겼다가 다시 들어옴(화면이 꺼져 있었거나 앱이 새로 뜸)
  if (!state.settings.autoHole || auto.blocked) return;
  const h = state.ui.hole; const c = holeCenter(h); const next = hole(h % 18 + 1).tee;
  const dG = c ? distM(f, c) : null;
  const nearGreen = dG != null && dG <= AUTO.dwellR;
  if (nearGreen && auto.lastNear) auto.dwell += Math.min(gap, 5000);   // 앞뒤 위치가 모두 그린 근처일 때만 센다. 긴 공백은 5초만 인정
  auto.lastNear = nearGreen;
  const finished = auto.dwell >= AUTO.dwellMs;
  const weak = auto.wake != null && f.t - auto.wake <= AUTO.wakeMs && Date.now() - (state.ui.holeSince || 0) >= AUTO.minHoleMs;
  const atNextTee = !!next && !nearGreen && distM(f, next) <= AUTO.teeR;
  auto.teeHits = atNextTee && (finished || weak) ? auto.teeHits + 1 : 0;
  auto.leaveHits = finished && dG > (next ? AUTO.leaveFarR : AUTO.leaveR) ? auto.leaveHits + 1 : 0;
  /* ④ 따라잡기: 티에서 폰을 안 꺼내고 지나간 경우. 지금 홀과 다음 홀의 티→그린 선을 견줘, 다음 홀 선 위(30 m 안, 지금 홀 선에서
     150 m 넘게 떨어졌으면 60 m 안)에 있고 지금 홀 선보다 40 m 넘게 더 가까우면 다음 홀에 와 있다고 본다. 옆 홀로 공이 넘어간 경우와 가리려고 증거를 하나 더 본다:
     지금 홀 그린에 다가갔다가 40 m 넘게 다시 멀어졌거나, 이 홀이 된 지 8분이 지났거나. 한 번에 한 홀만 넘긴다. */
  const H = hole(h), N = hole(h % 18 + 1); const since = Date.now() - (state.ui.holeSince || 0);
  let onNext = false;
  if (c && H.tee && N.tee && N.center && !nearGreen && since >= AUTO.minHoleMs) {
    const dC = segDist(f, H.tee, c), dN = segDist(f, N.tee, N.center);
    const back = auto.minG != null && dG >= auto.minG + AUTO.backR;
    const woke = auto.wake != null && f.t - auto.wake <= AUTO.wakeMs;
    onNext = dN <= (dC >= AUTO.farC ? AUTO.lineFarR : AUTO.lineR) && dC >= dN + AUTO.lineGap && (woke ? back || since >= AUTO.catchMs : back && auto.minG <= AUTO.dwellR);
    auto.lineNeed = woke ? 2 : AUTO.lineHits;
  }
  auto.lineHits = onNext ? auto.lineHits + 1 : 0;
  if (dG != null && (auto.minG == null || dG < auto.minG)) auto.minG = dG;
  if ((auto.teeHits >= 2 || auto.leaveHits >= 2 || (onNext && auto.lineHits >= auto.lineNeed)) && !$('#modal').classList.contains('show')) advanceHole();
}
function advanceHole(){
  const from = state.ui.hole; const hadMark = state.ui.mark; const hadSince = state.ui.holeSince;
  state.ui.hole = from % 18 + 1; state.ui.mark = null; state.ui.holeSince = Date.now(); save(); autoReset(); lastNoticeAt = 0; vibrate([60, 80, 60]); renderPlay();
  toast(`${state.ui.hole}번홀로 넘어감`, {label: '되돌리기', fn: () => { state.ui.hole = from; state.ui.mark = hadMark; state.ui.holeSince = hadSince; save(); autoReset(); auto.blocked = true; lastNoticeAt = 0; renderPlay(); }});
}
function setHole(no){ state.ui.hole = no; state.ui.mark = null; state.ui.holeSince = Date.now(); save(); autoReset(); lastNoticeAt = 0; syncGeoMode(); renderPlay(); }
/* 홀이 3시간 넘게 그대로였으면 새 라운드로 본다. 그때 1번이나 10번 티에 서 있으면 그 홀로 맞춘다.
   홀이 된 시각은 그대로 둬서, 첫 홀을 넘기기 전까지는 다른 쪽 티로 옮겨 서면 다시 맞춘다(지나가다 잘못 맞춘 것을 스스로 고침). */
function startTeeCheck(f){
  const since = state.ui.holeSince || 0;
  if (!state.settings.autoHole || f.acc > AUTO.accMax || Date.now() - since < LONG_MS) return;
  for (const no of [1, 10]) {
    const t = hole(no).tee;
    if (t && distM(f, t) <= 25 && state.ui.hole !== no) { setHole(no); state.ui.holeSince = since; save(); toast(`${no}번홀 티입니다. ${no}번홀로 맞췄습니다`); return; }
  }
}

/* ---------- 음성 안내 (안드로이드 앱) ----------
   폰을 주머니에 넣은 채 쓰려는 기능. 위치가 들어올 때마다 본다(타이머가 아니라서 화면이 꺼져 있어도 같다).
   ① 티 도착: 지금 홀의 티 20 m 안에 5초 머물면 "N번 홀, 그린까지 D미터입니다". 홀마다 한 번.
      홀 번호는 자동 홀 넘김이 정하므로 "다음 홀 티에서만" 말하게 된다.
   ② 멈춤: 직전에 안내한 자리에서 50 m 넘게 움직인 뒤 10초 서 있으면(8 m 안) "그린까지 D미터입니다".
      같은 자리에서는 다시 말하지 않고, 그린 30 m 안에서는 말하지 않는다.
   GPS 정확도 15 m보다 나쁜 위치는 버린다. 위치가 5초 넘게 끊겼으면 머문 시간을 처음부터 다시 센다. */
const VOICE = {teeR: 20, teeMs: 5000, stillR: 8, stillMs: 10000, moveR: 50, greenR: 30, accMax: 15, gapMs: 5000};
let voice = null;
const speaker = () => { const n = nativeApp(); return n && n.voice ? n.voice : null; };
function voiceReset(){ voice = {hole: state.ui.hole, teeSaid: false, teeFrom: null, still: null, anchor: null, lastT: null}; }
function speak(text){ const v = speaker(); if (v) v.speak(text); }
function distWords(m){ return `${fmtNum(m)}${state.settings.units === 'yd' ? '야드' : '미터'}`; }
function voiceCheck(f){
  if (!state.settings.voice || !speaker()) return;
  if (!voice || voice.hole !== state.ui.hole) voiceReset();
  if (f.acc > VOICE.accMax || (voice.lastT != null && f.t <= voice.lastT)) return;
  const gap = voice.lastT == null ? Infinity : f.t - voice.lastT; voice.lastT = f.t;
  const h = state.ui.hole, H = hole(h), c = H.center; if (!c) return;
  const dG = distM(f, c); const atTee = !!H.tee && distM(f, H.tee) <= VOICE.teeR;
  if (!voice.anchor) voice.anchor = f;
  if (atTee && !voice.teeSaid) {
    if (voice.teeFrom == null || gap > VOICE.gapMs) voice.teeFrom = f.t;
    else if (f.t - voice.teeFrom >= VOICE.teeMs) { voice.teeSaid = true; voice.anchor = f; voice.still = f; speak(`${h}번 홀, 그린까지 ${distWords(dG)}입니다`); }
    return;                                                              // 티 안내를 기다리는 동안에는 멈춤 안내를 하지 않는다
  }
  voice.teeFrom = null;
  if (!voice.still || gap > VOICE.gapMs || distM(f, voice.still) > VOICE.stillR) { voice.still = f; return; }
  if (f.t - voice.still.t >= VOICE.stillMs && dG > VOICE.greenR && distM(voice.still, voice.anchor) >= VOICE.moveR) { voice.anchor = voice.still; speak(`그린까지 ${distWords(dG)}입니다`); }
}
/* 켤 때 한국어 음성, 미디어 음량, 배터리 설정을 확인해 알려 준다 */
function setVoice(on){
  const v = speaker(); if (!v) return;
  state.settings.voice = !!on; save(); voiceReset(); syncGeoMode();
  if (!on) { toast('음성 안내: 끔'); return; }
  speak('음성 안내를 켰습니다');
  Promise.resolve(v.status()).then(st => {
    const w = []; st = st || {};
    if (st.ready === false) w.push('음성 기능이 아직 준비되지 않았습니다. 잠시 뒤 "음성 시험"을 눌러 보세요.');
    if (st.korean === false) w.push('한국어 음성이 없습니다. 폰 설정 → 일반 → 글자 읽어주기에서 한국어 음성을 설치하세요.');
    if (st.volume != null && st.volume < 0.3) w.push('미디어 음량이 낮습니다. 음량 버튼을 눌러 미디어 음량을 올리세요.');
    if (st.battery === false) w.push('배터리 사용이 "제한 없음"이 아닙니다. 화면이 꺼지면 안내가 끊길 수 있습니다.');
    if (!w.length) { toast('음성 안내: 켬 · 티에 서거나 걷다가 멈추면 거리를 말합니다'); return; }
    ask({title: '음성 안내 켬 · 확인할 것', body: w.join('\n'), buttons: [...(st.battery === false ? [{label: '앱 설정 열기(배터리)', value: 'bat'}] : []), {label: '확인', value: null, kind: 'primary'}]})
      .then(x => { if (x === 'bat') v.openSettings(); });
  });
}
/* 10초 뒤에 말한다. 그 사이 화면을 잠그면 잠긴 상태에서 소리가 나는지 볼 수 있다 */
function testVoice(){
  toast('10초 뒤에 말합니다. 화면을 잠그고 기다려 보세요');
  setTimeout(() => { const h = state.ui.hole, c = holeCenter(h), f = freshFix(); speak(f && c ? `음성 시험입니다. ${h}번 홀, 그린까지 ${distWords(distM(f, c))}입니다` : '음성 시험입니다. 잘 들리면 준비가 끝났습니다'); }, 10000);
}
/* 연습 코스: 집 근처에서 가짜 티와 그린을 찍어 시험하는 용도. 실제 코스 좌표는 courseAlt에 그대로 보관한다 */
function setPractice(on){
  const st = state.settings; if (!!st.practice === !!on) return;
  const other = st.courseAlt || (on ? emptyCourse() : defaultState().settings.course);
  st.courseAlt = st.course; st.course = other; st.practice = !!on;
  state.ui.hole = 1; state.ui.mark = null; state.ui.holeSince = Date.now(); save(); autoReset(); voiceReset(); lastNoticeAt = 0; renderPlay();
  toast(on ? '연습 코스로 바꿨습니다. 실제 코스 좌표는 그대로 보관됩니다' : '실제 코스로 돌아왔습니다');
}

/* ---------- 그린 방향 화살표 (안드로이드 앱) ----------
   폰을 들면 화살표가 그린 중앙 쪽을 가리킨다. 그린 방위는 GPS 위치와 그린 좌표로 구하고(정확),
   폰이 향한 방향은 나침반 센서에서 온다(오차 5~15도, 쇠붙이 근처에서는 더 큼). 센서 정확도가 낮으면 회색 점선으로 바뀐다.
   정확한 새 위치가 없거나 그린 10 m 안이면 숨긴다(가까우면 방위가 GPS 오차에 휘둘린다). */
let compass = null;       // {h: 폰 윗변 방향(진북 기준 도), acc: 센서 정확도 -1~3, t}
function bearing(a, b){
  const r = Math.PI / 180, dl = (b.lon - a.lon) * r;
  const y = Math.sin(dl) * Math.cos(b.lat * r), x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos(dl);
  return (Math.atan2(y, x) / r + 360) % 360;
}
function startCompass(f){
  const n = nativeApp(); if (!n || !n.compass || compass) return;
  compass = {h: null, acc: -1, t: 0};
  n.compass.start(f, e => { if (!e || typeof e.heading !== 'number') return; compass.h = e.heading; compass.acc = e.accuracy == null ? -1 : e.accuracy; compass.t = Date.now(); renderCompass(); });
}
function renderCompass(){
  const el = $('#compass'); if (!el) return;
  const f = freshFix(), c = holeCenter(state.ui.hole);
  const show = !!compass && compass.h != null && Date.now() - compass.t < 3000 && !!f && !!c && distM(f, c) > 10;
  if (el.hidden === show) el.hidden = !show;
  if (!show) return;
  el.firstElementChild.style.transform = `rotate(${Math.round((bearing(f, c) - compass.h + 360) % 360)}deg)`;
  el.classList.toggle('weak', compass.acc >= 0 && compass.acc <= 1);
}
function compassHelp(){
  toast(compass && compass.acc >= 0 && compass.acc <= 1 ? '나침반 정확도가 낮습니다. 폰을 8자로 몇 번 돌려 주세요' : '화살표가 그린 중앙 쪽입니다. 오차가 5~15도 있고 쇠붙이 근처에서는 더 틀어집니다');
}

const FIELD_LABEL = {center: '그린 중앙', front: '그린 앞', back: '그린 뒤', tee: '티'};
/* 그 지점에 서서 현재 GPS 위치를 홀 좌표로 넣는다. 토스트의 "이전 값으로"로 5초 안에 되돌릴 수 있다. */
function setPointFromGps(no, field){
  const f = needFix(); if (!f) return false;
  if (f.acc > 10) { toast(`GPS 정확도 ±${Math.round(f.acc)} m. 더 좋아질 때까지 기다리세요`); return false; }
  const H = hole(no); const prev = H[field] ? Object.assign({}, H[field]) : null;
  if (field === 'tee' && H.center && distM(f, H.center) < 60) { toast(`지금 ${no}번홀 그린 근처입니다. 홀 번호가 맞는지 보고 ▶로 넘긴 뒤 누르세요`); return false; }
  H[field] = {lat: f.lat, lon: f.lon, src: 'gps', t: new Date().toISOString(), acc: Math.round(f.acc * 10) / 10};
  save(); renderPlay(); repaintHoleRow(no); vibrate([40]);
  const moved = prev ? ` · 이전 값에서 ${fmtDist(distM(prev, H[field]))}` : '';
  toast(`${no}번홀 ${FIELD_LABEL[field]} 기록 ±${Math.round(f.acc)} m${moved}`, {label: '이전 값으로', fn: () => { H[field] = prev; save(); renderPlay(); repaintHoleRow(no); }});
  return true;
}
function recordGreenPoint(){
  const h = state.ui.hole; const f = needFix(); if (!f) return;
  const H = hole(h);
  const info = k => H[k] ? `지금 위치에서 ${fmtDist(distM(f, H[k]))}` : '아직 없음';
  ask({title: `${h}번홀 좌표를 현재 위치로`,
       body: `GPS 정확도 ±${Math.round(f.acc)} m${f.acc > 10 ? ' · 너무 나빠서 지금은 기록할 수 없습니다' : ''}\n그 지점에 서 있을 때 누르세요.`,
       buttons: [{label: `앞 · ${info('front')}`, value: 'front'}, {label: `중앙 · ${info('center')}`, value: 'center', kind: 'primary'}, {label: `뒤 · ${info('back')}`, value: 'back'}, {label: `티 · ${info('tee')}`, value: 'tee'}, {label: '취소', value: null}]})
    .then(v => { if (v) setPointFromGps(h, v); });
}
function deleteRound(r){
  ask({title: '기록 삭제', body: `${fmtDate(new Date(r.startedAt))} 기록을 삭제합니다. 되돌릴 수 없습니다.`, buttons: [{label: '삭제', value: true, kind: 'danger'}, {label: '취소', value: null}]}).then(v => {
    if (!v) return;
    if (state.activeRoundId === r.id) state.activeRoundId = null;
    state.rounds = state.rounds.filter(x => x.id !== r.id); save(); renderRounds();
  });
}

/* ---------- 모달/토스트 ---------- */
function ask(o){
  return new Promise(res => {
    const m = $('#modal'); m.innerHTML = '';
    const sh = document.createElement('div'); sh.className = 'sheet';
    const close = () => { m.classList.remove('show'); m.innerHTML = ''; m.onclick = null; };
    const done = v => { close(); res(v); };
    if (o.title) { const h = document.createElement('h3'); h.textContent = o.title; sh.appendChild(h); }
    if (o.body) { const p = document.createElement('p'); p.textContent = o.body; sh.appendChild(p); }
    if (o.content) sh.appendChild(o.content(done));
    const bs = document.createElement('div'); bs.className = 'btns';
    (o.buttons || []).forEach(b => { const bt = document.createElement('button'); bt.textContent = b.label; if (b.kind) bt.className = b.kind; bt.onclick = () => done(b.value); bs.appendChild(bt); });
    sh.appendChild(bs); m.appendChild(sh); m.classList.add('show');
    m.onclick = e => { if (e.target === m) done(null); };
  });
}
function pickHole(){
  ask({title: '홀 선택', content: done => {
    const g = document.createElement('div'); g.className = 'grid18';
    for (let i = 1; i <= 18; i++) { const b = document.createElement('button'); b.textContent = i; if (i === state.ui.hole) b.classList.add('cur'); b.onclick = () => done(i); g.appendChild(b); }
    return g;
  }, buttons: [{label: '닫기', value: null}]}).then(v => { if (v) setHole(v); });
}
/* 취소 → null, 클럽 모름 → '' */
function pickClub(o){
  return ask({title: o.title, body: o.body, content: done => {
    const g = document.createElement('div'); g.className = 'clubpick';
    state.settings.clubs.forEach(c => { const b = document.createElement('button'); b.textContent = c; b.onclick = () => done(c); g.appendChild(b); });
    return g;
  }, buttons: [{label: o.none || '클럽 모름', value: ''}, {label: '취소', value: null}]});
}
let toastTimer = null;
function toast(msg, action){
  const t = $('#toast'); t.innerHTML = '';
  const s = document.createElement('span'); s.textContent = msg; t.appendChild(s);
  if (action) { const b = document.createElement('button'); b.textContent = action.label; b.onclick = () => { action.fn(); hideToast(); }; t.appendChild(b); }
  t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, action ? 5000 : 2500);
}
function hideToast(){ $('#toast').classList.remove('show'); }

/* ---------- 좌표 파서: 십진수, 도분초, 도분, 반구 문자, KML(경도,위도,고도) ---------- */
function parseCoord(input, box){
  if (input == null) return {error: '빈 값'};
  const s = String(input).trim().replace(/[’′`´]/g, "'").replace(/[”″]/g, '"').replace(/[，、]/g, ',');
  if (!s) return {error: '빈 값'};
  const re = /([NSEWnsew])(?![A-Za-z])|(-?\d+(?:\.\d+)?)/g;
  const nums = [], hemi = []; let m;
  while ((m = re.exec(s))) {
    if (m[1]) hemi.push({c: m[1].toUpperCase(), i: m.index});
    else nums.push({v: parseFloat(m[2]), neg: m[2].startsWith('-'), i: m.index, len: m[2].length});
  }
  let note = '';
  if (nums.length === 3 && hemi.length === 0 && /,/.test(s)) { // KML: 경도,위도,고도
    const lon = nums[0], lat = nums[1]; nums.length = 0; nums.push(lat, lon); note = 'KML 순서(경도,위도)로 보고 바꿨습니다';
  }
  if (![2, 4, 6].includes(nums.length)) return {error: `숫자 ${nums.length}개 인식. "위도, 경도" 형식으로 넣으세요`};
  const half = nums.length / 2; const g1 = nums.slice(0, half), g2 = nums.slice(half);
  const toDeg = g => {
    const sign = g[0].neg ? -1 : 1; let d = Math.abs(g[0].v);
    if (g[1]) { if (g[1].v >= 60) return NaN; d += Math.abs(g[1].v) / 60; }
    if (g[2]) { if (g[2].v >= 60) return NaN; d += Math.abs(g[2].v) / 3600; }
    return sign * d;
  };
  let a = toDeg(g1), b = toDeg(g2);
  if (isNaN(a) || isNaN(b)) return {error: '분·초는 60 미만이어야 합니다'};
  const g1end = g1[g1.length - 1].i + g1[g1.length - 1].len, g2start = g2[0].i;
  const L1 = [], L2 = [];
  for (const h of hemi) {
    if (h.i < g1[0].i) L1.push(h.c);
    else if (h.i >= g1end && h.i < g2start) { const d1 = h.i - g1end, d2 = g2start - h.i - 1; (d1 <= d2 ? L1 : L2).push(h.c); }
    else L2.push(h.c);
  }
  const apply = (v, letters) => {
    const l = letters.find(c => 'NSEW'.includes(c)); if (!l) return {v, kind: null};
    return {v: Math.abs(v) * ((l === 'S' || l === 'W') ? -1 : 1), kind: (l === 'N' || l === 'S') ? 'lat' : 'lon'};
  };
  const A = apply(a, L1), B = apply(b, L2);
  let lat, lon;
  if (A.kind === 'lon' || B.kind === 'lat') { lat = B.v; lon = A.v; } else { lat = A.v; lon = B.v; }
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return {error: '범위를 벗어난 값'};
  if (box) {
    const inBox = (la, lo) => la >= box.latMin && la <= box.latMax && lo >= box.lonMin && lo <= box.lonMax;
    if (!inBox(lat, lon)) {
      if (inBox(lon, lat)) { const t = lat; lat = lon; lon = t; note = '위도·경도 순서가 바뀐 것으로 보여 교정했습니다'; }
      else if (lat > 0 && inBox(-lat, lon)) note = '경고: 위도가 양수입니다. 남반구 코스면 음수여야 합니다';
      else note = '경고: 좌표가 코스 지역을 벗어났습니다';
    }
  }
  return {lat, lon, note};
}
function regionBox(){
  const cs = state.settings.course.holes.filter(h => h.center).map(h => h.center);
  if (cs.length >= 3) { const la = median(cs.map(c => c.lat)), lo = median(cs.map(c => c.lon)); return {latMin: la - 0.1, latMax: la + 0.1, lonMin: lo - 0.1, lonMax: lo + 0.1}; }
  return {latMin: -26, latMax: -11, lonMin: 42, lonMax: 51}; // 마다가스카르
}
function courseWarnings(){
  const holes = state.settings.course.holes; const centers = holes.filter(h => h.center); const w = {};
  const add = (no, msg) => { (w[no] = w[no] || []).push(msg); };
  if (centers.length >= 3) {
    const med = {lat: median(centers.map(h => h.center.lat)), lon: median(centers.map(h => h.center.lon))};
    for (const h of centers) { const d = distM(h.center, med); if (d > 3000) add(h.no, `다른 홀들과 ${(d / 1000).toFixed(1)} km 떨어짐. 부호·숫자 확인`); }
  }
  for (const h of holes) {
    if (!h.center) continue;
    if (h.center.lat > 0) add(h.no, '위도가 양수. 남반구 코스면 음수여야 함');
    for (const k of ['front', 'back']) { if (h[k]) { const d = distM(h[k], h.center); if (d > 120) add(h.no, `${k === 'front' ? '앞' : '뒤'} 좌표가 중앙에서 ${Math.round(d)} m. 확인 필요`); } }
  }
  return w;
}

/* ---------- 내보내기/가져오기 ---------- */
function csvEscape(v){ v = v == null ? '' : String(v); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }
const n1 = v => v == null ? '' : String(Math.round(v * 10) / 10);
const n6 = v => v == null ? '' : v.toFixed(6);
function csvRows(round){
  const rows = []; const sec = (a, b) => { const x = (new Date(b) - new Date(a)) / 1000; return isFinite(x) && x >= 0 ? Math.round(x) : ''; };
  for (const ev of round.events) {
    const H = hole(ev.hole) || {}; const par = H.par == null ? '' : H.par;
    if (ev.type === 'measure') {
      const d = new Date(ev.t);
      rows.push([fmtDate(d), fmtTime(d), ev.hole, par, ev.club || '', n6(ev.lat0), n6(ev.lon0), n1(ev.acc0), n6(ev.lat), n6(ev.lon), n1(ev.acc), n1(ev.dist), n1(ev.dtg0), n1(ev.dtg), sec(ev.t0, ev.t), '']);
    } else if (ev.type === 'shot') {   // 예전 방식 기록: 다음 탭 위치까지를 한 줄로
      const sd = shotDistance(round, ev); if (sd.dist == null) continue;
      const d = new Date(sd.end.t); const c = holeCenter(ev.hole);
      rows.push([fmtDate(d), fmtTime(d), ev.hole, par, ev.club || '', n6(ev.lat), n6(ev.lon), n1(ev.acc), n6(sd.end.lat), n6(sd.end.lon), n1(sd.end.acc), n1(sd.dist), n1(ev.dtg), n1(c ? distM(sd.end, c) : null), sec(ev.t, sd.end.t), '예전 방식 기록']);
    }
  }
  return rows;
}
function csvText(rounds){
  const head = ['날짜', '시각', '홀', '파', '클럽', '시작위도', '시작경도', '시작정확도m', '끝위도', '끝경도', '끝정확도m', '거리m', '칠때그린거리m', '끝난뒤그린거리m', '걸린시간초', '비고'];
  const lines = [head.join(',')];
  for (const r of rounds) for (const row of csvRows(r)) lines.push(row.map(csvEscape).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}
async function exportFile(name, text, mime){
  if (nativeApp()) { try { await nativeApp().exportFile(name, text, mime); } catch (e) { toast('내보내기 실패: ' + (e && e.message ? e.message : e)); } return; }
  const blob = new Blob([text], {type: mime});
  try {
    const file = new File([blob], name, {type: mime});
    if (navigator.canShare && navigator.canShare({files: [file]})) { await navigator.share({files: [file], title: name}); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
function exportRoundCsv(r){ exportFile(`azura_round_${fmtDate(new Date(r.startedAt))}.csv`, csvText([r]), 'text/csv;charset=utf-8'); }
function exportAllCsv(){ const rs = state.rounds.slice().sort((a, b) => a.startedAt.localeCompare(b.startedAt)); exportFile(`azura_all_shots_${today()}.csv`, csvText(rs), 'text/csv;charset=utf-8'); }
function backupJson(){ return JSON.stringify({app: 'azura-gps', schema: 1, exportedAt: new Date().toISOString(), settings: state.settings, rounds: state.rounds}, null, 1); }
function exportBackup(){ exportFile(`azura_backup_${today()}.json`, backupJson(), 'application/json'); }
function importData(data, mode){
  if (!data || data.app !== 'azura-gps' || !Array.isArray(data.rounds)) return null;
  let added = 0, replaced = 0;
  for (const r of data.rounds) {
    if (!r || !r.id || !Array.isArray(r.events)) continue;
    const i = state.rounds.findIndex(x => x.id === r.id);
    if (i < 0) { state.rounds.push(r); added++; } else if (r.events.length > state.rounds[i].events.length) { state.rounds[i] = r; replaced++; }
  }
  if (mode === 'all' && data.settings) { state.settings = data.settings; normalize(state); }
  save(); return {added, replaced};
}
function onImportFile(e){
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  const rd = new FileReader();
  rd.onload = () => {
    let data; try { data = JSON.parse(rd.result); } catch (err) { toast('JSON을 읽을 수 없습니다'); return; }
    if (!data || data.app !== 'azura-gps' || !Array.isArray(data.rounds)) { toast('이 앱의 백업 파일이 아닙니다'); return; }
    ask({title: '가져오기', body: `라운드 ${data.rounds.length}개가 있습니다.\n같은 라운드는 기록이 더 많은 쪽을 남깁니다.`,
         buttons: [{label: '라운드 + 설정(코스·클럽) 모두', value: 'all', kind: 'primary'}, {label: '라운드만', value: 'rounds'}, {label: '취소', value: null}]}).then(v => {
      if (!v) return; const r = importData(data, v); renderSettings(); startGeo(); toast(`가져옴: 새 라운드 ${r.added}, 갱신 ${r.replaced}`);
    });
  };
  rd.readAsText(file);
}

/* ---------- 화면: 플레이 ---------- */
function nav(screen){
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $('#s-' + screen).classList.add('active');
  if (screen === 'settings') renderSettings();
  if (screen === 'rounds') renderRounds();
  if (screen === 'play') renderPlay();
  window.scrollTo(0, 0);
}
/* 잠금화면 (안드로이드 APK 전용. 웹앱·아이폰에서는 아무 일도 하지 않는다)
   - lockShow: 앱을 켠 채 화면을 끈 뒤 전원 버튼을 누르면 잠금 해제 없이 평소 화면이 그대로 뜬다. 기본 켬.
   - lockNotice: 잠금화면·알림창에 "N번홀 그린 d m" 고정 알림. 켜 두면 라운드가 없어도 화면이 꺼진 채 GPS를 유지한다. */
function applyLockShow(){ const n = nativeApp(); if (n && n.lockScreen) n.lockScreen(!!state.settings.lockShow); }
function setLockNotice(on){
  state.settings.lockNotice = !!on; save();
  const n = nativeApp();
  if (n) { if (!on && n.distanceNotice) n.distanceNotice(null); lastNotice = ''; lastNoticeAt = 0; startGeo(); }
  renderPlay();
  toast(on ? '잠금화면 거리 알림: 켬' : '잠금화면 거리 알림: 끔');
}
let lastNotice = '', lastNoticeAt = 0;
function updateNotice(){
  const n = nativeApp(); if (!n || !n.distanceNotice) return;
  if (!state.settings.lockNotice) return;
  const h = state.ui.hole; const H = hole(h); const f = lastFix; const fresh = fixAge() <= 6000;
  let title, body;
  if (!H.center) { title = `${h}번홀 · 그린 좌표 없음`; body = '설정에서 좌표를 넣으세요'; }
  else if (!f) { title = `${h}번홀 · GPS 대기 중`; body = geoError || '위치를 찾는 중입니다'; }
  else {
    const d = fmtNum(distM(f, H.center)); const parts = [];
    if (state.ui.mark) parts.push(`기준점에서 ${fmtNum(distM(state.ui.mark, f))} ${unitLabel()}`);
    else if (H.tee) parts.push(`티에서 ${fmtNum(distM(H.tee, f))} ${unitLabel()}`);
    if (H.front) parts.push(`앞 ${fmtNum(distM(f, H.front))}`);
    if (H.back) parts.push(`뒤 ${fmtNum(distM(f, H.back))}`);
    parts.push(`GPS ±${Math.round(f.acc)} m`);
    if (!fresh) parts.push(`${Math.round(fixAge() / 1000)}초 전 값`);
    title = `${h}번홀 그린 ${d} ${unitLabel()}`; body = parts.join(' · ');
  }
  const key = title + '|' + body; const now = Date.now();
  if (key === lastNotice || now - lastNoticeAt < 1000) return;   // 1초에 한 번, 바뀔 때만
  lastNotice = key; lastNoticeAt = now;
  n.distanceNotice({title, body, hole: h});
}
function renderPlay(){
  const h = state.ui.hole; const H = hole(h);
  $('#holeBtn').textContent = `${state.settings.practice ? '연습 ' : ''}${h}번홀${H.par ? ` · 파${H.par}` : ''}`;
  $('#unitBtn').textContent = unitLabel();
  renderGps();
}
function renderMark(f, fresh){
  const m = state.ui.mark; const h = state.ui.hole; const tee = hole(h).tee;
  document.body.classList.toggle('measuring', !!m); $('#markline').classList.toggle('stale', !fresh);
  $('#measureBtn').textContent = m ? '여기서 다시' : '여기서 측정';
  const line = (lab, from) => `<span class="lab">${lab}</span><b>${f ? fmtNum(distM(from, f)) : '—'}</b><small>${unitLabel()}</small>`;
  setHtml($('#markline'), m ? line('기준점에서', m) : tee ? line('티에서', tee) : `<button id="teeHere" data-hole="${h}">여기를 ${h}번홀 티로 기록</button>`);
  const r = activeRound(); const ms = r ? measuresOf(r) : []; const le = ms[ms.length - 1];
  $('#last').textContent = le ? `직전 저장 ${le.club || '클럽 없음'} ${fmtDist(le.dist)}` : '';
}
function setHtml(el, html){ if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } }
function renderGps(){
  const now = Date.now(), hidden = document.visibilityState === 'hidden';
  if (away && !hidden) { if (lastFix && !freshFix()) lastFix.gone = true; held = null; holdFrom = now; }   // 화면이 다시 켜짐: 옛 위치의 숫자는 지우고 새 위치를 기다린다
  away = hidden;
  if (held && holdOver(now)) { lastFix = held; held = null; }          // 믿을 만한 위치가 6초째 없으면 있는 것이라도 보여 준다
  const h = state.ui.hole; const H = hole(h); const c = H.center;
  const f = lastFix && !lastFix.gone ? lastFix : null;                 // 숫자에 쓰는 위치
  const st = f || held || lastFix;                                     // 상태 줄에 쓰는 위치
  const fresh = !!f && !!freshFix(); const age = st ? Math.max(0, now - st.t) : Infinity;
  const db = $('#distin'); $('#distblock').classList.toggle('stale', !fresh);
  if (!c) {
    setHtml(db, `<div class="nocoord">${h}번홀 그린 좌표가 없습니다<br><button id="goSet" style="margin-top:10px">설정에서 입력</button></div>`);
    $('#goSet').onclick = () => nav('settings');
  } else if (!f) {
    setHtml(db, `<div class="label">그린 중앙</div><div class="num">—</div>`);
  } else {
    const parts = [];
    if (H.front) parts.push(`앞 ${fmtNum(distM(f, H.front))}`);
    if (H.back) parts.push(`뒤 ${fmtNum(distM(f, H.back))}`);
    const fb = parts.length ? `<div class="fb">${parts.join(' · ')}</div>` : '';
    setHtml(db, `<div class="label">그린 중앙${state.settings.testPos ? ' <span class="badge">테스트 위치</span>' : ''}</div><div class="num">${fmtNum(distM(f, c))}<small>${unitLabel()}</small></div>${fb}`);
  }
  const g = $('#gps'); g.classList.remove('ok', 'warn', 'bad'); let txt;
  const cls = st ? (st.acc <= 5 ? 'ok' : st.acc <= 10 ? 'warn' : 'bad') : '';
  if (!st) txt = geoError || 'GPS 대기 중…';
  else {
    g.classList.add(cls);
    const ageS = Math.round(age / 1000);
    txt = `GPS ±${Math.round(st.acc)} m · ${fresh ? (ageS <= 1 ? '지금' : `${ageS}초 전`) : age <= FRESH_MS && st.acc > ACC_SHOW ? '정확도 낮음' : `${ageS}초 전 · 갱신 대기`}`;
    if (geoError) txt += ` · ${geoError}`;
  }
  $('#gpsText').textContent = txt;
  renderMark(f, fresh); renderCompass(); updateNotice();
  const gs = $('#gpsSet'); if (gs) { gs.className = 'gps ' + cls; $('#gpsSetText').textContent = txt; }
}
function openMenu(){
  ask({title: '메뉴', buttons: [
    {label: `자동 홀 넘김: ${state.settings.autoHole ? '켬' : '끔'}`, value: 'auto'},
    ...(nativeApp() && nativeApp().lockScreen ? [
      {label: `잠금화면 거리 알림: ${state.settings.lockNotice ? '켬' : '끔'}`, value: 'notice'},
      {label: `잠금 해제 없이 앱 표시: ${state.settings.lockShow ? '켬' : '끔'}`, value: 'lockshow'}] : []),
    ...(speaker() ? [
      {label: `음성 안내: ${state.settings.voice ? '켬' : '끔'}`, value: 'voice'},
      {label: '음성 시험(10초 뒤 말하기)', value: 'voicetest'}] : []),
    {label: `화면 켜두기: ${state.settings.keepAwake ? '켬' : '끔'}`, value: 'wake'},
    {label: '그린·티 좌표를 현재 위치로 기록', value: 'green'},
    {label: '측정 기록', value: 'rounds'},
    {label: '설정', value: 'settings'},
    {label: '닫기', value: null}]}).then(v => {
    switch (v) {
      case 'auto': state.settings.autoHole = !state.settings.autoHole; save(); autoReset(); syncGeoMode(); toast(state.settings.autoHole ? '자동 홀 넘김: 켬' : '자동 홀 넘김: 끔 · ◀ ▶로 넘기세요'); break;
      case 'green': recordGreenPoint(); break;
      case 'voice': setVoice(!state.settings.voice); break;
      case 'voicetest': testVoice(); break;
      case 'notice': setLockNotice(!state.settings.lockNotice); break;
      case 'lockshow': state.settings.lockShow = !state.settings.lockShow; save(); applyLockShow(); toast(state.settings.lockShow ? '전원 버튼만 누르면 잠금 해제 없이 앱이 보입니다' : '잠금화면이 먼저 뜹니다'); break;
      case 'wake': state.settings.keepAwake = !state.settings.keepAwake; save(); if (state.settings.keepAwake) requestWake(); else releaseWake(); toast(`화면 켜두기 ${state.settings.keepAwake ? '켬' : '끔'}`); break;
      case 'rounds': nav('rounds'); break;
      case 'settings': nav('settings'); break;
    }
  });
}

/* ---------- 화면: 측정 기록 ---------- */
function renderRounds(){
  const body = $('#roundsBody'); body.innerHTML = '';
  const rounds = state.rounds.filter(r => r.events.length).sort((a, b) => b.startedAt.localeCompare(a.startedAt));   // 저장을 되돌려 빈 날은 숨긴다
  const top = document.createElement('div'); top.className = 'rowbtns';
  const b1 = document.createElement('button'); b1.textContent = '전체 기록 CSV'; b1.onclick = exportAllCsv;
  const b2 = document.createElement('button'); b2.textContent = '전체 백업 JSON'; b2.onclick = exportBackup;
  top.append(b1, b2); body.appendChild(top);
  if (!rounds.length) { const p = document.createElement('div'); p.className = 'hint'; p.textContent = '아직 저장한 측정이 없습니다. 플레이 화면에서 "여기서 측정" 뒤 "저장"을 누르면 여기에 쌓입니다.'; body.appendChild(p); return; }
  for (const r of rounds) {
    const rows = csvRows(r); const c = document.createElement('div'); c.className = 'card';
    const title = document.createElement('div'); title.className = 't';
    title.innerHTML = `<span>${fmtDate(new Date(r.startedAt))}</span><span>기록 ${rows.length}개</span>`;
    const tbl = document.createElement('div'); tbl.style.display = 'none';
    tbl.innerHTML = rows.length ? '<table><tr><th>홀</th><th>클럽</th><th>거리</th><th>칠 때 그린</th></tr>' + rows.map(x => `<tr><td>${x[2]}</td><td></td><td>${x[11] === '' ? '' : fmtDist(Number(x[11]))}</td><td>${x[12] === '' ? '' : fmtDist(Number(x[12]))}</td></tr>`).join('') + '</table>' : '<div class="hint">거리 기록이 없습니다.</div>';
    tbl.querySelectorAll('tr').forEach((tr, i) => { if (i > 0) tr.children[1].textContent = rows[i - 1][4] || '—'; });   // 클럽 이름은 textContent로
    const bs = document.createElement('div'); bs.className = 'rowbtns';
    const s1 = document.createElement('button'); s1.textContent = '기록 보기'; s1.onclick = () => { tbl.style.display = tbl.style.display === 'none' ? '' : 'none'; };
    const s2 = document.createElement('button'); s2.textContent = 'CSV'; s2.onclick = () => exportRoundCsv(r);
    const s3 = document.createElement('button'); s3.textContent = '삭제'; s3.className = 'danger'; s3.onclick = () => deleteRound(r);
    bs.append(s1, s2, s3); c.append(title, bs, tbl); body.appendChild(c);
  }
}

/* ---------- 화면: 설정 ---------- */
function coordInputText(c){ return c ? `${c.lat.toFixed(6)}, ${c.lon.toFixed(6)}` : ''; }
function renderSettings(){
  const s = state.settings; const body = $('#settingsBody'); body.innerHTML = '';
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  // 연습 코스
  const pr = el('div', 'section', `<h2>연습 코스</h2><div class="hint">집 근처에서 자동 홀 넘김과 음성 안내를 시험할 때 씁니다. 켜면 18홀이 빈 연습 코스로 바뀌고, 서 있는 자리를 티와 그린으로 찍어 쓸 수 있습니다. 실제 코스 좌표는 그대로 보관되고 끄면 돌아옵니다.</div><div class="rowbtns"><button id="practiceBtn">${s.practice ? '연습 코스 끄기(실제 코스로)' : '연습 코스 켜기'}</button></div>`);
  body.appendChild(pr); pr.querySelector('#practiceBtn').onclick = () => { setPractice(!state.settings.practice); renderSettings(); };

  // 코스 좌표
  const sec = el('div', 'section', `<h2>코스 좌표</h2><div class="hint">📍 버튼은 그 지점에 서 있을 때 현재 GPS 위치를 그 칸에 넣습니다. 좌표를 직접 넣으려면 구글 지도에서 우클릭해 복사한 값을 붙여넣고 다른 칸을 누르세요. 십진수(-17.68xx, 49.50xx)와 도분초(17°40'52"S 49°30'12"E) 모두 됩니다. 앞·뒤는 선택이고, 비워도 됩니다.</div><div class="gps" id="gpsSet"><span class="dot"></span><span id="gpsSetText">GPS 대기 중…</span></div><div id="holes"></div>`);
  body.appendChild(sec); const holesEl = sec.querySelector('#holes'); const warns = courseWarnings();
  s.course.holes.forEach(H => {
    const row = el('div', 'holerow');
    const coordRow = (f, ph) => `<div class="coordrow"><input type="text" placeholder="${ph}" data-f="${f}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"><button data-gps="${f}" aria-label="${FIELD_LABEL[f]}을 현재 위치로" title="${FIELD_LABEL[f]}을 현재 위치로">📍</button></div>`;
    row.innerHTML = `<div class="hn">${H.no}번</div><div class="fields">
      <div class="parrow"><input type="number" inputmode="numeric" min="3" max="6" placeholder="파" data-f="par" enterkeyhint="done"><div class="src" data-src></div></div>
      ${coordRow('center', '그린 중앙 좌표')}${coordRow('front', '앞 (선택)')}${coordRow('back', '뒤 (선택)')}${coordRow('tee', '티 (자동 홀 넘김용, 선택)')}
      <div class="warnmsg" data-w></div></div>`;
    paintHoleRow(row, H, warns);
    row.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => onHoleInput(H.no, inp, row)));
    row.querySelectorAll('[data-gps]').forEach(b => b.addEventListener('click', () => { if (setPointFromGps(H.no, b.dataset.gps)) { b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 1500); } }));
    holesEl.appendChild(row);
  });

  // 클럽
  const cs = el('div', 'section', `<h2>클럽 목록</h2><div class="hint">한 줄에 하나. 측정을 저장할 때 고르는 목록입니다. 고친 뒤 <b>저장</b>을 누르세요.</div><textarea id="clubsTa" enterkeyhint="done" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea><div class="rowbtns"><button id="clubsSave" class="primary">저장</button><button id="clubsReset">기본 목록으로</button></div>`);
  body.appendChild(cs); const ta = cs.querySelector('#clubsTa'); ta.value = s.clubs.join('\n');
  const saveClubs = quiet => {
    const list = Array.from(new Set(ta.value.split('\n').map(x => x.trim()).filter(Boolean)));
    if (!list.length) { if (!quiet) { toast('클럽이 하나 이상 필요합니다'); ta.value = s.clubs.join('\n'); } return false; }
    if (list.join('|') !== s.clubs.join('|')) { s.clubs = list; save(); }
    if (!quiet) toast('클럽 목록 저장');
    return true;
  };
  let taTimer = null;
  ta.addEventListener('input', () => { clearTimeout(taTimer); taTimer = setTimeout(() => saveClubs(true), 600); }); // 타이핑 중에도 자동 저장
  ta.addEventListener('change', () => saveClubs(false));
  cs.querySelector('#clubsSave').onclick = () => { clearTimeout(taTimer); ta.blur(); saveClubs(false); };
  cs.querySelector('#clubsReset').onclick = () => ask({title: '기본 목록으로', body: '클럽 목록을 처음 목록으로 되돌립니다. 지금 적어 둔 목록은 사라집니다.', buttons: [{label: '되돌리기', value: true, kind: 'danger'}, {label: '취소', value: null}]}).then(v => {
    if (!v) return; clearTimeout(taTimer); s.clubs = CLUBS_DEFAULT.slice(); ta.value = s.clubs.join('\n'); save(); toast('기본 목록으로 복원');
  });

  // 표시
  const us = el('div', 'section', `<h2>표시</h2><div class="switch"><span>거리 단위</span><button id="unitsBtn"></button></div><div class="switch"><span>자동 홀 넘김<br><span class="hint">다음 홀 티에 도착하거나 그린을 떠나면 다음 홀로 넘깁니다.</span></span><button id="autoBtn"></button></div><div class="switch"><span>화면 켜두기<br><span class="hint">앱이 열려 있는 동안 화면이 꺼지지 않음. 주머니에 넣을 땐 전원 버튼으로 끄세요.</span></span><button id="awakeBtn"></button></div>`);
  body.appendChild(us);
  const ub = us.querySelector('#unitsBtn'), ab = us.querySelector('#awakeBtn'), hb = us.querySelector('#autoBtn');
  const paint = () => { ub.textContent = s.units === 'yd' ? '야드' : '미터'; ab.textContent = s.keepAwake ? '켬' : '끔'; hb.textContent = s.autoHole ? '켬' : '끔'; };
  hb.onclick = () => { s.autoHole = !s.autoHole; save(); autoReset(); syncGeoMode(); paint(); };
  ub.onclick = () => { s.units = s.units === 'm' ? 'yd' : 'm'; save(); paint(); };
  ab.onclick = () => { s.keepAwake = !s.keepAwake; save(); paint(); if (s.keepAwake) requestWake(); else releaseWake(); };
  paint();

  // 테스트 위치
  const ts = el('div', 'section', `<h2>테스트 위치</h2><div class="hint">코스 밖에서 시험할 때 GPS 대신 쓸 좌표. 비우면 실제 GPS를 씁니다.</div><input id="testPos" placeholder="-17.68xxxx, 49.50xxxx" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"><div class="warnmsg" id="testPosW"></div>`);
  body.appendChild(ts); const tp = ts.querySelector('#testPos'); tp.value = coordInputText(s.testPos);
  tp.addEventListener('change', () => {
    const raw = tp.value.trim(); const w = ts.querySelector('#testPosW');
    if (!raw) { s.testPos = null; w.textContent = ''; save(); lastFix = null; held = null; holdFrom = Date.now(); startGeo(); toast('실제 GPS 사용'); return; }
    const p = parseCoord(raw); if (p.error) { w.textContent = p.error; return; }
    s.testPos = {lat: p.lat, lon: p.lon}; tp.value = coordInputText(s.testPos); w.textContent = ''; save(); startGeo(); toast('테스트 위치 사용 중');
  });

  // 데이터
  const ds = el('div', 'section', `<h2>데이터</h2><div class="hint">코스 좌표는 다시 넣을 수 있지만 측정 기록은 되살릴 수 없습니다. 가끔 백업을 내보내세요.</div><div class="rowbtns"><button id="bkBtn">전체 백업 JSON</button><button id="imBtn">JSON 가져오기</button><button id="csvAllBtn">전체 기록 CSV</button></div><div class="rowbtns"><button id="wipeBtn" class="danger">모든 데이터 삭제</button></div>`);
  body.appendChild(ds);
  ds.querySelector('#bkBtn').onclick = exportBackup;
  ds.querySelector('#imBtn').onclick = () => $('#importFile').click();
  ds.querySelector('#csvAllBtn').onclick = exportAllCsv;
  ds.querySelector('#wipeBtn').onclick = () => ask({title: '모든 데이터 삭제', body: '코스 좌표, 클럽, 모든 라운드 기록을 지웁니다. 되돌릴 수 없습니다. 먼저 백업을 내보내세요.', buttons: [{label: '모두 삭제', value: true, kind: 'danger'}, {label: '취소', value: null}]}).then(v => {
    if (!v) return; state = defaultState(); save(); autoReset(); startGeo(); renderSettings(); toast('모든 데이터를 지웠습니다');
  });

  // 쓰는 법
  body.appendChild(el('div', 'section', `<h2>쓰는 법</h2><div class="hint">· 위 숫자는 지금 홀 그린 중앙까지, 아래 숫자는 이 홀 티에서 지금 자리까지 거리입니다.<br>· 티 좌표가 없는 홀은 아래 숫자 자리에 <b>여기를 N번홀 티로 기록</b> 버튼이 뜹니다. 티에 서서 누르세요. 다시 찍으려면 위 표의 티 칸 📍나 메뉴의 "현재 위치로 기록"을 씁니다.<br>· 티가 아닌 곳부터 재려면 <b>여기서 측정</b>을 누릅니다. 그동안은 <b>저장</b>으로 클럽을 골라 한 줄 남길 수 있고, <b>측정 끝</b>을 누르거나 홀이 바뀌면 다시 티 기준으로 돌아갑니다.<br>· 홀은 그린에서 퍼팅을 마치고 다음 홀 티에 도착하거나 그린을 떠나면 자동으로 넘어갑니다. 틀리면 안내의 되돌리기나 ◀ ▶로 고칩니다.</div>`));
}
function shortDate(iso){ const d = new Date(iso); return isNaN(d) ? '' : `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function srcText(H){
  const parts = [];
  for (const [k, lab] of [['center', '중앙'], ['front', '앞'], ['back', '뒤'], ['tee', '티']]) {
    const p = H[k]; if (!p) continue;
    if (p.src === 'gps') parts.push(`${lab} GPS ${shortDate(p.t)}${p.acc != null ? ` ±${Math.round(p.acc)}m` : ''}`);
    else if (p.src === 'default') parts.push(`${lab} 초기값`);
    else if (p.src === 'auto') parts.push(`${lab} 자동 ${shortDate(p.t)}`);
  }
  return parts.join(' · ');
}
function paintHoleRow(row, H, warns){
  row.querySelector('[data-f="par"]').value = H.par == null ? '' : H.par;
  for (const k of ['center', 'front', 'back', 'tee']) row.querySelector(`[data-f="${k}"]`).value = coordInputText(H[k]);
  row.querySelector('[data-src]').textContent = srcText(H);
  row.querySelector('[data-w]').textContent = ((warns || courseWarnings())[H.no] || []).join(' · ');
}
function repaintHoleRow(no){
  const row = document.querySelectorAll('#holes .holerow')[no - 1]; if (!row) return;
  paintHoleRow(row, hole(no)); refreshWarns();
}
function onHoleInput(no, inp, row){
  const H = hole(no); const f = inp.dataset.f; const w = row.querySelector('[data-w]');
  if (f === 'par') { const v = parseInt(inp.value, 10); H.par = (v >= 1 && v <= 9) ? v : null; inp.value = H.par == null ? '' : H.par; save(); return; }
  const raw = inp.value.trim();
  if (!raw) { H[f] = null; save(); refreshWarns(); return; }
  const p = parseCoord(raw, regionBox());
  const label = f === 'center' ? '중앙' : f === 'front' ? '앞' : f === 'back' ? '뒤' : '티';
  if (p.error) { w.textContent = `${label} 좌표 인식 불가: ${p.error}`; return; }
  H[f] = {lat: p.lat, lon: p.lon, src: 'manual', t: new Date().toISOString()};
  inp.value = coordInputText(H[f]); save();
  row.querySelector('[data-src]').textContent = srcText(H);
  refreshWarns(p.note ? {no, msg: `${label}: ${p.note}`} : null);
}
function refreshWarns(extra){
  const warns = courseWarnings();
  document.querySelectorAll('#holes .holerow').forEach((row, i) => {
    const no = i + 1; const list = (warns[no] || []).slice();
    if (extra && extra.no === no) list.unshift(extra.msg);
    row.querySelector('[data-w]').textContent = list.join(' · ');
  });
}

/* ---------- 시작 ---------- */
function boot(){
  $('#compass').onclick = compassHelp;
  $('#prevHole').onclick = () => setHole((state.ui.hole + 16) % 18 + 1);
  $('#nextHole').onclick = () => setHole(state.ui.hole % 18 + 1);
  $('#holeBtn').onclick = pickHole;
  $('#unitBtn').onclick = () => { state.settings.units = state.settings.units === 'm' ? 'yd' : 'm'; save(); renderPlay(); };
  $('#menuBtn').onclick = openMenu;
  applyLockShow();
  $('#measureBtn').onclick = startMeasure;
  $('#saveBtn').onclick = saveMeasure;
  $('#endBtn').onclick = endMeasure;
  $('#markline').addEventListener('click', e => { const b = e.target.closest('#teeHere'); if (b && Number(b.dataset.hole) === state.ui.hole) setPointFromGps(state.ui.hole, 'tee'); });
  autoReset();
  document.querySelectorAll('[data-nav]').forEach(b => { b.onclick = () => nav(b.dataset.nav); });
  $('#importFile').addEventListener('change', onImportFile);
  renderPlay(); startGeo(); requestWake();
  setInterval(() => { renderGps(); syncGeoMode(); }, 500);
  if (!nativeApp() && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('./sw.js').catch(() => {});
}
window.__azura = {get state(){ return state; }, set state(v){ state = v; }, save, load, parseCoord, csvText, distM, shotDistance, importData, backupJson, renderPlay, startGeo, onFix, AUTO, VOICE, segDist, bearing, setPractice, setVoice, get auto(){ return auto; }};
boot();
