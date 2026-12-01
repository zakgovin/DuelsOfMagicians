// Запуск: node tests/engine.test.js
// v1.1: игрок 0 — слева, игрок 1 — справа; ходы одновременные; пять магических школ; гримуары с зарядами.
'use strict';
const assert = require('assert');
const D = require('../js/cards.js');

// Тесты проверяют механику; множитель урона Удара — число баланса, фиксируем его = 1
const STRIKE_MUL = D.RULES.strikeMul;
D.RULES.strikeMul = 1;
const E = require('../js/engine.js');
const AI = require('../js/ai.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.log('  ✗ ' + name); console.log(e); process.exitCode = 1; }
}

const MAX = D.RULES.maxHp;
// Повороты концевого плетения (базовая связь — вверх): куда стреляет фокус
const DOWN = 0, LEFT = 1, UP = 2, RIGHT = 3;
// Прямая (вверх-вниз) при повороте 1 становится горизонтальной; угол N|E: 0 N|E, 1 E|S, 2 S|W, 3 W|N
const H = 1;

function game(_, cls) {
  cls = cls || ['elemental', 'druid'];
  return E.createGame({
    grimoires: [D.PRESET_GRIMOIRES[D.defaultGrimoire(cls[0])].entries, D.PRESET_GRIMOIRES[D.defaultGrimoire(cls[1])].entries],
    players: [{ name: 'Лев', cls: cls[0] }, { name: 'Прав', cls: cls[1] }], seed: 42, first: 0,
  });
}
// Запланировать плетение игроку pi (рука и мана подставляются)
function plan(s, pi, cardId, x, y, rot) {
  const p = s.players[pi];
  p.hand.unshift(cardId);
  p.mana = 99;
  const ok = E.planPlace(s, pi, 0, x, y, rot || 0);
  assert(ok, `план допустим: ${cardId} @${x},${y} r${rot}`);
}
// Конец общего хода
function end(s) { for (const pi of [0, 1]) if (!s.plans[pi].ready) E.planReady(s, pi); }
const hp = (s, i) => s.players[i].hp;
const lastSpell = (s) => (s.log.filter((l) => l.kind === 'spell').pop() || {}).text || '';

console.log('Engine v1.1');

test('готовые гримуары: в бюджете нитей, не больше 12 видов, только свои и нейтральные плетения', () => {
  for (const [key, g] of Object.entries(D.PRESET_GRIMOIRES)) {
    assert.strictEqual(D.grimoireError(g.entries, g.cls), null, key);
    assert(D.threadCost(g.entries) <= D.RULES.threadBudget, key);
  }
  for (const cls of Object.keys(D.CLASSES)) {
    assert.strictEqual(Object.values(D.PRESET_GRIMOIRES).filter((g) => g.cls === cls).length, 3, `три гримуара у ${cls}`);
    assert(D.defaultGrimoire(cls), cls);
  }
  assert(!D.CARDS.some((c) => c.comps.includes('heal') && c.classes.includes('elemental')), 'у Элементалиста нет лечения');
  assert(D.grimoireError([{ cardId: 'x_firedart', charges: 5 }], 'elemental'), 'больше 4 зарядов нельзя');
  assert(D.grimoireError([{ cardId: 'x_wolf', charges: 1 }], 'elemental'), 'чужое плетение нельзя');
});

test('доплата за дальность — по колонкам от своего края: 3 бесплатно, дальше +1', () => {
  const s = game();
  assert.deepStrictEqual([0, 2, 3, 4, 12].map((x) => E.zoneSurcharge(s, 0, x)), [0, 0, 1, 2, 10]);
  assert.deepStrictEqual([12, 10, 9, 8, 0].map((x) => E.zoneSurcharge(s, 1, x)), [0, 0, 1, 2, 10]);
});

test('фокус стреляет в сторону, противоположную связи', () => {
  assert.strictEqual(E.focusDir(E.rotateMask(1, RIGHT)).arrow, '→');
  assert.strictEqual(E.focusDir(E.rotateMask(1, LEFT)).arrow, '←');
});

