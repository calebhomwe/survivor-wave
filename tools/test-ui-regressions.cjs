// Dependency-free source/unit regressions. Fake DOM, NOT browser/layout or device proof.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(path.join(__dirname, '..', 'survivor-wave.html'), 'utf8');
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS', name); }
function fn(name) {
  const start = html.indexOf('function ' + name + '(');
  assert(start >= 0, name + ' exists');
  const end = html.indexOf('\n}', start);
  return html.slice(start, end + 2);
}
test('all inline scripts parse', () => scripts.forEach(s => new vm.Script(s)));
const ids = new Map(), events = {};
const noop = () => {};
const paint = new Proxy({}, {get: (_, key) => key.startsWith('create') ? () => ({addColorStop: noop}) : noop});
class Element {
  constructor(tag) {
    this.tagName = tag.toUpperCase(); this.style = {}; this.dataset = {};
    this.children = []; this._text = ''; this.attrs = {}; this.offsetWidth = 344; this.offsetHeight = 330;
    const classes = new Set(['hidden']);
    this.classList = {add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c)};
  }
  set id(v) { this._id = v; ids.set(v, this); }
  get id() { return this._id; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set innerHTML(v) { this._html = v; this.children = []; }
  get innerHTML() { return this._html || ''; }
  appendChild(c) { c.parentElement = this; this.children.push(c); return c; }
  setAttribute(k, v) { this.attrs[k] = v; }
  getContext() { return paint; }
  addEventListener() {}
}
const document = {body: new Element('body'), createElement: tag => new Element(tag), getElementById: id => ids.get(id)};
for (const id of ['cv', 'lvlup', 'pause', 'settingsOv', 'over', 'win', 'chestOv', 'start', 'finGold', 'winGold', 'setBtn']) {
  const e = new Element('div'); e.id = id; document.body.appendChild(e);
}
// Gold labels sit in isolated rows, not the overlay ancestor that contains retry.
for (const id of ['finGold', 'winGold']) new Element('div').appendChild(ids.get(id));
const c = {
  document, state: 'play', gold: 10000, oil: 100, innerWidth: 390, innerHeight: 844,
  keys: {w: true}, joy: {active: true, id: 7}, mouseDown: true,
  cam: {x: 1000, y: 1000}, WORLD: {w: 6000, h: 6000},
  cv: ids.get('cv'), ctx: paint, settings: {lowFx: true}, player: {x: 1300, y: 1400},
  Math, performance: {now: () => 0}, console, setInterval: noop,
  addEventListener: (name, cb, options) => (events[name] ||= []).push({cb, options}),
  update: noop, renderHUD: noop, startGame: () => { c.state = 'play'; },
  addFloater: noop, spawnParticles: noop, sfx: noop,
  Music: {start: noop, stop: noop}, renderPauseBuild: noop, renderSettings: noop,
  hideEl: id => ids.get(id).classList.add('hidden')
};
c.window = c;
vm.createContext(c);
for (const name of ['resetGameInput', 'syncPlayUI', 'showEl', 'togglePause', 'updateRunDetails']) vm.runInContext(fn(name), c);
vm.runInContext(scripts.find(s => s.includes('BTD: TOWER PLACEMENT SYSTEM')), c);
const ts = c.TOWERSYS;
const emit = (type, x, y) => {
  const e = {target: c.cv, button: 0, clientX: x, clientY: y,
    changedTouches: [{clientX: x, clientY: y, identifier: 1}],
    stopped: false, prevented: false, stopImmediatePropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; }};
  for (const h of events[type] || []) { h.cb(e); if (e.stopped) break; }
  return e;
};
const descendants = e => [e, ...e.children.flatMap(descendants)];
test('touch places at tap coordinates and does not start movement', () => {
  ts.startPlace('gatling'); const gold = c.gold;
  const e = emit('touchstart', 160, 250);
  assert.equal(ts.towers.length, 1); assert.equal(ts.towers[0].x, 1160);
  assert.equal(ts.towers[0].y, 1250); assert.equal(c.gold, gold - 50);
  assert(e.prevented && e.stopped); assert.equal(c.joy.active, false);
});
test('explicit cancel exits repeated placement', () => {
  ids.get('kscCancelBuild').onclick({stopPropagation: noop});
  assert.equal(ts.ghost, null); assert.equal(ids.get('kscCancelBuild').style.display, 'none');
});
test('touch inspects a tower and upgrade button updates effective rate', () => {
  emit('touchstart', 160, 250); assert.equal(ts.selected, ts.towers[0]);
  const pop = ids.get('kscTowerInspect'); assert.equal(pop.style.display, 'block');
  const button = descendants(pop).find(e => e.tagName === 'BUTTON' && e.innerHTML.includes('Quick Arm'));
  const before = ts.eff(ts.towers[0]).rate;
  button.onclick({stopPropagation: noop});
  assert.equal(c.oil, 70); assert(ts.eff(ts.towers[0]).rate < before);
});
test('level-up closes inspector and clears held input immediately', () => {
  c.keys.w = true; c.joy.active = true; c.mouseDown = true;
  c.state = 'levelup'; c.showEl('lvlup');
  assert.equal(ts.selected, null); assert.equal(ids.get('kscTowerInspect').style.display, 'none');
  assert.equal(c.document.body.dataset.gameplay, 'false');
  assert.equal(Object.keys(c.keys).length, 0); assert(!c.joy.active && !c.mouseDown);
});
test('stale upgrade handlers cannot buy behind an overlay', () => {
  const button = descendants(ids.get('kscTowerInspect')).find(e => e.tagName === 'BUTTON' && e.innerHTML.includes('Twin Shot'));
  const oil = c.oil; button.onclick({stopPropagation: noop}); assert.equal(c.oil, oil);
});
test('every blocking overlay closes both building and inspection state', () => {
  for (const id of ['pause', 'settingsOv', 'chestOv', 'over', 'win', 'start']) {
    c.state = 'play'; ts.toggleBar(); c.showEl(id);
    assert.equal(ts.barOpen, false); assert.equal(ts.selected, null);
    c.hideEl(id); ts.startPlace('gatling'); c.showEl(id);
    assert.equal(ts.ghost, null); c.hideEl(id);
  }
});
test('mouse placement uses current click, not stale hover coordinates', () => {
  c.state = 'play'; ts.startPlace('gatling'); emit('mousedown', 310, 440); ts.cancel();
  assert.equal(ts.towers[1].x, 1310); assert.equal(ts.towers[1].y, 1440);
});
test('crosspath lock and paid tiers are preserved', () => {
  const t = ts.towers[1]; c.oil = 100;
  assert(ts.upgradePath(t, 0)); assert(ts.upgradePath(t, 1));
  const oil = c.oil; assert(!ts.upgradePath(t, 2, true)); assert.equal(c.oil, oil);
  c.oil = 100; assert(ts.upgradePath(t, 0)); assert.equal(t.tier, 3);
});
test('win and pause preserve towers; restart clears them', () => {
  c.state = 'win'; c.update(0.016); assert.equal(ts.towers.length, 2);
  c.state = 'paused'; c.update(0.016); assert.equal(ts.towers.length, 2);
  c.startGame(); assert.equal(ts.towers.length, 0); assert.equal(ts.placed, 0);
});
test('settings pauses combat and blocks keyboard unpause until closed', () => {
  vm.runInContext(html.match(/document\.getElementById\('setBtn'\)\.onclick=[^\n]+/)[0], c);
  c.state = 'play'; ids.get('setBtn').onclick(); assert.equal(c.state, 'paused');
  c.togglePause(); assert.equal(c.state, 'paused');
  c.hideEl('settingsOv'); c.togglePause(); assert.equal(c.state, 'play');
});
test('end-screen summary updates one span without replacing ancestor HTML', () => {
  c.state = 'over'; const parent = ids.get('finGold').parentElement;
  Object.defineProperty(parent, 'innerHTML', {set() { throw Error('would destroy Retry listener'); }});
  c.updateRunDetails(); c.updateRunDetails();
  assert.equal(parent.children.length, 2); assert(ids.get('finRunDetails').textContent.includes('oil held'));
  c.startGame(); assert.equal(ids.get('finRunDetails').textContent, '');
});
test('responsive and state visibility guards are present (not a layout test)', () => {
  for (const marker of ['viewport-fit=cover', 'safe-area-inset-bottom', '100dvh', '#kscTowerInspect', 'data-gameplay="true"']) assert(html.includes(marker));
  assert(html.includes("if(state==='play'&&hitStopT>0)"));
});
test('refined upgrade UI keeps large Retina art and explicit progress', () => {
  for (const marker of ['grid-template-columns:112px', 'width:96%;height:96%', 'iconCV(k,144)', 'g.translate(Sz/2,Sz/2)', 'lc-progress', 'CHOOSE YOUR UPGRADE']) assert(html.includes(marker));
  assert(!html.includes('grid-template-columns:48px'));
});
test('expanded campaign exposes four named late-game destinations', () => {
  for (const marker of ['n<=17', 'MOONLIT KEEP', 'IRONWOOD MARSH', 'CRYSTAL CITADEL', 'SUNSPIRE GARDENS', "if(ch>=13)return THEMES[Math.min(THEMES.length-1,ch-9)]"]) assert(html.includes(marker));
});
test('content direction removes legacy occult presentation without changing save IDs', () => {
  for (const term of ['Witchwood', 'Vampire', 'Demon Blade', 'Sanguine Charm', 'Spirit Shuriken', 'BLOOD FRENZY', 'Gloom Nova', 'Void Power', 'Alchemists', '🩸', '👹']) {
    assert(!html.toLowerCase().includes(term.toLowerCase()), 'unexpected presentation: ' + term);
  }
  for (const marker of ["crimson:{name:'Crimson'", "sanguine:{name:'Field Medkit'", "voidw:{name:'Gravity Projector'", "evoName:'Royal Blade'", 'function drawWaymarker(']) assert(html.includes(marker));
});
test('renamed Second Wind ultimate still damages nearby enemies and heals', () => {
  const heroBlock = html.slice(html.indexOf('const HEROES={'), html.indexOf('const META={'));
  const hits = [], notices = [];
  const run = {state:'play', player:{ult:1,x:0,y:0,hp:50,maxHp:100}, selectedHero:'crimson',
    difficulty:2, Math, enemies:[{x:10,y:0,hp:20},{x:500,y:0,hp:20}],
    buzz:noop, warn:s=>notices.push(s), sfx:noop, dealDamage:(e,d)=>hits.push(d), addFloater:noop, spawnParticles:noop};
  vm.createContext(run);
  vm.runInContext(heroBlock + '\n' + fn('tryUlt') + '\ntryUlt();', run);
  assert.deepEqual(hits, [72]); assert.equal(run.player.hp,64); assert.equal(run.player.ult,0);
  assert(notices[0].includes('SECOND WIND'));
});
test('strict content boundary covers all runtime text, including late-game bosses', () => {
  const banned = /\b(?:witch(?:craft|es)?|wizards?|warlocks?|sorcer\w*|occult|demons?|demonic|devil|satan\w*|\w*beelzebub|rituals?|runes?|summon(?:ing)?|spells?|spellcasting|magic(?:al)?|enchant\w*|curses?|charms?|spirits?|souls?|vampires?|blood|bless\w*|holy|prophet\w*|covenant|angels?|priests?|shrines?|alchem\w*|potions?|elixirs?|cauldron|zeal|stillness|restoration|sacred|divine|necroman\w*|talismans?|totems?|sigils?|arcane|mystic\w*|wraiths?|voodoo)\b|[🔮🧙👿👻😇⛧⛤⛥⛦]/iu;
  // Comment removal keeps legacy engineering explanations out of the presentation check.
  const source = html.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[^]*?-->/g, '');
  assert.equal(source.match(banned), null, 'forbidden runtime theme');
  for (const term of ['HIGH ALTAR', 'CONSECRATE', 'ANCIENT RELIC', 'RELIC NOVA', 'Guillotine Halo', 'Eternal Light', 'Frost Nova', 'drawSkullPile']) assert(!source.includes(term), term);
  for (const term of ['FIELD HOSPITAL', 'FIELD STATION ONLINE', 'ARC COIL', 'Captain Fizz', 'CRYO CANISTER', 'REPAIR KIT', 'PULSE MODULE', 'Laser Cutter', 'SHOCKWAVE DEVICE ONLINE']) assert(source.includes(term), term);
  for (const key of ['survivorRelics', 'survivorKingdom', 'KSC_ALTARS', "lv('altar')", "voidw:", "sanguine:"]) assert(source.includes(key), 'save/API compatibility: ' + key);
});
test('field stations activate once, charge silver, gate placement and heal only during play', () => {
  const timers = [], listeners = {}, notices = [];
  const r = {state:'play', gold:180, player:{x:1000,y:1000,hp:50,maxHp:100,level:1}, Math,
    KSC_META:{altarCost:40,altarHeal:2}, settings:{lowFx:true},
    document:{addEventListener:(k,f)=>listeners[k]=f}, setInterval:(f,ms)=>timers.push({f,ms}),
    startGame:noop, dealDamage:noop, renderHUD:noop, sfx:noop,
    addFloater:(x,y,s)=>notices.push(s), TOWERSYS:{addTower:()=>true}};
  r.window=r; vm.createContext(r);
  vm.runInContext(scripts.find(s=>s.includes('KSC-PHASE1.2:')),r);
  r.startGame(); assert.equal(r.KSC_ALTARS.length,6);
  const station=r.KSC_ALTARS[0]; r.player.x=station.x; r.player.y=station.y;
  listeners.keydown({key:'e'}); assert(station.on); assert.equal(r.gold,140);
  listeners.keydown({key:'e'}); assert.equal(r.gold,140);
  assert(notices.includes('FIELD STATION ONLINE'));
  timers.find(t=>t.ms===200).f(); assert.equal(r.player.hp,50.4);
  r.state='paused'; timers.find(t=>t.ms===200).f(); assert.equal(r.player.hp,50.4);
  r.state='play'; r.player.x=0; r.player.y=0;
  assert(r.TOWERSYS.addTower('tesla',station.x,station.y));
  assert.equal(r.TOWERSYS.addTower('tesla',9000,9000),false);
});
test('technical consumables preserve effects, one-use limits, locks and pause safety', () => {
  const notices=[], r={state:'play',used:{boost:0,cryo:0,repair:0},__boostT:0,Math,
    KSC_META:{workshop:3},player:{x:0,y:0,hp:20,maxHp:100},settings:{lowFx:true},
    enemies:[{hp:10},{hp:100,isBoss:true},{hp:0}],TOWERSYS:{towers:[{hp:1,maxHp:150,kscOff:2}]},
    warn:s=>notices.push(s),addFloater:noop,sfx:noop};
  r.window=r;vm.createContext(r);vm.runInContext(fn('useC'),r);
  r.useC('boost');assert.equal(r.__boostT,15);r.__boostT=7;r.useC('boost');assert.equal(r.__boostT,7);
  r.useC('cryo');assert.equal(r.enemies[0].stun,4);assert.equal(r.enemies[1].stun,1.5);assert.equal(r.enemies[2].stun,undefined);
  r.state='paused';r.useC('repair');assert.equal(r.player.hp,20);assert.equal(r.used.repair,0);
  r.state='play';r.KSC_META.workshop=2;r.useC('repair');assert.equal(r.used.repair,0);
  r.KSC_META.workshop=3;r.useC('repair');assert.equal(r.player.hp,80);assert.equal(r.TOWERSYS.towers[0].hp,150);assert.equal(r.TOWERSYS.towers[0].kscOff,0);
  r.useC('repair');assert.equal(r.player.hp,80);
  assert(notices.some(s=>s.includes('OVERDRIVE')) && notices.some(s=>s.includes('CRYO CANISTER')) && notices.some(s=>s.includes('REPAIR KIT')));
});
test('existing hospital and workshop save levels still load unchanged', () => {
  const r={Math,JSON,isFinite,gold:1000,localStorage:{getItem:()=>JSON.stringify({palace:3,altar:2,workshop:3})},
    setInterval:noop,startGame:noop,dealDamage:noop,renderHUD:noop,document:{addEventListener:noop}};
  r.window=r;vm.createContext(r);vm.runInContext(scripts.find(s=>s.includes('if(window.__KSC_KINGDOM)')),r);
  assert.equal(r.KSC_META.altarCost,40);assert.equal(r.KSC_META.altarHeal,2);assert.equal(r.KSC_META.workshop,3);
});
test('old lifetime labels cannot restore retired themes or inject markup', () => {
  const r={WEAPONS:{laser:{name:'Laser Cutter',evoName:'Laser Array'}},Object};
  vm.createContext(r);vm.runInContext(fn('displayWeaponLabel'),r);
  assert.equal(r.displayWeaponLabel('Laser Cutter'),'Laser Cutter');
  assert.equal(r.displayWeaponLabel('Laser Array'),'Laser Array');
  assert.equal(r.displayWeaponLabel('Pulse Module'),'Pulse Module');
  for(const old of ['Void Power','Relic Nova','Frost Nova','Spirit Shuriken','<img onerror=alert(1)>'])assert.equal(r.displayWeaponLabel(old),'Legacy equipment');
  assert(html.includes('n:displayWeaponLabel(best),v:bv'));
});
test('premium-audit trust fixes: chest once, coin value, per-run boss reset, retry chain, 17-chapter ladder', () => {
  // P035: the chest leaves pickups before the overlay opens, taken pickups are skipped, and openChest is re-entry safe.
  const upd = fn('update');
  assert(upd.includes("if(pk.dead)continue;"), 'pickup loop skips taken pickups');
  assert(/kind==='chest'\)\{\s*sweep\(pickups,p2=>!p2\.dead\);/.test(upd), 'chest is swept before openChest');
  assert(/function openChest\(\)\{\s*if\(state==='chest'\)return;/.test(fn('openChest')), 'openChest guards re-entry');
  // P046: a coin at combo 0 pays its full value; the combo only adds on top.
  const g = {b31Combo: 0}; vm.createContext(g); vm.runInContext(html.match(/function b31GoldMult\(\)\{[^\n]*\}/)[0], g);
  assert(upd.includes('Math.round(cv*(1+b31GoldMult()))'), 'coin uses 1+combo bonus');
  assert.equal(Math.round(3 * (1 + g.b31GoldMult())), 3);
  g.b31Combo = 50; assert.equal(Math.round(10 * (1 + g.b31GoldMult())), 12);
  // P017: every gauntlet once-flag re-arms when gameTime restarts, and TRY AGAIN uses the live startGame chain.
  for (const re of [/if\(gameTime\+0\.5<spudGT\)spudDone=false;/, /if\(gameTime\+0\.5<peelGT\)spawned=false;/,
    /if\(gameTime\+0\.5<firedGT\)fired=\{\};/, /window\.__f_bur=0;window\.__f_patty=0;/, /window\.__nextOilRush=120;window\.__oilGT=gameTime;/])
    assert(re.test(html), 'per-run reset ' + re);
  assert(html.includes("['playBtn','winAgainBtn','againBtn'].forEach"), 'againBtn is rebound');
  assert(html.includes('return window.startGame.apply(this,arguments);'), 'buttons resolve startGame at click time');
  // P049: the chapter ladder and daily OVERLORD clamp both reach chapter 17.
  const vic = fn('victory');
  assert(vic.includes('sioc.stage<17)sioc.stage++'), 'ladder advances to 17');
  assert(!/Math\.min\(12,\(sioc\.stage/.test(html), 'no chapter-12 daily clamp');
  assert(vic.includes("'+600 DAILY CHEST'") || html.includes("' (+600 DAILY CHEST)'"), 'daily chest label matches payout');
});
test('storage shim keeps the game alive when localStorage throws (sandboxed frames, private modes)', () => {
  const first = scripts[0];
  assert(first.includes('STORAGE-SHIM'), 'the shim is the first script, before any save is read');
  const w = {Object, String};
  for (const n of ['localStorage', 'sessionStorage'])
    Object.defineProperty(w, n, {configurable: true, get() { throw new Error('SecurityError: sandboxed'); }});
  w.window = w; vm.createContext(w); vm.runInContext(first, w);
  assert.equal(w.__kscMemStorage, true);
  w.localStorage.setItem('survivorKingdom', '{"palace":2}');
  assert.equal(w.localStorage.getItem('survivorKingdom'), '{"palace":2}');
  assert.equal(w.localStorage.getItem('missing'), null);
  assert.equal(w.localStorage.length, 1); assert.equal(w.localStorage.key(0), 'survivorKingdom');
  w.localStorage.removeItem('survivorKingdom'); assert.equal(w.localStorage.length, 0);
  // working storage is left untouched
  const store = {}, real = {setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; }, getItem: k => store[k] ?? null};
  const ok = {Object, String, localStorage: real, sessionStorage: real}; ok.window = ok; vm.createContext(ok); vm.runInContext(first, ok);
  assert.equal(ok.localStorage, real); assert.equal(ok.__kscMemStorage, undefined);
  assert(!html.includes("url('assets/fonts/"), 'fonts are embedded so sandboxed frames do not need CORS for them');
});
test('U067: saves that cleared chapters 13-16 while the ladder was capped re-derive stage from stars', () => {
  const vic = fn('victory');
  assert(vic.includes('sioc.stage<17)sioc.stage++'), 'ladder guard reaches 17');
  assert(!/sioc\.stage<12/.test(html), 'no chapter-12 ladder guard remains');
  assert(html.match(/\/\*U067:[^]*?sioc\.stage=Math\.min\(17,_hiClr\+1\);\}catch\(_\)\{\}/), 'U067 migration runs in the save-load path');
  // Re-run the exact load block (sioc parse + migration) against fake saves.
  const loadBlock = html.slice(html.indexOf("try{sioc=JSON.parse(localStorage.getItem('survivorChapters')"), html.indexOf('let chapterSel=sioc.stage||1;'));
  const load = json => {
    const r = {sioc: null, localStorage: {getItem: k => k === 'survivorChapters' ? json : null}, JSON, Math};
    vm.createContext(r); vm.runInContext(loadBlock, r); return r.sioc;
  };
  assert.equal(load(JSON.stringify({stage: 12, stars: {13: {clr: 1}}})).stage, 14, 'stage 12 + cleared ch13 loads at stage 14');
  assert.equal(load(JSON.stringify({stage: 12, stars: {13: {clr: 1}, 14: {clr: 1}, 16: {clr: 1}}})).stage, 17, 'stage 12 + cleared ch16 loads at stage 17');
  assert.equal(load(JSON.stringify({stage: 16, stars: {13: {clr: 1}}})).stage, 16, 'migration never lowers stage');
  assert.equal(load(JSON.stringify({stage: 12})).stage, 12, 'save with no late stars is untouched');
  assert.equal(load(JSON.stringify({})).stage, 1, 'fresh save defaults to stage 1');
});
test('U068: mission bar HUD and chest payout share MISSION_BAR_MAX (bar was drawn /100 but paid at 20)', () => {
  const mm = html.match(/const MISSION_BAR_MAX=(\d+);/);
  assert(mm, 'MISSION_BAR_MAX constant exists');
  assert.equal(+mm[1], 20, 'chests pay every 20 points, as before');
  assert(!html.includes("missions.bar)+'/100'") && !html.includes('missions.bar/100'), 'no /100 scale remains in the missions HUD');
  assert(html.includes("Math.floor(missions.bar)+'/'+MISSION_BAR_MAX+' \\u2192 CHEST'"), 'HUD prints n/MAX -> CHEST');
  assert(html.includes('bw*Math.min(1,missions.bar/MISSION_BAR_MAX)'), 'fill uses MISSION_BAR_MAX');
  assert(html.includes('missions.bar<MISSION_BAR_MAX'), 'mission-set reroll gate uses MISSION_BAR_MAX');
  // one chest per MISSION_BAR_MAX points, banked exactly when the fill completes
  const r = {missions: {set: [{id: 'boss', goal: 2, pts: 20, prog: 0, done: false}, {id: 'kill', goal: 800, pts: 12, prog: 0, done: false}, {id: 'x', goal: 1, pts: 1, prog: 0, done: false}], bar: 0, tier: 0, cycle: 0},
    gold: 0, msSaveT: 0, MSN_CHESTS: [30, 45, 60, 90, 150], MISSION_BAR_MAX: +mm[1], player: {x: 0, y: 0}, Math,
    performance: {now: () => 0}, missionsEnsure: noop, missionsReroll: noop, saveMissions: noop, addFloater: noop, sfx: noop};
  r.window = r; vm.createContext(r); vm.runInContext(fn('missionsProg'), r);
  r.missionsProg('boss', 2); // 20 pts banked -> exactly one chest, bar back to 0
  assert.equal(r.missions.bar, 0); assert.equal(r.missions.tier, 1); assert.equal(r.gold, 30);
  r.missionsProg('kill', 800); // 12 pts -> no chest, fill sits at 12/20
  assert.equal(r.missions.bar, 12); assert.equal(r.missions.tier, 1); assert.equal(r.gold, 30);
  r.missions.bar = 19; r.missionsProg('x', 1); // 19+1 -> the fill completes and the chest pops on the same tick
  assert.equal(r.missions.bar, 0); assert.equal(r.missions.tier, 2); assert.equal(r.gold, 75);
});
test('U069: C5 honors bonus counts earned achievements, not save keys, and the MEDALS header prints it', () => {
  assert(!html.includes('for(var k in a)if(a[k])n++'), 'old truthy-key counting loop removed');
  // The saved shape is {done:{...},lifeK,lifeE,...} — 10 medals + fat counters must read as 10 achievements.
  const r = {Object, state: 'play', player: {goldMul: 1.2}, Math,
    localStorage: {getItem: k => k === 'survivorAchievements' ? JSON.stringify({done: {a: 1, b: 1, c: 1, d: 1, e: 1, f: 1, g: 1, h: 1, i: 1, j: 1}, lifeK: 4210, lifeE: 9, lifeB: 4, lifeG: 6600, lifeW: 999999, _pk: 3, _pe: 2, _pb: 1}) : null},
    timers: []};
  r.setInterval = f => r.timers.push(f);
  r.window = r; vm.createContext(r);
  const c5 = html.slice(html.indexOf('/* ---------- C5: achievement silver bonus ---------- */'), html.indexOf('/* ---------- C6: NG+'));
  vm.runInContext(c5, r);
  assert.equal(r.achHonorsCount({done: {x: 1, y: 1}, lifeK: 5, lifeE: 2}), 2, 'counts done keys only');
  assert.equal(r.achHonorsCount(null), 0); assert.equal(r.achHonorsCount({lifeK: 9}), 0);
  r.timers[0]();
  assert.equal(r.player.goldMul.toFixed(4), '1.2240', '10 earned medals = +2% silver on top of base goldMul');
  assert(html.includes('id="jhHonors"') && html.includes("hb.textContent='HONORS BONUS +'"), 'MEDALS header prints the live bonus');
});
test('U030: with 0 rerolls left the button sells rerolls for silver — 60/90/135, max 3 buys per run', () => {
  const btn = {disabled: false, textContent: ''};
  const r = {document: {getElementById: id => id === 'rerollBtn' ? btn : null}, gold: 500, rerollsLeft: 0, rerollBuys: 0,
    currentChoices: null, Math, sfx: noop, addFloater: noop, player: {x: 0, y: 0},
    drawChoices: () => ['c1'], renderChoices: () => {}};
  r.window = r; vm.createContext(r);
  vm.runInContext(fn('refreshRerollBtn'), r);
  vm.runInContext(html.match(/document\.getElementById\('rerollBtn'\)\.onclick=[\s\S]*?\n\};/)[0], r);
  r.refreshRerollBtn();
  assert.equal(btn.textContent, '🔄 Reroll \u2212 60 silver'); assert.equal(btn.disabled, false, 'enabled while silver covers the cost');
  btn.onclick();
  assert.equal(r.gold, 440); assert.equal(r.rerollBuys, 1); assert.deepEqual(r.currentChoices, ['c1']);
  assert.equal(btn.textContent, '🔄 Reroll \u2212 90 silver', 'cost escalates x1.5 per buy');
  btn.onclick();
  assert.equal(r.gold, 350); assert.equal(btn.textContent, '🔄 Reroll \u2212 135 silver');
  btn.onclick();
  assert.equal(r.gold, 215); assert.equal(r.rerollBuys, 3);
  assert.equal(btn.disabled, true); assert.equal(btn.textContent, '🔄 Reroll (no rerolls left)', '4th buy is disabled');
  btn.onclick();
  assert.equal(r.gold, 215); assert.equal(r.rerollBuys, 3, '4th attempt is a no-op even if clicked');
  r.gold = 50; r.refreshRerollBtn();
  assert.equal(btn.disabled, true, 'short silver disables the purchase');
});
console.log(JSON.stringify({pass: true, groups: passed, inlineScripts: scripts.length, scope: 'source/unit; fake DOM, no browser or physical iPhone'}));
