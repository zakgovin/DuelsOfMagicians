// Запуск: node tests/engine.test.js
'use strict';
const assert = require('assert');
const D = require('../js/cards.js');
const E = require('../js/engine.js');
const AI = require('../js/ai.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.log('  ✗ ' + name); console.log(e); process.exitCode = 1; }
}

// Поле 9×13 (вертикаль × горизонталь): игрок 0 снизу (ряд 8 — его ближний), игрок 1 сверху (ряд 0).
function game(options) {
  return E.createGame({
    decks: [D.PRESET_DECKS.pyro.cards, D.PRESET_DECKS.cryo.cards],
    players: [{ name: 'Низ' }, { name: 'Верх' }], options, seed: 42, first: 0,
  });
}
function give(s, ids) { s.players[s.current].hand = ids.slice(); s.players[s.current].mana = 99; }
function place(s, cardId, x, y, rot) {
  give(s, [cardId]);
  const ok = E.applyMove(s, { type: 'place', handIndex: 0, x, y, rot: rot || 0 });
  assert(ok, `ход допустим: ${cardId} @${x},${y} r${rot}`);
}
function pass(s) { E.applyMove(s, { type: 'pass' }); }
const hp = (s, i) => s.players[i].hp;
const MAX = D.RULES.maxHp;
// Повороты фокуса (END, связь N): rot 0 → стреляет вниз, rot 2 → вверх, rot 1 → влево, rot 3 → вправо
const UP = 2, DOWN = 0;

console.log('Engine v0.2');

test('готовые колоды полные, лимит копий соблюдён, карты существуют', () => {
  for (const [k, p] of Object.entries(D.PRESET_DECKS)) {
    assert.strictEqual(p.cards.length, D.RULES.deckSize, k);
    const n = {};
    p.cards.forEach((id) => { assert(D.CARD_BY_ID[id], id); n[id] = (n[id] || 0) + 1; });
    assert(Math.max(...Object.values(n)) <= D.RULES.maxCopies, k);
  }
});

test('доплата: 3 ряда бесплатно, дальше каждый ряд +1', () => {
  const s = game();
  assert.deepStrictEqual([8, 6, 5, 4, 3, 0].map((y) => E.zoneSurcharge(s, 0, y)), [0, 0, 1, 2, 3, 6]);
  assert.deepStrictEqual([0, 2, 3, 4, 5, 8].map((y) => E.zoneSurcharge(s, 1, y)), [0, 0, 1, 2, 3, 6]);
  assert.strictEqual(E.placeCost(s, 0, 'a_strike_l', 0).total, 7);
});

test('фокус стреляет в сторону, противоположную связи', () => {
  assert.strictEqual(E.focusDir(E.rotateMask(1, DOWN)).arrow, '↓');
  assert.strictEqual(E.focusDir(E.rotateMask(1, UP)).arrow, '↑');
});

test('удар с фокусом вверх попадает в верхнего мага', () => {
  const s = game();
  place(s, 'a_strike_l', 5, 8, 0); // связь вниз упирается в край, вверх открыта
  pass(s);
  place(s, 'f_plain', 5, 7, UP);   // замыкает узор из 2 плетений, мощь 2
  assert.strictEqual(hp(s, 1), MAX - 2);
  assert.strictEqual(hp(s, 0), MAX);
});

test('важно направление, а не кто сплёл: верхний маг бьёт сам себя', () => {
  const s = game();
  pass(s); // ходит верхний
  place(s, 'a_strike_c', 0, 1, 3); // угол N|W: запад упирается в край
  assert.strictEqual(E.cell(s, 0, 1).conns, 9);
  pass(s);
  place(s, 'f_plain', 0, 0, UP); // стрелка вверх — в верхнего, хотя сплёл он сам
  assert.strictEqual(hp(s, 1), MAX - 2);
});

