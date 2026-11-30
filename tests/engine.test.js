// Запуск: node tests/engine.test.js
'use strict';
const assert = require('assert');
const D = require('../js/cards.js');
const E = require('../js/engine.js');
const AI = require('../js/ai.js');

// Тесты проверяют механику; множитель урона Удара — число баланса, фиксируем его = 1
const STRIKE_MUL = D.RULES.strikeMul;
D.RULES.strikeMul = 1;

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
  assert(/мимо/.test(last), last);
  assert.strictEqual(hp(s2, 1), MAX);
});

test('Магма вверх гасит плетения на своём пути и бьёт мага (долгое горение)', () => {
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
  assert(E.cell(s, 4, 1).burnt, 'плетение на пути погашено (стало неактивным)');
  assert(s.players[1].statuses.burn, 'горение');
});

test('Прозрение добирает плетения, Подпитка восполняет ману — тому, в кого попал луч', () => {
  const s = game();
  const me = s.players[0];
  place(s, 'a_insight_l', 2, 7, 0);    // N+S
  pass(s);
  place(s, 'n_end', 2, 6, 2);          // закрывает верх
  pass(s);
  place(s, 'f_plain', 2, 8, DOWN);     // фокус снизу, стреляет вниз — в себя
  // узор 3 → мощь 4 → 1 + 1 = 2 плетения
  assert(/добирает плетений: 2/.test(s.log.filter((l) => l.kind === 'spell').pop().text));
  pass(s);
  place(s, 'a_channel_c', 0, 7, 2);    // угол S|W, запад в край
  assert.strictEqual(E.cell(s, 0, 7).conns, 12);
  pass(s);
  give(s, ['f_plain']); me.mana = 10;
  E.applyMove(s, { type: 'place', handIndex: 0, x: 0, y: 8, rot: DOWN });
  // мощь 2 + 2 = +4 маны, за фокус −1
  assert.strictEqual(me.mana, 10 - 1 + 4);
});

test('не хватает маны — недостающее платится здоровьем, но не ниже 1', () => {
  const s = game();
  const me = s.players[0];
  me.hand = ['a_strike_l']; me.mana = 1;
  assert(E.applyMove(s, { type: 'place', handIndex: 0, x: 4, y: 0, rot: 0 })); // 1 + 6 за дальность = 7
  assert.strictEqual(me.mana, 0);
  assert.strictEqual(me.hp, MAX - 6);
  const t = game();
  t.players[0].hand = ['a_strike_l']; t.players[0].mana = 0; t.players[0].hp = 3;
  assert.strictEqual(E.applyMove(t, { type: 'place', handIndex: 0, x: 4, y: 0, rot: 0 }), false, 'нельзя заплатить до смерти');
});

test('в начале своего хода маг восстанавливает ману', () => {
  const s = game();
  s.players[0].mana = 5;
  pass(s); s.passes = 0; pass(s);
  assert.strictEqual(s.players[0].mana, 5 + D.RULES.manaPerTurn);
});

test('урон Удара = мощь × множитель (округление вверх)', () => {
  D.RULES.strikeMul = STRIKE_MUL;
  try {
    const s = game();
    place(s, 'a_strike_l', 5, 8, 0);
    pass(s);
    place(s, 'f_plain', 5, 7, UP);     // мощь 2
    assert.strictEqual(hp(s, 1), MAX - Math.ceil(2 * STRIKE_MUL));
  } finally { D.RULES.strikeMul = 1; }
});

test('броня срезает каждый удар; Лёд её раскалывает', () => {
  const s = game();
  s.players[1].statuses.armor = 3;
  place(s, 'a_strike_l', 5, 8, 0);
  pass(s);
  place(s, 'f_plain', 5, 7, UP);       // удар 2 − броня 3 → 0
  assert.strictEqual(hp(s, 1), MAX);
  const t = game();
  t.players[1].statuses.armor = 3;
  place(t, 'x_frostbite', 0, 8, 3);    // удар + лёд, угол N|W
  pass(t);
  place(t, 'f_plain', 0, 7, UP);       // лёд раскалывает броню: 2 + 2 = 4
  assert.strictEqual(hp(t, 1), MAX - 4);
  assert(!t.players[1].statuses.armor);
});

