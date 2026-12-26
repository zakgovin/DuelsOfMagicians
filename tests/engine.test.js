// Запуск: node tests/engine.test.js
// v2: плетения без поворотов и связей; узор — соседние плетения; Фокус запускает; время каста.
'use strict';
const assert = require('assert');
const D = require('../js/cards.js');
// Тесты проверяют механику; множитель урона Удара фиксируем = 1
D.RULES.strikeMul = 1;
const E = require('../js/engine.js');
const AI = require('../js/ai.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.log('  ✗ ' + name); console.log(e); process.exitCode = 1; }
}
const MAX = D.RULES.maxHp;
const TIME = D.RULES.timePerTurn;
const ALL = D.CARDS.filter((c) => !D.ALWAYS.includes(c.id)).map((c) => c.id);
function game() {
  // в тестах у обоих — все плетения школы
  return E.createGame({ grimoires: [ALL, ALL], players: [{ name: 'Лев', cls: 'elemental' }, { name: 'Прав', cls: 'elemental' }], seed: 42, first: 0 });
}
// Запланировать, не упираясь в ману и время хода (тесты проверяют эффекты)
function plan(s, pi, cardId, x, y) {
  s.players[pi].mana = 99;
  D.RULES.timePerTurn = 99;
  const ok = E.planPlace(s, pi, cardId, x, y);
  D.RULES.timePerTurn = TIME;
  assert(ok, `план допустим: ${cardId} @${x},${y}`);
}
function end(s) { for (const pi of [0, 1]) if (!s.plans[pi].ready) E.planReady(s, pi); }
const hp = (s, i) => s.players[i].hp;
const lastSpell = (s) => (s.log.filter((l) => l.kind === 'spell').pop() || {}).text || '';
const creature = (kind, hpv) => ({ kind, name: E.CREATURE_BASES[kind].name, glyph: '', hp: hpv, maxHp: hpv, atk: 0, noFade: true, statuses: {} });

console.log('Engine v2');

test('готовые гримуары в бюджете нитей и видов', () => {
  for (const [k, g] of Object.entries(D.PRESET_GRIMOIRES)) assert.strictEqual(D.grimoireError(g.ids, g.cls), null, k);
  assert(D.grimoireError(['a_strike', 'a_strike'], 'elemental'), 'вид не повторяется');
  assert(D.grimoireError(['focus'], 'elemental'), 'Фокус всегда есть и в гримуар не берётся');
});

test('узор — соседние по сторонам плетения; по диагонали не соединяются', () => {
  const s = game();
  plan(s, 0, 'a_strike', 5, 4); plan(s, 0, 'link', 6, 4); plan(s, 0, 'link', 7, 5);
  end(s);
  assert.strictEqual(E.groupAt(s, 5, 4).length, 2);
  assert.strictEqual(E.groupAt(s, 7, 5).length, 1);
});

test('узор без Фокуса — заготовка; с Фокусом срабатывает в конце хода, Удар летит в противника', () => {
  const s = game();
  plan(s, 0, 'a_strike', 1, 4);
  end(s);
  assert.strictEqual(hp(s, 1), MAX, 'без Фокуса ничего не происходит');
  assert(!E.cell(s, 1, 4).burnt);
  plan(s, 0, 'focus', 2, 4);
  assert.strictEqual(hp(s, 1), MAX, 'до конца хода ничего не происходит');
  end(s);
  assert.strictEqual(hp(s, 1), MAX - 2, lastSpell(s));   // узор 2 → мощь 2
  assert(E.cell(s, 1, 4).burnt && E.cell(s, 2, 4).burnt, 'узор выгорел');
});

test('полезное заклинание летит в запускающего: Щит на себя', () => {
  const s = game();
  plan(s, 1, 'a_ward', 11, 2); plan(s, 1, 'focus', 10, 2);
  end(s);
  assert.strictEqual(s.players[1].shield, 1, lastSpell(s));   // +2, к началу следующего хода — половина
});

test('время каста ограничивает, сколько плетений можно выложить за ход', () => {
  const s = game();
  s.players[0].mana = 99;
  assert.strictEqual(E.timeLeft(s, 0), TIME);
  assert(E.planPlace(s, 0, 'a_summon', 0, 0));       // время 2
  assert(E.planPlace(s, 0, 'a_strike', 0, 2));       // 1
  assert.strictEqual(E.timeLeft(s, 0), TIME - 3);
  if (TIME === 3) assert(!E.planPlace(s, 0, 'link', 0, 6), 'время кончилось');
  assert(E.planUndo(s, 0));
  assert.strictEqual(E.timeLeft(s, 0), TIME - 2);
});