test('сплав Огонь + Земля = Магма: урон и сожжённые плетения на траектории', () => {
  const s = game();
  place(s, 'e_earth_l', 8, 0, 0);     // чужое плетение на траектории (связь вверх в край, вниз открыта)
  pass(s);
  place(s, 'x_firestrike', 6, 8, 0);  // удар+огонь, вниз в край
  pass(s);
  place(s, 'e_earth_c', 6, 7, 2);     // угол S+W → связь вниз к удару и влево
  pass(s);
  // угол: rot2 даёт S|W. Замыкаем влево фокусом, смотрящим вверх? Фокус должен быть концом: ставим на (5,6) со связью E (rot 1 → W? проверяем ниже)
  const rotE = [0, 1, 2, 3].find((r) => E.rotateMask(1, r) === 2);
  const s2 = E.clone(s);
  place(s2, 'f_plain', 5, 7, rotE); // связь вправо → стреляет влево, мимо
  const last = s2.log.filter((l) => l.kind === 'spell').pop().text;
  assert(/Магма/.test(last), last);
  assert(/улетает за край/.test(last), last);
  assert.strictEqual(hp(s2, 1), MAX);
});

test('Магма вверх сжигает плетения на своём пути и бьёт мага', () => {
  const s = game();
  place(s, 'e_earth_l', 4, 1, 0);       // посторонний узор на пути (N+S)
  pass(s);
  place(s, 'x_firestrike', 4, 8, 0);    // N+S, низ в край
  pass(s);
  place(s, 'e_earth_l', 4, 7, 0);       // N+S
  pass(s);
  place(s, 'f_plain', 4, 6, UP);        // узор 3: удар, огонь, земля, фокус вверх
  // мощь 4 + 2 = 6 урона, и горение тикает в начале хода верхнего
  assert.strictEqual(hp(s, 1), MAX - 7);
  assert.strictEqual(E.cell(s, 4, 1), null, 'плетение на пути сожжено');
  assert(s.players[1].statuses.burn, 'горение');
});

test('два разных действия — нестабильный узор взрывается без урона', () => {
  const s = game();
  place(s, 'e_fire_l', 9, 5, 1);        // посторонний сосед (E+W)
  pass(s);
  place(s, 'a_strike_l', 9, 8, 0);
  pass(s);
  place(s, 'a_ward_l', 9, 7, 0);
  pass(s);
  place(s, 'f_plain', 9, 6, UP);
  assert.strictEqual(hp(s, 1), MAX);
  assert.strictEqual(E.cell(s, 9, 8), null);
  assert.strictEqual(E.cell(s, 9, 5), null, 'сосед снесён взрывом');
  assert(/взрывается/.test(s.log.filter((l) => l.kind === 'spell').pop().text));
});

test('молния по мокрому — удвоение и оглушение', () => {
  const s = game();
  s.players[1].statuses.wet = 3;
  place(s, 'x_shock', 2, 8, 0);   // угол N+E: вниз — глухо (край), вправо открыто
  pass(s);
  const rotW = [0, 1, 2, 3].find((r) => E.rotateMask(1, r) === 8);
  place(s, 'f_plain', 3, 8, rotW); // фокус со связью влево — стреляет вправо: мимо
  // поэтому проверим отдельный узор вверх
  const t = game();
  t.players[1].statuses.wet = 3;
  place(t, 'x_shock', 2, 8, 3);   // угол, повернутый так, чтобы связи были N и W? проверяем через маску
  assert.strictEqual(E.rotateMask(3, 3), 9); // N|W
  pass(t);
  const rotE = [0, 1, 2, 3].find((r) => E.rotateMask(1, r) === 2);
  place(t, 'n_line', 1, 8, 1);    // E+W: связь влево — в «Нить» слева? ставим конец
  pass(t);
  place(t, 'f_plain', 0, 8, rotE); // связь вправо: стреляет влево — мимо; нужен фокус вверх
  // Узор уже замкнут, но фокус смотрел влево — молния не попала
  assert.strictEqual(hp(t, 1), MAX);
  // Правильный вариант: фокус над шоковым узлом
  const u = game();
  u.players[1].statuses.wet = 3;
  place(u, 'x_shock', 2, 8, 3);    // N|W
  pass(u);
  place(u, 'f_plain', 2, 7, UP);   // сверху, стреляет вверх
  pass(u);
  place(u, 'f_plain', 1, 8, rotE); // слева замыкает связь W, стреляет влево (второй луч мимо)
  // узор 3 → мощь 4, два фокуса → по 2; молния +1 = 3, по мокрому ×2 = 6
  assert.strictEqual(hp(u, 1), MAX - 6);
  assert(u.players[1].statuses.stun || u.current === 0);
});

