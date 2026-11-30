// Duels of Magicians — данные: правила, компоненты, стихии, коллекция плетений, готовые колоды.
(function (root) {
  'use strict';

  const RULES = {
    width: 13,            // клеток по горизонтали; игрок 0 — слева, игрок 1 — справа
    height: 9,            // клеток по вертикали
    maxHp: 30,
    startMana: 12,        // мана в начале дуэли
    manaPerTurn: 6,       // +мана в начале каждого общего хода
    maxMana: 24,          // потолок маны (восстановление, Подпитка)
    handSize: 5,          // в начале хода рука добирается до этого числа
    maxHand: 8,           // Прозрение может поднять руку до этого числа
    deckSize: 40,
    maxCopies: 4,
    // Доплата маной за дальность: индекс — расстояние колонки от своего края (0 — своя ближняя).
    // Первые 3 колонки бесплатны, каждая следующая дороже на 1.
    zoneCost: [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    // Линия созданий: сколько созданий может стоять перед магом
    maxCreatures: 3,
    // Луч такой мощи и больше пробивает создание: урон сверх него идёт в мага («шторм»).
    // Слабее — останавливается на создании («стрела»).
    overflowPower: 8,
    statuePower: 8,      // мощь ледяного удара, обращающая замороженного мага в статую
    wetDuration: 3,
    chillDuration: 3,
    burnDuration: 2,
    magmaBurnDuration: 3,
    delayRounds: 2,       // Отсрочка: через сколько ходов сработает
    delayPowerMul: 1.5,   // и во сколько раз сильнее
    pastRounds: 2,        // Откат: на сколько ходов назад
    mireDuration: 3,
    blindDuration: 2,
    strikeMul: 1.5,       // урон Удара = мощь × это число (с округлением вверх)
    extinguishShare: 0.5, // луч гасит до (мощь луча × это число) плетений на пути
    actionConflict: 'explode', // 'explode' | 'majority' (эксперимент)
    armorPerHit: 4,       // Броня: на столько уменьшается каждый удар
    armorBreakPower: 8,   // удар лучом такой мощи и больше раскалывает броню
    armorDuration: 8,     // и столько ходов держится
    armorThorns: 1,       // шипы брони: столько урона получает ударивший за каждый удар
    // Узор меньше этого размера не накладывает статусов
    minStatusSize: 2,
    // Противоположные стихии гасят друг друга попарно; Вода нейтральна
    opposites: [['fire', 'ice'], ['earth', 'storm']],
  };

  // Мощь узора из S плетений: 1→1, 2→2, далее +2 за плетение (3→4, 4→6, 5→8, 6→10…), потолок 16.
  // Большие узоры окупают время и риск — это козырь контроля; маленькие быстрые — козырь агро.
  RULES.maxPower = 16;
  RULES.power = (S) => Math.min(RULES.maxPower, S + Math.max(0, S - 2));

  // Стороны: N=1, E=2, S=4, W=8
  const N = 1, E = 2, S = 4, W = 8;
  const SHAPES = { END: N, LINE: N | S, CORNER: N | E, TEE: N | E | S, CROSS: N | E | S | W };

  const COMPONENTS = {
    // Действия — форма заклинания
    strike: { kind: 'action', name: 'Удар', glyph: '⚔', desc: 'урон = мощь × 1,5' },
    ward:   { kind: 'action', name: 'Щит', glyph: '⛨', desc: 'щит = мощь; со стихией — броня' },
    heal:   { kind: 'action', name: 'Исцеление', glyph: '✚', desc: 'лечит на мощь, снимает статусы' },
    summon: { kind: 'action', name: 'Призыв', glyph: '♞', desc: 'существо, принимающее удары' },
    insight:{ kind: 'action', name: 'Прозрение', glyph: '◈', desc: 'пепел цели замешивается в её колоду, затем она добирает 1 + мощь/3 плетений (+1 за стихию)' },
    channel:{ kind: 'action', name: 'Подпитка', glyph: '✺', desc: 'цель восстанавливает мощь + 2 маны (+2 за стихию)' },
    // Сущности — стихия
    fire:   { kind: 'essence', name: 'Огонь', glyph: '🔥', desc: '+2 урона, горение' },
    water:  { kind: 'essence', name: 'Вода', glyph: '💧', desc: 'мокрый' },
    ice:    { kind: 'essence', name: 'Лёд', glyph: '❄', desc: '+2 урона, ступень холода, раскалывает броню' },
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
    ice:           { name: 'Лёд',            desc: '+2 урона, раскалывает броню, лестница холода: озноб → заморожен → ледяная статуя; мокрого сразу замораживает' },
    storm:         { name: 'Молния',         desc: '+2 урона; по мокрому ×2 и оглушение' },
    earth:         { name: 'Земля',          desc: '+2 урона, пробивает щит' },
    'fire+water':  { name: 'Пар',            desc: 'ослепление: следующее плетение цели дороже на 2' },
    'earth+fire':  { name: 'Магма',          desc: '+2 урона, долгое горение (3 хода)' },
    'fire+storm':  { name: 'Плазма',         desc: '+3 урона, пробивает щит' },
    'ice+water':   { name: 'Оковы',          desc: '−1 урона, сразу замораживает (замороженного — в статую)' },
    'storm+water': { name: 'Гроза',          desc: '+2 урона, оглушение, мокрый' },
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
    c('a_insight_l','Прозрение',        'LINE',   ['insight'], 1),
    c('a_insight_c','Озарение',         'CORNER', ['insight'], 1),
    c('a_channel_l','Подпитка',         'LINE',   ['channel'], 1),
    c('a_channel_c','Родник силы',      'CORNER', ['channel'], 1),
    c('a_insight_e','Искра знания',     'END',    ['insight'], 1),
    c('a_channel_e','Капля силы',       'END',    ['channel'], 1),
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
    c('x_firedart',   'Огненный дротик','END',   ['strike', 'fire'], 3),
    c('x_stormdart',  'Искра',          'END',   ['strike', 'storm'], 2),
    c('x_salamander', 'Зов саламандры', 'CORNER', ['summon', 'fire'], 2),
    c('x_sparkler',   'Зов искровика',  'CORNER', ['summon', 'storm'], 2),
    c('x_deepsight',  'Глубокое знание','LINE',  ['insight', 'water'], 2),
    c('x_tidewall',   'Водяной заслон', 'LINE',  ['ward', 'water'], 2),
    c('x_stonescale', 'Каменная чешуя', 'END',   ['ward', 'earth'], 2),
    c('x_waterveil',  'Водяная завеса', 'END',   ['ward', 'water'], 2),
    c('x_waterwhip',  'Водяной хлыст',  'LINE',  ['strike', 'water'], 2),
  ];

  // ---------- Классы ----------
  // У каждого класса — свои плетения (плюс нейтральные, доступные всем) и способность:
  // раз за свой ход, за ману, не заменяет выкладку плетения.
  const CLASSES = {
    pyro: {
      name: 'Пиромант', archetype: 'Агро', glyph: '🔥',
      ability: { id: 'spark', name: 'Искра', cost: 3, desc: '1 урона противнику (слабый удар — останавливается на создании)' },
    },
    storm: {
      name: 'Буревестник', archetype: 'Баланс', glyph: '⚡',
      ability: { id: 'downpour', name: 'Ливень', cost: 3, desc: 'оба мага мокрые (огонь по мокрому гаснет паром); если противник уже был мокрым — ещё 2 урона молнией' },
    },
    keeper: {
      name: 'Хранитель', archetype: 'Баланс', glyph: '⛰',
      ability: { id: 'stance', name: 'Каменная стойка', cost: 2, desc: 'броня на 3 хода (−4 с каждого удара, шипы) — против частых мелких ударов' },
    },
    cryo: {
      name: 'Криомант', archetype: 'Контроль', glyph: '❄',
      ability: { id: 'chill', name: 'Стужа', cost: 2, desc: 'раскалывает броню; Озноб противнику; мокрого — замораживает (пропуск хода); уже озябшему или замороженному — 1 урона' },
    },
    chrono: {
      name: 'Хрономант', archetype: 'Контроль', glyph: '⏳',
      ability: { id: 'unravel', name: 'Распутывание', cost: 1, target: 'tile', desc: 'погасить любое активное плетение на поле (заряженный узор при этом развеивается)' },
    },
  };

  // Какому классу доступно плетение. Не указано — нейтральное (доступно всем).
  const CARD_CLASSES = {
    pyro: ['f_fire', 'e_fire_l', 'e_fire_c', 'x_firestrike', 'x_firedart', 'x_salamander', 'f_seek'],
    storm: ['f_storm', 'e_storm_l', 'e_storm_c', 'x_shock', 'x_stormdart', 'x_sparkler', 'x_waterwhip', 'x_tidewall', 'x_waterveil', 'f_water', 'x_spring'],
    keeper: ['f_earth', 'e_earth_l', 'e_earth_c', 'e_earth_e', 'x_earthfist', 'x_stoneskin', 'x_stonescale', 'x_golem', 'x_spring'],
    cryo: ['f_ice', 'e_ice_l', 'e_ice_c', 'e_ice_e', 'x_frostbite', 'x_icewater', 'x_iceguard', 'x_glacier', 'a_insight_l', 'a_insight_c', 'a_insight_e'],
    chrono: ['t_delay_l', 't_delay_c', 't_past_c', 'x_delaystrike', 'f_fan', 'f_nova', 'f_seek', 'x_deepsight', 'a_insight_l', 'a_insight_c', 'a_insight_e', 'e_storm_l', 'e_storm_c', 'x_stormdart'],
  };
  for (const card of CARDS) card.classes = [];
  for (const [cls, ids] of Object.entries(CARD_CLASSES)) for (const id of ids) {
    const card = CARDS.find((c) => c.id === id);
    if (!card) throw new Error('нет плетения ' + id);
    card.classes.push(cls);
  }
  const cardAllowed = (card, cls) => !card.classes.length || card.classes.includes(cls);

  const CARD_BY_ID = Object.fromEntries(CARDS.map((x) => [x.id, x]));

  function deck(spec) {
    const out = [];
    for (const [id, n] of Object.entries(spec)) for (let i = 0; i < n; i++) out.push(id);
    return out;
  }

  // Готовые колоды по трём стратегиям: агро, контроль, баланс
  const PRESET_DECKS = {
    pyro: {
      name: 'Пиромант', archetype: 'Агро', desc: 'быстрые огненные дротики, саламандры, Гончая',
      cards: deck({ f_plain: 4, f_fire: 3, f_seek: 1, x_firedart: 3, x_firestrike: 3, a_strike_l: 3, a_strike_c: 3, e_fire_l: 2, e_fire_c: 2, x_salamander: 3, a_channel_l: 2, n_end: 3, n_corner: 2, a_strike_e: 2, n_line: 4 }),
    },
    storm: {
      name: 'Буревестник', archetype: 'Баланс', desc: 'намочить и ударить молнией, искровики',
      cards: deck({ f_plain: 4, f_storm: 3, a_strike_l: 4, a_strike_c: 3, x_shock: 4, e_storm_l: 2, x_waterwhip: 3, e_water_l: 2, x_waterveil: 4, x_stormdart: 2, n_line: 2, n_end: 4, a_strike_e: 3 }),
    },
    cryo: {
      name: 'Криомант', archetype: 'Контроль', desc: 'оковы, ледяной страж, добор и статуя',
      cards: deck({ f_plain: 4, f_ice: 3, x_icewater: 2, x_frostbite: 4, x_glacier: 2, e_ice_l: 2, a_strike_l: 4, a_strike_c: 4, a_strike_e: 3, a_strike_t: 1, x_iceguard: 1, a_insight_e: 3, n_end: 3, n_corner: 2, e_ice_e: 2 }),
    },
    keeper: {
      name: 'Хранитель', archetype: 'Баланс', desc: 'каменный кулак, голем, щиты и лечение',
      cards: deck({ f_plain: 4, f_earth: 3, x_earthfist: 4, x_stonescale: 3, a_strike_t: 2, x_golem: 4, a_strike_l: 4, a_strike_c: 3, e_earth_c: 2, e_earth_e: 2, e_earth_l: 1, n_line: 2, n_end: 4, a_strike_e: 2 }),
    },
    chrono: {
      name: 'Хрономант', archetype: 'Контроль', desc: 'отсрочка, откат, Веер и Звезда, добор и мана',
      cards: deck({ f_plain: 4, f_seek: 3, f_fan: 2, x_delaystrike: 4, t_delay_l: 2, t_past_c: 3, a_strike_l: 4, a_strike_c: 3, e_storm_l: 3, e_water_l: 2, x_deepsight: 1, a_insight_e: 4, n_end: 3, x_stormdart: 2 }),
    },
  };

  const api = { RULES, SHAPES, COMPONENTS, KIND_NAMES, ELEMENTS, CLASSES, cardAllowed, ESSENCE_IDS, CARDS, CARD_BY_ID, PRESET_DECKS, DIR: { N, E, S, W } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DOM_DATA = api;
})(typeof self !== 'undefined' ? self : this);