test('мана — единый запас на бой: тратится на плетение и дальность, по ходам не восполняется', () => {
  const s = game();
  const p = s.players[0];
  assert.strictEqual(p.mana, D.RULES.startMana);
  assert(E.planPlace(s, 0, 'a_strike', 1, 4));      // 1 маны
  end(s);
  assert.strictEqual(p.mana, D.RULES.startMana - 1, 'прироста нет');
  p.mana = 1;
  assert(E.planPlace(s, 0, 'link', 12, 4));          // 1 + 10 за дальность: 1 маной и 10 здоровьем
  assert.strictEqual(p.hp, MAX - 10);
});

test('модификаторы: Жар — горение; противоположные гасят друг друга', () => {
  const s = game();
  plan(s, 0, 'a_strike', 0, 4); plan(s, 0, 'm_heat', 1, 4); plan(s, 0, 'focus', 2, 4);
  end(s);
  assert(s.players[1].statuses.burn, lastSpell(s));
  const T = (id, x) => ({ id: 100 + x, cardId: id, owner: 0, x, y: 0 });
  const r = E.analyze(s, [T('a_strike', 0), T('m_heat', 1), T('m_cold', 2), T('focus', 3)], 0);
  assert.deepStrictEqual(r.modIds, []);
  assert.strictEqual(r.cancelled.length, 1);
});

test('Ледяная глыба (вода + холод) сразу замораживает; заморожен — пропускает ход', () => {
  const s = game();
  plan(s, 0, 'a_strike', 0, 4); plan(s, 0, 'e_water', 1, 4); plan(s, 0, 'm_cold', 2, 4); plan(s, 0, 'focus', 3, 4);
  end(s);
  assert(/Ледяная глыба/.test(lastSpell(s)), lastSpell(s));
  assert(s.players[1].statuses.frozen, lastSpell(s));
  assert(s.plans[1].skip, 'пропуск хода');
});

test('Молния по мокрому — вдвое и оглушение', () => {
  const s = game();
  s.players[1].statuses.wet = 3;
  plan(s, 0, 'a_strike', 0, 4); plan(s, 0, 'e_air', 1, 4); plan(s, 0, 'm_haste', 2, 4); plan(s, 0, 'focus', 3, 4);
  end(s);
  assert.strictEqual(hp(s, 1), MAX - 12, lastSpell(s));   // мощь 6 → ×2
  assert(s.plans[1].skip, 'оглушён');
});

test('Камень — мимо щита; Рост — +2 к мощи', () => {
  const s = game();
  s.players[1].shield = 10;
  plan(s, 0, 'a_strike', 0, 4); plan(s, 0, 'e_stone', 1, 4); plan(s, 0, 'focus', 2, 4);
  end(s);
  assert.strictEqual(hp(s, 1), MAX - 6, lastSpell(s));   // мощь 4 + 2 за камень
  assert.strictEqual(s.players[1].shield, 5, 'щит не тронут, к началу хода — половина');
  const T = (id, x) => ({ id: 100 + x, cardId: id, owner: 0, x, y: 0 });
  assert.strictEqual(E.analyze(s, [T('a_strike', 0), T('m_grow', 1), T('focus', 2)], 0).P, 4 + 2);
});

test('линия созданий: слабый удар гаснет на создании; Ускорение пробивает', () => {
  const s = game();
  s.players[1].creatures = [creature('familiar', 1)];
  plan(s, 0, 'a_strike', 1, 4); plan(s, 0, 'focus', 2, 4);
  end(s);
  assert.strictEqual(hp(s, 1), MAX);
  const t = game();
  t.players[1].creatures = [creature('familiar', 1)];
  plan(t, 0, 'a_strike', 1, 4); plan(t, 0, 'm_haste', 2, 4); plan(t, 0, 'focus', 3, 4);
  end(t);
  assert.strictEqual(hp(t, 1), MAX - 3, lastSpell(t));   // 4 урона: 1 созданию, 3 магу
});

