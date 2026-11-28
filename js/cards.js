// Duels of Magicians — данные: правила, компоненты, коллекция плетений, готовые колоды.
(function (root) {
  'use strict';

  const RULES = {
    boardSize: 10,
    maxHp: 20,
    startMana: 30,
    handSize: 5,
    deckSize: 20,
    maxCopies: 3,
    wetDuration: 3,
    puddleWetDuration: 5,
    chillDuration: 3,
    burnDuration: 2,
    // Узор меньше этого размера не накладывает статусы сущностей (только урон/эффект действия)
    minStatusSize: 2,
  };

  // Мощность узора из S плетений: нелинейна до 5 плетений, дальше линейна.
  // 1→1, 2→2, 3→4, 4→6, 5→8, 6→9, 7→10 ...
  RULES.power = (S) => S + Math.min(3, Math.max(0, S - 2));

  // Стороны: N=1, E=2, S=4, W=8
  const N = 1, E = 2, S = 4, W = 8;
  const SHAPES = { NONE: 0, END: N, LINE: N | S, CORNER: N | E, TEE: N | E | S, CROSS: N | E | S | W };

  const COMPONENTS = {
    // Действия
    strike:  { kind: 'action',  name: 'Удар',      glyph: '⚔' },
    heal:    { kind: 'action',  name: 'Исцеление', glyph: '✚' },
    ward:    { kind: 'action',  name: 'Щит',       glyph: '⛨' },
    summon:  { kind: 'action',  name: 'Призыв',    glyph: '♞' },
    cleanse: { kind: 'action',  name: 'Очищение',  glyph: '✧' },
    // Сущности
    fire:    { kind: 'essence', name: 'Огонь',  glyph: '🔥' },
    water:   { kind: 'essence', name: 'Вода',   glyph: '💧' },
    ice:     { kind: 'essence', name: 'Лёд',    glyph: '❄' },
    storm:   { kind: 'essence', name: 'Молния', glyph: '⚡' },
    earth:   { kind: 'essence', name: 'Земля',  glyph: '⛰' },
    // Цели
    self:    { kind: 'target', name: 'На себя',        glyph: '☉' },
    enemy:   { kind: 'target', name: 'На противника',  glyph: '◎' },
    both:    { kind: 'target', name: 'На всех',        glyph: '☯' },
    field:   { kind: 'target', name: 'На поле',        glyph: '▦' },
  };

  // Сначала модификаторы урона (смотрят на статусы ДО заклинания), затем статусы.
  const ESSENCE_ORDER = ['storm', 'fire', 'earth', 'water', 'ice'];

  function c(id, name, shape, comps, cost) {
    return { id, name, conns: SHAPES[shape], shape, comps, cost };
  }

  const CARDS = [
    // Цели — концевые
    c('t_enemy',  'Взгляд на врага',   'END',  ['enemy'], 1),
    c('t_self',   'Обращение к себе',  'END',  ['self'], 1),
    c('t_both',   'Небесный купол',    'END',  ['both'], 1),
    c('t_field',  'Печать земли',      'END',  ['field'], 1),
    c('t_enemy2', 'Двойной фокус',     'LINE', ['enemy'], 1),
    // Действия
    c('a_strike_l', 'Удар',             'LINE',   ['strike'], 1),
    c('a_strike_c', 'Изогнутый удар',   'CORNER', ['strike'], 1),
    c('a_strike_t', 'Разящий узел',     'TEE',    ['strike'], 2),
    c('a_heal_l',   'Исцеление',        'LINE',   ['heal'], 1),
    c('a_heal_c',   'Мягкое исцеление', 'CORNER', ['heal'], 1),
    c('a_ward_l',   'Щит',              'LINE',   ['ward'], 1),
    c('a_ward_c',   'Изгиб щита',       'CORNER', ['ward'], 1),
    c('a_summon_t', 'Круг призыва',     'TEE',    ['summon'], 2),
    c('a_summon_c', 'Зов',              'CORNER', ['summon'], 2),
    c('a_cleanse_l','Очищение',         'LINE',   ['cleanse'], 1),
    c('a_cleanse_c','Развеивание',      'CORNER', ['cleanse'], 1),
    // Сущности
    c('e_fire_l',  'Пламя',          'LINE',   ['fire'], 1),
    c('e_fire_c',  'Языки пламени',  'CORNER', ['fire'], 1),
    c('e_fire_x',  'Огненный узел',  'CROSS',  ['fire'], 2),
    c('e_water_l', 'Поток',          'LINE',   ['water'], 1),
    c('e_water_c', 'Волна',          'CORNER', ['water'], 1),
    c('e_water_t', 'Разлив',         'TEE',    ['water'], 1),
    c('e_ice_l',   'Иней',           'LINE',   ['ice'], 1),
    c('e_ice_c',   'Ледяной излом',  'CORNER', ['ice'], 1),
    c('e_storm_l', 'Разряд',         'LINE',   ['storm'], 1),
    c('e_storm_c', 'Зигзаг',         'CORNER', ['storm'], 1),
    c('e_earth_l', 'Камень',         'LINE',   ['earth'], 1),
    c('e_earth_x', 'Твердь',         'CROSS',  ['earth'], 2),
    // Комбинированные
    c('x_firebolt',  'Огненная стрела', 'END',    ['strike', 'fire'], 2),
    c('x_frostbolt', 'Ледяная игла',    'LINE',   ['strike', 'ice'], 2),
    c('x_shock',     'Шоковый узел',    'CORNER', ['strike', 'storm'], 2),
    c('x_rain',      'Тучи',            'END',    ['water', 'both'], 2),
    c('x_stoneskin', 'Каменная кожа',   'END',    ['ward', 'earth'], 2),
    c('x_spring',    'Родник',          'LINE',   ['heal', 'water'], 2),
    c('x_frostgaze', 'Стылый взгляд',   'END',    ['ice', 'enemy'], 2),
    // Мгновенные (без связей)
    c('i_spark',   'Искра',            'NONE', ['strike', 'fire'], 3),
    c('i_mend',    'Латание',          'NONE', ['heal', 'self'], 2),
  ];

  const CARD_BY_ID = Object.fromEntries(CARDS.map((x) => [x.id, x]));

  function deck(spec) {
    const out = [];
    for (const [id, n] of Object.entries(spec)) for (let i = 0; i < n; i++) out.push(id);
    return out;
  }

  const PRESET_DECKS = {
    pyro: {
      name: 'Пиромант', desc: 'Огонь и прямой урон',
      cards: deck({ t_enemy: 3, t_enemy2: 1, a_strike_l: 3, a_strike_c: 3, e_fire_l: 2, e_fire_c: 2, x_firebolt: 3, i_spark: 1, a_ward_l: 1, t_field: 1 }),
    },
    storm: {
      name: 'Буревестник', desc: 'Намочить и ударить молнией',
      cards: deck({ t_enemy: 3, a_strike_l: 2, a_strike_c: 2, e_water_l: 2, e_water_c: 2, e_storm_l: 2, e_storm_c: 2, x_shock: 2, x_rain: 1, t_field: 1, e_water_t: 1 }),
    },
    cryo: {
      name: 'Криомант', desc: 'Лестница холода: заморозить и обратить в статую',
      cards: deck({ t_enemy: 3, x_frostgaze: 3, e_ice_l: 3, e_ice_c: 2, e_water_l: 2, e_water_c: 2, x_frostbolt: 2, a_strike_l: 1, t_field: 1, a_ward_c: 1 }),
    },
    keeper: {
      name: 'Хранитель', desc: 'Щиты, лечение, существа',
      cards: deck({ t_self: 3, t_enemy: 2, a_ward_l: 2, x_stoneskin: 2, a_summon_c: 2, a_summon_t: 1, e_earth_l: 2, a_heal_c: 1, x_spring: 1, a_strike_l: 2, a_cleanse_c: 1, i_mend: 1 }),
    },
  };

  const api = { RULES, SHAPES, COMPONENTS, ESSENCE_ORDER, CARDS, CARD_BY_ID, PRESET_DECKS, DIR: { N, E, S, W } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DOM_DATA = api;
})(typeof self !== 'undefined' ? self : this);