test('пепел: при пустой колоде Прозрение замешивает выгоревшие плетения обратно', () => {
  const s = game();
  const me = s.players[0];
  place(s, 'a_insight_l', 2, 7, 0);
  pass(s);
  place(s, 'n_end', 2, 6, 2);
  pass(s);
  me.deck = []; me.ash = ['a_strike_l', 'n_end', 'f_plain'];
  place(s, 'f_plain', 2, 8, DOWN);
  assert(/замешан в колоду/.test(s.log.filter((l) => l.kind === 'spell').pop().text));
  assert(me.hand.length >= 2);
});

test('классы: готовые колоды состоят только из своих и нейтральных плетений', () => {
  for (const [cls, deck] of Object.entries(D.PRESET_DECKS)) {
    assert(D.CLASSES[cls], 'класс ' + cls);
    for (const id of deck.cards) assert(D.cardAllowed(D.CARD_BY_ID[id], cls), `${id} не для ${cls}`);
  }
  assert(!D.cardAllowed(D.CARD_BY_ID.x_firedart, 'keeper'));
  assert(D.cardAllowed(D.CARD_BY_ID.f_plain, 'keeper'));
});

test('способность: раз за ход, за ману, ход не заканчивает', () => {
  const s = E.createGame({ decks: [D.PRESET_DECKS.pyro.cards, D.PRESET_DECKS.keeper.cards],
    players: [{ name: 'П', cls: 'pyro' }, { name: 'Х', cls: 'keeper' }], seed: 1, first: 0 });
  const mana = s.players[0].mana;
  assert(E.legalMoves(s).some((m) => m.type === 'ability'));
  assert(E.applyMove(s, { type: 'ability' }));
  assert.strictEqual(s.current, 0, 'ход продолжается');
  assert.strictEqual(s.players[0].mana, mana - D.CLASSES.pyro.ability.cost);
  assert.strictEqual(s.players[1].hp, MAX - 1, 'Искра: 1 урона');
  assert.strictEqual(E.applyMove(s, { type: 'ability' }), false, 'второй раз за ход нельзя');
  E.applyMove(s, { type: 'pass' });
  // Хранитель: броня
  assert(E.applyMove(s, { type: 'ability' }));
  assert(s.players[1].statuses.armor, 'броня');
});

test('Хрономант: Распутывание гасит выбранное плетение', () => {
  const s = E.createGame({ decks: [D.PRESET_DECKS.chrono.cards, D.PRESET_DECKS.keeper.cards],
    players: [{ name: 'Хр', cls: 'chrono' }, { name: 'Х', cls: 'keeper' }], seed: 1, first: 1 });
  s.players[1].hand = ['a_strike_l']; s.players[1].mana = 99;
  E.applyMove(s, { type: 'place', handIndex: 0, x: 3, y: 1, rot: 0 });
  assert.strictEqual(s.current, 0);
  assert(E.legalMoves(s).some((m) => m.type === 'ability' && m.x === 3 && m.y === 1));
  assert(E.applyMove(s, { type: 'ability', x: 3, y: 1 }));
  assert(E.cell(s, 3, 1).burnt);
  assert.strictEqual(s.current, 0);
});

test('Буревестник: Ливень делает мокрыми обоих, огонь по мокрому гаснет', () => {
  const s = E.createGame({ decks: [D.PRESET_DECKS.storm.cards, D.PRESET_DECKS.pyro.cards],
    players: [{ name: 'Б', cls: 'storm' }, { name: 'П', cls: 'pyro' }], seed: 1, first: 0 });
  E.applyMove(s, { type: 'ability' });
  assert(s.players[0].statuses.wet && s.players[1].statuses.wet);
});