test('узор срабатывает в конце общего хода, луч вправо бьёт правого мага', () => {
  const s = game();
  plan(s, 0, 'a_strike_l', 0, 4, H);     // запад — в край
  plan(s, 0, 'f_plain', 1, 4, RIGHT);
  assert.strictEqual(hp(s, 1), MAX, 'до конца хода ничего не происходит');
  end(s);
  assert.strictEqual(hp(s, 1), MAX - 2);
  assert.strictEqual(s.round, 2);
});

test('оба игрока бьют одновременно — оба получают урон в одном ходу', () => {
  const s = game();
  plan(s, 0, 'a_strike_l', 0, 4, H);
  plan(s, 0, 'f_plain', 1, 4, RIGHT);
  plan(s, 1, 'a_strike_l', 12, 6, H);    // восток — в край
  plan(s, 1, 'f_plain', 11, 6, LEFT);
  end(s);
  assert.strictEqual(hp(s, 0), MAX - 2);
  assert.strictEqual(hp(s, 1), MAX - 2);
});

test('план соперника скрыт: свои плетения не видят чужих при планировании', () => {
  const s = game();
  plan(s, 1, 'a_strike_l', 6, 4, 0);
  assert(E.canPlace(s, 6, 4, 5, 0), 'для игрока 0 клетка свободна');
  assert(!E.canPlace(s, 6, 4, 5, 1), 'для игрока 1 — занята его планом');
});

test('столкновение: оба поставили в одну клетку — оба плетения сгорают', () => {
  const s = game();
  plan(s, 0, 'n_line', 6, 4, 0);
  plan(s, 1, 'n_line', 6, 4, 0);
  end(s);
  assert(E.cell(s, 6, 4).burnt);
  assert(s.log.some((l) => /Столкновение/.test(l.text)));
});

test('заряды: тратятся при выкладке, возвращаются через 2 хода после выгорания; связующие всегда есть', () => {
  const s = game();
  const p = s.players[0];
  p.mana = 99;
  const g = p.grimoire.find((e) => e.cardId === 'f_plain');
  const max = g.max;
  assert(E.planPlace(s, 0, p.hand.indexOf('f_plain'), 0, 4, RIGHT));
  assert.strictEqual(g.charges, max - 1);
  // связующие не кончаются
  for (let i = 0; i < 3; i++) assert(E.planPlace(s, 0, p.hand.indexOf('n_line'), 4 + i * 2, 0, 0));
  assert(p.hand.includes('n_line'));
  end(s);                               // фокус в одиночку замкнут сразу — выгорает в ходу 1
  assert(E.cell(s, 0, 4).burnt);
  assert.strictEqual(g.charges, max - 1, 'ход 2: ещё перезаряжается');
  end(s);
  assert.strictEqual(g.charges, max, 'ход 3: заряд вернулся');
});

test('истощение: после 12-го хода оба теряют 1, 2, 3… здоровья', () => {
  const s = game();
  s.round = D.RULES.fatigueStart;
  end(s);
  assert.strictEqual(hp(s, 0), MAX - 1);
  end(s);
  assert.strictEqual(hp(s, 0), MAX - 3);
});

test('отмена плана возвращает плетение и ману', () => {
  const s = game();
  const p = s.players[0];
  const mana = p.mana, hand = p.hand.slice();
  const mv = E.planMoves(s, 0)[0];
  E.planPlace(s, 0, mv.handIndex, mv.x, mv.y, mv.rot);
  assert(E.planUndo(s, 0));
  assert.strictEqual(p.mana, mana);
  assert.deepStrictEqual(p.hand.slice().sort(), hand.slice().sort());
});

test('мана: восстановление в начале хода до потолка; нехватка платится здоровьем, не ниже 1', () => {
  const s = game();
  s.players[0].mana = 3;
  end(s);
  assert.strictEqual(s.players[0].mana, 3 + D.RULES.manaPerTurn);
  const p = s.players[0];
  p.hand.unshift('a_strike_l'); p.mana = 1;
  assert(E.planPlace(s, 0, 0, 12, 4, 0)); // 1 + 10 за дальность = 11: 1 маной и 10 здоровьем
  assert.strictEqual(p.hp, MAX - 10);
  p.hand.unshift('a_strike_l'); p.mana = 0; p.hp = 3;
  assert.strictEqual(E.planPlace(s, 0, 0, 12, 6, 0), false);
});

