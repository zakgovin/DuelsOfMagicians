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

function game(options, decks) {
  const d = decks || [D.PRESET_DECKS.pyro.cards, D.PRESET_DECKS.cryo.cards];
  return E.createGame({ decks: d, players: [{ name: 'A' }, { name: 'B' }], options, seed: 42, first: 0 });
}
// Подложить карты в руку текущего игрока
function give(s, ids) { s.players[s.current].hand = ids.slice(); }
function place(s, cardId, x, y, rot) {
  const hi = s.players[s.current].hand.indexOf(cardId);
  assert(hi >= 0, 'card in hand ' + cardId);
  const ok = E.applyMove(s, { type: 'place', handIndex: hi, x, y, rot: rot || 0 });
  assert(ok, `move legal: ${cardId} @${x},${y} r${rot}`);
}

console.log('Engine');

test('колоды пресетов по 20 карт и все карты существуют', () => {
  for (const [k, p] of Object.entries(D.PRESET_DECKS)) {
    assert.strictEqual(p.cards.length, D.RULES.deckSize, k);
    p.cards.forEach((id) => assert(D.CARD_BY_ID[id], id));
  }
});

test('поворот маски', () => {
  assert.strictEqual(E.rotateMask(1, 1), 2);
  assert.strictEqual(E.rotateMask(8, 1), 1);
  assert.strictEqual(E.rotateMask(3, 2), 12);
});

test('мгновенное плетение без связей срабатывает сразу', () => {
  const s = game();
  give(s, ['i_spark']);
  place(s, 'i_spark', 5, 5, 0);
  // Искра: удар+огонь, узор 1 → мощь 1 + 2 = 3 урона; узор из 1 плетения не накладывает горение
  assert.strictEqual(s.players[1].hp, 20 - 3);
  assert.ok(!s.players[1].statuses.burn);
  assert.ok(s.board[E.idx(s, 5, 5)].burnt);
});

test('узор из двух концевых плетений: Удар + Цель', () => {
  const s = game();
  give(s, ['x_firebolt']);
  place(s, 'x_firebolt', 3, 3, 2); // связь вниз (S)
  assert.strictEqual(s.current, 1);
  give(s, ['t_enemy']);
  place(s, 't_enemy', 3, 4, 0); // связь вверх (N) — замыкает. Ставит B, но большинства нет → замкнувший B — заклинатель
  // равенство 1:1 → заклинатель B, цель «на противника» = A. Мощь 2 + огонь 2 = 4, горение тикает в начале хода A
  assert.strictEqual(s.players[0].hp, 20 - 4 - 1);
});

test('строгий режим запрещает несовпадающие стороны', () => {
  const s = game({ matchMode: 'strict' });
  give(s, ['a_strike_l', 't_enemy']);
  place(s, 'a_strike_l', 4, 4, 0); // N+S
  // B ставит справа плетение со связью на запад — должно быть нельзя
  assert.strictEqual(E.canPlace(s, 5, 4, 8), false);
  assert.strictEqual(E.canPlace(s, 5, 4, 2), true);
});

test('свободный режим: соседство глушит связь и замыкает узор', () => {
  const s = game({ matchMode: 'loose' });
  give(s, ['a_strike_l']);
  place(s, 'a_strike_l', 0, 0, 0); // N в край, S открыта в (0,1)
  give(s, ['t_self']);
  place(s, 't_self', 0, 1, 1); // связь на восток → (1,1) пустая, своя группа открыта; но глушит связь удара
  // Удар S=1 без цели → противник B? заклинатель — A (единственный владелец), цель по умолчанию — противник (B)
  assert.strictEqual(s.players[1].hp, 19);
});