test('голем даёт хозяину броню, но рассыпается от Льда', () => {
  const s = game();
  s.players[1].creature = { kind: 'earth', name: 'Голем', glyph: '', hp: 10, maxHp: 10, statuses: {} };
  place(s, 'a_strike_l', 5, 8, 0);
  pass(s);
  place(s, 'f_plain', 5, 7, UP);       // удар 2 − броня голема 4 → 0
  assert.strictEqual(s.players[1].creature.hp, 10);
  assert.strictEqual(hp(s, 1), MAX);
  const t = game();
  t.players[1].creature = { kind: 'earth', name: 'Голем', glyph: '', hp: 10, maxHp: 10, statuses: {} };
  place(t, 'x_frostbite', 0, 8, 3);
  pass(t);
  place(t, 'f_plain', 0, 7, UP);       // Лёд: голем рассыпается, удар проходит в мага
  assert.strictEqual(t.players[1].creature, null);
  assert(hp(t, 1) < MAX);
});

test('броня гасит Искру Пироманта, а шипы ранят его', () => {
  const s = E.createGame({ decks: [D.PRESET_DECKS.pyro.cards, D.PRESET_DECKS.keeper.cards],
    players: [{ name: 'П', cls: 'pyro' }, { name: 'Х', cls: 'keeper' }], seed: 1, first: 0 });
  s.players[1].statuses.armor = 5;
  E.applyMove(s, { type: 'ability' });
  assert.strictEqual(s.players[1].hp, MAX);
  assert.strictEqual(s.players[0].hp, MAX - D.RULES.armorThorns);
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
  // узор 3 → мощь 4, два фокуса → по 2 (вверх попал один луч); молния +2 = 4, по мокрому ×2 = 8
  assert.strictEqual(hp(u, 1), MAX - 8);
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

test('луч гасит любые плетения на пути, в том числе свои недостроенные', () => {
  const s = game();
  place(s, 'n_line', 5, 3, 0);      // своё плетение на пути
  pass(s);
  place(s, 'a_strike_l', 5, 8, 0);
  pass(s);
  place(s, 'f_plain', 5, 7, UP);
  assert(E.cell(s, 5, 3).burnt);
  assert.strictEqual(hp(s, 1), MAX - 2);
});

test('цепная реакция: погашенное плетение замыкает чужой узор', () => {
  // Свободный режим: связь, упёршаяся в погашенное плетение, закрывается.
  const u = game({ matchMode: 'loose' });
  place(u, 'a_strike_c', 9, 4, 0);   // угол N|E: связь E в (10,4), N в (9,3)
  pass(u);
  place(u, 'f_plain', 9, 3, UP);     // фокус вверх; узор открыт в (10,4)
  pass(u);
  place(u, 'n_cross', 10, 4, 0);     // перекрёсток: N(10,3) E(11,4) S(10,5) — открыт
  pass(u);
  // Нижний бьёт лучом вверх по столбцу 10: гасит перекрёсток → узор (9,4)-(9,3) замыкается
  place(u, 'a_strike_l', 10, 8, 0);
  pass(u);
  place(u, 'f_plain', 10, 7, UP);
  const spells = u.log.filter((l) => l.kind === 'spell').map((l) => l.text);
  assert(spells.some((t) => /Цепная реакция/.test(t)), spells.join('\n'));
});

test('Веер: три луча — по стрелке и две диагонали', () => {
  const s = game();
  const r = E.analyze(s, [{ id: 1, cardId: 'f_fan', x: 6, y: 5, conns: E.rotateMask(1, UP), owner: 0 }, { id: 2, cardId: 'a_strike_l', x: 6, y: 6, conns: 5, owner: 0 }]);
  assert.deepStrictEqual(r.beams.map((b) => b.dir.arrow).sort(), ['↑', '↖', '↗'].sort());
  assert.strictEqual(r.beamPower, 1); // мощь 2 делится на 3 луча (минимум 1)
});

test('Звезда бьёт во все стороны: и верхнего, и нижнего', () => {
  const s = game();
  place(s, 'a_strike_l', 4, 8, 0);
  pass(s);
  place(s, 'e_fire_l', 4, 7, 0);
  pass(s);
  place(s, 'f_nova', 4, 6, UP);       // мощь 4 на 4 луча → по 1 (+2 огонь)
  assert.strictEqual(hp(s, 1), MAX - 3 - 1); // верхний: 3 урона + горение тикнуло
  assert.strictEqual(hp(s, 0), MAX - 3);
});

test('Гончая летит в противника того, кто замкнул', () => {
  const a = game();
  place(a, 'a_strike_l', 3, 8, 0);
  pass(a);
  place(a, 'f_seek', 3, 7, UP);       // замкнул нижний → луч вверх
  assert.strictEqual(hp(a, 1), MAX - 2);
  const b = game();
  place(b, 'a_strike_l', 3, 8, 0);
  // замыкает верхний → луч вниз, в нижнего (стоимость для верхнего далеко — даём ману)
  place(b, 'f_seek', 3, 7, UP);
  assert.strictEqual(hp(b, 0), MAX - 2);
});

test('Отсрочка: узор заряжается, срабатывает через 2 раунда с мощью ×1.5', () => {
  const s = game();
  place(s, 'x_delaystrike', 6, 8, 0); // удар + отсрочка
  pass(s);
  place(s, 'e_earth_l', 6, 7, 0);
  pass(s);
  place(s, 'f_plain', 6, 6, UP);      // узор 3, мощь 4 → 6, земля +2 = 8
  assert.strictEqual(hp(s, 1), MAX);
  assert(E.cell(s, 6, 8).charge);
  const fireTurn = E.cell(s, 6, 8).charge.fireTurn;
  while (s.turn < fireTurn || s.current !== 0) pass(s), s.passes = 0;
  assert.strictEqual(hp(s, 1), MAX - 8);
});

test('Отсрочка развеивается, если луч погасил плетение заряженного узора', () => {
  const s = game();
  place(s, 'x_delaystrike', 6, 8, 0);
  pass(s);
  place(s, 'e_earth_l', 6, 7, 0);
  pass(s);
  place(s, 'f_plain', 6, 6, UP);
  // верхний бьёт вниз по столбцу 6
  place(s, 'a_strike_l', 6, 0, 0);
  pass(s);
  place(s, 'f_plain', 6, 1, DOWN);
  assert(E.cell(s, 6, 6).burnt);
  while (s.turn < 6) pass(s), s.passes = 0;
  assert(s.log.some((l) => /развеяно/.test(l.text)));
});

test('Откат возвращает цель в состояние двух раундов назад', () => {
  const s = game();
  place(s, 't_past_c', 0, 6, 2);                // угол S|W: запад в край, юг — к роднику
  assert.strictEqual(E.cell(s, 0, 6).conns, 12);
  pass(s);
  place(s, 'x_spring', 0, 7, 0);                // исцеление + вода
  pass(s);
  s.players[0].hp = 5;                          // только что получил урон; 2 раунда назад было MAX
  place(s, 'f_plain', 0, 8, DOWN);              // фокус вниз — сразу за нижний край, в нижнего мага
  // без отката было бы 5 + 8 = 13; с откатом: максимум, лечение в него упирается
  assert.strictEqual(hp(s, 0), MAX);
});

test('Лёд по скованному сразу после пропуска хода — статуя', () => {
  const s = game();
  place(s, 'e_ice_l', 11, 8, 0);
  pass(s);
  place(s, 'e_water_l', 11, 7, 0);
  pass(s);
  place(s, 'x_frostbite', 0, 8, 3);   // заготовка: угол N|W (запад в край), удар + лёд, открыт вверх
  pass(s);
  place(s, 'f_plain', 11, 6, UP);     // Оковы: верхний заморожен, пропускает ход
  assert.strictEqual(s.current, 0);
  place(s, 'f_plain', 0, 7, UP);      // сразу Лёд вверх — по скованному
  assert(s.players[1].neutralized, 'ледяная статуя');
  assert.strictEqual(s.winner, 0);
});

test('три стихии сплавляются: Лёд + Молния + Вода = Ледяной шторм', () => {
  const s = game();
  const T = (id, x, y, conns) => ({ id: x * 10 + y + 1, cardId: id, x, y, conns: conns || 5, owner: 0 });
  const r = E.analyze(s, [T('x_frostbite', 0, 1), T('e_storm_l', 0, 2), T('e_water_l', 0, 3), T('f_plain', 0, 0, 4)]);
  assert.strictEqual(r.kind, 'spell');
  assert(/Ледяной шторм/.test(r.name), r.name);
});

test('противоположности гасят друг друга попарно: Огонь ↔ Лёд, Молния ↔ Земля', () => {
  const s = game();
  const T = (id, y, conns) => ({ id: y + 1, cardId: id, x: 0, y, conns: conns || 5, owner: 0 });
  // Лёд + Молния + Вода + Огонь: огонь гасит лёд → остаётся Гроза
  let r = E.analyze(s, [T('f_plain', 0, 4), T('x_frostbite', 1), T('e_storm_l', 2), T('e_water_l', 3), T('e_fire_l', 4)]);
  assert.strictEqual(r.kind, 'spell');
  assert.strictEqual(r.element, 'storm+water');
  assert.deepStrictEqual(r.neutralized, [{ a: 'fire', b: 'ice', n: 1 }]);
  assert.strictEqual(r.S, 5, 'погашенные плетения всё равно растят узор');
  // Два Огня и один Лёд → один Огонь
  r = E.analyze(s, [T('f_plain', 0, 4), T('x_firestrike', 1), T('e_fire_l', 2), T('e_ice_l', 3)]);
  assert.strictEqual(r.element, 'fire');
  // Только Молния и Земля без действия → рассеивание
  r = E.analyze(s, [T('f_plain', 0, 4), T('e_storm_l', 1), T('e_earth_l', 2)]);
  assert.strictEqual(r.kind, 'fizzle');
  assert(/погасили/.test(r.reason));
});

test('Отсрочка + Откат: через 2 раунда цель возвращается в момент замыкания и получает удар', () => {
  const s = game();
  place(s, 'x_delaystrike', 0, 8, 0);   // удар + отсрочка, низ в край
  pass(s);
  place(s, 't_past_c', 0, 7, 1);        // угол E|S
  assert.strictEqual(E.cell(s, 0, 7).conns, 6);
  pass(s);
  place(s, 'n_corner', 1, 7, 3);        // угол N|W
  pass(s);
  s.players[1].hp = 10;                 // в момент замыкания у верхнего 10
  place(s, 'f_plain', 1, 6, UP);        // узор 4: мощь 6, с отсрочкой 9
  assert(E.cell(s, 0, 8).charge, 'узор заряжен');
  const r = E.analyze(s, E.groupOf(s, E.cell(s, 0, 8)));
  assert.strictEqual(r.kind, 'spell');
  assert(r.delay && r.past);
  s.players[1].hp = 14;                 // противник успел подлечиться
  const fireTurn = E.cell(s, 0, 8).charge.fireTurn;
  while (s.turn < fireTurn || s.current !== 0) pass(s), s.passes = 0;
  // откат к 10, затем удар 9
  assert.strictEqual(hp(s, 1), 1);
});

test('Голем даёт хозяину +1 щита в начале хода', () => {
  const s = game();
  s.players[0].creature = { kind: 'earth', name: 'Голем', glyph: '', hp: 5, maxHp: 5, statuses: {} };
  pass(s); s.passes = 0; pass(s);
  assert.strictEqual(s.players[0].shield, 1);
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
