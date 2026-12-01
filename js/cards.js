// Duels of Magicians — данные: правила, компоненты, стихии, коллекция плетений, готовые колоды.
(function (root) {
  'use strict';

  const RULES = {
    width: 13,            // клеток по горизонтали; игрок 0 — слева, игрок 1 — справа
    height: 9,            // клеток по вертикали
    maxHp: 40,
    startMana: 6,         // мана в начале дуэли (весь гримуар доступен сразу — старт скромный)
    manaPerTurn: 4,       // +мана в начале каждого общего хода
    maxMana: 16,          // потолок маны (восстановление, Подпитка)
    // Гримуар: маг заранее сплетает набор плетений из запаса нитей силы (колоды и добора нет)
    threadBudget: 30,     // нитей на гримуар; заряд плетения стоит столько нитей, сколько его базовая мана
    grimoireTypes: 12,    // не больше видов плетений в гримуаре (связующие не считаются — они есть всегда)
    maxCharges: 4,        // зарядов одного вида
    rechargeRounds: 2,    // заряд возвращается через столько ходов после того, как плетение выгорело
    fatigueStart: 12,     // после этого хода — истощение: в начале хода оба теряют 1, 2, 3… здоровья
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


  // Правила новых школ (v1.0)
  Object.assign(RULES, {
    mirrorDuration: 3,    // Зеркало на себе: следующее вредное заклинание уходит в противника
    snareDuration: 3,     // Захват на противнике: его следующее полезное заклинание достаётся тебе
    regenDuration: 3,     // Рост (Жизнь): +regenAmount здоровья в начале хода
    regenAmount: 1,
    pactPower: 2,         // Кровь: +мощь за каждое плетение Крови в узоре…
    pactCost: 2,          // …и столько здоровья платит замкнувший
    charmRatio: 2,        // Очарование переманивает создание, если мощь × это число ≥ его здоровья
    prophecyBase: 2,      // Прорицание: смотрит 2 + мощь/3 верхних плетений колоды
    foresightDuration: 2, // Предвидение: действует в следующий ход
    bendSteps: 60,        // предохранитель от бесконечных петель лучей в Изломах
    sacrificeHp: 3,       // Жертва (Демонолог): здоровье → мана
    sacrificeMana: 4,
  });

  const COMPONENTS = {
    // Действия — форма заклинания
    strike: { kind: 'action', name: 'Удар', glyph: '⚔', desc: 'урон = мощь × 1,5' },
    force:  { kind: 'action', name: 'Сила', glyph: '✦', desc: 'чистая сила: урон = мощь × 1,5 мимо брони, гасит вдвое больше плетений на пути; стихии в узоре не действуют' },
    ward:   { kind: 'action', name: 'Щит', glyph: '⛨', desc: 'щит = мощь; со стихией — броня' },
    heal:   { kind: 'action', name: 'Исцеление', glyph: '✚', desc: 'лечит на мощь, снимает статусы' },
    summon: { kind: 'action', name: 'Призыв', glyph: '♞', desc: 'создание встаёт в линию и ловит удары' },
    construct: { kind: 'action', name: 'Барьер', glyph: '▦', desc: 'неживое создание: здоровье мощь + 2, встаёт первым, не принимает статусов, его нельзя очаровать' },
    insight:{ kind: 'action', name: 'Прозрение', glyph: '◈', desc: 'цель досрочно восстанавливает 1 + мощь/3 израсходованных зарядов (+1 за стихию)' },
    channel:{ kind: 'action', name: 'Подпитка', glyph: '✺', desc: 'цель восстанавливает мощь + 2 маны (+2 за стихию)' },
    age:    { kind: 'action', name: 'Старение', glyph: '⌛', desc: 'в противника — старит: урон = мощь мимо щита, брони и созданий; в себя — омолаживает: лечит мощь + 2, снимает статусы' },
    charm:  { kind: 'action', name: 'Очарование', glyph: '♥', desc: 'первое создание цели переходит на сторону замкнувшего (если мощь × 2 ≥ его здоровья, иначе получает урон = мощь); нет созданий — искушение: цель теряет заряд самого дорогого плетения' },
    reflect:{ kind: 'action', name: 'Зеркало', glyph: '◐', desc: 'на себя — Зеркало: следующее вредное заклинание уходит в противника; в противника — Захват: его следующее полезное заклинание достаётся тебе' },
    divine: { kind: 'action', name: 'Прорицание', glyph: '☉', desc: 'цель выбирает одно из израсходованных плетений — его заряд возвращается сразу (выбор из 2 + мощь/3)' },
    foresee:{ kind: 'action', name: 'Предвидение', glyph: '👁', desc: 'в следующий ход цель видит одно плетение из скрытого плана противника' },
    // Сущности — стихия
    fire:   { kind: 'essence', name: 'Огонь', glyph: '🔥', desc: '+2 урона, горение' },
    water:  { kind: 'essence', name: 'Вода', glyph: '💧', desc: 'мокрый' },
    ice:    { kind: 'essence', name: 'Лёд', glyph: '❄', desc: '+2 урона, ступень холода, раскалывает броню' },
    storm:  { kind: 'essence', name: 'Молния', glyph: '⚡', desc: '+2 урона, ×2 по мокрому' },
    earth:  { kind: 'essence', name: 'Земля', glyph: '⛰', desc: '+2 урона, сквозь щит' },
    life:   { kind: 'essence', name: 'Жизнь', glyph: '🌿', desc: '+1 урона и замкнувший лечится на 2; в щите и лечении — рост: +1 здоровья в начале хода 3 хода' },
    // Пространство — куда летит (только на концевых плетениях)
    focus:  { kind: 'space', name: 'Фокус', glyph: '➤', desc: 'один луч по стрелке' },
    seek:   { kind: 'space', name: 'Гончая', glyph: '◎', desc: 'луч в противника того, кто замкнул узор' },
    bend:   { kind: 'space', name: 'Излом', glyph: '↪', desc: 'любой луч, проходящий через это плетение, поворачивает по его стрелке; луч Излом не гасит' },
    // Время — когда сработает
    delay:  { kind: 'time', name: 'Отсрочка', glyph: '⏳', desc: 'сработает через 2 хода, мощь ×1.5' },
    past:   { kind: 'time', name: 'Откат', glyph: '⟲', desc: 'цель сначала возвращается в состояние 2 хода назад' },
    revive: { kind: 'time', name: 'Возврат', glyph: '↺', desc: 'луч не гасит плетения на пути, а возвращает к жизни выгоревшие — они становятся плетениями замкнувшего' },
    // Кровь — плата здоровьем за мощь
    pact:   { kind: 'blood', name: 'Кровь', glyph: '🩸', desc: '+2 к мощи узора; замкнувший платит 2 здоровья' },
  };

  const KIND_NAMES = { action: 'Действие', essence: 'Сущность', space: 'Пространство', time: 'Время', blood: 'Кровь' };

  const ELEMENTS = {
    pure:          { name: 'Чистая магия',  desc: 'урон = мощь' },
    fire:          { name: 'Огонь',          desc: '+2 урона, горение; мокрого не жжёт (пар), растапливает лёд' },
    water:         { name: 'Вода',           desc: 'мокрый, тушит горение' },
    ice:           { name: 'Лёд',            desc: '+2 урона, раскалывает броню, лестница холода: озноб → заморожен → ледяная статуя; мокрого сразу замораживает' },
    storm:         { name: 'Молния',         desc: '+2 урона; по мокрому ×2 и оглушение' },
    earth:         { name: 'Земля',          desc: '+2 урона, пробивает щит' },
    life:          { name: 'Жизнь',          desc: '+1 урона, замкнувший лечится на 2; в щите и лечении — рост (+1 здоровья в начале хода, 3 хода)' },
    'fire+water':  { name: 'Пар',            desc: 'ослепление: следующее плетение цели дороже на 2' },
    'earth+fire':  { name: 'Магма',          desc: '+2 урона, долгое горение (3 хода)' },
    'fire+storm':  { name: 'Плазма',         desc: '+3 урона, пробивает щит' },
    'ice+water':   { name: 'Оковы',          desc: '−1 урона, сразу замораживает (замороженного — в статую)' },
    'storm+water': { name: 'Гроза',          desc: '+2 урона, оглушение, мокрый' },
    'earth+water': { name: 'Трясина',        desc: 'половина урона, вязкость: плетения цели дороже на 1' },
    'ice+storm':   { name: 'Град',           desc: '+1 урона, раскалывает щит, озноб' },
    'earth+ice':   { name: 'Лавина',         desc: '+2 урона, озноб' },
    'fire+ice':    { name: 'Пламя бездны',   desc: 'только у Демонолога (у других огонь и лёд гасят друг друга): +3 урона, горение и озноб' },
    'earth+life':  { name: 'Корни',          desc: '+2 урона, вязкость, замкнувший лечится на 2' },
    'life+water':  { name: 'Роса',           desc: '+1 урона, мокрый, замкнувший лечится на 3' },
    // Сплавы трёх стихий
    'earth+fire+water': { name: 'Гейзер',         desc: '+2 урона, ослепление' },
    'earth+ice+water':  { name: 'Ледник',         desc: 'сразу замораживает и вязкость' },
    'fire+storm+water': { name: 'Паровой взрыв',  desc: '+3 урона, гасит все плетения на траектории без ограничения' },
    'ice+storm+water':  { name: 'Ледяной шторм',  desc: '+2 урона, сразу замораживает (замороженного — в статую)' },
    'earth+life+water': { name: 'Чаща',           desc: '+2 урона, вязкость, мокрый, замкнувший лечится на 2' },
  };
  // Сплав, которого нет в таблице (например, чужие стихии в перехваченном узоре): +1 урона за стихию
  function elementInfo(key) {
    if (ELEMENTS[key]) return ELEMENTS[key];
    return { name: key.split('+').map((e) => ELEMENTS[e] ? ELEMENTS[e].name : e).join(' и '), desc: '+1 урона за каждую стихию', generic: true };
  }

  const ESSENCE_IDS = ['earth', 'fire', 'ice', 'life', 'storm', 'water'];

  // creature — какое создание вызывает плетение Призыва (иначе — по стихии узора)
  function c(id, name, shape, comps, cost, creature) {
    const card = { id, name, conns: SHAPES[shape], shape, comps, cost };
    if (creature) card.creature = creature;
    return card;
  }

  const CARDS = [
    // ---- Нейтральные: доступны всем ----
    c('f_plain',  'Фокус',             'END', ['focus'], 1),
    c('f_strike', 'Остриё',            'END', ['focus', 'strike'], 2),
    c('f_seek',   'Гончая',            'END', ['seek'], 2),
    c('a_strike_e', 'Тычок',            'END',    ['strike'], 1),
    c('a_strike_l', 'Удар',             'LINE',   ['strike'], 1),
    c('a_strike_c', 'Изогнутый удар',   'CORNER', ['strike'], 1),
    c('a_strike_t', 'Разящий узел',     'TEE',    ['strike'], 2),
    c('a_strike_x', 'Крест ударов',     'CROSS',  ['strike'], 2),
    c('a_ward_e',   'Заслон',           'END',    ['ward'], 1),
    c('a_ward_l',   'Щит',              'LINE',   ['ward'], 1),
    c('a_ward_c',   'Изгиб щита',       'CORNER', ['ward'], 1),
    c('a_summon_c', 'Зов',              'CORNER', ['summon'], 2),
    c('a_channel_l','Подпитка',         'LINE',   ['channel'], 1),
    c('a_channel_c','Родник силы',      'CORNER', ['channel'], 1),
    c('a_channel_e','Капля силы',       'END',    ['channel'], 1),
    c('n_end',    'Узелок',       'END',    [], 1),
    c('n_line',   'Нить',         'LINE',   [], 1),
    c('n_corner', 'Петля',        'CORNER', [], 1),
    c('n_tee',    'Развилка',     'TEE',    [], 1),
    c('n_cross',  'Перекрёсток',  'CROSS',  [], 2),
    // ---- Стихии (Элементалист; огонь и лёд — ещё Демонолог; земля и вода — ещё Друид) ----
    c('f_fire',   'Огненное жало',     'END', ['focus', 'fire'], 2),
    c('f_water',  'Струя',             'END', ['focus', 'water'], 2),
    c('f_ice',    'Ледяное копьё',     'END', ['focus', 'ice'], 2),
    c('f_storm',  'Громоотвод',        'END', ['focus', 'storm'], 2),
    c('f_earth',  'Каменный наконечник','END', ['focus', 'earth'], 2),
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
    c('x_firestrike', 'Огненный удар', 'LINE',   ['strike', 'fire'], 2),
    c('x_frostbite',  'Обморожение',   'CORNER', ['strike', 'ice'], 2),
    c('x_shock',      'Шоковый узел',  'CORNER', ['strike', 'storm'], 2),
    c('x_earthfist',  'Каменный кулак','CORNER', ['strike', 'earth'], 2),
    c('x_waterwhip',  'Водяной хлыст', 'LINE',   ['strike', 'water'], 2),
    c('x_firedart',   'Огненный дротик','END',   ['strike', 'fire'], 3),
    c('x_stormdart',  'Искра',          'END',   ['strike', 'storm'], 2),
    c('x_icewater',   'Талая вода',    'LINE',   ['ice', 'water'], 2),
    c('x_glacier',    'Глетчер',       'CORNER', ['earth', 'ice'], 2),
    c('x_stoneskin',  'Каменная кожа', 'LINE',   ['ward', 'earth'], 2),
    c('x_stonescale', 'Каменная чешуя','END',    ['ward', 'earth'], 2),
    c('x_tidewall',   'Водяной заслон','LINE',   ['ward', 'water'], 2),
    c('x_waterveil',  'Водяная завеса','END',    ['ward', 'water'], 2),
    // Элементали
    c('x_salamander', 'Зов саламандры', 'CORNER', ['summon', 'fire'], 2, 'salamander'),
    c('x_undine',     'Зов ундины',     'CORNER', ['summon', 'water'], 2, 'undine'),
    c('x_iceguard',   'Зов стража',     'CORNER', ['summon', 'ice'], 2, 'iceguard'),
    c('x_sparkler',   'Зов искровика',  'CORNER', ['summon', 'storm'], 2, 'sparkler'),
    c('x_golem',      'Зов голема',     'TEE',    ['summon', 'earth'], 2, 'golem'),
    // ---- Друид: Жизнь, звери и духи ----
    c('f_life',      'Шип',            'END',    ['focus', 'life'], 2),
    c('e_life_l',    'Побег',          'LINE',   ['life'], 1),
    c('e_life_c',    'Лоза',           'CORNER', ['life'], 1),
    c('e_life_e',    'Семя',           'END',    ['life'], 1),
    c('x_thornlash', 'Хлёст лозы',     'LINE',   ['strike', 'life'], 2),
    c('x_roots',     'Корни',          'CORNER', ['earth', 'life'], 2),
    c('x_bloom',     'Цветение',       'LINE',   ['heal', 'life'], 2),
    c('x_spring',    'Родник',         'LINE',   ['heal', 'water'], 2),
    c('x_barkskin',  'Кора',           'END',    ['ward', 'life'], 2),
    c('a_heal_l',    'Исцеление',      'LINE',   ['heal'], 1),
    c('a_heal_c',    'Мягкое исцеление','CORNER', ['heal'], 1),
    c('x_wolf',      'Зов волка',      'CORNER', ['summon', 'life'], 2, 'wolf'),
    c('x_bear',      'Зов медведя',    'TEE',    ['summon', 'earth'], 2, 'bear'),
    c('x_treant',    'Пробуждение древня','TEE',  ['summon', 'life'], 3, 'treant'),
    c('x_lakespirit','Дух озера',      'CORNER', ['summon', 'water'], 2, 'lakespirit'),
    // ---- Хрономант: время, старение, прорицание ----
    c('t_delay_l', 'Песочные часы',   'LINE',   ['delay'], 1),
    c('t_delay_c', 'Медленный изгиб', 'CORNER', ['delay'], 1),
    c('t_past_c',  'Петля времени',   'CORNER', ['past'], 2),
    c('t_revive_l','Возврат',         'LINE',   ['revive'], 2),
    c('t_revive_c','Обратный ход',    'CORNER', ['revive'], 2),
    c('x_delaystrike','Отложенный удар','LINE',  ['strike', 'delay'], 2),
    c('a_age_e',   'Миг',             'END',    ['age'], 1),
    c('a_age_l',   'Старение',        'LINE',   ['age'], 1),
    c('a_age_c',   'Песок лет',       'CORNER', ['age'], 1),
    c('a_divine_l','Прорицание',      'LINE',   ['divine'], 1),
    c('a_foresee_e','Предвидение',    'END',    ['foresee'], 2),
    c('x_echo',    'Зов эха',         'CORNER', ['summon', 'past'], 2),
    c('x_future',  'Зов грядущего',   'CORNER', ['summon', 'delay'], 2),
    c('a_insight_l','Прозрение',        'LINE',   ['insight'], 1),
    c('a_insight_c','Озарение',         'CORNER', ['insight'], 1),
    c('a_insight_e','Искра знания',     'END',    ['insight'], 1),
    // ---- Арканист: чистая сила, зеркала, барьеры, изломы ----
    c('f_force',   'Копьё силы',      'END',    ['focus', 'force'], 2),
    c('a_force_e', 'Толчок силы',     'END',    ['force'], 1),
    c('a_force_l', 'Импульс',         'LINE',   ['force'], 1),
    c('a_force_c', 'Изгиб силы',      'CORNER', ['force'], 1),
    c('a_force_t', 'Узел силы',       'TEE',    ['force'], 2),
    c('a_mirror_l','Зеркало',         'LINE',   ['reflect'], 2),
    c('a_mirror_c','Захват',          'CORNER', ['reflect'], 2),
    c('a_barrier_c','Барьер',         'CORNER', ['construct'], 2),
    c('a_barrier_t','Бастион',        'TEE',    ['construct'], 3),
    c('p_bend',    'Излом',           'END',    ['bend'], 1),
    // ---- Демонолог: пламя бездны, демоны, очарование, кровь ----
    c('x_hellfire', 'Пламя бездны',   'CORNER', ['fire', 'ice'], 2),
    c('x_hellbolt', 'Адская стрела',  'END',    ['focus', 'fire', 'pact'], 2),
    c('x_imp',      'Зов беса',       'CORNER', ['summon', 'fire'], 2, 'imp'),
    c('x_hellhound','Адская гончая',  'TEE',    ['summon', 'fire'], 3, 'hellhound'),
    c('x_frostfiend','Демон стужи',   'CORNER', ['summon', 'ice'], 2, 'frostfiend'),
    c('a_charm_l',  'Очарование',     'LINE',   ['charm'], 2),
    c('a_charm_e',  'Искушение',      'END',    ['charm'], 1),
    c('b_pact_l',   'Кровавый пакт',  'LINE',   ['pact'], 1),
    c('b_pact_e',   'Капля крови',    'END',    ['pact'], 1),
    c('x_bloodstrike','Кровавый удар','CORNER', ['strike', 'pact'], 2),
  ];

  // Магические школы. archetype — к какой стратегии школа предрасположена (колоды есть всех трёх).
  // Способность — раз за ход, за ману (у Демонолога — за здоровье), срабатывает в конце хода первой.
  const CLASSES = {
    elemental: {
      name: 'Элементалист', school: 'Школа Стихий', archetype: 'Агро', glyph: '🔥',
      desc: 'огонь, вода, лёд, молния, земля и их сплавы, элементали; лечения нет',
      ability: { id: 'downpour', name: 'Ливень', cost: 3, desc: 'оба мага мокрые (огонь по мокрому гаснет паром, молния бьёт вдвое, лёд сразу замораживает); если противник уже был мокрым — ещё 2 урона' },
    },
    druid: {
      name: 'Друид', school: 'Круг Рощи', archetype: 'Баланс', glyph: '🌿',
      desc: 'Жизнь, земля и вода; звери (волки — стая), древни и духи, лечение и рост',
      ability: { id: 'growth', name: 'Дикий рост', cost: 2, desc: 'первое создание в линии +3 здоровья (и к пределу); нет созданий — маг +3 щита' },
    },
    chrono: {
      name: 'Хрономант', school: 'Хрономантия', archetype: 'Контроль', glyph: '⏳',
      desc: 'отсрочка и откат, старение и омоложение, возврат погасших плетений, прорицание и предвидение, существа прошлого и будущего',
      ability: { id: 'unravel', name: 'Распутывание', cost: 1, target: 'tile', desc: 'погасить любое активное плетение на поле (заряженный узор при этом развеивается)' },
    },
    arcane: {
      name: 'Арканист', school: 'Аркана', archetype: 'Контроль', glyph: '✦',
      desc: 'чистая сила, Зеркало и Захват, барьеры, Изломы, поворачивающие лучи',
      ability: { id: 'twist', name: 'Поворот', cost: 2, target: 'tile', desc: 'повернуть любое активное плетение на поле на 90° по часовой стрелке (фокус меняет направление, связи — соседей)' },
    },
    demon: {
      name: 'Демонолог', school: 'Демонология', archetype: 'Агро', glyph: '😈',
      desc: 'огонь и лёд без воды (у него они сплавляются в Пламя бездны), демоны, Очарование, Кровь',
      ability: { id: 'sacrifice', name: 'Жертва', cost: 0, hpCost: RULES.sacrificeHp, instant: true, desc: `сразу: −${RULES.sacrificeHp} здоровья, +${RULES.sacrificeMana} маны` },
    },
  };

  // Какой школе доступно плетение. Не указано — нейтральное (доступно всем).
  const CARD_CLASSES = {
    elemental: ['f_fire', 'f_water', 'f_ice', 'f_storm', 'f_earth', 'e_fire_l', 'e_fire_c', 'e_water_l', 'e_water_c', 'e_ice_l', 'e_ice_c', 'e_ice_e',
      'e_storm_l', 'e_storm_c', 'e_earth_l', 'e_earth_c', 'e_earth_e', 'x_firestrike', 'x_frostbite', 'x_shock', 'x_earthfist', 'x_waterwhip',
      'x_firedart', 'x_stormdart', 'x_icewater', 'x_glacier', 'x_stoneskin', 'x_stonescale', 'x_tidewall', 'x_waterveil',
      'x_salamander', 'x_undine', 'x_iceguard', 'x_sparkler', 'x_golem'],
    druid: ['f_earth', 'f_water', 'e_earth_l', 'e_earth_c', 'e_earth_e', 'e_water_l', 'e_water_c', 'x_earthfist', 'x_waterwhip', 'x_stoneskin', 'x_tidewall',
      'f_life', 'e_life_l', 'e_life_c', 'e_life_e', 'x_thornlash', 'x_roots', 'x_bloom', 'x_spring', 'x_barkskin', 'a_heal_l', 'a_heal_c',
      'x_wolf', 'x_bear', 'x_treant', 'x_lakespirit', 'a_insight_l', 'a_insight_c'],
    chrono: ['t_delay_l', 't_delay_c', 't_past_c', 't_revive_l', 't_revive_c', 'x_delaystrike', 'a_age_e', 'a_age_l', 'a_age_c',
      'a_divine_l', 'a_foresee_e', 'x_echo', 'x_future', 'a_insight_l', 'a_insight_c', 'a_insight_e', 'a_heal_l'],
    arcane: ['f_force', 'a_force_e', 'a_force_l', 'a_force_c', 'a_force_t', 'a_mirror_l', 'a_mirror_c', 'a_barrier_c', 'a_barrier_t', 'p_bend',
      'a_insight_l', 'a_insight_c', 'a_insight_e', 't_delay_l'],
    demon: ['f_fire', 'f_ice', 'e_fire_l', 'e_fire_c', 'e_ice_l', 'e_ice_c', 'e_ice_e', 'x_firestrike', 'x_frostbite', 'x_firedart',
      'x_hellfire', 'x_hellbolt', 'x_imp', 'x_hellhound', 'x_frostfiend', 'a_charm_l', 'a_charm_e', 'b_pact_l', 'b_pact_e', 'x_bloodstrike'],
  };
  for (const card of CARDS) card.classes = [];
  for (const [cls, ids] of Object.entries(CARD_CLASSES)) for (const id of ids) {
    const card = CARDS.find((x) => x.id === id);
    if (!card) throw new Error('нет плетения ' + id);
    card.classes.push(cls);
  }
  const cardAllowed = (card, cls) => !card.classes.length || card.classes.includes(cls);

  const CARD_BY_ID = Object.fromEntries(CARDS.map((x) => [x.id, x]));



  // Готовые гримуары: у каждой школы — агро, баланс и контроль (школа предрасположена к одной из них).
  // Числа — заряды; заряд стоит нитей по базовой мане плетения, всего 30 нитей.
  const GRIMOIRE_SOURCES = {
    'elemental:aggro': { cls: 'elemental', archetype: 'Агро', desc: 'дротики, искры, саламандры — быстрые удары',
      g: { f_plain: 4, x_firedart: 3, x_stormdart: 3, f_fire: 2, x_salamander: 2, a_strike_e: 3 } },
    'elemental:balance': { cls: 'elemental', archetype: 'Баланс', desc: 'намочить и ударить молнией или заморозить, голем',
      g: { f_plain: 4, x_waterwhip: 2, x_shock: 3, x_frostbite: 2, x_golem: 2, a_strike_c: 3, e_water_l: 2, x_waterveil: 1, a_strike_e: 1 } },
    'elemental:control': { cls: 'elemental', archetype: 'Контроль', desc: 'оковы, ледяной страж, большие сплавы и статуя',
      g: { f_plain: 4, f_ice: 2, x_icewater: 2, x_frostbite: 2, x_glacier: 1, x_iceguard: 2, a_strike_l: 3, a_strike_t: 1, a_channel_l: 1, x_stoneskin: 1 } },
    'druid:aggro': { cls: 'druid', archetype: 'Агро', desc: 'волчья стая и шипы',
      g: { f_plain: 4, f_life: 2, x_wolf: 4, x_thornlash: 3, x_earthfist: 2, a_strike_e: 3, e_life_e: 1 } },
    'druid:balance': { cls: 'druid', archetype: 'Баланс', desc: 'медведь и древень, корни, кора и рост',
      g: { f_plain: 4, x_bear: 2, x_treant: 1, x_wolf: 2, x_roots: 2, x_thornlash: 2, x_barkskin: 2, a_strike_c: 3 } },
    'druid:control': { cls: 'druid', archetype: 'Контроль', desc: 'трясина и роса, духи озера, долгая игра',
      g: { f_plain: 4, f_water: 2, x_roots: 2, x_waterwhip: 2, x_lakespirit: 2, x_spring: 1, x_bloom: 1, a_strike_l: 3, a_insight_l: 2, e_water_l: 1 } },
    'chrono:aggro': { cls: 'chrono', archetype: 'Агро', desc: 'старение мимо щитов и созданий, Гончая',
      g: { f_plain: 4, f_seek: 2, a_age_e: 4, a_age_l: 4, a_age_c: 4, a_strike_e: 3, x_delaystrike: 2, t_past_c: 1, a_strike_l: 1 } },
    'chrono:balance': { cls: 'chrono', archetype: 'Баланс', desc: 'существа прошлого и будущего, омоложение',
      g: { f_plain: 4, x_future: 2, x_echo: 1, a_age_l: 3, a_age_c: 3, x_delaystrike: 2, a_heal_l: 2, a_divine_l: 2, f_seek: 1, a_strike_e: 2, t_past_c: 1 } },
    'chrono:control': { cls: 'chrono', archetype: 'Контроль', desc: 'отсрочка, откат, возврат плетений, прорицание и предвидение',
      g: { f_plain: 4, f_seek: 2, x_delaystrike: 3, t_delay_l: 1, t_past_c: 1, t_revive_l: 1, a_age_l: 3, a_strike_t: 1, a_divine_l: 1, a_foresee_e: 1, a_insight_e: 2, a_strike_e: 1 } },
    'arcane:aggro': { cls: 'arcane', archetype: 'Агро', desc: 'копья и импульсы чистой силы',
      g: { f_force: 4, f_plain: 3, a_force_l: 4, a_force_c: 4, a_force_e: 4, a_force_t: 2, p_bend: 2, a_channel_l: 1 } },
    'arcane:balance': { cls: 'arcane', archetype: 'Баланс', desc: 'барьеры и сила',
      g: { f_plain: 4, f_force: 3, a_force_l: 3, a_force_e: 3, a_barrier_c: 3, a_barrier_t: 1, a_mirror_l: 1, p_bend: 2, a_force_c: 1 } },
    'arcane:control': { cls: 'arcane', archetype: 'Контроль', desc: 'Зеркало и Захват, Изломы, большие узоры силы',
      g: { f_plain: 4, f_force: 2, a_force_l: 3, a_force_t: 2, a_mirror_l: 2, a_mirror_c: 2, p_bend: 3, a_barrier_c: 1, a_insight_e: 1, a_force_e: 1 } },
    'demon:aggro': { cls: 'demon', archetype: 'Агро', desc: 'бесы, адские гончие и кровь',
      g: { f_plain: 4, f_fire: 2, x_hellbolt: 2, x_firedart: 2, x_imp: 2, x_hellhound: 1, x_bloodstrike: 2, b_pact_e: 1 } },
    'demon:balance': { cls: 'demon', archetype: 'Баланс', desc: 'Пламя бездны и демоны стужи',
      g: { f_plain: 4, x_hellfire: 3, x_frostfiend: 2, x_imp: 2, x_frostbite: 2, x_firestrike: 2, a_strike_e: 2, a_ward_l: 2 } },
    'demon:control': { cls: 'demon', archetype: 'Контроль', desc: 'Очарование чужих созданий и Искушение',
      g: { f_plain: 4, f_ice: 2, a_charm_l: 2, a_charm_e: 2, x_hellfire: 2, x_frostbite: 2, x_frostfiend: 1, a_strike_t: 1, b_pact_l: 2, a_strike_e: 2 } },
  };

  // Связующие есть у каждого мага всегда и без зарядов (ограничены только маной)
  const LINK_IDS = ['n_end', 'n_line', 'n_corner', 'n_tee', 'n_cross'];
  const isLink = (id) => LINK_IDS.includes(id);
  // Сколько нитей стоит гримуар: заряды × базовая мана плетения
  const threadCost = (entries) => entries.reduce((a, e) => a + e.charges * CARD_BY_ID[e.cardId].cost, 0);
  // Проверка гримуара школы: виды, заряды, нити, доступность. Возвращает текст ошибки или null.
  function grimoireError(entries, cls) {
    if (!entries.length) return 'гримуар пуст';
    if (entries.length > RULES.grimoireTypes) return `видов больше ${RULES.grimoireTypes}`;
    for (const e of entries) {
      const c = CARD_BY_ID[e.cardId];
      if (!c || isLink(e.cardId)) return `плетение ${e.cardId} нельзя взять`;
      if (!cardAllowed(c, cls)) return `«${c.name}» не для этой школы`;
      if (e.charges < 1 || e.charges > RULES.maxCharges) return `«${c.name}»: зарядов 1–${RULES.maxCharges}`;
    }
    if (threadCost(entries) > RULES.threadBudget) return `нитей больше ${RULES.threadBudget}`;
    return null;
  }
  // Готовые гримуары: у каждой школы — агро, баланс и контроль (школа предрасположена к одной из них)
  const PRESET_GRIMOIRES = {};
  for (const [k, d] of Object.entries(GRIMOIRE_SOURCES)) {
    const entries = Object.entries(d.g).map(([cardId, charges]) => ({ cardId, charges }));
    const err = grimoireError(entries, d.cls);
    if (err) throw new Error(`гримуар ${k}: ${err}`);
    PRESET_GRIMOIRES[k] = { key: k, cls: d.cls, archetype: d.archetype, desc: d.desc, name: `${CLASSES[d.cls].name}: ${d.archetype.toLowerCase()}`, entries };
  }
  // Гримуар школы по умолчанию — тот, к которому школа предрасположена
  const defaultGrimoire = (cls) => Object.keys(PRESET_GRIMOIRES).find((k) => PRESET_GRIMOIRES[k].cls === cls && PRESET_GRIMOIRES[k].archetype === CLASSES[cls].archetype);

  const api = { RULES, SHAPES, COMPONENTS, KIND_NAMES, ELEMENTS, elementInfo, CLASSES, cardAllowed, ESSENCE_IDS, CARDS, CARD_BY_ID,
    LINK_IDS, isLink, threadCost, grimoireError, PRESET_GRIMOIRES, defaultGrimoire, DIR: { N, E, S, W } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DOM_DATA = api;
})(typeof self !== 'undefined' ? self : this);
