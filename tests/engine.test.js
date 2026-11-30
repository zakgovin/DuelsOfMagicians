// Запуск: node tests/engine.test.js
// v0.8: игрок 0 — слева, игрок 1 — справа; ходы одновременные, всё срабатывает в конце общего хода.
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

function game(options, cls) {
  cls = cls || ['pyro', 'keeper'];
  return E.createGame({
    decks: [D.PRESET_DECKS[cls[0]].cards, D.PRESET_DECKS[cls[1]].cards],
    players: [{ name: 'Лев', cls: cls[0] }, { name: 'Прав', cls: cls[1] }], options, seed: 42, first: 0,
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

console.log('Engine v0.8');

test('готовые колоды полные, только свои и нейтральные плетения', () => {
  for (const [cls, deck] of Object.entries(D.PRESET_DECKS)) {
    assert.strictEqual(deck.cards.length, D.RULES.deckSize, cls);
    for (const id of deck.cards) assert(D.cardAllowed(D.CARD_BY_ID[id], cls), `${id} не для ${cls}`);
  }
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

test('за ход можно выложить всю руку; в начале хода рука добирается до 5', () => {
  const s = game();
  const p = s.players[0];
  p.mana = 99;
  const n = p.hand.length;
  let placed = 0;
  for (let i = 0; i < n; i++) {
    const mv = E.planMoves(s, 0).find((m) => E.colDistance(s, 0, m.x) <= 2);
    if (mv && E.planPlace(s, 0, mv.handIndex, mv.x, mv.y, mv.rot)) placed++;
  }
  assert.strictEqual(placed, n);
  assert.strictEqual(p.hand.length, 0);
  end(s);
  assert.strictEqual(p.hand.length, D.RULES.handSize);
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
  R.creatures = [{ kind: 'none', name: 'Фамильяр', glyph: '', hp: 1, maxHp: 1, statuses: {} },
                 { kind: 'none', name: 'Фамильяр-2', glyph: '', hp: 9, maxHp: 9, statuses: {} }];
  plan(s, 0, 'a_strike_l', 0, 4, H);
  plan(s, 0, 'f_plain', 1, 4, RIGHT);   // мощь 2: 1 по созданию, остаток гаснет
  end(s);
  assert.strictEqual(hp(s, 1), MAX);
  assert.strictEqual(R.creatures.length, 1);
  // мощь 8+: остаток проходит в мага
  const t = game();
  t.players[1].creatures = [{ kind: 'none', name: 'Фамильяр', glyph: '', hp: 3, maxHp: 3, statuses: {} }];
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
  s.players[0].creatures = [{ kind: 'none', name: 'Фамильяр', glyph: '', hp: 5, maxHp: 5, statuses: {} }];
  plan(s, 0, 'x_iceguard', 1, 4, 2);    // угол S|W: запад — к фокусу, юг открыт
  plan(s, 0, 'n_end', 1, 5, 0);         // закрывает юг
  plan(s, 0, 'f_plain', 0, 4, LEFT);    // связь E — к углу, стреляет влево — в себя
  end(s);
  assert.strictEqual(s.players[0].creatures[0].kind, 'ice', lastSpell(s));
  assert.strictEqual(s.players[0].creatures.length, 2);
});

test('голем: пока жив — хозяин в броне; Лёд по голему впереди рассыпает его', () => {
  const s = game();
  s.players[1].creatures = [{ kind: 'earth', name: 'Голем', glyph: '', hp: 10, maxHp: 10, statuses: {} }];
  plan(s, 0, 'a_strike_l', 0, 4, H);
  plan(s, 0, 'f_plain', 1, 4, RIGHT);   // удар 2 − броня 4 → 0
  end(s);
  assert.strictEqual(s.players[1].creatures[0].hp, 10 + 0);
  // проверка рассыпания — через прямой вызов прогноза
  const u = game();
  u.players[1].creatures = [{ kind: 'earth', name: 'Голем', glyph: '', hp: 10, maxHp: 10, statuses: {} }];
  plan(u, 0, 'x_frostbite', 0, 4, 1);   // угол E|S: восток к фокусу, юг открыт
  plan(u, 0, 'n_end', 0, 5, 0);         // закрывает юг (связь вверх)
  plan(u, 0, 'f_plain', 1, 4, RIGHT);   // связь W — к углу, стреляет вправо
  end(u);
  assert.strictEqual(u.players[1].creatures.length, 0, lastSpell(u));
});

test('способности: Искра гаснет на создании; Каменная стойка даёт броню', () => {
  const s = game(null, ['pyro', 'keeper']);
  s.players[1].creatures = [{ kind: 'none', name: 'Фамильяр', glyph: '', hp: 5, maxHp: 5, statuses: {} }];
  s.players[0].mana = 10; s.players[1].mana = 10;
  assert(E.planAbility(s, 0));
  assert(E.planAbility(s, 1));
  assert.strictEqual(E.planAbility(s, 0), false, 'раз за ход');
  end(s);
  assert.strictEqual(hp(s, 1), MAX);
  assert(s.players[1].statuses.armor || s.players[1].creatures[0].hp === 5);
});

test('Хрономант: Распутывание гасит плетение в конце хода', () => {
  const s = game(null, ['chrono', 'keeper']);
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

test('пепел: Прозрение замешивает выгоревшие плетения в колоду', () => {
  const s = game(null, ['chrono', 'keeper']);
  const me = s.players[0];
  plan(s, 0, 'a_insight_e', 0, 4, RIGHT);  // связь W? концевое: поворот 3 — связь на запад (в край)… используем фокус влево
  s.plans[0].tiles = [];
  me.ash = ['a_strike_l', 'n_end'];
  me.hand.unshift('a_insight_e'); me.mana = 99;
  assert(E.planPlace(s, 0, 0, 1, 4, LEFT));   // связь E (к фокусу), «стреляет» влево — компонента нет
  plan(s, 0, 'f_plain', 2, 4, RIGHT);        // связь W к Прозрению; стреляет вправо — в противника!
  end(s);
  assert(/замешан в колоду/.test(lastSpell(s)) || s.players[1].hand.length > 5, lastSpell(s));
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

test('ИИ планирует и доигрывает партии', () => {
  for (const [a, b] of [['pyro', 'keeper'], ['chrono', 'storm']]) {
    const s = E.createGame({ decks: [D.PRESET_DECKS[a].cards, D.PRESET_DECKS[b].cards], players: [{ name: 'a', cls: a }, { name: 'b', cls: b }], seed: 7 });
    let n = 0;
    while (!s.over && n++ < 60) for (const pi of [0, 1]) if (!s.plans[pi].ready && !s.plans[pi].skip) { AI.planTurn(s, pi, { noise: 0 }); E.planReady(s, pi); }
    assert(s.over, 'партия завершилась');
  }
});

console.log(`\n${passed} passed`);
