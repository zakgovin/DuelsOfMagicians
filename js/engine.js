// Duels of Magicians — игровой движок v2 (чистая логика, без DOM).
// Игрок 0 — слева, игрок 1 — справа. Ходы одновременные. Плетения кладутся без поворота;
// узор — плетения, соседние по сторонам; узор с Фокусом срабатывает в конце хода.
(function (root) {
  'use strict';

  const DATA = (typeof module !== 'undefined' && module.exports) ? require('./cards.js') : root.DOM_DATA;
  const { RULES, COMPONENTS, CARD_BY_ID, CLASSES, ALWAYS, NAMED } = DATA;

  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const NEGATIVE = ['wet', 'burn', 'chill', 'stun', 'blind', 'slow'];
  const OPPOSITES = [['heat', 'cold'], ['haste', 'slow'], ['grow', 'shrink']];

  // Создания. Кто придёт — решает элемент узора Призыва (самый частый), без элемента — Жар или Холод;
  // модификаторы меняют существо от базового. hp — бонус к здоровью (здоровье = мощь + hp), atk — урон в начале хода.
  const CREATURE_BASES = {
    undine:     { name: 'Ундина', g: 'f', glyph: '🧜', hp: 0, atk: 0, wet: true, by: 'вода', desc: 'мочит противника' },
    golem:      { name: 'Голем', g: 'm', glyph: '🗿', hp: 4, atk: 1, shield: 1, shatter: true, by: 'камень', desc: '+1 к щиту хозяина и 1 урона; хрупкий: +3 урона от холода и ударов мощью 8+' },
    sylph:      { name: 'Сильф', g: 'm', glyph: '🌪', hp: 0, atk: 1, wetBonus: true, by: 'воздух', desc: '1 урона (2 — мокрому)' },
    guardian:   { name: 'Железный страж', g: 'm', glyph: '🛡', hp: 3, atk: 0, sacrifice: true, by: 'металл', desc: 'встаёт первым и держит удары' },
    salamander: { name: 'Саламандра', g: 'f', glyph: '🦎', hp: 0, atk: 1, burn: true, by: 'Жар (без элемента)', desc: '1 урона и горение' },
    icespirit:  { name: 'Ледяной дух', g: 'm', glyph: '🧊', hp: 3, atk: 0, chill: true, sacrifice: true, by: 'Холод (без элемента)', desc: 'встаёт первым, озноб противнику' },
    familiar:   { name: 'Фамильяр', g: 'm', glyph: '🦉', hp: 0, atk: 0, by: 'ничего', desc: 'только защищает' },
  };
  // Рост превращает создание в большое — со своим именем
  const BIG = {
    undine: ['Левиафан', '🐋'], golem: ['Титан', '⛰'], sylph: ['Джинн', '🧞'], guardian: ['Колосс', '🗽'],
    salamander: ['Ифрит', '👹'], icespirit: ['Ледяной великан', '🧌'], familiar: ['Великан', '🧌'],
  };
  // Жар и Холод превращают элементаля в другое существо — со своим именем (не «огненная ундина», а паровой дух)
  const TEMP = {
    undine:   { heat: ['Паровой дух', 'm', '♨'], cold: ['Снежная дева', 'f', '❄'] },
    golem:    { heat: ['Магмовый голем', 'm', '🌋'], cold: ['Ледяной голем', 'm', '🧊'] },
    sylph:    { heat: ['Огненный вихрь', 'm', '🔥'], cold: ['Вьюга', 'f', '🌨'] },
    guardian: { heat: ['Раскалённый страж', 'm', '🛡'], cold: ['Стылый страж', 'm', '🛡'] },
  };
  const ADJ = { haste: ['Быстрый', 'Быстрая'], slow: ['Стойкий', 'Стойкая'], shrink: ['Малый', 'Малая'], big: ['Великий', 'Великая'] };
  // Что модификатор делает с созданием
  const CREATURE_MODS = {
    grow: 'большое: здоровье ×2, +1 к урону, своё имя (Ифрит, Титан, Левиафан, Джинн, Колосс)',
    shrink: 'малое: половина здоровья, но не тает',
    haste: 'быстрое: действует дважды за ход',
    slow: 'стойкое: +2 здоровья, встаёт первым',
    heat: 'огненное: +1 к урону и поджигает; элементаль становится другим существом — паровой дух, магмовый голем, огненный вихрь, раскалённый страж',
    cold: 'ледяное: студит противника — снежная дева, ледяной голем, вьюга, стылый страж',
  };
  const BASE_BY_ELEMENT = { water: 'undine', stone: 'golem', air: 'sylph', metal: 'guardian' };
  // Смешанные создания: два элемента поровну. [имя, род, значок]; heat/cold/grow — имя с Жаром, Холодом, Ростом.
  // Ключ — id элементов по алфавиту. Свойства складываются из свойств обоих элементов.
  const MIXED = {
    'air+stone':   { name: ['Песчаный дух', 'm', '🏜'], heat: ['Пепельная буря', 'f', '🌋'], cold: ['Градовая туча', 'f', '🌨'], grow: ['Самум', 'm', '🏜'] },
    'stone+water': { name: ['Глиняный голем', 'm', '🏺'], heat: ['Грязевой вулкан', 'm', '🌋'], cold: ['Мерзлотный голем', 'm', '🧊'], grow: ['Болотный исполин', 'm', '🧌'] },
    'metal+stone': { name: ['Рудный голем', 'm', '⛏'], heat: ['Плавильный голем', 'm', '🌋'], cold: ['Промёрзший голем', 'm', '🧊'], grow: ['Горный исполин', 'm', '⛰'] },
    'air+water':   { name: ['Грозовой дух', 'm', '⛈'], heat: ['Кипящий туман', 'm', '🌫'], cold: ['Метель', 'f', '🌨'], grow: ['Ураган', 'm', '🌀'] },
    'metal+water': { name: ['Ртутный страж', 'm', '🛡'], heat: ['Кипящая ртуть', 'f', '♨'], cold: ['Инеевый страж', 'm', '❄'], grow: ['Ртутный великан', 'm', '🗽'] },
    'air+metal':   { name: ['Вихрь клинков', 'm', '⚔'], heat: ['Вихрь искр', 'm', '🎇'], cold: ['Вихрь ледяных игл', 'm', '❄'], grow: ['Стальная буря', 'f', '🌪'] },
    chimera:       { name: ['Химера стихий', 'f', '🐲'], heat: ['Огненная химера', 'f', '🐲'], cold: ['Ледяная химера', 'f', '🐲'], grow: ['Первозданная химера', 'f', '🐉'] },
  };
  // Вид создания: элемент, которого больше всего; двое поровну — смешанное; трое и больше поровну — химера
  function creatureKind(r) {
    const max = Math.max(0, ...r.elemIds.map((e) => r.elements[e]));
    const top = r.elemIds.filter((e) => r.elements[e] === max).sort();
    if (top.length === 1) return BASE_BY_ELEMENT[top[0]];
    if (top.length === 2) return top.join('+');
    if (top.length > 2) return 'chimera';
    if (r.mods.heat) return 'salamander';
    if (r.mods.cold) return 'icespirit';
    return 'familiar';
  }
  // Создание по узору Призыва мощью p
  function makeCreature(r, p) {
    const kind = creatureKind(r), M = r.mods, mixed = MIXED[kind];
    // Свойства дают все элементы узора, даже те, что не определили вид, — ни одно плетение не пропадает
    const parts = r.elemIds.length ? r.elemIds.map((e) => CREATURE_BASES[BASE_BY_ELEMENT[e]]) : [CREATURE_BASES[kind]];
    const main = mixed ? { name: mixed.name[0], g: mixed.name[1], glyph: mixed.name[2] } : CREATURE_BASES[kind];
    const names = mixed || TEMP[kind];
    const c = { kind, name: main.name, glyph: main.glyph, atk: 0, statuses: {} };
    let hp = Math.ceil(p * RULES.summonMul), g = main.g, temp = null;
    for (const b of parts) {
      hp += b.hp; c.atk += b.atk;
      for (const k of ['wet', 'wetBonus', 'shield', 'shatter', 'sacrifice', 'burn', 'chill']) if (b[k]) c[k] = b[k];
    }
    const adj = [];
    if (M.heat && kind !== 'salamander') { c.atk += 1; c.burn = true; temp = 'heat'; }
    if (M.cold && kind !== 'icespirit') { c.chill = true; temp = temp ? null : 'cold'; } // жар и холод вместе погашены ещё в разборе
    if (temp && names) { [c.name, g, c.glyph] = names[temp]; }
    if (M.haste) { c.double = true; adj.push('haste'); }
    if (M.slow) { hp += 2; c.sacrifice = true; adj.push('slow'); }
    if (M.grow) {
      hp *= 2; c.atk += 1; c.big = true;
      // большое: своё имя (Ифрит, Титан…); у существа, уже изменённого Жаром или Холодом, — «великий»
      if (temp && names) adj.unshift('big');
      else if (mixed) { [c.name, g, c.glyph] = mixed.grow; }
      else { c.name = BIG[kind][0]; c.glyph = BIG[kind][1]; g = 'm'; }
    }
    if (M.shrink) { hp = Math.ceil(hp / 2); c.noFade = true; adj.push('shrink'); }
    const words = adj.map((a) => ADJ[a][g === 'f' ? 1 : 0]);
    if (words.length) c.name = words.join(' ') + ' ' + c.name.charAt(0).toLowerCase() + c.name.slice(1);
    c.name = c.name.charAt(0).toUpperCase() + c.name.slice(1);
    c.hp = c.maxHp = Math.max(1, hp);
    c.fresh = true;   // в первое начало хода ещё не тает
    c.desc = creatureDesc(c);
    return c;
  }
  function creatureDesc(c) {
    const d = [];
    if (c.atk) d.push(`${c.atk} урона${c.wetBonus ? ' (+1 мокрому)' : ''} в начале хода${c.double ? ' дважды' : ''}`);
    if (c.burn) d.push('поджигает');
    if (c.chill) d.push('студит');
    if (c.wet) d.push('мочит противника');
    if (c.shield) d.push(`+${c.shield} к щиту хозяина`);
    if (c.sacrifice) d.push('встаёт первым');
    if (c.shatter) d.push(`хрупкое: +${RULES.brittleDamage} урона от холода и ударов мощью ${RULES.overflowPower}+`);
    d.push(c.noFade ? 'не тает' : 'тает на 1 за ход');
    return d.join('; ');
  }

  const STATUS_NAMES = {
    wet: 'Мокрый', burn: 'Горение', chill: 'Озноб', frozen: 'Заморожен', stun: 'Оглушён',
    blind: 'Ослеплён', slow: 'Скованность', armor: 'Броня', statue: 'Ледяная статуя',
  };

  // ---------- Случайность (только инициатива) ----------
  function rand(state) {
    let t = (state.rng = (state.rng + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // ---------- Создание партии ----------
  const emptyPlan = () => ({ tiles: [], ability: null, ready: false, skip: false });
  function newMage(name, grimoire, ai, cls) {
    return {
      name, ai: !!ai, cls: cls || null,
      hp: RULES.maxHp, shield: 0, mana: RULES.startMana,
      statuses: {}, creatures: [], // линия созданий: первое ловит удары
      grimoire: grimoire.slice(),  // виды плетений; доступны каждый ход, сколько угодно раз
      neutralized: false,
    };
  }
  function createGame(opts) {
    const state = {
      rng: (opts.seed != null ? opts.seed : Math.floor(Math.random() * 2 ** 31)) | 0,
      w: RULES.width, h: RULES.height,
      board: Array.from({ length: RULES.width * RULES.height }, () => null),
      players: [0, 1].map((i) => newMage(opts.players[i].name, opts.grimoires[i], opts.players[i].ai, opts.players[i].cls)),
      round: 1, initiative: 0,
      plans: [emptyPlan(), emptyPlan()],
      idleRounds: 0, over: false, winner: null, endReason: '',
      log: [], lastCast: [], nextTileId: 1, quiet: false,
    };
    state.initiative = opts.first != null ? opts.first : (rand(state) < 0.5 ? 0 : 1);
    log(state, `Дуэль начинается. Ход 1. Инициатива: ${state.players[state.initiative].name}.`, 'sys');
    return state;
  }
  function log(state, text, kind) {
    if (state.quiet) return;
    state.log.push({ round: state.round, text, kind: kind || 'info' });
    if (state.log.length > 400) state.log.shift();
  }

  // ---------- Поле ----------
  const idx = (s, x, y) => y * s.w + x;
  const inside = (s, x, y) => x >= 0 && y >= 0 && x < s.w && y < s.h;
  const cell = (s, x, y) => (inside(s, x, y) ? s.board[idx(s, x, y)] : undefined);
  const opp = (i) => 1 - i;
  const comps = (t) => CARD_BY_ID[t.cardId].comps;
  const hasFocus = (g) => g.some((t) => comps(t).includes('focus'));

  // Поле глазами игрока pi: настоящее + его план (план противника скрыт)
  function viewBoard(state, pi) {
    const b = state.board.slice();
    for (const t of state.plans[pi].tiles) b[idx(state, t.x, t.y)] = t;
    return b;
  }
  function clone(state) { return typeof structuredClone === 'function' ? structuredClone(state) : JSON.parse(JSON.stringify(state)); }
  // Копия партии, где план pi уже на поле (для подсказок и ИИ)
  function viewState(state, pi) {
    const s = clone(state);
    s.quiet = true;
    s.board = viewBoard(s, pi);
    s.plans[pi].tiles = [];
    return s;
  }

  // Узор: связная по сторонам область активных (не выгоревших) плетений
  function groupAt(state, x, y) {
    const start = cell(state, x, y);
    if (!start || start.burnt) return [];
    const seen = new Set([start.id]);
    const out = [start];
    for (let i = 0; i < out.length; i++) {
      const t = out[i];
      for (const [dx, dy] of SIDES) {
        const n = cell(state, t.x + dx, t.y + dy);
        if (n && !n.burnt && !seen.has(n.id)) { seen.add(n.id); out.push(n); }
      }
    }
    return out;
  }
  function activeGroups(state) {
    const seen = new Set(), groups = [];
    for (const t of state.board) {
      if (!t || t.burnt || seen.has(t.id)) continue;
      const g = groupAt(state, t.x, t.y);
      g.forEach((q) => seen.add(q.id));
      groups.push(g);
    }
    return groups;
  }

  // ---------- Стоимость, время, план ----------
  const available = (p) => p.grimoire.concat(ALWAYS);
  const timeBudget = (p) => Math.max(0, RULES.timePerTurn - (p.statuses.slow ? 1 : 0));
  const timeUsed = (state, pi) => state.plans[pi].tiles.reduce((a, t) => a + CARD_BY_ID[t.cardId].time, 0);
  const timeLeft = (state, pi) => timeBudget(state.players[pi]) - timeUsed(state, pi);
  function colDistance(s, pi, x) { return pi === 0 ? x : s.w - 1 - x; }
  function zoneSurcharge(s, pi, x) { return RULES.zoneCost[Math.min(colDistance(s, pi, x), RULES.zoneCost.length - 1)]; }
  function placeCost(s, pi, cardId, x) {
    const m = s.players[pi];
    const first = !s.plans[pi].tiles.length;
    const parts = { base: CARD_BY_ID[cardId].cost, zone: zoneSurcharge(s, pi, x), blind: m.statuses.blind && first ? 2 : 0 };
    parts.total = parts.base + parts.zone + parts.blind;
    return parts;
  }
  // Сначала мана, недостающее — здоровьем 1:1, но не ниже 1 здоровья
  const canAfford = (p, total) => p.mana + Math.max(0, p.hp - 1) >= total;
  const paySplit = (p, total) => { const m = Math.min(p.mana, total); return { mana: m, hp: total - m }; };
  function pay(p, total) { const sp = paySplit(p, total); p.mana -= sp.mana; p.hp -= sp.hp; return sp; }

  // Можно ли игроку pi запланировать плетение cardId в клетку (x, y)
  function canPlan(state, pi, cardId, x, y, board) {
    const p = state.players[pi];
    const plan = state.plans[pi];
    if (state.over || plan.ready || plan.skip || !available(p).includes(cardId)) return false;
    if (!inside(state, x, y) || (board || viewBoard(state, pi))[idx(state, x, y)]) return false;
    if (CARD_BY_ID[cardId].time > timeLeft(state, pi)) return false;
    return canAfford(p, placeCost(state, pi, cardId, x).total);
  }
  // Все допустимые выкладки (cells — ограничить клетками: Set 'x,y')
  function planMoves(state, pi, cells) {
    const p = state.players[pi];
    const board = viewBoard(state, pi);
    const left = timeLeft(state, pi);
    const moves = [];
    for (const cardId of available(p)) {
      if (CARD_BY_ID[cardId].time > left) continue;
      for (let x = 0; x < state.w; x++) {
        if (!canAfford(p, placeCost(state, pi, cardId, x).total)) continue;
        for (let y = 0; y < state.h; y++) {
          if (board[idx(state, x, y)] || (cells && !cells.has(x + ',' + y))) continue;
          moves.push({ cardId, x, y });
        }
      }
    }
    return moves;
  }
  // Запланировать: плата маной сразу, время хода расходуется
  function planPlace(state, pi, cardId, x, y) {
    if (!canPlan(state, pi, cardId, x, y)) return false;
    const paid = pay(state.players[pi], placeCost(state, pi, cardId, x).total);
    state.plans[pi].tiles.push({ id: state.nextTileId++, cardId, owner: pi, x, y, burnt: false, planned: true, paid });
    state.plans[pi].lastWasAbility = false;
    return true;
  }
  function planUndo(state, pi) {
    const plan = state.plans[pi];
    const p = state.players[pi];
    if (plan.ready) return false;
    if (plan.ability && (plan.lastWasAbility || !plan.tiles.length)) {
      p.mana += plan.ability.cost; plan.ability = null; plan.lastWasAbility = false;
      return true;
    }
    const t = plan.tiles.pop();
    if (!t) return false;
    p.mana += t.paid.mana; p.hp += t.paid.hp;
    return true;
  }
  const abilityOf = (p) => (p.cls && CLASSES[p.cls] ? CLASSES[p.cls].ability : null);
  function canUseAbility(state, pi) {
    const p = state.players[pi], ab = abilityOf(p), plan = state.plans[pi];
    return !!ab && !plan.ability && !plan.ready && !plan.skip && p.mana >= ab.cost && !state.over;
  }
  function planAbility(state, pi) {
    if (!canUseAbility(state, pi)) return false;
    const ab = abilityOf(state.players[pi]);
    state.players[pi].mana -= ab.cost;
    state.plans[pi].ability = { cost: ab.cost };
    state.plans[pi].lastWasAbility = true;
    return true;
  }
  function planReady(state, pi) {
    if (state.over) return false;
    state.plans[pi].ready = true;
    if (state.plans.every((pl) => pl.ready)) resolveRound(state);
    return true;
  }

  // ---------- Разбор узора ----------
  // closer — чей это узор (кто его запускает): от него зависит цель
  function analyze(state, group, closer) {
    const actions = {}, elements = {}, rawMods = {}, focuses = [];
    for (const t of group) for (const cid of comps(t)) {
      const k = COMPONENTS[cid].kind;
      if (k === 'action') actions[cid] = (actions[cid] || 0) + 1;
      else if (k === 'element') elements[cid] = (elements[cid] || 0) + 1;
      else if (k === 'modifier') rawMods[cid] = (rawMods[cid] || 0) + 1;
      else if (k === 'focus') focuses.push(t);
    }
    // Противоположные модификаторы гасят друг друга попарно
    const mods = Object.assign({}, rawMods), cancelled = [];
    for (const [a, b] of OPPOSITES) {
      const n = Math.min(mods[a] || 0, mods[b] || 0);
      if (!n) continue;
      cancelled.push({ a, b, n });
      mods[a] -= n; mods[b] -= n;
      if (!mods[a]) delete mods[a];
      if (!mods[b]) delete mods[b];
    }
    const S = group.length;
    const actionIds = Object.keys(actions), elemIds = Object.keys(elements).sort(), modIds = Object.keys(mods).sort();
    const P = Math.min(RULES.maxPower, RULES.power(S) + 2 * (mods.grow || 0));
    const r = { S, P, actions, elements, mods, rawMods, cancelled, actionIds, elemIds, modIds, closer, cells: group.map((t) => [t.x, t.y]), focusCount: focuses.length };
    r.action = actionIds[0] || null;
    if (actionIds.length > 1) { r.kind = 'unstable'; r.reason = 'два действия: ' + actionIds.map((a) => COMPONENTS[a].name).join(' и '); }
    else if (!r.action && !elemIds.length && !modIds.length) r.kind = 'fizzle', r.reason = cancelled.length ? 'модификаторы погасили друг друга, а действия нет' : 'нет ни действия, ни элемента, ни модификатора';
    else r.kind = 'spell';
    r.armed = focuses.length > 0; // с Фокусом узор сработает в конце хода
    // Цель: вредное — в противника запускающего, полезное — в него самого
    r.harmful = !r.action || r.action === 'strike';
    r.target = closer == null ? null : r.harmful ? opp(closer) : closer;
    r.beamPower = Math.max(1, Math.floor(P / Math.max(1, focuses.length)));
    r.beams = r.target == null ? [] : focuses.map((f) => tracePath(state, f.x, f.y, r.target));
    r.name = spellName(r);
    return r;
  }
  // Луч летит по ряду Фокуса к краю цели: игрок 0 — левый край, игрок 1 — правый
  function tracePath(state, x, y, target) {
    const dx = target === 0 ? -1 : 1;
    const cells = [];
    for (let cx = x + dx; cx >= 0 && cx < state.w; cx += dx) cells.push([cx, y]);
    return { from: [x, y], cells, target, arrow: dx < 0 ? '←' : '→' };
  }
  function elementName(r) {
    // узнаваемое сочетание называем по имени, остальные части узора — следом, чтобы ничего не терялось
    let named = null;
    for (const e of r.elemIds) for (const m of r.modIds) if (!named && NAMED[`${e}+${m}`]) named = [e, m];
    const rest = r.elemIds.concat(r.modIds).filter((id) => !named || !named.includes(id)).map((id) => COMPONENTS[id].name);
    return (named ? [NAMED[named.join('+')]] : []).concat(rest).join(', ');
  }
  function spellName(r) {
    if (r.kind === 'unstable') return 'Нестабильный узор';
    if (r.kind === 'fizzle') return 'Рассеивание';
    const el = elementName(r);
    const base = { strike: 'Удар', ward: 'Щит', summon: 'Призыв', channel: 'Подпитка' }[r.action] || 'Чары';
    if (r.action === 'summon') return 'Призыв: ' + makeCreature(r, r.P).name;
    return el ? `${base}: ${el}` : base;
  }
  // ---------- Эффекты ----------
  const bearerOf = (m) => m.creatures[0] || m;
  const who = (m, b) => (b === m ? m.name : `${b.name} (${m.name})`);
  const hasGolem = () => false; // v2: голем больше не даёт брони
  function addStatus(b, key, dur) { b.statuses[key] = Math.max(b.statuses[key] || 0, dur); }

  // Урон магу mi: броня → первое создание (сверх него — только мощный или ускоренный удар) → щит → здоровье
  function dealDamage(state, mi, amount, o, out) {
    o = o || {};
    const m = state.players[mi];
    let left = amount;
    if (left <= 0) return;
    if ((m.statuses.armor || hasGolem(m)) && !o.pierce && !o.noArmor) {
      const cut = Math.min(left, RULES.armorPerHit);
      left -= cut;
      out.push(`броня −${cut}`);
      if (o.attacker != null && o.attacker !== mi) { state.players[o.attacker].hp -= RULES.armorThorns; out.push(`шипы ранят ${state.players[o.attacker].name} на ${RULES.armorThorns}`); }
      if (left <= 0) return;
    }
    if (m.creatures.length) {
      const c = m.creatures[0];
      const extra = o.brittle ? RULES.brittleDamage : 0;   // лишний урон хрупкому в мага не проходит
      const d = Math.min(c.hp, left + extra);
      if (extra) out.push(`${c.name}: хрупкость +${extra}`);
      c.hp -= d; left = Math.max(0, left - d);
      if (c.hp <= 0) { out.push(`${c.name} погибает, приняв ${d}`); m.creatures.shift(); }
      else out.push(`${c.name} принимает ${d}`);
      if (left > 0 && !o.overflow && (o.power || 0) < RULES.overflowPower) { out.push(`остаток ${left} гаснет на создании`); return; }
      if (left > 0) out.push('удар пробивает создание');
    }
    if (left > 0 && m.shield > 0 && !o.pierce) { const d = Math.min(m.shield, left); m.shield -= d; left -= d; out.push(`щит поглощает ${d}`); }
    if (left > 0) { m.hp -= left; out.push(`${left} урона`); }
  }
  // Лестница холода: озноб → заморожен → статуя (статуя — только от мощного холода); strong — сразу заморозка
  function applyCold(state, mi, b, strong, p, out) {
    const m = state.players[mi], s = b.statuses;
    if (s.frozen) {
      if (b !== m) out.push(`${b.name}: лёд держит`);
      else if (p >= RULES.statuePower) { m.statuses = { statue: 1 }; m.neutralized = true; out.push('обращён в ледяную статую!'); }
      else out.push(`лёд держит (статуя — от мощи ${RULES.statuePower}+)`);
      return;
    }
    if (strong || s.chill || s.wet) { delete s.chill; delete s.wet; s.frozen = 2; out.push(b === m ? 'заморожен' : `${b.name} заморожен`); }
    else { addStatus(b, 'chill', RULES.chillDuration); out.push(b === m ? 'озноб' : `${b.name}: озноб`); }
  }
  // Удар или чары (dmgOn = false) по магу mi с мощью p
  function applyHit(state, r, mi, p, dmgOn, out) {
    const m = state.players[mi];
    const E = r.elements, M = r.mods;
    // Первое создание принимает и урон, и все эффекты; маг за ним защищён от чар
    const b = bearerOf(m), s = b.statuses;
    // Хрупкость: каменные создания — от холода и мощных ударов, замороженные — от холода
    const brittle = b !== m && ((b.shatter && (M.cold || p >= RULES.overflowPower)) || (s.frozen && !!M.cold));
    // Замедление и ослепление у создания — оно пропускает своё следующее действие
    const hinder = (text) => { addStatus(b, 'stun', 1); out.push(`${b.name}: ${text}, пропустит действие`); };
    const riders = r.S >= RULES.minStatusSize;
    const tag = (t) => out.push(b === m ? t : `${b.name}: ${t}`);
    let dmg = dmgOn ? Math.ceil(p * RULES.strikeMul) : 0;
    let pierce = false, noArmor = false, overflow = false;
    if (m.statuses.armor && (E.metal || M.cold || p >= RULES.overflowPower)) { delete m.statuses.armor; out.push('броня расколота'); }
    if (E.stone && dmgOn) { dmg += 2; pierce = true; }
    if (E.metal && dmgOn) dmg += 1;
    if (M.shrink && dmgOn) { dmg = Math.max(0, dmg - 1); pierce = true; noArmor = true; }
    if (M.haste) overflow = true;
    // Молния (воздух + ускорение): по мокрому вдвое и оглушение
    if (E.air && M.haste && s.wet) { dmg *= 2; tag('разряд по мокрому ×2'); if (riders) { addStatus(b, 'stun', 1); tag('оглушён'); } }
    if (M.heat) {
      if (s.wet) { delete s.wet; if (riders) { if (b !== m) hinder('пар слепит'); else { addStatus(m, 'blind', RULES.blindDuration); out.push('пар: ослеплён'); } } }
      else if (s.chill || s.frozen) { delete s.chill; delete s.frozen; if (dmgOn) dmg += 2; tag('лёд растоплен'); }
      else { if (dmgOn) dmg += 2; if (riders) { addStatus(b, 'burn', E.stone ? RULES.magmaBurnDuration : RULES.burnDuration); tag(E.stone ? 'долгое горение (магма)' : 'горение'); } }
    }
    if (E.water && !M.heat && riders && !(M.cold)) { addStatus(b, 'wet', RULES.wetDuration); if (s.burn) delete s.burn; tag('мокрый'); }
    if (M.cold) { if (dmgOn) dmg += 1; if (riders) applyCold(state, mi, b, !!E.water, p, out); }
    if (M.slow && riders && b !== m) hinder('скованность');
    else if (M.slow && riders && !m.neutralized) { addStatus(m, 'slow', RULES.slowDuration + 1); /* +1: начало следующего хода уже снимет одну ступень */ out.push('скованность: −1 время в следующий ход'); }
    if (m.neutralized) return;
    if (dmgOn) dealDamage(state, mi, dmg, { pierce, noArmor, overflow, attacker: r.closer, power: p, brittle }, out);
    if (pierce && dmgOn && dmg > 0) out.push('мимо щита');
  }
  function applyWard(state, r, mi, p, out) {
    const m = state.players[mi];
    let amt = p + r.elemIds.length + r.modIds.length;
    if (r.elements.stone) amt = Math.ceil(amt * 1.5);
    m.shield += amt;
    out.push(`щит +${amt}`);
    if (r.elements.metal || r.elements.stone || r.mods.cold) { addStatus(m, 'armor', RULES.armorDuration); out.push(`броня ${RULES.armorPerHit} на ${RULES.armorDuration} хода`); }
    if (r.elements.water) { addStatus(m, 'wet', RULES.wetDuration); delete m.statuses.burn; out.push('мокрый: огонь не жжёт'); }
  }
  function applySummon(state, r, mi, p, out) {
    const m = state.players[mi];
    const c = makeCreature(r, p);
    if (m.creatures.length >= RULES.maxCreatures) { const gone = m.creatures.shift(); out.push(`${gone.name} уходит из линии`); }
    if (c.sacrifice) m.creatures.unshift(c); else m.creatures.push(c);
    out.push(`появляется ${c.name} (${c.hp} здоровья)${c.sacrifice ? ', встаёт первым' : ''}`);
  }
  function applyChannel(state, r, mi, p, out) {
    const m = state.players[mi], before = m.mana;
    m.mana = Math.min(RULES.maxMana, m.mana + p + 2);
    out.push(`+${m.mana - before} маны`);
  }

  // Сколько чужих плетений луч гасит на пути: половину мощи; с Воздухом — всю мощь
  const pathBudget = (r) => (r.elements.air ? r.beamPower : Math.floor(r.beamPower * RULES.extinguishShare));
  function extinguish(state, t) { t.burnt = true; }
  function explode(state, group) {
    const ids = new Set(group.map((t) => t.id));
    let k = 0;
    for (const t of group) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const n = cell(state, t.x + dx, t.y + dy);
      if (n && !ids.has(n.id)) { state.board[idx(state, n.x, n.y)] = null; k++; }
    }
    for (const t of group) state.board[idx(state, t.x, t.y)] = null;
    return k;
  }

  // Применить узор (forecast — без лога)
  function cast(state, group, closer, opts) {
    opts = opts || {};
    const r = analyze(state, group, closer);
    const res = { r, parts: [] };
    const own = new Set(group.map((t) => t.id));
    if (r.kind === 'unstable') {
      const k = explode(state, group);
      res.parts.push(`${r.reason} — узор взрывается${k ? `, снесено плетений вокруг: ${k}` : ''}`);
    } else if (r.kind === 'fizzle') {
      res.parts.push(r.reason);
      for (const t of group) extinguish(state, t);
    } else if (!r.beams.length) {
      res.parts.push('нет Фокуса — заготовка не срабатывает');
    } else {
      // лучи гасят чужие плетения на пути (в том числе Фокусы других узоров — те уже не сработают)
      let burnt = 0;
      for (const beam of r.beams) {
        let budget = pathBudget(r);
        for (const [x, y] of beam.cells) {
          if (budget <= 0) break;
          const t = cell(state, x, y);
          if (t && !t.burnt && !own.has(t.id)) { extinguish(state, t); burnt++; budget--; }
        }
      }
      const mi = r.target;
      const p = r.beamPower * r.beams.length;
      const out = [];
      if (!state.players[mi].neutralized) {
        if (r.action === 'strike') applyHit(state, r, mi, p, true, out);
        else if (r.action === 'ward') applyWard(state, r, mi, p, out);
        else if (r.action === 'summon') applySummon(state, r, mi, p, out);
        else if (r.action === 'channel') applyChannel(state, r, mi, p, out);
        else applyHit(state, r, mi, p, false, out);
      }
      res.parts.push(`${r.beams[0].arrow} ${state.players[mi].name}: ${out.join(', ') || 'без эффекта'}`);
      if (burnt) res.parts.push(`погашено плетений на пути: ${burnt}`);
      for (const t of group) extinguish(state, t);
    }
    res.summary = `«${r.name}» (узор ${r.S}, мощь ${r.P}) ${res.parts.join('; ')}`;
    if (!opts.forecast) {
      log(state, `✦ ${state.players[closer].name} запускает ${res.summary}`, 'spell');
      state.lastCast.push({ cells: r.cells, beams: r.beams.map((b) => b.cells), name: r.name });
    }
    return res;
  }
  // Прогноз срабатывания узора (на копии)
  function forecast(state, group, closer) {
    const s = clone(state);
    s.quiet = true;
    const g = group.map((t) => s.board[idx(s, t.x, t.y)]).filter(Boolean);
    const before = s.players.map((m) => ({ hp: m.hp, shield: m.shield }));
    const res = cast(s, g, closer, { forecast: true });
    res.delta = s.players.map((m, i) => ({ hp: m.hp - before[i].hp, shield: m.shield - before[i].shield, neutralized: m.neutralized }));
    return res;
  }

  // Чей узор: больше новых плетений этого хода; иначе больше плетений вообще; при равенстве — инициатива
  function ownerOf(state, group, newIds) {
    const cnt = [0, 0], all = [0, 0];
    for (const t of group) { all[t.owner]++; if (newIds && newIds.has(t.id)) cnt[t.owner]++; }
    if (cnt[0] !== cnt[1]) return cnt[0] > cnt[1] ? 0 : 1;
    if (all[0] !== all[1]) return all[0] > all[1] ? 0 : 1;
    return state.initiative;
  }

  // ---------- Конец общего хода ----------
  function resolveRound(state) {
    state.lastCast = [];
    const order = [state.initiative, opp(state.initiative)];
    const acted = state.plans.some((pl) => pl.tiles.length);
    log(state, `— Ход ${state.round}: плетения срабатывают —`, 'sys');
    // 1) способности
    for (const pi of order) if (state.plans[pi].ability && !state.players[pi].neutralized) useAbility(state, pi);
    // 2) выкладка; две выкладки в одну клетку — обе сгорают
    const byCell = new Map();
    for (const pi of order) for (const t of state.plans[pi].tiles) {
      const k = idx(state, t.x, t.y);
      if (!byCell.has(k)) byCell.set(k, []);
      byCell.get(k).push(t);
    }
    const newIds = new Set();
    for (const [k, ts] of byCell) {
      if (state.board[k]) { log(state, `«${CARD_BY_ID[ts[0].cardId].name}» не встаёт — клетка занята.`, 'move'); continue; }
      if (ts.length > 1) {
        state.board[k] = Object.assign({}, ts[0], { burnt: true, planned: false });
        log(state, `Столкновение в клетке ${ts[0].x + 1}:${ts[0].y + 1}: «${CARD_BY_ID[ts[0].cardId].name}» и «${CARD_BY_ID[ts[1].cardId].name}» сгорают.`, 'status');
        continue;
      }
      const t = Object.assign({}, ts[0], { planned: false });
      delete t.paid;
      state.board[k] = t;
      newIds.add(t.id);
    }
    for (const pi of order) { const n = state.plans[pi].tiles.length; if (n) log(state, `${state.players[pi].name} выкладывает плетений: ${n}.`, 'move'); }
    // 3) узоры с Фокусом срабатывают: сначала узоры игрока с инициативой. Луч, погасивший Фокус
    //    чужого узора, не даёт ему сработать.
    const armed = [];
    for (const g of activeGroups(state)) if (hasFocus(g)) armed.push({ anchor: g.find((t) => comps(t).includes('focus')), owner: ownerOf(state, g, newIds) });
    armed.sort((a, b) => (a.owner === state.initiative ? 0 : 1) - (b.owner === state.initiative ? 0 : 1));
    for (const a of armed) {
      const t = a.anchor;
      if (state.board[idx(state, t.x, t.y)] !== t || t.burnt) continue;
      const g = groupAt(state, t.x, t.y);
      if (!hasFocus(g)) continue;
      cast(state, g, ownerOf(state, g, newIds));
      if (state.players.some((m) => m.hp <= 0 || m.neutralized)) break;
    }
    state.plans = [emptyPlan(), emptyPlan()];
    state.idleRounds = acted ? 0 : state.idleRounds + 1;
    if (checkEnd(state)) return;
    startRound(state);
  }

  function useAbility(state, pi) {
    const p = state.players[pi], ab = abilityOf(p), o = state.players[opp(pi)], ob = bearerOf(o);
    const out = [];
    if (ab.id === 'downpour') {
      const wasWet = !!ob.statuses.wet;
      // мокнет тот, кто стоит первым: создание прикрывает мага и от дождя
      const own = bearerOf(p);
      for (const b of [ob, own]) { addStatus(b, 'wet', RULES.wetDuration); delete b.statuses.burn; }
      out.push(`мокрые: ${who(p, own)} и ${who(o, ob)}`);
      if (wasWet) dealDamage(state, opp(pi), 2, { attacker: pi, power: 2 }, out);
    }
    log(state, `✧ ${p.name}: «${ab.name}» — ${out.join(', ')}.`, 'ability');
  }

  // ---------- Начало хода ----------
  function startRound(state) {
    state.round++;
    state.initiative = opp(state.initiative);
    // Щит держится недолго: в начале хода теряет половину
    for (const m of state.players) m.shield = Math.floor(m.shield / 2);
    for (const pi of [0, 1]) tickMage(state, pi);
    if (state.round > RULES.fatigueStart) {
      const d = state.round - RULES.fatigueStart;
      for (const m of state.players) m.hp -= d;
      log(state, `Истощение: оба мага теряют ${d} здоровья.`, 'tick');
    }
    if (checkEnd(state)) return;
    for (const pi of [0, 1]) {
      const m = state.players[pi];
      m.mana = Math.min(RULES.maxMana, m.mana + RULES.manaPerTurn);
      const plan = state.plans[pi];
      if (m.statuses.frozen === 1) delete m.statuses.frozen;
      if (m.statuses.frozen || m.statuses.stun) {
        const k = m.statuses.frozen ? 'frozen' : 'stun';
        if (k === 'frozen') m.statuses.frozen = 1; else delete m.statuses.stun;
        plan.skip = plan.ready = true;
        log(state, `${m.name} ${k === 'frozen' ? 'заморожен' : 'оглушён'} и пропускает ход.`, 'status');
      }
    }
    log(state, `Ход ${state.round}. Инициатива: ${state.players[state.initiative].name}.`, 'sys');
    if (state.plans.every((pl) => pl.ready)) resolveRound(state);
  }
  function tickMage(state, pi) {
    const m = state.players[pi];
    const o = state.players[opp(pi)];
    const out = [];
    for (const b of [m, ...m.creatures]) {
      if (b.statuses.burn) {
        if (b === m && (m.statuses.armor || hasGolem(m))) out.push('броня гасит горение');
        else { b.hp -= 1; out.push(`${who(m, b)} горит (−1)`); }
      }
      for (const k of ['wet', 'burn', 'chill', 'blind', 'armor', 'slow']) if (b.statuses[k]) { b.statuses[k]--; if (!b.statuses[k]) delete b.statuses[k]; }
    }
    // элементали тают: −1 здоровья в начале каждого хода
    for (const c of m.creatures) { if (!c.noFade && !c.fresh) c.hp -= 1; delete c.fresh; }
    m.creatures = m.creatures.filter((c) => { if (c.hp <= 0) { out.push(`${c.name} истаял`); return false; } return true; });
    for (const c of m.creatures.slice()) {
      if (c.statuses.frozen === 1) delete c.statuses.frozen;
      if (c.statuses.frozen || c.statuses.stun) { if (c.statuses.frozen) c.statuses.frozen = 1; delete c.statuses.stun; out.push(`${c.name} скован`); continue; }
      const hit = (dmg) => { const o2 = []; dealDamage(state, opp(pi), dmg, { power: dmg }, o2); out.push(`${c.name} атакует: ${o2.join(', ')}`); };
      for (let k = 0; k < (c.double ? 2 : 1); k++) {
        const tb = bearerOf(o);
        if (c.shield) { m.shield += c.shield; out.push(`${c.name}: щит +${c.shield}`); }
        if (c.wet && !tb.statuses.wet) { addStatus(tb, 'wet', RULES.wetDuration); delete tb.statuses.burn; out.push(`${c.name} мочит ${who(o, tb)}`); }
        if (c.chill && !tb.statuses.chill && !tb.statuses.frozen) { addStatus(tb, 'chill', RULES.chillDuration); out.push(`${c.name} студит ${who(o, tb)}`); }
        if (c.atk) {
          hit(c.atk + (c.wetBonus && tb.statuses.wet ? 1 : 0));
          // горит тот, кто принял удар; если он погиб, на мага огонь не перекидывается
          if (c.burn && tb.hp > 0 && !tb.statuses.wet && !(tb === o && o.statuses.armor)) addStatus(tb, 'burn', RULES.burnDuration);
        }
      }
    }
    if (out.length) log(state, `${m.name}, начало хода: ${out.join('; ')}.`, 'tick');
  }

  function checkEnd(state) {
    if (state.over) return true;
    const dead = state.players.map((m) => m.hp <= 0 || m.neutralized);
    if (dead[0] || dead[1]) {
      state.over = true;
      if (dead[0] && dead[1]) {
        // оба пали в один ход: побеждает тот, у кого осталось больше здоровья (статуя — хуже всего)
        const hv = state.players.map((m) => (m.neutralized ? -1e9 : m.hp));
        if (hv[0] === hv[1]) { state.winner = 'draw'; state.endReason = 'Оба мага пали в один ход с равным здоровьем.'; }
        else { state.winner = hv[0] > hv[1] ? 0 : 1; state.endReason = `Оба мага пали в один ход; ${state.players[state.winner].name} продержался дольше.`; }
      }
      else {
        state.winner = dead[0] ? 1 : 0;
        const l = state.players[opp(state.winner)];
        state.endReason = l.neutralized ? `${l.name} обращён в ледяную статую.` : `${l.name} повержен.`;
      }
    } else if (state.board.every((x) => x)) {
      state.over = true; state.winner = 'draw'; state.endReason = 'Поле заполнено плетениями до предела.';
    }
    if (state.over) log(state, 'Конец дуэли: ' + state.endReason + (state.winner === 'draw' ? ' Ничья.' : ` Победа: ${state.players[state.winner].name}.`), 'big');
    return state.over;
  }

  // Предпросмотр выкладки: что будет с узором, если положить плетение cardId в (x, y)
  function previewPlacement(state, pi, cardId, x, y) {
    const cost = placeCost(state, pi, cardId, x);
    const card = CARD_BY_ID[cardId];
    const res = { cost, time: card.time, timeLeft: timeLeft(state, pi), legal: canPlan(state, pi, cardId, x, y), affordable: canAfford(state.players[pi], cost.total), split: paySplit(state.players[pi], cost.total) };
    if (!inside(state, x, y) || viewBoard(state, pi)[idx(state, x, y)]) return Object.assign(res, { legal: false, occupied: true });
    const s = viewState(state, pi);
    const tile = { id: s.nextTileId++, cardId, owner: pi, x, y, burnt: false };
    s.board[idx(s, x, y)] = tile;
    const g = groupAt(s, x, y);
    const closer = ownerOf(s, g, new Set(g.filter((t) => t.owner === pi).map((t) => t.id)));
    res.group = g.map((t) => [t.x, t.y]);
    res.closer = closer;
    res.recipe = analyze(s, g, closer);
    res.fires = res.recipe.armed;
    res.forecast = res.fires ? forecast(s, g, closer) : null;
    return res;
  }

  const api = {
    CREATURE_BASES, MIXED, BIG, CREATURE_MODS, makeCreature, STATUS_NAMES, NEGATIVE,
    createGame, planMoves, planPlace, planUndo, planAbility, planReady, resolveRound, canPlan, canUseAbility, abilityOf,
    available, timeBudget, timeUsed, timeLeft, placeCost, zoneSurcharge, colDistance, canAfford, paySplit,
    groupAt, activeGroups, analyze, forecast, ownerOf, previewPlacement, pathBudget,
    viewBoard, viewState, clone, cell, idx, hasFocus,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DOM_ENGINE = api;
})(typeof self !== 'undefined' ? self : this);