test('Призыв: элемент решает, кто придёт; Холод без элемента — ледяной дух, встаёт первым', () => {
  const s = game();
  s.players[0].creatures = [creature('familiar', 3)];
  plan(s, 0, 'a_summon', 0, 4); plan(s, 0, 'm_cold', 1, 4); plan(s, 0, 'focus', 2, 4);
  end(s);
  assert.strictEqual(s.players[0].creatures[0].kind, 'icespirit', lastSpell(s));
  const t = game();
  plan(t, 0, 'a_summon', 0, 4); plan(t, 0, 'e_water', 1, 4); plan(t, 0, 'focus', 2, 4);
  end(t);
  assert.strictEqual(t.players[0].creatures[0].name, 'Ундина', lastSpell(t));
});

test('Призыв + Жар + Рост — Ифрит; модификаторы меняют создание от базового', () => {
  const s = game();
  plan(s, 0, 'a_summon', 0, 4); plan(s, 0, 'm_heat', 1, 4); plan(s, 0, 'm_grow', 2, 4); plan(s, 0, 'focus', 3, 4);
  end(s);
  const c = s.players[0].creatures[0];
  assert.strictEqual(c.name, 'Ифрит', lastSpell(s));
  assert.strictEqual(c.maxHp, Math.ceil((D.RULES.power(4) + 2) * D.RULES.summonMul) * 2);   // мощь 8, рост — ×2
  assert.strictEqual(c.atk, 2);
  const t = game();
  plan(t, 0, 'a_summon', 0, 4); plan(t, 0, 'e_stone', 1, 4); plan(t, 0, 'm_haste', 2, 4); plan(t, 0, 'focus', 3, 4);
  end(t);
  const g = t.players[0].creatures[0];
  assert.strictEqual(g.name, 'Быстрый голем', lastSpell(t));
  assert(g.double);
});

test('смешанные создания: два элемента поровну — новое существо со свойствами обоих', () => {
  const T = (ids) => ids.map((id, x) => ({ id: 100 + x, cardId: id, owner: 0, x, y: 0 }));
  const make = (...ids) => { const r = E.analyze(game(), T(['a_summon', ...ids, 'focus']), 0); return E.makeCreature(r, 4); };
  const ash = make('e_stone', 'e_air', 'm_heat');
  assert.strictEqual(ash.name, 'Пепельная буря');
  assert(ash.burn && ash.shield && ash.wetBonus, 'свойства вихря и голема');
  assert.strictEqual(ash.maxHp, 4 * D.RULES.summonMul + 4, 'бонус камня не пропал');
  // порядок выкладки не влияет
  assert.strictEqual(make('e_air', 'e_stone', 'm_heat').name, ash.name);
  // одного элемента больше — вид его, но свойства второго остаются
  const g = make('e_stone', 'e_stone', 'e_water');
  assert.strictEqual(g.name, 'Голем');
  assert(g.wet && g.shield);
  assert.strictEqual(make('e_stone', 'e_air', 'e_water').kind, 'chimera');
  // у каждой пары элементов есть имя
  const el = ['e_water', 'e_stone', 'e_air', 'e_metal'];
  for (const a of el) for (const b of el) if (a !== b) for (const m of [[], ['m_heat'], ['m_cold'], ['m_grow'], ['m_heat', 'm_grow']]) assert(make(a, b, ...m).name, a + b + m);
});

test('создание прикрывает мага от всех эффектов: ни одно сочетание Призыва не пропускает статус', () => {
  const el = ['e_water', 'e_stone', 'e_air', 'e_metal'], mods = ['m_heat', 'm_cold', 'm_haste', 'm_slow', 'm_grow', 'm_shrink'];
  const hits = [['a_strike', 'm_cold'], ['a_strike', 'e_water', 'm_cold'], ['m_cold'], ['a_strike', 'm_slow'], ['a_strike', 'm_heat'], ['a_strike', 'e_water']];
  for (const a of el) for (const b of el) for (const m of mods) for (const h of hits) {
    const s = E.createGame({ grimoires: [ALL, ALL], players: [{ name: 'A', cls: 'elemental' }, { name: 'B', cls: 'elemental' }], seed: 1, first: 0 });
    const put = (o, ids, y) => ids.forEach((id, i) => { const x = o ? 12 - i : i; s.board[y * 13 + x] = { id: s.nextTileId++, cardId: id, owner: o, x, y, burnt: false }; });
    put(0, ['a_summon', a, ...(b === a ? [] : [b]), m, 'focus'], 4); end(s);
    const me = s.players[0];
    assert(me.creatures.length === 1 && !Object.keys(me.statuses).length && me.hp === MAX, 'призыв не вредит хозяину');
    me.creatures[0].statuses.wet = 2;
    put(1, [...h, 'focus'], 7); end(s);
    assert.deepStrictEqual(me.statuses, {}, `${a}+${b}+${m} против ${h}: ${lastSpell(s)}`);
    assert.strictEqual(me.hp, MAX);
  }
});