test('мокрый + молния = двойной урон и оглушение', () => {
  const s = game();
  s.players[1].statuses.wet = 3;
  give(s, ['x_shock']);
  place(s, 'x_shock', 0, 0, 1); // угол N+E → повернуть: E+S
  give(s, ['a_strike_l']);
  E.applyMove(s, { type: 'discard', handIndex: 0 });
  // A замыкает: (1,0) нужен W, (0,1) нужен N
  give(s, ['t_enemy', 't_enemy']);
  place(s, 't_enemy', 1, 0, 3); // END N → rot3 = W
  give(s, ['t_enemy']);
  E.applyMove(s, { type: 'discard', handIndex: 0 });
  give(s, ['t_enemy']);
  place(s, 't_enemy', 0, 1, 0); // N
  // узор 3 → мощь 4, +1 молния = 5, мокрый ×2 = 10
  assert.strictEqual(s.players[1].hp, 10);
  assert.ok(s.players[1].statuses.stun || s.current === 0, 'оглушение пропускает ход B');
});

test('лестница холода приводит к статуе и победе', () => {
  const s = game();
  const b = s.players[1];
  b.statuses.frozen = 1;
  give(s, ['e_ice_l']);
  place(s, 'e_ice_l', 0, 0, 0); // N в край, S открыта
  // B заморожен → его ход пропущен, снова ходит A
  assert.strictEqual(s.current, 0);
  b.statuses.frozen = 1;
  give(s, ['t_enemy']);
  place(s, 't_enemy', 0, 1, 0); // замыкает: Лёд + на противника, узор 2
  assert.ok(b.neutralized);
  assert.strictEqual(s.over, true);
  assert.strictEqual(s.winner, 0);
});

test('режим очистки освобождает ячейки', () => {
  const s = game({ burnMode: 'clear' });
  give(s, ['i_spark']);
  place(s, 'i_spark', 2, 2, 0);
  assert.strictEqual(s.board[E.idx(s, 2, 2)], null);
});

test('существо перехватывает урон', () => {
  const s = game();
  s.players[1].creature = { kind: 'none', name: 'Фамильяр', glyph: '', hp: 2, maxHp: 2, statuses: {} };
  give(s, ['i_spark']);
  place(s, 'i_spark', 2, 2, 0);
  // 3 урона: 2 по существу, 1 по магу
  assert.strictEqual(s.players[1].creature, null);
  assert.strictEqual(s.players[1].hp, 19);
});

test('ИИ против ИИ: партии завершаются', () => {
  const keys = Object.keys(D.PRESET_DECKS);
  const stats = {};
  let games = 0;
  for (const matchMode of ['strict', 'loose']) for (const burnMode of ['inactive', 'clear']) {
    for (let i = 0; i < 3; i++) {
      const a = keys[i % keys.length], b = keys[(i + 1 + Math.floor(i / 4)) % keys.length];
      const s = E.createGame({
        decks: [D.PRESET_DECKS[a].cards, D.PRESET_DECKS[b].cards],
        players: [{ name: a, ai: true }, { name: b, ai: true }],
        options: { matchMode, burnMode }, seed: 1000 + i,
      });
      let n = 0;
      while (!s.over && n++ < 500) E.applyMove(s, AI.chooseMove(s, { noise: 0.3 }));
      assert(s.over, 'game ended');
      const key = `${matchMode}/${burnMode}`;
      stats[key] = stats[key] || { draw: 0, win: 0, turns: 0, reasons: {} };
      stats[key][s.winner === 'draw' ? 'draw' : 'win']++;
      stats[key].turns += s.turn;
      stats[key].reasons[s.endReason.replace(/^\S+ /, '… ')] = (stats[key].reasons[s.endReason.replace(/^\S+ /, '… ')] || 0) + 1;
      games++;
    }
  }
  for (const [k, v] of Object.entries(stats)) {
    console.log(`     ${k}: побед ${v.win}, ничьих ${v.draw}, ср. раундов ${(v.turns / (v.win + v.draw)).toFixed(1)}`, JSON.stringify(v.reasons));
  }
});

console.log(`\n${passed} passed`);
