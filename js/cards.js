// Duels of Magicians — данные v2: правила, компоненты, плетения, школы, готовые гримуары.
// v2: плетения без поворотов и связей; узор — соседние по сторонам плетения; Фокус запускает узор;
// у каждого плетения время каста; гримуар доступен целиком каждый ход.
(function (root) {
  'use strict';

  const RULES = {
    width: 13,            // клеток по горизонтали; игрок 0 — слева, игрок 1 — справа
    height: 9,            // клеток по вертикали
    maxHp: 30,
    startMana: 6,
    manaPerTurn: 4,
    maxMana: 16,
    timePerTurn: 4,       // время каста на ход: сумма времени выложенных за ход плетений не больше этого
    threadBudget: 20,     // нитей на гримуар: вид плетения стоит столько нитей, сколько его мана
    grimoireTypes: 12,    // не больше видов в гримуаре (Фокус и Нить есть всегда и не считаются)
    fatigueStart: 12,     // после этого хода — истощение: 1, 2, 3… здоровья в начале хода
    // Доплата маной за дальность: индекс — расстояние колонки от своего края (0 — своя ближняя)
    zoneCost: [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    maxCreatures: 3,
    overflowPower: 8,     // луч такой мощи пробивает создание, остаток урона идёт в мага
    statuePower: 8,       // лёд такой мощи обращает замороженного мага в статую
    strikeMul: 1.5,       // урон Удара = мощь × это число (вверх)
    extinguishShare: 0.5, // луч гасит до (мощь × это число) чужих плетений на пути
    wetDuration: 3,
    chillDuration: 3,
    burnDuration: 2,
    magmaBurnDuration: 3,
    blindDuration: 2,
    slowDuration: 1,      // Скованность: столько ходов у мага на 1 время меньше
    armorPerHit: 4,
    armorDuration: 4,
    armorThorns: 1,
    minStatusSize: 2,     // узор меньше этого не накладывает статусов
  };
  // Мощь узора из S плетений: 1→1, 2→2, 3→4, 4→6, 5→8…, потолок 16
  RULES.maxPower = 16;
  RULES.power = (S) => Math.min(RULES.maxPower, S + Math.max(0, S - 2));

  // Компоненты. kind: action — что делаем; element — из чего; modifier — как меняем (параметр и направление);
  // focus — запуск и луч. opposite — противоположный модификатор (гасят друг друга попарно).
  const COMPONENTS = {
    strike:  { kind: 'action', name: 'Удар', glyph: '⚔', desc: 'урон = мощь × 1,5; летит в противника' },
    ward:    { kind: 'action', name: 'Щит', glyph: '⛨', desc: 'щит = мощь (+1 за каждый элемент и модификатор; камень ×1,5); на себя' },
    summon:  { kind: 'action', name: 'Призыв', glyph: '♞', desc: 'создание (здоровье = мощь + бонус вида) встаёт в линию перед магом и ловит удары; тает на 1 здоровья каждый ход; на себя' },
    channel: { kind: 'action', name: 'Подпитка', glyph: '✺', desc: 'маг восстанавливает мощь + 2 маны; на себя' },
    water:   { kind: 'element', name: 'Вода', glyph: '💧', desc: 'мокрый: молния бьёт вдвое, холод сразу замораживает, жар даёт пар' },
    stone:   { kind: 'element', name: 'Камень', glyph: '🪨', desc: '+2 урона, сквозь щит' },
    air:     { kind: 'element', name: 'Воздух', glyph: '🌬', desc: 'луч сметает на пути вдвое больше плетений' },
    metal:   { kind: 'element', name: 'Металл', glyph: '⚙', desc: '+1 урона, раскалывает броню; в щите — броня' },
    heat:    { kind: 'modifier', name: 'Жар', param: 'температура', dir: '+', opposite: 'cold', glyph: '🔥', desc: '+2 урона, горение' },
    cold:    { kind: 'modifier', name: 'Холод', param: 'температура', dir: '−', opposite: 'heat', glyph: '❄', desc: '+1 урона, озноб → заморозка → статуя' },
    haste:   { kind: 'modifier', name: 'Ускорение', param: 'скорость', dir: '+', opposite: 'slow', glyph: '⚡', desc: 'пробивает создание: урон сверх него идёт в мага' },
    slow:    { kind: 'modifier', name: 'Замедление', param: 'скорость', dir: '−', opposite: 'haste', glyph: '🐌', desc: 'скованность: в следующий ход у цели на 1 время меньше' },
    grow:    { kind: 'modifier', name: 'Рост', param: 'размер', dir: '+', opposite: 'shrink', glyph: '⬆', desc: '+2 к мощи узора' },
    shrink:  { kind: 'modifier', name: 'Сжатие', param: 'размер', dir: '−', opposite: 'grow', glyph: '⬇', desc: 'точность: −1 урона, но мимо щита и брони' },
    focus:   { kind: 'focus', name: 'Фокус', glyph: '➤', desc: 'запускает узор в конце хода; луч летит по ряду к цели' },
  };
  const KIND_NAMES = { action: 'Действие', element: 'Элемент', modifier: 'Модификатор', focus: 'Фокус' };

  // Узнаваемые сочетания элемента и модификатора — имена для заклинаний (эффекты складываются по правилам)
  const NAMED = {
    'water+cold': 'Ледяная глыба', 'water+heat': 'Пар', 'stone+heat': 'Магма', 'air+heat': 'Пламя',
    'air+haste': 'Молния', 'air+cold': 'Стужа', 'stone+grow': 'Лавина', 'metal+haste': 'Клинок',
    'metal+cold': 'Ледяная сталь', 'water+slow': 'Трясина', 'stone+shrink': 'Каменное жало', 'water+haste': 'Поток',
  };

  // Плетение: компоненты, мана, время каста. Простое — 1 мана и 1 время; двухкомпонентное — 2 и 2.
  function c(id, name, comps, cost, time, extra) {
    return Object.assign({ id, name, comps, cost, time }, extra || {});
  }
  const CARDS = [
    // ---- Всегда доступны каждому магу ----
    c('focus', 'Фокус', ['focus'], 1, 1),
    c('link', 'Нить', [], 1, 1),
    // ---- Нейтральные ----
    c('a_strike', 'Удар', ['strike'], 1, 1),
    c('a_ward', 'Щит', ['ward'], 1, 1),
    c('a_summon', 'Зов', ['summon'], 2, 2),
    c('a_channel', 'Подпитка', ['channel'], 1, 1),
    // ---- Элементы ----
    c('e_water', 'Вода', ['water'], 1, 1),
    c('e_stone', 'Камень', ['stone'], 1, 1),
    c('e_air', 'Воздух', ['air'], 1, 1),
    c('e_metal', 'Металл', ['metal'], 1, 1),
    // ---- Модификаторы ----
    c('m_heat', 'Жар', ['heat'], 1, 1),
    c('m_cold', 'Холод', ['cold'], 1, 1),
    c('m_haste', 'Ускорение', ['haste'], 1, 1),
    c('m_slow', 'Замедление', ['slow'], 1, 1),
    c('m_grow', 'Рост', ['grow'], 1, 1),
    c('m_shrink', 'Сжатие', ['shrink'], 1, 1),
    // ---- Сочетания: два компонента в одном плетении (дороже, но экономят клетку) ----
    c('x_icebolt', 'Ледяная глыба', ['water', 'cold'], 2, 2),
    c('x_steam', 'Пар', ['water', 'heat'], 2, 2),
    c('x_magma', 'Магма', ['stone', 'heat'], 2, 2),
    c('x_flame', 'Пламя', ['air', 'heat'], 2, 2),
    c('x_lightning', 'Молния', ['air', 'haste'], 2, 2),
    c('x_blade', 'Клинок', ['metal', 'haste'], 2, 2),
    c('x_firestrike', 'Огненный удар', ['strike', 'heat'], 2, 2),
    c('x_froststrike', 'Ледяной удар', ['strike', 'cold'], 2, 2),
    c('x_stonefist', 'Каменный кулак', ['strike', 'stone'], 2, 2),
    c('x_stoneskin', 'Каменная кожа', ['ward', 'stone'], 2, 2),
    c('x_plate', 'Латы', ['ward', 'metal'], 2, 2),
    c('f_fire', 'Огненное жало', ['focus', 'heat'], 2, 2),
    c('f_ice', 'Ледяное копьё', ['focus', 'cold'], 2, 2),
    // ---- Элементали: Призыв с элементом, тяжёлые (время 3) ----
    c('s_salamander', 'Зов саламандры', ['summon', 'heat'], 3, 3),
    c('s_undine', 'Зов ундины', ['summon', 'water'], 3, 3),
    c('s_golem', 'Зов голема', ['summon', 'stone'], 3, 3),
    c('s_sylph', 'Зов сильфа', ['summon', 'air'], 3, 3),
    c('s_iceguard', 'Зов стража', ['summon', 'cold'], 3, 3),
  ];
  const CARD_BY_ID = Object.fromEntries(CARDS.map((x) => [x.id, x]));
  // Фокус и Нить есть у каждого мага всегда, вне гримуара
  const ALWAYS = ['focus', 'link'];

  // Школы. v2 — пока одна: Элементалист (остальные переводятся после проверки правил).
  const CLASSES = {
    elemental: {
      name: 'Элементалист', school: 'Школа Стихий', archetype: 'Агро', glyph: '🔥',
      desc: 'вода, камень, воздух, металл и все модификаторы, элементали; лечения нет',
      ability: { id: 'downpour', name: 'Ливень', cost: 3, desc: 'оба мага мокрые (молния по мокрому — вдвое, холод — сразу заморозка, жар — пар); если противник уже был мокрым — ещё 2 урона' },
    },
  };
  const CARD_CLASSES = { elemental: CARDS.filter((x) => !ALWAYS.includes(x.id)).map((x) => x.id) };
  for (const card of CARDS) card.classes = [];
  for (const [cls, ids] of Object.entries(CARD_CLASSES)) for (const id of ids) CARD_BY_ID[id].classes.push(cls);
  const NEUTRAL = ['a_strike', 'a_ward', 'a_summon', 'a_channel'];
  for (const id of NEUTRAL) CARD_BY_ID[id].classes = []; // нейтральные — всем
  const cardAllowed = (card, cls) => !ALWAYS.includes(card.id) && (!card.classes.length || card.classes.includes(cls));

  // Гримуар: список видов плетений. Нити = сумма маны видов.
  const threadCost = (ids) => ids.reduce((a, id) => a + CARD_BY_ID[id].cost, 0);
  function grimoireError(ids, cls) {
    if (!ids.length) return 'гримуар пуст';
    if (new Set(ids).size !== ids.length) return 'вид повторяется';
    if (ids.length > RULES.grimoireTypes) return `видов больше ${RULES.grimoireTypes}`;
    for (const id of ids) {
      const card = CARD_BY_ID[id];
      if (!card || !cardAllowed(card, cls)) return `плетение ${id} нельзя взять`;
    }
    if (threadCost(ids) > RULES.threadBudget) return `нитей больше ${RULES.threadBudget}`;
    return null;
  }

  // Готовые гримуары Элементалиста
  const PRESET_GRIMOIRES = {
    'elemental:aggro': { cls: 'elemental', archetype: 'Агро', desc: 'огонь и молния, саламандра — быстрые удары',
      ids: ['a_strike', 'x_firestrike', 'x_lightning', 'f_fire', 'm_heat', 'm_haste', 'e_air', 'x_flame', 's_salamander', 'm_grow'] },
    'elemental:balance': { cls: 'elemental', archetype: 'Баланс', desc: 'намочить и ударить молнией или заморозить; голем и каменная кожа',
      ids: ['a_strike', 'e_water', 'x_lightning', 'x_icebolt', 'x_stoneskin', 's_golem', 'm_cold', 'e_stone', 'a_ward', 'm_grow'] },
    'elemental:control': { cls: 'elemental', archetype: 'Контроль', desc: 'холод и замедление, ледяной страж, большие узоры',
      ids: ['a_strike', 'x_froststrike', 'f_ice', 'e_water', 'm_slow', 'm_cold', 'm_grow', 'x_plate', 's_iceguard', 'a_channel'] },
  };
  for (const [k, g] of Object.entries(PRESET_GRIMOIRES)) {
    g.key = k;
    g.name = `${CLASSES[g.cls].name}: ${g.archetype.toLowerCase()}`;
    const err = grimoireError(g.ids, g.cls);
    if (err) throw new Error(`гримуар ${k}: ${err}`);
  }
  const defaultGrimoire = (cls) => Object.keys(PRESET_GRIMOIRES).find((k) => PRESET_GRIMOIRES[k].cls === cls && PRESET_GRIMOIRES[k].archetype === CLASSES[cls].archetype);

  const api = { RULES, COMPONENTS, KIND_NAMES, NAMED, CARDS, CARD_BY_ID, ALWAYS, CLASSES, cardAllowed, threadCost, grimoireError, PRESET_GRIMOIRES, defaultGrimoire };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DOM_DATA = api;
})(typeof self !== 'undefined' ? self : this);