test('каменное создание не рассыпается от чар, а получает лишний урон; новое не тает сразу', () => {
  const s = game();
  plan(s, 0, 'a_summon', 0, 4); plan(s, 0, 'e_stone', 1, 4); plan(s, 0, 'focus', 2, 4);
  end(s);
  const c = s.players[0].creatures[0];
  assert.strictEqual(c.hp, c.maxHp, 'в первый ход не тает');
  plan(s, 1, 'm_cold', 12, 6); plan(s, 1, 'focus', 11, 6);
  end(s);
  assert(s.players[0].creatures.includes(c), lastSpell(s));
  assert.strictEqual(c.hp, c.maxHp - 1);
});

test('луч гасит чужие плетения на пути; погашенный Фокус не даёт узору сработать', () => {
  const s = game();
  // у игрока 0 инициатива: его узор мощью 6 (гасит 3) срабатывает первым
  plan(s, 0, 'a_strike', 1, 4); plan(s, 0, 'link', 1, 3); plan(s, 0, 'link', 2, 3); plan(s, 0, 'focus', 2, 4);
  plan(s, 1, 'focus', 9, 4); plan(s, 1, 'a_strike', 10, 4);
  end(s);
  assert(E.cell(s, 9, 4).burnt, 'Фокус противника погашен лучом');
  assert.strictEqual(hp(s, 0), MAX, 'узор противника не сработал');
});

test('чужой Фокус в заготовке: узор запускает тот, чьих новых плетений в нём больше', () => {
  const s = game();
  plan(s, 1, 'a_strike', 6, 4); plan(s, 1, 'link', 7, 4);
  end(s);
  plan(s, 0, 'focus', 5, 4);
  end(s);
  assert.strictEqual(hp(s, 1), MAX - 4, lastSpell(s));   // удар заготовки противника — в него же
});

test('два действия — узор нестабилен и взрывается', () => {
  const s = game();
  plan(s, 0, 'a_strike', 4, 4); plan(s, 0, 'a_ward', 5, 4); plan(s, 0, 'focus', 6, 4);
  end(s);
  assert(!E.cell(s, 4, 4) && !E.cell(s, 5, 4), lastSpell(s));
});

test('столкновение: обе выкладки в одной клетке сгорают', () => {
  const s = game();
  plan(s, 0, 'link', 6, 4); plan(s, 1, 'link', 6, 4);
  end(s);
  assert(E.cell(s, 6, 4).burnt);
});

test('Замедление: в следующий ход у цели на 1 время меньше', () => {
  const s = game();
  plan(s, 0, 'a_strike', 1, 4); plan(s, 0, 'm_slow', 2, 4); plan(s, 0, 'focus', 3, 4);
  end(s);
  assert.strictEqual(E.timeLeft(s, 1), TIME - 1, lastSpell(s));
});

test('истощение после 12-го хода', () => {
  const s = game();
  s.round = D.RULES.fatigueStart;
  end(s);
  assert.strictEqual(hp(s, 0), MAX - 1);
  end(s);
  assert.strictEqual(hp(s, 0), MAX - 3);
});

test('Ливень мочит обоих', () => {
  const s = game();
  s.players[0].mana = 10;
  assert(E.planAbility(s, 0));
  end(s);
  assert(s.players[0].statuses.wet && s.players[1].statuses.wet);
});

test('ИИ планирует и доигрывает партии', () => {
  for (const [a, b] of [['elemental:aggro', 'elemental:control'], ['elemental:balance', 'elemental:aggro']]) {
    const s = E.createGame({ grimoires: [D.PRESET_GRIMOIRES[a].ids, D.PRESET_GRIMOIRES[b].ids], players: [{ name: 'a', cls: 'elemental' }, { name: 'b', cls: 'elemental' }], seed: 7 });
    const fast = { noise: 0, budgetMs: 120, samples: 1, predictMs: 30, lookahead: 0 };
    let n = 0;
    while (!s.over && n++ < 40) for (const pi of [0, 1]) if (!s.plans[pi].ready && !s.over) { AI.planTurn(s, pi, fast); E.planReady(s, pi); }
    assert(s.over, 'партия завершилась');
  }
});

console.log(`\n${passed} passed`);