test('линия созданий: слабый луч гаснет на первом создании, мощный пробивает в мага', () => {
  const s = game();
  const R = s.players[1];
  R.creatures = [{ kind: 'familiar', name: 'Фамильяр', glyph: '', hp: 1, maxHp: 1, statuses: {} },
                 { kind: 'none', name: 'Фамильяр-2', glyph: '', hp: 9, maxHp: 9, statuses: {} }];
  plan(s, 0, 'a_strike_l', 0, 4, H);
  plan(s, 0, 'f_plain', 1, 4, RIGHT);   // мощь 2: 1 по созданию, остаток гаснет
  end(s);
  assert.strictEqual(hp(s, 1), MAX);
  assert.strictEqual(R.creatures.length, 1);
  // мощь 8+: остаток проходит в мага
  const t = game();
  t.players[1].creatures = [{ kind: 'familiar', name: 'Фамильяр', glyph: '', hp: 3, maxHp: 3, statuses: {} }];
  plan(t, 0, 'a_strike_l', 0, 2, H);
  plan(t, 0, 'n_line', 1, 2, H);
  plan(t, 0, 'n_line', 2, 2, H);
  plan(t, 0, 'n_line', 3, 2, H);
  plan(t, 0, 'f_plain', 4, 2, RIGHT);   // узор 5 → мощь 8
  end(t);
  assert.strictEqual(t.players[1].creatures.length, 0);
  assert.strictEqual(hp(t, 1), MAX - (8 - 3));
});

test('самопожертвование: Ледяной страж встаёт первым в линию', () => {
  const s = game();
  s.players[0].creatures = [{ kind: 'familiar', name: 'Фамильяр', glyph: '', hp: 5, maxHp: 5, statuses: {} }];
  plan(s, 0, 'x_iceguard', 1, 4, 2);    // угол S|W: запад — к фокусу, юг открыт
  plan(s, 0, 'n_end', 1, 5, 0);         // закрывает юг
  plan(s, 0, 'f_plain', 0, 4, LEFT);    // связь E — к углу, стреляет влево — в себя
  end(s);
  assert.strictEqual(s.players[0].creatures[0].kind, 'iceguard', lastSpell(s));
  assert.strictEqual(s.players[0].creatures.length, 2);
});

test('голем: пока жив — хозяин в броне; Лёд по голему впереди рассыпает его', () => {
  const s = game();
  s.players[1].creatures = [{ kind: 'golem', name: 'Голем', glyph: '', hp: 10, maxHp: 10, statuses: {} }];
  plan(s, 0, 'a_strike_l', 0, 4, H);
  plan(s, 0, 'f_plain', 1, 4, RIGHT);   // удар 2 − броня 4 → 0
  end(s);
  assert.strictEqual(s.players[1].creatures[0].hp, 10 + 0);
  // проверка рассыпания — через прямой вызов прогноза
  const u = game();
  u.players[1].creatures = [{ kind: 'golem', name: 'Голем', glyph: '', hp: 10, maxHp: 10, statuses: {} }];
  plan(u, 0, 'x_frostbite', 0, 4, 1);   // угол E|S: восток к фокусу, юг открыт
  plan(u, 0, 'n_end', 0, 5, 0);         // закрывает юг (связь вверх)
  plan(u, 0, 'f_plain', 1, 4, RIGHT);   // связь W — к углу, стреляет вправо
  end(u);
  assert.strictEqual(u.players[1].creatures.length, 0, lastSpell(u));
});

test('способности: Ливень мочит обоих; Дикий рост усиливает первое создание', () => {
  const s = game(null, ['elemental', 'druid']);
  s.players[1].creatures = [{ kind: 'familiar', name: 'Фамильяр', glyph: '', hp: 5, maxHp: 5, statuses: {} }];
  s.players[0].mana = 10; s.players[1].mana = 10;
  assert(E.planAbility(s, 0));
  assert(E.planAbility(s, 1));
  assert.strictEqual(E.planAbility(s, 0), false, 'раз за ход');
  end(s);
  assert(s.players[0].statuses.wet, 'Элементалист мокрый');
  assert.strictEqual(s.players[1].creatures[0].hp, 8);
  assert.strictEqual(s.players[1].creatures[0].maxHp, 8);
});

