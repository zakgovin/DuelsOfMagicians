// Duels of Magicians — данные v2: правила, компоненты, плетения, школы, готовые гримуары.
// v2: плетения без поворотов и связей; узор — соседние по сторонам плетения; Фокус запускает узор;
// у каждого плетения время каста; гримуар доступен целиком каждый ход.
(function (root) {
  'use strict';

  const RULES = {
    width: 13,            // клеток по горизонтали; игрок 0 — слева, игрок 1 — справа
    height: 9,            // клеток по вертикали
    maxHp: 40,
    startMana: 20,        // единый запас маны на весь бой (прироста по ходам нет)
    manaPerTurn: 0,
    maxMana: 20,          // выше запаса Подпитка не поднимает
    timePerTurn: 3,       // время каста на ход: сумма времени выложенных за ход плетений не больше этого
    threadBudget: 10,     // нитей на гримуар: простой вид — 1 нить, Призыв — 2
    grimoireTypes: 8,     // не больше видов в гримуаре (Фокус и Нить есть всегда и не считаются)
    fatigueStart: 12,     // после этого хода — истощение: 1, 2, 3… здоровья в начале хода
    // Доплата маной за дальность: индекс — расстояние колонки от своего края (0 — своя ближняя)
    zoneCost: [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    maxCreatures: 3,
    overflowPower: 8,     // луч такой мощи пробивает создание, остаток урона идёт в мага
    statuePower: 10,      // лёд такой мощи обращает замороженного мага в статую
    strikeMul: 1.5,       // урон Удара = мощь × это число (вверх)
    summonMul: 1.5,       // здоровье создания = мощь × это число (вверх) + бонусы элементов
    brittleDamage: 3,     // хрупкие (каменные) и замороженные создания: столько лишнего урона от холода и мощи overflowPower+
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
    summon:  { kind: 'action', name: 'Призыв', glyph: '♞', desc: 'создание встаёт в линию перед магом и ловит удары; кто это — решает элемент (или Жар/Холод), модификаторы меняют его; тает на 1 здоровья каждый ход; на себя' },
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

  // Плетение — один компонент (атомарное). cost — мана (тратится из единого запаса на бой, плюс доплата за дальность);
  // threads — сколько нитей вид стоит в гримуаре; time — время каста.
  function c(id, name, comps, threads, time) { return { id, name, comps, cost: threads, threads, time }; }
  const CARDS = [
    // ---- Всегда доступны каждому магу ----
    c('focus', 'Фокус', ['focus'], 1, 1),
    c('link', 'Нить', [], 1, 1),
    // ---- Действия ----
    c('a_strike', 'Удар', ['strike'], 1, 1),
    c('a_ward', 'Щит', ['ward'], 1, 1),
    c('a_summon', 'Призыв', ['summon'], 2, 2),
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
  ];
  const CARD_BY_ID = Object.fromEntries(CARDS.map((x) => [x.id, x]));
  // Фокус и Нить есть у каждого мага всегда, вне гримуара
  const ALWAYS = ['focus', 'link'];

  // Школы. v2 — пока одна: Элементалист (остальные переводятся после проверки правил).
  const CLASSES = {
    elemental: {
      name: 'Элементалист', school: 'Школа Стихий', archetype: 'Агро', glyph: '🔥',
      desc: 'вода, камень, воздух, металл и все модификаторы, призыв элементалей; лечения нет',
      ability: { id: 'downpour', name: 'Ливень', glyph: '🌧', cost: 3, desc: 'мокнут оба мага или создания перед ними (молния по мокрому — вдвое, холод — сразу заморозка, жар — пар); если противник уже был мокрым — ещё 2 урона' },
    },
  };
  const CARD_CLASSES = { elemental: CARDS.filter((x) => !ALWAYS.includes(x.id)).map((x) => x.id) };
  for (const card of CARDS) card.classes = [];
  for (const [cls, ids] of Object.entries(CARD_CLASSES)) for (const id of ids) CARD_BY_ID[id].classes.push(cls);
  const NEUTRAL = ['a_strike', 'a_ward', 'a_summon', 'a_channel'];
  for (const id of NEUTRAL) CARD_BY_ID[id].classes = []; // нейтральные — всем
  const cardAllowed = (card, cls) => !ALWAYS.includes(card.id) && (!card.classes.length || card.classes.includes(cls));

  // Гримуар: список видов плетений. Нити = сумма маны видов.
  const threadCost = (ids) => ids.reduce((a, id) => a + CARD_BY_ID[id].threads, 0);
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
    'elemental:aggro': { cls: 'elemental', archetype: 'Агро', desc: 'жар, ускорение и рост — быстрые сильные удары; ифрит',
      ids: ['a_strike', 'm_heat', 'm_haste', 'm_grow', 'e_air', 'e_stone', 'a_summon', 'm_shrink'] },
    'elemental:balance': { cls: 'elemental', archetype: 'Баланс', desc: 'намочить и ударить молнией или заморозить; щиты и големы',
      ids: ['a_strike', 'a_ward', 'e_water', 'e_air', 'm_haste', 'm_cold', 'e_stone', 'a_summon'] },
    'elemental:control': { cls: 'elemental', archetype: 'Контроль', desc: 'холод и замедление, броня, большие узоры',
      ids: ['a_strike', 'a_ward', 'm_cold', 'm_slow', 'e_water', 'e_metal', 'm_grow', 'a_channel'] },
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
