const { chromium } = require('playwright');
// Game tab smoke test: boots test/dos/selftest.asm (as DNCDPRG.EXE) in the Game
// tab and checks picture, palette, mouse, buttons, keys, sound and save copy-out.
//
//   cd web && nasm -f bin -o /tmp/st/DNCDPRG.EXE test/dos/selftest.asm
//   head -c 4096 /dev/zero > /tmp/st/DUNE.DAT
//   npm run dev &   # or: npm run build && npx vite preview --port 5173
//   node test/game-smoke.cjs /tmp/st/ http://localhost:5173/ /tmp/st/
//
// Needs Playwright with Chromium (not a project dependency).
const D = process.argv[2] || './';
const URL_ = process.argv[3] || 'http://localhost:5173/';
const OUT = process.argv[4] || D;
let failures = 0;
const expect = (name, cond, got) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + '  ' + JSON.stringify(got)); if (!cond) failures++; };
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1100 } });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(URL_);
  await page.click('text=🕹 Game');
  const inputs = await page.$$('input[type=file][multiple]:not([webkitdirectory])');
  await inputs[0].setInputFiles([D + 'DNCDPRG.EXE', D + 'DUNE.DAT']);
  await page.waitForSelector('text=ready');
  console.log('exe tag:', await page.textContent('table'));
  await page.click('.game-overlay button');
  // wait for frames
  const t0 = Date.now();
  await page.waitForFunction(() => { const g = window.__redune_game; return g && g.renderer.frameW > 0; }, null, { timeout: 60000 });
  console.log('first frame after', Date.now() - t0, 'ms', await page.evaluate(() => [window.__redune_game.renderer.frameW, window.__redune_game.renderer.frameH]));
  await page.waitForTimeout(1500);
  const px = async (x, y) => page.evaluate(async ([x, y]) => {
    const img = await window.__redune_game.ci().screenshot();
    const i = (y * img.width + x) * 4; return [img.width, img.height, img.data[i], img.data[i + 1], img.data[i + 2]];
  }, [x, y]);
  const p1 = await px(1, 5), p4 = await px(4, 5);
  expect('palette colours 1 and 4', p1.slice(2).join() === '0,0,170' && p4.slice(2).join() === '170,0,0', [p1, p4]);
  // mouse: move to DOS (160,100)
  const canvas = await page.$('.game-canvas');
  const box = await canvas.boundingBox();
  const view = await page.evaluate(() => window.__redune_game.renderer.view);
  const toPage = (dx, dy) => [box.x + view.x + (dx + 0.5) / 320 * view.w, box.y + view.y + (dy + 0.5) / 200 * view.h];
  let [mx, my] = toPage(160, 100);
  await page.mouse.move(mx, my); await page.mouse.move(mx + 1, my); await page.mouse.move(mx, my);
  await page.waitForTimeout(500);
  const mb = await px(161, 101);
  expect('mouse cursor box at (160,100)', mb.slice(2).join() === '255,255,255', mb);
  // scan for the white box
  const found = await page.evaluate(async () => {
    const img = await window.__redune_game.ci().screenshot(); const hits = [];
    for (let y = 12; y < 188; y++) for (let x = 0; x < 300; x++) { const i = (y * img.width + x) * 4; if (img.data[i] > 250 && img.data[i+1] > 250 && img.data[i+2] > 250) hits.push([x, y]); }
    return hits.slice(0, 3).concat(hits.slice(-2)).concat([hits.length]);
  });
  console.log('white pixels:', JSON.stringify(found));
  [mx, my] = toPage(40, 150);
  await page.mouse.move(mx, my); await page.waitForTimeout(400);
  console.log('after move to (40,150): px(41,151)', await px(41, 151));
  // click
  await page.mouse.down(); await page.waitForTimeout(400);
  const ld = await px(305, 175);
  expect('left button', ld.slice(2).join() === '0,255,0', ld);
  await page.mouse.up(); await page.waitForTimeout(300);
  await page.mouse.down({ button: 'right' }); await page.waitForTimeout(400);
  const rd = await px(305, 175);
  expect('right button', rd.slice(2).join() === '125,125,255', rd);
  await page.mouse.up({ button: 'right' }); await page.waitForTimeout(300);
  console.log('released indicator px(305,175)', await px(305, 175));
  // keyboard: 'a' scancode 0x1E -> bar of 60px
  await page.keyboard.press('KeyA'); await page.waitForTimeout(500);
  const ka = [await px(58, 192), await px(62, 192)];
  expect('key A (scancode 0x1E)', ka[0].slice(2).join() === '255,85,85' && ka[1].slice(2).join() === '0,0,0', ka);
  await page.keyboard.press('Enter'); await page.waitForTimeout(500);
  console.log('key Enter (0x1C=28 -> 56px): px(54,192)', await px(54, 192), 'px(58,192)', await px(58, 192));
  // audio
  const audio = await page.evaluate(() => { const a = window.__redune_game.audio(); return a && { rate: a.ctx.sampleRate, state: a.ctx.state, received: a.received, peak: a.peak }; });
  expect('OPL tone reaches the audio output', audio && audio.received > 44100 && audio.peak > 0.05, audio);
  const sf = await page.evaluate(() => window.__redune_game.ci().soundFrequency());
  console.log('soundFrequency', sf);
  // filters screenshots
  for (const f of ['sharp', 'pixels', 'smooth', 'scale2x', 'scale4x', 'crt']) {
    await page.selectOption('select >> nth=0', f);
    await page.waitForTimeout(400);
    await (await page.$('.game-stage')).screenshot({ path: OUT + `game_${f}.png` });
  }
  console.log('stats:', await page.textContent('.game-stage + .row'));
  // stop -> saves copied
  await page.click('text=■ Stop');
  await page.waitForSelector('text=Stopped', { timeout: 15000 });
  const st = await page.textContent('text=Stopped');
  expect('save copied out on stop', /1 save file/.test(st), st);
  console.log('table:', await page.textContent('table'));
  await page.screenshot({ path: OUT + 'game_tab.png', fullPage: true });
  expect('no page errors', errors.length === 0, errors);
  await browser.close();
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