test('Жертва Демонолога: сразу здоровье в ману, отмена возвращает', () => {
  const s = game(null, ['demon', 'druid']);
  const p = s.players[0];
  p.mana = 0;
  assert(E.planAbility(s, 0));
  assert.strictEqual(p.hp, MAX - D.RULES.sacrificeHp);
  assert.strictEqual(p.mana, D.RULES.sacrificeMana);
  assert(E.planUndo(s, 0));
  assert.strictEqual(p.hp, MAX);
  assert.strictEqual(p.mana, 0);
  p.hp = D.RULES.sacrificeHp;
  assert.strictEqual(E.planAbility(s, 0), false, 'нельзя убить себя Жертвой');
});

test('Поворот Арканиста: плетение на поле поворачивается на 90°', () => {
  const s = game(null, ['arcane', 'druid']);
  s.board[E.idx(s, 6, 4)] = { id: 900, cardId: 'n_line', owner: 1, x: 6, y: 4, conns: 5, rot: 0, burnt: false };
  s.players[0].mana = 10;
  assert(E.planAbility(s, 0, { x: 6, y: 4 }));
  end(s);
  assert.strictEqual(E.cell(s, 6, 4).conns, 10);
});

test('Хрономант: Распутывание гасит плетение в конце хода', () => {
  const s = game(null, ['chrono', 'druid']);
  plan(s, 1, 'a_strike_l', 10, 1, 0);
  end(s);
  assert(E.cell(s, 10, 1) && !E.cell(s, 10, 1).burnt);
  s.players[0].mana = 10;
  assert(E.planAbility(s, 0, { x: 10, y: 1 }));
  end(s);
  assert(E.cell(s, 10, 1).burnt);
});

test('Отсрочка: узор заряжается и срабатывает через 2 хода с мощью ×1.5', () => {
  const s = game();
  plan(s, 0, 'x_delaystrike', 0, 4, H);
  plan(s, 0, 'e_earth_l', 1, 4, H);
  plan(s, 0, 'f_plain', 2, 4, RIGHT);   // узор 3, мощь 4 → 6, земля +2 = 8
  end(s);
  assert.strictEqual(hp(s, 1), MAX);
  assert(E.cell(s, 0, 4).charge);
  end(s);
  end(s);
  assert.strictEqual(hp(s, 1), MAX - 8, s.log.map((l) => l.text).join('\n'));
});

test('противоположности гасят друг друга; три стихии сплавляются; два действия — нестабильно', () => {
  const s = game();
  const T = (id, y, conns) => ({ id: y + 1, cardId: id, x: 0, y, conns: conns || 5, owner: 0 });
  let r = E.analyze(s, [T('f_plain', 0, 4), T('x_frostbite', 1), T('e_storm_l', 2), T('e_water_l', 3), T('e_fire_l', 4)]);
  assert.strictEqual(r.element, 'storm+water');
  r = E.analyze(s, [T('f_plain', 0, 4), T('x_frostbite', 1), T('e_storm_l', 2), T('e_water_l', 3)]);
  assert(/Ледяной шторм/.test(r.name), r.name);
  r = E.analyze(s, [T('f_plain', 0, 4), T('a_strike_l', 1), T('a_ward_l', 2)]);
  assert.strictEqual(r.kind, 'unstable');
});

test('Прозрение досрочно возвращает израсходованные заряды', () => {
  const s = game(null, ['chrono', 'druid']);
  const me = s.players[0];
  const g = me.grimoire.find((e) => e.cardId === 'x_delaystrike');
  g.charges = 0;
  me.recharge.push({ cardId: 'x_delaystrike', round: 99 }, { cardId: 'x_delaystrike', round: 99 });
  shoot(s, 0, 'a_insight_l', 4, true);    // мощь 4 → 1 + 1 = 2 заряда
  end(s);
  assert.strictEqual(g.charges, 2, lastSpell(s));
  assert(!me.recharge.some((x) => x.cardId === 'x_delaystrike'));
});

