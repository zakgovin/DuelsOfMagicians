// Duels of Magicians — данные: правила, компоненты, стихии, коллекция плетений, готовые колоды.
(function (root) {
  'use strict';

  const RULES = {
    width: 13,          // клеток по горизонтали
    height: 9,          // клеток по вертикали; игрок 0 — снизу, игрок 1 — сверху; средний ряд нейтральный
    maxHp: 15,
    startMana: 36,
    handSize: 5,
    deckSize: 24,
    maxCopies: 4,
    // Доплата маной за дальность: индекс — расстояние ряда от своего края (0 — свой ближний ряд).
    // Первые 3 ряда бесплатны, каждый следующий дороже на 1.
    zoneCost: [0, 0, 0, 1, 2, 3, 4, 5, 6],
    wetDuration: 3,
    chillDuration: 3,
    burnDuration: 2,
    magmaBurnDuration: 3,
    delayRounds: 2,       // Отсрочка: через сколько раундов сработает
    delayPowerMul: 1.5,   // и во сколько раз сильнее
    pastRounds: 2,        // Откат: на сколько раундов назад
    mireDuration: 3,
    blindDuration: 2,
    // Узор меньше этого размера не накладывает статусов
    minStatusSize: 2,
    // Противоположные стихии гасят друг друга попарно; Вода нейтральна
    opposites: [['fire', 'ice'], ['earth', 'storm']],
  };

  // Мощь узора из S плетений: 1→1, 2→2, 3→4, 4→6, 5→8, далее +1.
  RULES.power = (S) => S + Math.min(3, Math.max(0, S - 2));

  // Стороны: N=1, E=2, S=4, W=8
  const N = 1, E = 2, S = 4, W = 8;
  const SHAPES = { END: N, LINE: N | S, CORNER: N | E, TEE: N | E | S, CROSS: N | E | S | W };

  const COMPONENTS = {
    // Действия — форма заклинания
    strike: { kind: 'action', name: 'Удар', glyph: '⚔', desc: 'урон = мощь' },
    ward:   { kind: 'action', name: 'Щит', glyph: '⛨', desc: 'щит = мощь' },
    heal:   { kind: 'action', name: 'Исцеление', glyph: '✚', desc: 'лечит на мощь, снимает статусы' },
    summon: { kind: 'action', name: 'Призыв', glyph: '♞', desc: 'существо, принимающее удары' },
    // Сущности — стихия
    fire:   { kind: 'essence', name: 'Огонь', glyph: '🔥', desc: '+2 урона, горение' },
    water:  { kind: 'essence', name: 'Вода', glyph: '💧', desc: 'мокрый' },
    ice:    { kind: 'essence', name: 'Лёд', glyph: '❄', desc: '+2 урона, ступень холода' },
    storm:  { kind: 'essence', name: 'Молния', glyph: '⚡', desc: '+2 урона, ×2 по мокрому' },
    earth:  { kind: 'essence', name: 'Земля', glyph: '⛰', desc: '+2 урона, сквозь щит' },
    // Пространство — куда летит (только на концевых плетениях)
    focus:  { kind: 'space', name: 'Фокус', glyph: '➤', desc: 'один луч по стрелке' },
    fan:    { kind: 'space', name: 'Веер', glyph: '⋔', desc: 'три луча: по стрелке и две диагонали' },
    nova:   { kind: 'space', name: 'Звезда', glyph: '✳', desc: 'лучи во все четыре стороны' },
    seek:   { kind: 'space', name: 'Гончая', glyph: '◎', desc: 'луч в противника того, кто замкнул узор' },
    // Время — когда сработает
    delay:  { kind: 'time', name: 'Отсрочка', glyph: '⏳', desc: 'сработает через 2 раунда, мощь ×1.5' },
    past:   { kind: 'time', name: 'Откат', glyph: '⟲', desc: 'цель сначала возвращается в состояние 2 раунда назад' },
  };

  const KIND_NAMES = { action: 'Действие', essence: 'Сущность', space: 'Пространство', time: 'Время' };

  const ELEMENTS = {
    pure:          { name: 'Чистая магия',  desc: 'урон = мощь' },
    fire:          { name: 'Огонь',          desc: '+2 урона, горение; мокрого не жжёт (пар), растапливает лёд' },
    water:         { name: 'Вода',           desc: 'мокрый, тушит горение' },
    ice:           { name: 'Лёд',            desc: '+2 урона, лестница холода: озноб → заморожен → ледяная статуя; мокрого сразу замораживает' },
    storm:         { name: 'Молния',         desc: '+2 урона; по мокрому ×2 и оглушение' },
    earth:         { name: 'Земля',          desc: '+2 урона, пробивает щит' },
    'fire+water':  { name: 'Пар',            desc: 'ослепление: следующее плетение цели дороже на 2' },
    'earth+fire':  { name: 'Магма',          desc: '+2 урона, долгое горение (3 хода)' },
    'fire+storm':  { name: 'Плазма',         desc: '+3 урона, пробивает щит' },
    'ice+water':   { name: 'Оковы',          desc: '−1 урона, сразу замораживает (замороженного — в статую)' },
    'storm+water': { name: 'Гроза',          desc: '+1 урона, оглушение, мокрый' },
    'earth+water': { name: 'Трясина',        desc: 'половина урона, вязкость: плетения цели дороже на 1' },
    'ice+storm':   { name: 'Град',           desc: '+1 урона, раскалывает щит, озноб' },
    'earth+ice':   { name: 'Лавина',         desc: '+2 урона, озноб' },
    // Сплавы трёх стихий
    'earth+fire+water': { name: 'Гейзер',         desc: '+2 урона, ослепление' },
    'earth+ice+water':  { name: 'Ледник',         desc: 'сразу замораживает и вязкость' },
    'fire+storm+water': { name: 'Паровой взрыв',  desc: '+3 урона, гасит все плетения на траектории без ограничения' },
    'ice+storm+water':  { name: 'Ледяной шторм',  desc: '+2 урона, сразу замораживает (замороженного — в статую)' },
  };

  const ESSENCE_IDS = ['earth', 'fire', 'ice', 'storm', 'water'];

  function c(id, name, shape, comps, cost) {
    return { id, name, conns: SHAPES[shape], shape, comps, cost };
  }

  const CARDS = [
    // Пространство (фокусы)
    c('f_plain',  'Фокус',             'END', ['focus'], 1),
    c('f_fan',    'Веер',              'END', ['fan'], 2),
    c('f_nova',   'Звезда',            'END', ['nova'], 2),
    c('f_seek',   'Гончая',            'END', ['seek'], 2),
    c('f_fire',   'Огненное жало',     'END', ['focus', 'fire'], 2),
    c('f_water',  'Струя',             'END', ['focus', 'water'], 2),
    c('f_ice',    'Ледяное копьё',     'END', ['focus', 'ice'], 2),
    c('f_storm',  'Громоотвод',        'END', ['focus', 'storm'], 2),
    c('f_earth',  'Каменный наконечник','END', ['focus', 'earth'], 2),
    c('f_strike', 'Остриё',            'END', ['focus', 'strike'], 2),
    // Действия
    c('a_strike_e', 'Тычок',            'END',    ['strike'], 1),
    c('a_strike_l', 'Удар',             'LINE',   ['strike'], 1),
    c('a_strike_c', 'Изогнутый удар',   'CORNER', ['strike'], 1),
    c('a_strike_t', 'Разящий узел',     'TEE',    ['strike'], 2),
    c('a_strike_x', 'Крест ударов',     'CROSS',  ['strike'], 2),
    c('a_ward_e',   'Заслон',           'END',    ['ward'], 1),
    c('a_ward_l',   'Щит',              'LINE',   ['ward'], 1),
    c('a_ward_c',   'Изгиб щита',       'CORNER', ['ward'], 1),
    c('a_heal_l',   'Исцеление',        'LINE',   ['heal'], 1),
    c('a_heal_c',   'Мягкое исцеление', 'CORNER', ['heal'], 1),
    c('a_summon_c', 'Зов',              'CORNER', ['summon'], 2),
    c('a_summon_t', 'Круг призыва',     'TEE',    ['summon'], 2),
    // Сущности
    c('e_fire_l',  'Пламя',         'LINE',   ['fire'], 1),
    c('e_fire_c',  'Языки пламени', 'CORNER', ['fire'], 1),
    c('e_water_l', 'Поток',         'LINE',   ['water'], 1),
    c('e_water_c', 'Волна',         'CORNER', ['water'], 1),
    c('e_ice_l',   'Иней',          'LINE',   ['ice'], 1),
    c('e_ice_c',   'Ледяной излом', 'CORNER', ['ice'], 1),
    c('e_ice_e',   'Сосулька',      'END',    ['ice'], 1),
    c('e_storm_l', 'Разряд',        'LINE',   ['storm'], 1),
    c('e_storm_c', 'Зигзаг',        'CORNER', ['storm'], 1),
    c('e_earth_l', 'Камень',        'LINE',   ['earth'], 1),
    c('e_earth_c', 'Уступ',         'CORNER', ['earth'], 1),
    c('e_earth_e', 'Валун',         'END',    ['earth'], 1),
    // Время
    c('t_delay_l', 'Песочные часы',   'LINE',   ['delay'], 1),
    c('t_delay_c', 'Медленный изгиб', 'CORNER', ['delay'], 1),
    c('t_past_c',  'Петля времени',   'CORNER', ['past'], 2),
    // Связующие — без компонентов, только растят узор (и его мощь)
    c('n_end',    'Узелок',       'END',    [], 1),
    c('n_line',   'Нить',         'LINE',   [], 1),
    c('n_corner', 'Петля',        'CORNER', [], 1),
    c('n_tee',    'Развилка',     'TEE',    [], 1),
    c('n_cross',  'Перекрёсток',  'CROSS',  [], 2),
    // Комбинированные
    c('x_firestrike', 'Огненный удар', 'LINE',   ['strike', 'fire'], 2),
    c('x_frostbite',  'Обморожение',   'CORNER', ['strike', 'ice'], 2),
    c('x_shock',      'Шоковый узел',  'CORNER', ['strike', 'storm'], 2),
    c('x_stoneskin',  'Каменная кожа', 'LINE',   ['ward', 'earth'], 2),
    c('x_spring',     'Родник',        'LINE',   ['heal', 'water'], 2),
    c('x_earthfist',  'Каменный кулак','CORNER', ['strike', 'earth'], 2),
    c('x_icewater',   'Талая вода',    'LINE',   ['ice', 'water'], 2),
    c('x_glacier',    'Глетчер',       'CORNER', ['earth', 'ice'], 2),
    c('x_golem',      'Зов голема',    'TEE',    ['summon', 'earth'], 2),
    c('x_iceguard',   'Зов стража',    'CORNER', ['summon', 'ice'], 2),
    c('x_delaystrike','Отложенный удар','LINE',  ['strike', 'delay'], 2),
  ];

  const CARD_BY_ID = Object.fromEntries(CARDS.map((x) => [x.id, x]));

  function deck(spec) {
    const out = [];
    for (const [id, n] of Object.entries(spec)) for (let i = 0; i < n; i++) out.push(id);
    return out;
  }

  const PRESET_DECKS = {
    pyro: {
      name: 'Пиромант', desc: 'Огонь и Магма',
      cards: deck({ f_plain: 4, f_fire: 2, a_strike_l: 2, a_strike_c: 2, a_strike_t: 1, x_firestrike: 2, e_fire_l: 2, e_fire_c: 1, e_earth_l: 2, e_earth_c: 1, n_line: 1, n_corner: 2, n_end: 2 }),
    },
    storm: {
      name: 'Буревестник', desc: 'Вода, Молния и Гроза',
      cards: deck({ f_plain: 4, f_storm: 2, a_strike_l: 2, a_strike_c: 2, x_shock: 3, e_water_l: 2, e_water_c: 2, e_storm_l: 1, e_storm_c: 1, n_line: 2, n_corner: 1, n_end: 2 }),
    },
    cryo: {
      name: 'Криомант', desc: 'Оковы, ледяной страж и ледяная статуя',
      cards: deck({ f_plain: 4, f_ice: 1, x_icewater: 2, x_frostbite: 4, e_ice_l: 2, e_water_l: 2, a_strike_l: 2, a_strike_c: 1, x_iceguard: 1, e_ice_e: 1, n_line: 1, n_corner: 1, n_end: 2 }),
    },
    keeper: {
      name: 'Хранитель', desc: 'Каменный кулак, голем и Лавина',
      cards: deck({ f_plain: 4, f_earth: 2, x_earthfist: 4, x_stoneskin: 1, a_strike_t: 1, x_golem: 2, a_strike_l: 2, a_strike_c: 2, x_glacier: 2, e_earth_e: 1, n_line: 1, n_end: 2 }),
    },
    chrono: {
      name: 'Хрономант', desc: 'Отсрочка, откат и Гончая',
      cards: deck({ f_plain: 3, f_seek: 2, f_fan: 1, x_delaystrike: 3, t_delay_l: 2, t_past_c: 2, a_strike_l: 2, a_strike_c: 2, e_storm_l: 2, e_water_l: 1, n_line: 1, n_corner: 1, n_end: 2 }),
    },
  };

  const api = { RULES, SHAPES, COMPONENTS, KIND_NAMES, ELEMENTS, ESSENCE_IDS, CARDS, CARD_BY_ID, PRESET_DECKS, DIR: { N, E, S, W } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DOM_DATA = api;
})(typeof self !== 'undefined' ? self : this);