test('Оковы замораживают, повторные Оковы превращают в статую', () => {
  const s = game();
  const okovy = () => {
    place(s, 'e_ice_l', 11, 8, 0);
    pass(s);
    place(s, 'e_water_l', 11, 7, 0);
    pass(s);
    place(s, 'f_plain', 11, 6, UP);
  };
  okovy();
  // верхний заморожен — его ход пропущен, снова ходит нижний
  assert.strictEqual(s.current, 0);
  assert(!s.players[1].neutralized);
  // переносим заморозку вручную (она снята пропуском хода) и бьём снова в другом столбце
  s.players[1].statuses.frozen = 1;
  place(s, 'e_ice_l', 12, 8, 0);
  pass(s);
  s.players[1].statuses.frozen = 1;
  place(s, 'e_water_l', 12, 7, 0);
  s.players[1].statuses.frozen = 1;
  pass(s);
  s.players[1].statuses.frozen = 1;
  place(s, 'f_plain', 12, 6, UP);
  assert(s.players[1].neutralized);
  assert.strictEqual(s.winner, 0);
});

test('сбросов нет: ход «сброс» отклоняется и не предлагается', () => {
  const s = game();
  assert.strictEqual(E.applyMove(s, { type: 'discard', handIndex: 0 }), false);
  assert(E.legalMoves(s).every((m) => m.type !== 'discard'));
});

test('прогноз не меняет состояние', () => {
  const s = game();
  place(s, 'a_strike_l', 5, 8, 0);
  const before = JSON.stringify(s);
  const g = E.groupOf(s, E.cell(s, 5, 8));
  const fc = E.forecast(s, g);
  assert.strictEqual(fc.r.kind, 'fizzle');
  assert.strictEqual(JSON.stringify(s), before);
});

test('режим очистки освобождает ячейки', () => {
  const s = game({ burnMode: 'clear' });
  place(s, 'a_strike_l', 5, 8, 0);
  pass(s);
  place(s, 'f_plain', 5, 7, UP);
  assert.strictEqual(E.cell(s, 5, 8), null);
});

// Детерминированный «случайный» игрок
function randomBot(seed) {
  let x = seed;
  const r = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
  return (s) => { const ms = E.legalMoves(s).filter((m) => m.type === 'place'); return ms.length ? ms[Math.floor(r() * ms.length)] : { type: 'pass' }; };
}

test('ИИ против ИИ: партии завершаются', () => {
  const keys = Object.keys(D.PRESET_DECKS);
  for (let i = 0; i < 2; i++) {
    const s = E.createGame({ decks: [D.PRESET_DECKS[keys[i]].cards, D.PRESET_DECKS[keys[i + 2]].cards], players: [{ name: 'a' }, { name: 'b' }], seed: 100 + i });
    let n = 0;
    while (!s.over && n++ < 400) E.applyMove(s, AI.chooseMove(s, { noise: 0 }));
    assert(s.over);
  }
});

test('ИИ не проигрывает случайному игроку и чаще побеждает', () => {
  let wins = 0, losses = 0;
  const keys = Object.keys(D.PRESET_DECKS);
  for (let i = 0; i < 4; i++) {
    const s = E.createGame({ decks: [D.PRESET_DECKS[keys[i]].cards, D.PRESET_DECKS.pyro.cards], players: [{ name: 'ai' }, { name: 'rnd' }], seed: 7 + i * 31 });
    const rnd = randomBot(i + 1);
    let n = 0;
    while (!s.over && n++ < 400) E.applyMove(s, s.current === 0 ? AI.chooseMove(s, { noise: 0 }) : rnd(s));
    if (s.winner === 0) wins++; else if (s.winner === 1) losses++;
  }
  console.log(`     побед ${wins} из 4, поражений ${losses}`);
  assert.strictEqual(losses, 0);
  assert(wins >= 2);
});

console.log(`\n${passed} passed`);