test('заморожен — пропускает планирование; слабый лёд держит, мощный (8+) — статуя', () => {
  let s = game();
  s.players[1].statuses.frozen = 2;
  end(s);                                     // начало хода 2: правый пропускает
  assert(s.plans[1].skip, 'план пропущен');
  plan(s, 0, 'x_frostbite', 0, 4, 1);         // угол E|S, узор из 3 — мощь 4
  plan(s, 0, 'n_end', 0, 5, 0);
  plan(s, 0, 'f_plain', 1, 4, RIGHT);
  end(s);
  assert(!s.players[1].neutralized && /лёд держит/.test(lastSpell(s)), lastSpell(s));

  s = game();
  s.players[1].statuses.frozen = 2;
  end(s);
  plan(s, 0, 'x_frostbite', 0, 4, 1);         // узор из 5 — мощь 8
  plan(s, 0, 'n_line', 0, 5, 0);
  plan(s, 0, 'n_line', 0, 6, 0);
  plan(s, 0, 'n_end', 0, 7, 0);
  plan(s, 0, 'f_plain', 1, 4, RIGHT);
  end(s);
  assert(s.players[1].neutralized, lastSpell(s));
  assert.strictEqual(s.winner, 0);
});


// ---------- Новые школы (v1.0) ----------
// Узор из плетения cardId (прямая, горизонтально) и фокуса: в противника (2 плетения) или в себя (3 плетения)
function shoot(s, pi, cardId, y, toSelf) {
  if (pi === 0) {
    if (toSelf) { plan(s, 0, 'f_plain', 0, y, LEFT); plan(s, 0, cardId, 1, y, H); plan(s, 0, 'n_end', 2, y, 3); }
    else { plan(s, 0, cardId, 0, y, H); plan(s, 0, 'f_plain', 1, y, RIGHT); }
  } else {
    if (toSelf) { plan(s, 1, 'f_plain', 12, y, RIGHT); plan(s, 1, cardId, 11, y, H); plan(s, 1, 'n_end', 10, y, 1); }
    else { plan(s, 1, cardId, 12, y, H); plan(s, 1, 'f_plain', 11, y, LEFT); }
  }
}
const creature = (kind, hpv) => ({ kind, name: E.CREATURES[kind].name, glyph: '', hp: hpv, maxHp: hpv, statuses: {} });
const tileAt = (s, x, y, cardId, owner, conns, burnt) => { const t = { id: 800 + x * 10 + y, cardId, owner, x, y, conns, rot: 0, burnt: !!burnt, ashed: !!burnt }; s.board[E.idx(s, x, y)] = t; return t; };

test('Жизнь: удар лечит замкнувшего; Корни — вязкость', () => {
  const s = game(null, ['druid', 'elemental']);
  s.players[0].hp = 20;
  shoot(s, 0, 'x_thornlash', 4);
  end(s);
  assert.strictEqual(hp(s, 1), MAX - 3, lastSpell(s));
  assert.strictEqual(hp(s, 0), 22);
  const T = (id, y, conns) => ({ id: y + 1, cardId: id, x: 0, y, conns: conns || 5, owner: 0 });
  const r = E.analyze(s, [T('f_plain', 0, 4), T('x_roots', 1), T('a_strike_l', 2)], 0);
  assert.strictEqual(r.name, 'Удар: Корни');
});

test('Пламя бездны: у Демонолога огонь и лёд сплавляются, у других гасят друг друга', () => {
  const s = game(null, ['demon', 'elemental']);
  const T = (id, y, conns) => ({ id: y + 1, cardId: id, x: 0, y, conns: conns || 5, owner: 0 });
  const g = [T('f_plain', 0, 4), T('x_hellfire', 1), T('a_strike_l', 2)];
  assert.strictEqual(E.analyze(s, g, 0).element, 'fire+ice');
  assert.strictEqual(E.analyze(s, g, 1).element, 'pure');
});

test('Сила: мимо брони и гасит на пути вдвое больше', () => {
  const s = game(null, ['arcane', 'druid']);
  s.players[1].statuses.armor = 5;
  tileAt(s, 5, 4, 'n_line', 1, 5); tileAt(s, 6, 4, 'n_line', 1, 5);
  shoot(s, 0, 'a_force_l', 4);
  end(s);
  assert.strictEqual(hp(s, 1), MAX - 2, lastSpell(s));
  assert(E.cell(s, 5, 4).burnt && E.cell(s, 6, 4).burnt, 'мощь 2 гасит 2 плетения');
});

