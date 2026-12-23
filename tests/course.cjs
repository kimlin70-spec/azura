// 이전 E2E와 독립된 브라우저에서 정확도, 복구, 코스별 전환과 지도 좌표를 확인한다.
module.exports = async function courseTests(browser, base, ok) {
  const ctx = await browser.newContext({viewport: {width: 360, height: 740}, isMobile: true, hasTouch: true, serviceWorkers: 'block'});
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.addInitScript(() => {
    navigator.geolocation.watchPosition = () => 1;
    navigator.geolocation.clearWatch = () => {};
    let time = Date.now();
    Date.now = () => time;
    window.sendFix = (p, acc = 4, dt = 1000, speed = null) => {
      time += dt;
      window.__azura.onFix({coords: {latitude: p.lat, longitude: p.lon, accuracy: acc, speed}, timestamp: time});
    };
  });
  await page.goto(base);
  const check = async (fn, name) => ok(await page.evaluate(fn), name);
  await check(() => {
    nav('settings');
    const input = $('#testPos'); input.value = '-17.68,49.5'; input.dispatchEvent(new Event('change'));
    const p = hole(1).center;
    return !!state.settings.testPos && !setPointFromGps(1, 'center') && hole(1).center === p &&
      !JSON.parse(backupJson()).settings.testPos && !load().settings.testPos;
  }, '테스트 위치로 실코스 좌표 저장 금지, 백업·재시작에서 해제');
  await check(() => {
    setPractice(true);
    return setPointFromGps(1, 'center') && hole(1).center.src === 'test' && !state.settings.courseAlt.holes.some(h => h.center?.src === 'test');
  }, '테스트 지점은 연습 코스에만 별도 표시');
  await page.evaluate(() => { setPractice(false); save(); });
  await page.reload();
  await page.evaluate(() => nav('settings'));
  const front = page.locator('#holes .holerow').nth(2).locator('[data-f=front]');
  await front.fill(''); await front.blur();
  await page.reload();
  await check(() => hole(3).front === null && JSON.parse(backupJson()).settings.course.holes[2].cleared.includes('front'), '지운 그린 앞 좌표는 다시 열어도 비어 있음');
  await check(() => {
    const bk = JSON.parse(backupJson());
    return importData(bk,'all') && !hole(3).front && (undoPoint(hole(3)), hole(3).front.src === 'default');
  }, '백업 복원 후에도 삭제 상태 유지 및 이전 값 복구');
  await check(() => {
    const before = JSON.stringify(state), raw = localStorage.getItem(STORE_KEY);
    return [b => b.settings.course.holes.pop(), b => b.settings.course.holes[0].no = '<b>1</b>',
      b => b.settings.course.holes[0].center.lat = 91, b => b.settings.course.holes[0].tee.lon = '49',
      b => b.settings.practice = true, b => b.schema = 99, b => b.rounds.push({id: 1})].every(change => {
        const b = JSON.parse(backupJson()); change(b);
        return !importData(b, 'all') && JSON.stringify(state) === before && localStorage.getItem(STORE_KEY) === raw;
      });
  }, '손상된 백업 7종 거부, 메모리와 저장소 유지');
  await check(() => {
    const prev = hole(1).center.lat, b = JSON.parse(backupJson());
    b.settings.course.holes[0].center = {lat: -17.71, lon: 49.51, src:'manual'};
    b.rounds.push({id:'added',events:[]});
    return importData(b,'all') && hole(1).center.lat === -17.71 &&
      importData(JSON.parse(localStorage.getItem(RESTORE_KEY)), 'restore') &&
      hole(1).center.lat === prev && !state.rounds.length;
  }, '가져오기 전 좌표와 라운드로 복구');
  await check(() => {
    const fn = Storage.prototype.setItem, before = JSON.stringify(state);
    Storage.prototype.setItem = () => { throw new Error('quota'); };
    try { return importData(JSON.parse(backupJson()),'all') === null && JSON.stringify(state) === before; }
    finally { Storage.prototype.setItem = fn; }
  }, '복구본 저장 실패 시 가져오기 중단');
  await check(() => {
    const t = hole(4).tee; setHole(4); sendFix(t); sendFix({...t, lat:t.lat+0.00002}); sendFix({...t, lat:t.lat-0.00001});
    return lastFix.lat === t.lat;
  }, '정지 시 GPS 중앙값으로 흔들림 완화');
  await check(() => {
    const p = hole(4).center; sendFix(p);
    const waiting = !!jump && !needFix() && lastFix.lat !== p.lat;
    sendFix(p); return waiting && !jump && lastFix.lat === p.lat;
  }, '튀는 위치는 저장 차단 후 다음 신호로 재확인');
  await check(() => {
    const p = hole(4).center; sendFix(p); sendFix({...p, lat:p.lat+0.00002},4,1000,2);
    return lastFix.lat === p.lat+0.00002;
  }, '이동 중에는 최신 위치 사용');
  await check(() => {
    sendFix(hole(4).center, 16);
    const warning = $('#distin').textContent.includes('예상');
    sendFix(hole(4).center, 21, 7000);
    return warning && !freshFix() && $('#distin .num').textContent === '—';
  }, '±16 m는 예상 거리, ±21 m는 새 거리 미표시');
  await page.evaluate(() => {
    state.settings.precise = true; const p = hole(4).center; sendFix(p);
    setPointFromGps(4, 'front');
    for (const offset of [0,1,4,3,2]) sendFix({...p,lat:p.lat + offset/1e6});
  });
  await check(() => hole(4).front.samples === 5 && Math.abs(hole(4).front.lat - hole(4).center.lat - 0.000002) < 1e-9, '5회 정밀 기록의 중앙값과 출처 저장');
  await page.evaluate(() => setPointFromGps(4,'center'));
  await page.locator('#modal button').click();
  await check(() => !sampling && hole(4).center.src === 'default', '정밀 기록 취소 시 기존 좌표 유지');
  for (const h of [4,7,12,18]) {
    const result = await page.evaluate(h => {
      resetLocation(); setHole(h);
      const g = hole(h).center, t = hole(h%18+1).tee;
      for (let i = 0; i < 14; i++) sendFix(g,4,5000);
      const mid = {lat:(g.lat+t.lat)/2,lon:(g.lon+t.lon)/2};
      for(let i=0;i<4;i++) sendFix(mid);
      for(let i=0;i<4;i++) sendFix(t,12);
      sendFix(t); sendFix(t);
      const held = state.ui.hole === h;
      sendFix(t);
      return held && state.ui.hole === h%18+1 && diagText().includes(h+'→'+(h%18+1)+'번 · 인접 티 확인');
    },h);
    ok(result, h+'번홀에서 중간 지점·부정확한 신호 배제 후 인접 티 전환 및 진단 기록');
  }
  await page.evaluate(() => { hideToast(); resetLocation(); setHole(4); sendFix(hole(4).tee); toggleHoleMap(true); });
  await page.locator('.holePlan').tap();
  await check(() => {
    const H = hole(4), half = distM(H.tee,H.center)/2;
    return mapTarget && Math.abs(distM(mapTarget,H.tee)-half)<2 && Math.abs(distM(mapTarget,H.center)-half)<2;
  }, '화면 가운데 터치한 목표의 위경도와 양쪽 거리');
  await check(() => {
    const point = mapTarget, old = $('.legs').textContent;
    sendFix({...hole(4).tee,lat:hole(4).tee.lat-0.0002});
    return point === mapTarget && old !== $('.legs').textContent;
  }, '이동해도 목표 지점 고정, 남은 거리 갱신');
  await page.locator('[data-all]').click();
  for (const group of [1,2]) {
    await page.locator('[data-group="'+group+'"]').click();
    const shown = await page.locator('g.mh').evaluateAll(nodes=>nodes.map(n=>Number(n.dataset.hole)));
    ok(shown.length === 9 && shown.every((n,i)=>n===(group-1)*9+i+1), '전체 약도 홀 필터 '+group);
  }
  await page.locator('.mapGrid [data-hole="12"]').click();
  await check(() => !mapTarget && state.ui.hole===4 && mapView===12, '미리보기는 목표를 지우고 플레이 홀을 유지');
  await page.setViewportSize({width:320, height:568});
  ok(await page.locator('[data-current]').isVisible(), '작은 화면에서 현재 홀 복귀 버튼 표시');
  await page.locator('[data-current]').click();
  await check(() => mapView===null && state.ui.hole===4, '현재 홀 복귀');
  ok(!errors.length, '추가 검증 중 페이지 오류 없음 '+errors.join(', '));
  await ctx.close();
};