test('Старение: в противника — мимо щита и созданий; в себя — омоложение', () => {
  const s = game(null, ['chrono', 'druid']);
  const R = s.players[1];
  R.shield = 5; R.creatures = [creature('familiar', 9)];
  s.players[0].hp = 20;
  shoot(s, 0, 'a_age_l', 4);
  shoot(s, 0, 'a_age_l', 7, true);
  end(s);
  assert.strictEqual(hp(s, 1), MAX - 2);
  assert.strictEqual(R.shield, 5);
  assert.strictEqual(R.creatures[0].hp, 9);
  assert.strictEqual(hp(s, 0), 26);
});

test('Очарование: создание противника переходит на сторону замкнувшего; нет созданий — минус заряд', () => {
  const s = game(null, ['demon', 'druid']);
  s.players[1].creatures = [creature('wolf', 3)];
  shoot(s, 0, 'a_charm_l', 4);
  end(s);
  assert.strictEqual(s.players[1].creatures.length, 0);
  assert.strictEqual(s.players[0].creatures[0].kind, 'wolf');
  const t = game(null, ['demon', 'druid']);
  const before = t.players[1].grimoire.reduce((a, e) => a + e.charges, 0);
  shoot(t, 0, 'a_charm_l', 4);
  end(t);
  assert.strictEqual(t.players[1].grimoire.reduce((a, e) => a + e.charges, 0), before - 1, lastSpell(t));
});

test('Зеркало отражает удар в противника; Захват крадёт его лечение', () => {
  const s = game(null, ['arcane', 'druid']);
  shoot(s, 0, 'a_mirror_l', 4, true);
  end(s);
  assert(s.players[0].statuses.mirror, 'Зеркало на себе');
  shoot(s, 1, 'a_strike_l', 6);
  end(s);
  assert.strictEqual(hp(s, 0), MAX, lastSpell(s));
  assert.strictEqual(hp(s, 1), MAX - 2, lastSpell(s));

  const t = game(null, ['arcane', 'druid']);
  shoot(t, 0, 'a_mirror_l', 4);
  end(t);
  assert(t.players[1].statuses.snare, 'Захват на противнике');
  t.players[0].hp = 20; t.players[1].hp = 20;
  shoot(t, 1, 'a_heal_l', 6, true);
  end(t);
  assert.strictEqual(hp(t, 0), 24, lastSpell(t));
  assert.strictEqual(hp(t, 1), 20);
});

test('Барьер: неживое создание встаёт первым', () => {
  const s = game(null, ['arcane', 'druid']);
  s.players[0].creatures = [creature('familiar', 3)];
  plan(s, 0, 'f_plain', 0, 4, LEFT);
  plan(s, 0, 'a_barrier_c', 1, 4, 2);
  plan(s, 0, 'n_end', 1, 5, 0);
  end(s);
  const b = s.players[0].creatures[0];
  assert.strictEqual(b.kind, 'barrier', lastSpell(s));
  assert.strictEqual(b.hp, 4 + 2);
});

test('Излом поворачивает луч: вверх — мимо, влево — обратно в стрелявшего', () => {
  const s = game(null, ['arcane', 'druid']);
  tileAt(s, 6, 4, 'p_bend', 1, E.rotateMask(1, UP));
  shoot(s, 0, 'a_strike_l', 4);
  end(s);
  assert.strictEqual(hp(s, 1), MAX, lastSpell(s));
  assert(!E.cell(s, 6, 4).burnt, 'Излом не гаснет от луча');
  const t = game(null, ['arcane', 'druid']);
  tileAt(t, 6, 4, 'p_bend', 1, E.rotateMask(1, LEFT));
  shoot(t, 0, 'a_strike_l', 4);
  end(t);
  assert.strictEqual(hp(t, 0), MAX - 2, lastSpell(t));
});

test('Возврат: луч оживляет выгоревшее плетение и делает его своим', () => {
  const s = game(null, ['chrono', 'druid']);
  tileAt(s, 6, 4, 'n_line', 1, 5, true);
  plan(s, 0, 'a_strike_l', 0, 4, H);
  plan(s, 0, 't_revive_l', 1, 4, H);
  plan(s, 0, 'f_plain', 2, 4, RIGHT);
  end(s);
  const t = E.cell(s, 6, 4);
  assert(!t.burnt && t.owner === 0, lastSpell(s));
});

test('Прорицание: выбрать израсходованное плетение — его заряд возвращается сразу', () => {
  const s = game(null, ['chrono', 'druid']);
  const me = s.players[0];
  const g = me.grimoire.find((e) => e.cardId === 'x_delaystrike');
  g.charges = 0;
  me.recharge.push({ cardId: 'x_delaystrike', round: 99 }, { cardId: 'a_age_l', round: 99 });
  shoot(s, 0, 'a_divine_l', 4, true);
  end(s);
  assert.deepStrictEqual(me.prophecy, ['x_delaystrike', 'a_age_l'], lastSpell(s));
  assert(E.chooseProphecy(s, 0, 0));
  assert.strictEqual(g.charges, 1);
  assert(me.hand.includes('x_delaystrike'));
  assert.strictEqual(me.prophecy, null);
});

test('Предвидение действует в следующий ход', () => {
  const s = game(null, ['chrono', 'druid']);
  plan(s, 0, 'f_plain', 0, 4, LEFT);
  plan(s, 0, 'a_foresee_e', 1, 4, 3);
  end(s);
  assert.strictEqual(s.players[0].statuses.foresight, 1, lastSpell(s));
});

test('Кровь: +2 к мощи, замкнувший платит здоровьем', () => {
  const s = game(null, ['demon', 'druid']);
  plan(s, 0, 'a_strike_l', 0, 4, H);
  plan(s, 0, 'b_pact_l', 1, 4, H);
  plan(s, 0, 'f_plain', 2, 4, RIGHT);
  end(s);
  assert.strictEqual(hp(s, 1), MAX - 6, lastSpell(s));
  assert.strictEqual(hp(s, 0), MAX - D.RULES.pactCost);
});

test('Создания: волчья стая, эхо погибшего, страж грядущего', () => {
  const s = game(null, ['druid', 'elemental']);
  s.players[0].creatures = [creature('wolf', 3), creature('wolf', 3), creature('bear', 7)];
  end(s);
  assert.strictEqual(hp(s, 1), MAX - 6, 'каждый волк бьёт 1 + 2 зверя');

  const t = game(null, ['chrono', 'druid']);
  t.players[0].fallen = ['wolf'];
  plan(t, 0, 'f_plain', 0, 4, LEFT);
  plan(t, 0, 'x_echo', 1, 4, 2);
  plan(t, 0, 'n_end', 1, 5, 0);
  end(t);
  assert.strictEqual(t.players[0].creatures[0].kind, 'wolf', lastSpell(t));

  const u = game(null, ['chrono', 'druid']);
  plan(u, 0, 'f_plain', 0, 4, LEFT);
  plan(u, 0, 'x_future', 1, 4, 2);
  plan(u, 0, 'n_end', 1, 5, 0);
  end(u); end(u); end(u);
  assert.strictEqual(u.players[0].creatures[0] && u.players[0].creatures[0].kind, 'future', u.log.map((l) => l.text).join('\n'));
});

test('ИИ планирует и доигрывает партии', () => {
  for (const [a, b] of [['elemental:aggro', 'druid:balance'], ['chrono:control', 'arcane:control'], ['demon:control', 'druid:aggro']]) {
    const ca = D.PRESET_GRIMOIRES[a].cls, cb = D.PRESET_GRIMOIRES[b].cls;
    const s = E.createGame({ grimoires: [D.PRESET_GRIMOIRES[a].entries, D.PRESET_GRIMOIRES[b].entries], players: [{ name: 'a', cls: ca }, { name: 'b', cls: cb }], seed: 7 });
    let n = 0;
    const fast = { noise: 0, budgetMs: 150, samples: 1, predictMs: 40, lookahead: 1, lookMs: 30 };
    while (!s.over && n++ < 60) for (const pi of [0, 1]) if (!s.plans[pi].ready && !s.plans[pi].skip) { AI.planTurn(s, pi, fast); E.planReady(s, pi); }
    assert(s.over, 'партия завершилась');
  }
});

console.log(`\n${passed} passed`);
