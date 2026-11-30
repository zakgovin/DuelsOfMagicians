// Duels of Magicians — игровой движок v0.8 (чистая логика, без DOM).
// Игрок 0 — слева, игрок 1 — справа. Ходы одновременные: оба планируют выкладку,
// всё срабатывает в конце общего хода.
(function (root) {
  'use strict';

  const DATA = (typeof module !== 'undefined' && module.exports) ? require('./cards.js') : root.DOM_DATA;
  const { RULES, COMPONENTS, CARD_BY_ID, ELEMENTS, CLASSES } = DATA;

  const DIRS = [
    { bit: 1, dx: 0, dy: -1, opp: 4, arrow: '↑' },
    { bit: 2, dx: 1, dy: 0, opp: 8, arrow: '→' },
    { bit: 4, dx: 0, dy: 1, opp: 1, arrow: '↓' },
    { bit: 8, dx: -1, dy: 0, opp: 2, arrow: '←' },
  ];
  const DIR_BY_BIT = Object.fromEntries(DIRS.map((d) => [d.bit, d]));

  const NEGATIVE = ['wet', 'burn', 'chill', 'stun', 'mire', 'blind'];

  // Создания. sacrifice — «самопожертвование»: встаёт в начало линии и ловит удары первым.
  const CREATURES = {
    none:  { name: 'Фамильяр', glyph: '🦉', bonusHp: 0, ability: 'только защищает' },
    fire:  { name: 'Саламандра', glyph: '🦎', bonusHp: 0, ability: '1 урона противнику в начале хода' },
    water: { name: 'Ундина', glyph: '🧜', bonusHp: 0, ability: '+1 здоровья хозяину в начале хода' },
    ice:   { name: 'Ледяной страж', glyph: '🧊', bonusHp: 3, sacrifice: true, ability: 'самопожертвование: встаёт первым в линию; +3 здоровья; в начале хода — Озноб противнику без холода' },
    storm: { name: 'Искровик', glyph: '✨', bonusHp: 0, ability: '1 урона противнику (2 — мокрому) в начале хода' },
    earth: { name: 'Голем', glyph: '🗿', bonusHp: 4, ability: 'пока жив — хозяин в броне (−4 с каждого удара, шипы); в начале хода +1 к щиту и 1 урона противнику; стоя первым, рассыпается от Льда, Времени и удара мощью 8+' },
  };

  const STATUS_NAMES = {
    wet: 'Мокрый', burn: 'Горение', chill: 'Озноб', frozen: 'Заморожен', stun: 'Оглушён',
    mire: 'Вязкость', blind: 'Ослеплён', statue: 'Ледяная статуя', armor: 'Броня',
  };

  // ---------- RNG ----------
  function rand(state) {
    let t = (state.rng = (state.rng + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function shuffle(state, arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand(state) * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function rotateMask(mask, rot) {
    let m = mask;
    for (let i = 0; i < ((rot % 4) + 4) % 4; i++) m = ((m << 1) | (m >> 3)) & 15;
    return m;
  }

  // ---------- Создание партии ----------
  function newMage(name, deckIds, ai, cls) {
    return {
      name, ai: !!ai, cls: cls || null,
      hp: RULES.maxHp, shield: 0, mana: RULES.startMana,
      statuses: {}, creatures: [], // линия созданий: первый в массиве ловит удары первым
      deck: deckIds.slice(), hand: [], ash: [], // ash — «пепел»: выгоревшие и разрушенные плетения владельца
      neutralized: false,
    };
  }
  const emptyPlan = () => ({ tiles: [], ability: null, ready: false, skip: false });

  function createGame(opts) {
    const options = Object.assign({ burnMode: 'inactive', matchMode: 'strict' }, opts.options || {});
    const state = {
      rng: (opts.seed != null ? opts.seed : Math.floor(Math.random() * 2 ** 31)) | 0,
      options,
      w: RULES.width,
      h: RULES.height,
      board: Array.from({ length: RULES.width * RULES.height }, () => null),
      players: [
        newMage(opts.players[0].name, opts.decks[0], opts.players[0].ai, opts.players[0].cls),
        newMage(opts.players[1].name, opts.decks[1], opts.players[1].ai, opts.players[1].cls),
      ],
      round: 1,
      initiative: 0,      // чьи заклинания срабатывают первыми в этом ходу (чередуется)
      current: 0,         // кто сейчас планирует (для интерфейса)
      plans: [emptyPlan(), emptyPlan()],
      idleRounds: 0,      // ходов подряд, когда никто ничего не сделал
      over: false,
      winner: null,       // 0 | 1 | 'draw'
      endReason: '',
      log: [],
      lastCast: [],
      nextTileId: 1,
      quiet: false,
      pending: [],        // отсроченные заклинания: { ids, who, fireRound }
      history: [],        // снимки магов на начало каждого хода (для Отката)
    };
    for (const p of state.players) {
      shuffle(state, p.deck);
      draw(p, RULES.handSize);
    }
    state.initiative = opts.first != null ? opts.first : (rand(state) < 0.5 ? 0 : 1);
    state.history.push({ round: 0, mages: snapshotMages(state) });
    log(state, `Дуэль начинается. Ход 1, инициатива у ${state.players[state.initiative].name}.`, 'sys');
    return state;
  }

  function log(state, text, kind, extra) {
    if (state.quiet) return;
    state.log.push(Object.assign({ round: state.round, text, kind: kind || 'info' }, extra || {}));
    if (state.log.length > 400) state.log.shift();
  }

  function draw(p, n) {
    for (let i = 0; i < n && p.deck.length; i++) p.hand.push(p.deck.pop());
  }

  // ---------- Поле ----------
  const idx = (s, x, y) => y * s.w + x;
  const inside = (s, x, y) => x >= 0 && y >= 0 && x < s.w && y < s.h;
  function cell(s, x, y) { return inside(s, x, y) ? s.board[idx(s, x, y)] : undefined; }

  // Расстояние колонки x от края игрока pi (0 — своя ближняя колонка)
  function colDistance(s, pi, x) { return pi === 0 ? x : s.w - 1 - x; }
  function zoneSurcharge(s, pi, x) {
    const d = colDistance(s, pi, x);
    return RULES.zoneCost[Math.min(d, RULES.zoneCost.length - 1)];
  }
  // Полная стоимость выкладки плетения игроком pi в колонку x (first — первое плетение хода: Ослепление)
  function placeCost(s, pi, cardId, x) {
    const m = s.players[pi];
    const card = CARD_BY_ID[cardId];
    const first = !s.plans[pi].tiles.length;
    const parts = { base: card.cost, zone: zoneSurcharge(s, pi, x), mire: m.statuses.mire ? 1 : 0, blind: m.statuses.blind && first ? 2 : 0 };
    parts.total = parts.base + parts.zone + parts.mire + parts.blind;
    return parts;
  }

  // Поле глазами игрока pi: настоящее поле + его запланированные плетения (план соперника скрыт)
  function viewBoard(state, pi) {
    const b = state.board.slice();
    for (const t of state.plans[pi].tiles) b[idx(state, t.x, t.y)] = t;
    return b;
  }
  // Копия состояния, где план игрока pi уже выложен на поле (для подсказок и ИИ)
  function viewState(state, pi) {
    const s = clone(state);
    s.quiet = true;
    s.board = viewBoard(s, pi);
    s.plans[pi].tiles = [];
    return s;
  }

  function canPlaceOn(state, board, x, y, conns) {
    if (!inside(state, x, y) || board[idx(state, x, y)]) return false;
    if (state.options.matchMode !== 'strict') return true;
    for (const d of DIRS) {
      const nx = x + d.dx, ny = y + d.dy;
      if (!inside(state, nx, ny)) continue;
      const n = board[idx(state, nx, ny)];
      if (!n || n.burnt) continue;
      if (((conns & d.bit) !== 0) !== ((n.conns & d.opp) !== 0)) return false;
    }
    return true;
  }
  // Можно ли игроку pi запланировать плетение (поле + свой план)
  function canPlace(state, x, y, conns, pi) {
    return canPlaceOn(state, pi == null ? state.board : viewBoard(state, pi), x, y, conns);
  }

  function linked(state, t, d) {
    if (!(t.conns & d.bit)) return null;
    const n = cell(state, t.x + d.dx, t.y + d.dy);
    if (!n || n.burnt) return null;
    return (n.conns & d.opp) ? n : null;
  }

  function groupOf(state, tile) {
    const seen = new Set([tile.id]);
    const out = [tile];
    for (let i = 0; i < out.length; i++) {
      for (const d of DIRS) {
        const n = linked(state, out[i], d);
        if (n && !seen.has(n.id)) { seen.add(n.id); out.push(n); }
      }
    }
    return out;
  }

  function openEnds(state, group) {
    const ends = [];
    for (const t of group) {
      for (const d of DIRS) {
        if (!(t.conns & d.bit)) continue;
        const nx = t.x + d.dx, ny = t.y + d.dy;
        if (inside(state, nx, ny) && !state.board[idx(state, nx, ny)]) ends.push({ x: nx, y: ny, need: d.opp });
      }
    }
    return ends;
  }

  function activeGroups(state) {
    const seen = new Set();
    const groups = [];
    for (const t of state.board) {
      if (!t || t.burnt || seen.has(t.id)) continue;
      const g = groupOf(state, t);
      g.forEach((x) => seen.add(x.id));
      groups.push(g);
    }
    return groups;
  }

  // Направление выстрела фокуса: противоположно его единственной связи
  function focusDir(conns) {
    const d = DIR_BY_BIT[conns];
    return d ? DIR_BY_BIT[d.opp] : null;
  }

  const ARROWS = { '0,-1': '↑', '1,0': '→', '0,1': '↓', '-1,0': '←', '-1,-1': '↖', '1,-1': '↗', '1,1': '↘', '-1,1': '↙' };
  const vec = (dx, dy) => ({ dx, dy, arrow: ARROWS[dx + ',' + dy] });
  const LEFT = vec(-1, 0), RIGHT = vec(1, 0);

  // Лучи одного плетения Пространства
  function spaceBeams(comp, tile, closer) {
    const d = focusDir(tile.conns);
    switch (comp) {
      case 'focus': return d ? [vec(d.dx, d.dy)] : [];
      case 'fan': {
        if (!d) return [];
        // по стрелке и две диагонали вперёд
        return [vec(d.dx, d.dy), vec(d.dx - d.dy, d.dy + d.dx), vec(d.dx + d.dy, d.dy - d.dx)];
      }
      case 'nova': return [vec(0, -1), vec(1, 0), vec(0, 1), vec(-1, 0)];
      case 'seek': return [closer === 1 ? LEFT : RIGHT]; // в противника замкнувшего
    }
    return [];
  }

  // Траектория луча: клетки от плетения до края и кто окажется на выходе (левый край — игрок 0, правый — 1)
  function tracePath(state, x, y, dir) {
    const cells = [];
    let cx = x + dir.dx, cy = y + dir.dy;
    while (inside(state, cx, cy)) { cells.push([cx, cy]); cx += dir.dx; cy += dir.dy; }
    let target = null;
    if (cx < 0) target = 0; else if (cx >= state.w) target = 1;
    return { cells, target, exit: target == null ? 'side' : 'mage' };
  }

  // ---------- Разбор узора ----------
  // Возвращает «рецепт» заклинания. Ничего не меняет.
  // closer — кто замыкает узор (важно только для Гончей); по умолчанию — тот, чей ход.
  function analyze(state, group, closer) {
    if (closer == null) closer = state.current;
    const actions = {}, essences = {}, times = {};
    const sources = [];
    for (const t of group) {
      for (const cid of CARD_BY_ID[t.cardId].comps) {
        const k = COMPONENTS[cid].kind;
        if (k === 'action') actions[cid] = (actions[cid] || 0) + 1;
        else if (k === 'essence') essences[cid] = (essences[cid] || 0) + 1;
        else if (k === 'time') times[cid] = (times[cid] || 0) + 1;
        else if (k === 'space') for (const dir of spaceBeams(cid, t, closer)) sources.push({ x: t.x, y: t.y, dir, comp: cid });
      }
    }
    const S = group.length;
    const P = RULES.power(S);
    const actionIds = Object.keys(actions);
    // Противоположные стихии гасят друг друга попарно (по числу плетений)
    const rawEssences = Object.assign({}, essences);
    const neutralized = [];
    for (const [a, b] of RULES.opposites) {
      const n = Math.min(essences[a] || 0, essences[b] || 0);
      if (!n) continue;
      neutralized.push({ a, b, n });
      essences[a] -= n; essences[b] -= n;
      if (!essences[a]) delete essences[a];
      if (!essences[b]) delete essences[b];
    }
    const essIds = Object.keys(essences).sort();
    const timeIds = Object.keys(times);
    const spaceIds = [...new Set(sources.map((b) => b.comp))];
    const r = { S, P, actions, essences, rawEssences, neutralized, times, actionIds, essIds, timeIds, spaceIds, cells: group.map((t) => [t.x, t.y]), closer };

    // Конфликт действий: 'explode' — любой конфликт взрывается; 'majority' — побеждает действие,
    // которого больше, взрыв только при равенстве (экспериментальная опция)
    let mainAction = actionIds[0] || null;
    if (actionIds.length > 1 && RULES.actionConflict === 'majority') {
      const sorted = actionIds.slice().sort((x, y) => actions[y] - actions[x]);
      if (actions[sorted[0]] > actions[sorted[1]]) mainAction = sorted[0];
    }
    if (actionIds.length > 1 && !(RULES.actionConflict === 'majority' && mainAction && actions[mainAction] > actions[actionIds.find((x) => x !== mainAction)])) {
      r.kind = 'unstable';
      r.reason = 'конфликт действий: ' + actionIds.map((a) => COMPONENTS[a].name).join(' и ');
    } else if (!actionIds.length && !essIds.length) {
      r.kind = 'fizzle'; r.reason = neutralized.length ? 'стихии погасили друг друга, а действия нет' : 'нет ни действия, ни стихии';
    } else if (!sources.length) {
      r.kind = 'fizzle'; r.reason = 'нет Пространства (фокуса) — заклинанию некуда лететь';
    } else {
      r.kind = 'spell';
    }
    r.action = mainAction;
    r.element = essIds.length ? essIds.join('+') : 'pure';
    r.delay = !!times.delay;
    r.past = !!times.past;
    r.effP = r.delay ? Math.ceil(P * RULES.delayPowerMul) : P;
    r.beamPower = Math.max(1, Math.floor(r.effP / Math.max(1, sources.length)));
    r.beams = sources.map((f) => Object.assign({ from: [f.x, f.y], dir: f.dir, comp: f.comp }, tracePath(state, f.x, f.y, f.dir)));
    r.name = spellName(r);
    return r;
  }

  function spellName(r) {
    if (r.kind === 'unstable') return 'Нестабильный узор';
    if (r.kind === 'fizzle') return 'Рассеивание';
    const base = baseSpellName(r);
    return (r.delay ? 'Отложенный ' : '') + base + (r.past ? ' с откатом' : '');
  }

  function baseSpellName(r) {
    const el = ELEMENTS[r.element].name;
    const pure = r.element === 'pure';
    switch (r.action) {
      case 'strike': return pure ? 'Удар' : `Удар: ${el}`;
      case 'ward': return r.essences.earth ? 'Каменная кожа' : pure ? 'Щит' : `Щит: ${el}`;
      case 'heal': return pure ? 'Исцеление' : `Исцеление: ${el}`;
      case 'summon': return 'Призыв: ' + CREATURES[dominantEssence(r)].name;
      case 'insight': return pure ? 'Прозрение' : `Прозрение: ${el}`;
      case 'channel': return pure ? 'Подпитка' : `Подпитка: ${el}`;
      default: return `Чары: ${el}`;
    }
  }

  function dominantEssence(r) {
    let best = 'none', n = 0;
    for (const e of r.essIds) if (r.essences[e] > n) { best = e; n = r.essences[e]; }
    return best;
  }

  // ---------- Эффекты ----------
  const opp = (i) => 1 - i;
  const bearerOf = (m) => m.creatures[0] || m;
  const who = (m, b) => (b === m ? m.name : `${b.name} (${m.name})`);
  const hasGolem = (m) => m.creatures.some((c) => c.kind === 'earth');

  function addStatus(b, key, dur) { b.statuses[key] = Math.max(b.statuses[key] || 0, dur); }

  // Нанести урон магу mi. Порядок: броня → первое создание линии → (если луч пробивает) щит → здоровье.
  // opts: { pierce — сквозь щит и броню, attacker — кто ударил (шипы), power — мощь луча (пробивание создания) }
  function dealDamage(state, mi, amount, opts, out) {
    opts = opts || {};
    const m = state.players[mi];
    if (amount <= 0) return;
    let left = amount;
    // Броня срезает каждый удар на фиксированную величину — сильна против частых мелких ударов
    if ((m.statuses.armor || hasGolem(m)) && !opts.pierce) {
      const cut = Math.min(left, RULES.armorPerHit);
      left -= cut;
      out.push(`броня −${cut}`);
      const atk = opts.attacker;
      if (atk != null && atk !== mi && RULES.armorThorns) {
        state.players[atk].hp -= RULES.armorThorns;
        out.push(`шипы ранят ${state.players[atk].name} на ${RULES.armorThorns}`);
      }
      if (left <= 0) return;
    }
    // Линия созданий: удар принимает первое; сверх него урон проходит, только если луч мощный («шторм»)
    if (m.creatures.length) {
      const c = m.creatures[0];
      const d = Math.min(c.hp, left);
      c.hp -= d; left -= d;
      if (c.hp <= 0) { out.push(`${c.name} погибает, приняв ${d}`); m.creatures.shift(); }
      else out.push(`${c.name} принимает ${d}`);
      if (left > 0 && (opts.power || 0) < RULES.overflowPower) { out.push(`остаток ${left} гаснет на создании`); return; }
      if (left > 0) out.push('удар пробивает создание');
    }
    if (left > 0 && m.shield > 0 && !opts.pierce) {
      const d = Math.min(m.shield, left);
      m.shield -= d; left -= d;
      out.push(`щит поглощает ${d}`);
    }
    if (left > 0) { m.hp -= left; out.push(`${left} урона`); }
  }

  function makeStatue(state, mi, b, out) {
    const m = state.players[mi];
    if (b === m) { m.statuses = { statue: 1 }; m.neutralized = true; out.push('обращён в ледяную статую!'); }
    else { out.push(`${b.name} обращается в лёд и рассыпается`); m.creatures = m.creatures.filter((c) => c !== b); }
  }

  // Лестница холода. strong — сразу заморозить (Оковы).
  // Статуя: замороженного мага добивает только мощный лёд (мощь ≥ statuePower); создание — любой.
  function applyCold(state, mi, b, strong, out, p) {
    const s = b.statuses;
    if (s.frozen) {
      if (b !== state.players[mi] || (p || 0) >= RULES.statuePower) makeStatue(state, mi, b, out);
      else out.push(`лёд держит (статуя — от мощи ${RULES.statuePower}+)`);
      return;
    }
    if (strong || s.chill || s.wet) {
      delete s.chill; delete s.wet; s.frozen = 2; // 2 — пропустит ход, 1 — ещё скован до своего следующего хода
      out.push(b === state.players[mi] ? 'заморожен' : `${b.name} заморожен`);
    } else { addStatus(b, 'chill', RULES.chillDuration); out.push('озноб'); }
  }

  // Удар/чары стихией по магу mi. dmgOn=false для чар без действия (только эффекты).
  function applyHit(state, r, mi, p, dmgOn, out) {
    const m = state.players[mi];
    // Голем впереди рассыпается от Льда, Времени и мощного удара — слабость баланса перед контролем
    const front = m.creatures[0];
    if (front && front.kind === 'earth' && (r.essIds.includes('ice') || r.timeIds.length || p >= RULES.armorBreakPower)) {
      out.push(`${front.name} рассыпается`);
      m.creatures.shift();
    }
    const b = bearerOf(m);
    const s = b.statuses;
    const riders = r.S >= RULES.minStatusSize;
    let dmg = Math.ceil(p * RULES.strikeMul), pierce = false, breakShield = false;
    const tag = (t) => out.push(b === m ? t : `${b.name}: ${t}`);
    // Лёд и мощные удары раскалывают броню — ответ контроля на оборону баланса
    if (m.statuses.armor && (r.essIds.includes('ice') || r.timeIds.length || p >= RULES.armorBreakPower)) {
      delete m.statuses.armor;
      out.push(r.essIds.includes('ice') ? 'лёд раскалывает броню' : r.timeIds.length ? 'время разъедает броню' : 'мощный удар раскалывает броню');
    }
    switch (r.element) {
      case 'pure': break;
      case 'fire':
        if (s.wet) { delete s.wet; tag('пар — огонь гаснет'); }
        else if (s.chill || s.frozen) { delete s.chill; delete s.frozen; dmg += 2; tag('лёд растоплен'); }
        else { dmg += 2; if (riders) { addStatus(b, 'burn', RULES.burnDuration); tag('горение'); } }
        break;
      case 'water':
        if (s.burn) delete s.burn;
        if (riders) { addStatus(b, 'wet', RULES.wetDuration); tag('мокрый'); }
        break;
      case 'ice':
        dmg += 2;
        if (riders) applyCold(state, mi, b, false, out, p);
        break;
      case 'storm':
        dmg += 2;
        if (s.wet) { dmg *= 2; tag('разряд по мокрому ×2'); if (riders) { addStatus(b, 'stun', 1); tag('оглушён'); } }
        break;
      case 'earth': dmg += 2; pierce = true; break;
      case 'fire+water':
        if (riders) { addStatus(m, 'blind', RULES.blindDuration); out.push('ослеплён'); }
        break;
      case 'earth+fire':
        dmg += 2; if (riders) { addStatus(b, 'burn', RULES.magmaBurnDuration); tag('долгое горение'); }
        break;
      case 'fire+storm': dmg += 3; pierce = true; break;
      case 'ice+water':
        dmg = Math.max(0, dmg - 1);
        if (riders) applyCold(state, mi, b, true, out, p);
        break;
      case 'storm+water':
        dmg += 2;
        if (riders) { addStatus(b, 'stun', 1); addStatus(b, 'wet', RULES.wetDuration); tag('оглушён и мокрый'); }
        break;
      case 'earth+water':
        dmg = Math.floor(dmg / 2);
        if (riders) { addStatus(m, 'mire', RULES.mireDuration); out.push('вязкость'); }
        break;
      case 'ice+storm':
        dmg += 1; breakShield = true;
        if (riders) applyCold(state, mi, b, false, out, p);
        break;
      case 'earth+ice':
        dmg += 2; if (riders) applyCold(state, mi, b, false, out, p);
        break;
      // ---- сплавы трёх стихий ----
      case 'earth+fire+water':                                                            // Гейзер
        dmg += 2; if (riders) { addStatus(m, 'blind', RULES.blindDuration); out.push('ослеплён'); }
        break;
      case 'earth+ice+water':                                                             // Ледник
        if (riders) { applyCold(state, mi, b, true, out, p); if (!m.neutralized) { addStatus(m, 'mire', RULES.mireDuration); out.push('вязкость'); } }
        break;
      case 'fire+storm+water': dmg += 3; break;                                           // Паровой взрыв (+ гасит всё на пути)
      case 'ice+storm+water':                                                             // Ледяной шторм
        dmg += 2; if (riders) applyCold(state, mi, b, true, out, p);
        break;
    }
    if (m.neutralized) return;
    if (breakShield && m.shield) { m.shield = 0; out.push('щит расколот'); }
    if (dmgOn) dealDamage(state, mi, dmg, { pierce, attacker: r.closer, power: p }, out);
    if (pierce && dmgOn) out.push('сквозь щит');
  }

  function applyWard(state, r, mi, p, out) {
    const m = state.players[mi];
    let amt = p + 2 * r.essIds.length;
    if (r.essences.earth) amt *= 2;
    m.shield += amt;
    out.push(`щит +${amt}`);
    if (r.essIds.length) { addStatus(m, 'armor', RULES.armorDuration); out.push(`броня ${RULES.armorPerHit} на ${RULES.armorDuration} хода`); }
    // Водяной щит обволакивает мага: он мокрый — огонь по нему превращается в пар, но Лёд сразу замораживает
    if (r.essences.water) { addStatus(m, 'wet', RULES.armorDuration); if (m.statuses.burn) delete m.statuses.burn; out.push('мокрый: огонь гаснет'); }
  }

  function applyHeal(state, r, mi, p, out) {
    const m = state.players[mi];
    const amt = p + 2 * r.essIds.length + (r.essences.water ? 2 : 0);
    const before = m.hp;
    m.hp = Math.min(RULES.maxHp, m.hp + amt);
    let cleared = 0;
    for (const b of [m, ...m.creatures]) for (const k of NEGATIVE) if (b.statuses[k]) { delete b.statuses[k]; cleared++; }
    out.push(`+${m.hp - before} здоровья` + (cleared ? ', статусы сняты' : ''));
  }

  // Прозрение: пепел замешивается в колоду, цель добирает плетения (рука — не больше maxHand)
  function applyInsight(state, r, mi, p, out) {
    const m = state.players[mi];
    const want = 1 + Math.floor(p / 3) + r.essIds.length;
    let n = 0;
    const recycled = m.ash.length;
    if (recycled) m.deck = shuffle(state, m.deck.concat(m.ash.splice(0)));
    while (n < want && m.hand.length < RULES.maxHand && m.deck.length) { m.hand.push(m.deck.pop()); n++; }
    out.push((n ? `добирает плетений: ${n}` : 'добрать нечего') + (recycled ? ` (пепел — ${recycled} плетений — замешан в колоду)` : ''));
  }

  // Подпитка: цель восстанавливает ману (не выше потолка)
  function applyChannel(state, r, mi, p, out) {
    const m = state.players[mi];
    const before = m.mana;
    m.mana = Math.min(RULES.maxMana, m.mana + p + 2 + 2 * r.essIds.length);
    out.push(`+${m.mana - before} маны`);
  }

  // Призыв: создание встаёт в линию (в конец; с самопожертвованием — в начало)
  function applySummon(state, r, mi, p, out) {
    const m = state.players[mi];
    const kind = dominantEssence(r);
    const def = CREATURES[kind];
    const hp = p + 2 + def.bonusHp;
    const c = { kind, name: def.name, glyph: def.glyph, hp, maxHp: hp, statuses: {} };
    if (m.creatures.length >= RULES.maxCreatures) {
      const gone = m.creatures.shift();
      out.push(`${gone.name} уходит из линии`);
    }
    if (def.sacrifice) m.creatures.unshift(c); else m.creatures.push(c);
    out.push(`появляется ${def.name} (${hp} здоровья)${def.sacrifice ? ', встаёт первым' : ''}`);
  }

  // Погасить плетение: оно выгорает и становится неактивным (в режиме очистки — исчезает)
  function extinguish(state, t) {
    toAsh(state, t);
    if (state.options.burnMode === 'clear') state.board[idx(state, t.x, t.y)] = null;
    else { t.burnt = true; t.charge = null; }
  }
  // Плетение уходит в «пепел» владельца (один раз)
  function toAsh(state, t) {
    if (t.ashed) return;
    t.ashed = true;
    state.players[t.owner].ash.push(t.cardId);
  }

  // Луч гасит чужие для узора плетения на своём пути. Возвращает { burnt, touched: [[x,y]...] }
  function applyPathEffects(state, r, beam, own) {
    const res = { burnt: 0, touched: [] };
    // Луч гасит не больше (мощь × доля) плетений, начиная с ближних к источнику; Паровой взрыв — все
    let budget = r.element === 'fire+storm+water' ? Infinity : Math.floor(r.beamPower * RULES.extinguishShare);
    for (const [x, y] of beam.cells) {
      if (budget <= 0) break;
      const t = cell(state, x, y);
      if (t && !t.burnt && !own.has(t.id)) { extinguish(state, t); res.burnt++; budget--; res.touched.push([x, y]); }
    }
    return res;
  }

  function explode(state, group) {
    const ids = new Set(group.map((t) => t.id));
    let k = 0;
    for (const t of group) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const n = cell(state, t.x + dx, t.y + dy);
      if (n && !ids.has(n.id)) { toAsh(state, n); state.board[idx(state, n.x, n.y)] = null; k++; }
    }
    for (const t of group) { toAsh(state, t); state.board[idx(state, t.x, t.y)] = null; }
    return k;
  }

  // Откат: состояние мага mi на начало хода (текущий − pastRounds)
  function rewindSnapshot(state, mi) {
    const want = state.round - RULES.pastRounds;
    let snap = state.history[0];
    for (const h of state.history) if (h.round <= want) snap = h;
    return snap ? snap.mages[mi] : null;
  }
  function applyRewind(state, mi, out) {
    const snap = rewindSnapshot(state, mi);
    const m = state.players[mi];
    if (!snap || m.neutralized) return;
    const dh = snap.hp - m.hp, ds = snap.shield - m.shield;
    m.hp = snap.hp; m.shield = snap.shield; m.statuses = JSON.parse(JSON.stringify(snap.statuses));
    const bits = [];
    if (dh) bits.push(`здоровье ${dh > 0 ? '+' : ''}${dh}`);
    if (ds) bits.push(`щит ${ds > 0 ? '+' : ''}${ds}`);
    out.push(`откат времени${bits.length ? ' (' + bits.join(', ') + ')' : ''}`);
  }

  function snapshotMages(state) {
    return state.players.map((m) => ({ hp: m.hp, shield: m.shield, statuses: JSON.parse(JSON.stringify(m.statuses)) }));
  }

  // Применить узор. opts: { fireNow — игнорировать Отсрочку, forecast — без лога, depth — глубина цепной реакции }
  function cast(state, group, closer, opts) {
    opts = opts || {};
    const r = analyze(state, group, closer);
    const res = { r, parts: [] };
    const own = new Set(group.map((t) => t.id));
    const quietLog = opts.forecast;
    const touched = [];

    if (r.kind === 'spell' && r.delay && !opts.fireNow) {
      const fireRound = state.round + RULES.delayRounds;
      for (const t of group) t.charge = { fireRound, who: closer };
      state.pending.push({ ids: group.map((t) => t.id), who: closer, fireRound });
      res.parts.push(`заряжен: сработает в начале хода ${fireRound} (через ${RULES.delayRounds}), мощь ${r.effP}`);
      res.charged = true;
      res.summary = `«${r.name}» (узор ${r.S}) ${res.parts[0]}`;
      if (!quietLog) {
        log(state, `⏳ ${state.players[closer].name} замыкает ${res.summary}`, 'spell');
        state.lastCast.push({ cells: r.cells, beams: [], name: r.name });
      }
      return res;
    }

    if (r.kind === 'unstable') {
      const k = explode(state, group);
      res.parts.push(`${r.reason} — узор взрывается${k ? `, снесено плетений вокруг: ${k}` : ''}`);
    } else if (r.kind === 'fizzle') {
      res.parts.push(r.reason);
    } else {
      let burnt = 0;
      for (const beam of r.beams) {
        const pe = applyPathEffects(state, r, beam, own);
        touched.push(...pe.touched);
        burnt += pe.burnt;
      }
      // маг, в которого попало несколько лучей, получает эффект один раз с суммарной мощью
      for (const mi of [0, 1]) {
        const hits = r.beams.filter((b) => b.target === mi);
        if (!hits.length) continue;
        const out = [];
        const p = r.beamPower * hits.length;
        if (!state.players[mi].neutralized) {
          if (r.past) applyRewind(state, mi, out);
          if (r.action === 'strike') applyHit(state, r, mi, p, true, out);
          else if (r.action === 'ward') applyWard(state, r, mi, p, out);
          else if (r.action === 'heal') applyHeal(state, r, mi, p, out);
          else if (r.action === 'summon') applySummon(state, r, mi, p, out);
          else if (r.action === 'insight') applyInsight(state, r, mi, p, out);
          else if (r.action === 'channel') applyChannel(state, r, mi, p, out);
          else applyHit(state, r, mi, p, false, out);
        }
        res.parts.push(`${hits.map((b) => b.dir.arrow).join('')} → ${state.players[mi].name}: ${out.join(', ') || 'без эффекта'}`);
      }
      const miss = r.beams.filter((b) => b.target == null);
      if (miss.length) res.parts.push(`${miss.map((b) => b.dir.arrow).join('')}: мимо, за край поля`);
      if (burnt) res.parts.push(`погашено плетений на пути: ${burnt}`);
    }
    for (const t of group) {
      if (state.board[idx(state, t.x, t.y)] !== t) continue;
      t.charge = null;
      extinguish(state, t);
      touched.push([t.x, t.y]);
    }
    const powerTxt = r.effP !== r.P ? `мощь ${r.effP}` : `мощь ${r.P}`;
    res.summary = `«${r.name}» (узор ${r.S}, ${powerTxt}) ${res.parts.join('; ')}`;
    if (!quietLog) {
      const pre = opts.depth ? '↯ Цепная реакция: ' : (opts.fireNow ? '⏳ Срабатывает отсроченное ' : `✦ ${state.players[closer].name} замыкает `);
      log(state, pre + res.summary, 'spell');
      state.lastCast.push({ cells: r.cells, beams: r.beams.map((b) => b.cells), name: r.name });
    }
    // Цепная реакция: узоры, у которых погашенные плетения закрыли последние связи
    if ((opts.depth || 0) < 4) {
      const seen = new Set();
      for (const [x, y] of touched) for (const d of DIRS) {
        const n = cell(state, x + d.dx, y + d.dy);
        if (!n || n.burnt || n.charge || seen.has(n.id)) continue;
        const g = groupOf(state, n);
        g.forEach((t) => seen.add(t.id));
        if (openEnds(state, g).length === 0) {
          const sub = cast(state, g, closer, { forecast: opts.forecast, depth: (opts.depth || 0) + 1 });
          res.parts.push('цепная реакция: ' + sub.summary);
        }
      }
    }
    return res;
  }

  // Прогноз: что сделает узор, если он сработает сейчас (на копии состояния)
  function forecast(state, group, closer) {
    const s = clone(state);
    s.quiet = true;
    const g = group.map((t) => s.board[idx(s, t.x, t.y)]);
    const before = s.players.map((m) => ({ hp: m.hp, shield: m.shield }));
    const res = cast(s, g, closer == null ? s.current : closer, { forecast: true, fireNow: true });
    res.delta = s.players.map((m, i) => ({ hp: m.hp - before[i].hp, shield: m.shield - before[i].shield, neutralized: m.neutralized }));
    return res;
  }

  // ---------- Оплата и способности ----------
  function uniqueRotations(mask) {
    const seen = new Set(), out = [];
    for (let r = 0; r < 4; r++) { const m = rotateMask(mask, r); if (!seen.has(m)) { seen.add(m); out.push(r); } }
    return out;
  }

  // Сначала мана, недостающее — здоровьем 1:1, но не ниже 1 здоровья
  function canAfford(p, total) { return p.mana + Math.max(0, p.hp - 1) >= total; }
  function pay(p, total) {
    const fromMana = Math.min(p.mana, total);
    const fromHp = total - fromMana;
    p.mana -= fromMana; p.hp -= fromHp;
    return { mana: fromMana, hp: fromHp };
  }
  function paySplit(p, total) { const m = Math.min(p.mana, total); return { mana: m, hp: total - m }; }

  // Маг истощён, если в руке пусто или ни одно плетение не по карману даже в своей зоне
  function isExhausted(p) {
    if (p.hand.length === 0) return true;
    const cheapest = Math.min(...p.hand.map((id) => CARD_BY_ID[id].cost));
    return !canAfford(p, cheapest);
  }

  function abilityOf(p) { return p.cls && CLASSES[p.cls] ? CLASSES[p.cls].ability : null; }
  function canUseAbility(state, pi) {
    const p = state.players[pi];
    const ab = abilityOf(p);
    const plan = state.plans[pi];
    if (!ab || plan.ability || plan.ready || plan.skip || p.mana < ab.cost || state.over) return false;
    if (ab.target === 'tile') return state.board.some((t) => t && !t.burnt);
    return true;
  }
  // Цели способности с прицелом: все активные плетения на поле (запланированные не в счёт)
  function abilityTargets(state) { return state.board.filter((t) => t && !t.burnt).map((t) => [t.x, t.y]); }

  // Применение способности в конце хода (мана уже списана при планировании)
  function useAbility(state, pi, target) {
    const p = state.players[pi];
    const ab = abilityOf(p);
    const oi = opp(pi);
    const o = state.players[oi];
    const ob = bearerOf(o);
    const out = [];
    switch (ab.id) {
      case 'spark': dealDamage(state, oi, 1, { attacker: pi, power: 1 }, out); break;
      case 'downpour': {
        const wasWet = !!ob.statuses.wet;
        addStatus(ob, 'wet', RULES.wetDuration);
        addStatus(p, 'wet', RULES.wetDuration);
        if (p.statuses.burn) delete p.statuses.burn;
        out.push('оба мага мокрые');
        if (wasWet) dealDamage(state, oi, 2, { attacker: pi, power: 2 }, out);
        break;
      }
      case 'stance': addStatus(p, 'armor', 3); out.push('броня на 3 хода'); break;
      case 'chill':
        if (o.statuses.armor) { delete o.statuses.armor; out.push('броня трескается от мороза'); }
        if (ob.statuses.wet && !ob.statuses.frozen) {
          delete ob.statuses.chill; delete ob.statuses.wet; ob.statuses.frozen = 2;
          out.push(`${who(o, ob)}: заморожен`);
        } else if (ob.statuses.chill || ob.statuses.frozen) dealDamage(state, oi, 1, { attacker: pi, power: 1 }, out);
        else { addStatus(ob, 'chill', RULES.chillDuration); out.push(`${who(o, ob)}: озноб`); }
        break;
      case 'unravel': {
        const t = target && cell(state, target.x, target.y);
        if (!t || t.burnt) { out.push('цель уже погасла'); break; }
        extinguish(state, t);
        out.push(`погашено «${CARD_BY_ID[t.cardId].name}» (${t.x + 1}:${t.y + 1})`);
        state.lastCast.push({ cells: [[t.x, t.y]], beams: [], name: ab.name });
        for (const d of DIRS) {
          const n = cell(state, t.x + d.dx, t.y + d.dy);
          if (!n || n.burnt || n.charge) continue;
          const g = groupOf(state, n);
          if (openEnds(state, g).length === 0) cast(state, g, pi, { depth: 1 });
        }
        break;
      }
    }
    log(state, `✧ ${p.name}: «${ab.name}» — ${out.join(', ')}.`, 'ability');
  }

  // ---------- Планирование хода ----------
  // Все допустимые выкладки игрока pi сейчас (с учётом его плана)
  function planMoves(state, pi) {
    const p = state.players[pi];
    const board = viewBoard(state, pi);
    const moves = [];
    p.hand.forEach((cid, hi) => {
      if (p.hand.indexOf(cid) !== hi) return; // одинаковые плетения в руке дают те же ходы
      const card = CARD_BY_ID[cid];
      const rots = uniqueRotations(card.conns);
      for (let x = 0; x < state.w; x++) {
        if (!canAfford(p, placeCost(state, pi, cid, x).total)) continue;
        for (let y = 0; y < state.h; y++) {
          if (board[idx(state, x, y)]) continue;
          for (const rot of rots) if (canPlaceOn(state, board, x, y, rotateMask(card.conns, rot))) moves.push({ handIndex: hi, x, y, rot });
        }
      }
    });
    return moves;
  }

  // Запланировать плетение: плата сразу, плетение уходит из руки в план
  function planPlace(state, pi, handIndex, x, y, rot) {
    const plan = state.plans[pi];
    const p = state.players[pi];
    if (state.over || plan.ready || plan.skip) return false;
    const cid = p.hand[handIndex];
    if (!cid) return false;
    const card = CARD_BY_ID[cid];
    const conns = rotateMask(card.conns, rot || 0);
    const cost = placeCost(state, pi, cid, x);
    if (!canAfford(p, cost.total) || !canPlace(state, x, y, conns, pi)) return false;
    p.hand.splice(handIndex, 1);
    const paid = pay(p, cost.total);
    plan.tiles.push({ id: state.nextTileId++, cardId: cid, owner: pi, x, y, conns, rot: rot || 0, burnt: false, planned: true, paid });
    return true;
  }

  // Отменить последнее запланированное (плетение или способность)
  function planUndo(state, pi) {
    const plan = state.plans[pi];
    const p = state.players[pi];
    if (plan.ready) return false;
    if (plan.lastWasAbility && plan.ability) {
      p.mana += plan.ability.cost;
      plan.ability = null; plan.lastWasAbility = false;
      return true;
    }
    const t = plan.tiles.pop();
    if (!t) {
      if (plan.ability) { p.mana += plan.ability.cost; plan.ability = null; return true; }
      return false;
    }
    p.mana += t.paid.mana; p.hp += t.paid.hp;
    p.hand.push(t.cardId);
    return true;
  }

  function planAbility(state, pi, target) {
    if (!canUseAbility(state, pi)) return false;
    const p = state.players[pi];
    const ab = abilityOf(p);
    if (ab.target === 'tile') {
      const t = target && cell(state, target.x, target.y);
      if (!t || t.burnt) return false;
    }
    p.mana -= ab.cost;
    state.plans[pi].ability = { cost: ab.cost, x: target && target.x, y: target && target.y };
    state.plans[pi].lastWasAbility = true;
    return true;
  }

  // Игрок закончил планирование. Когда готовы оба — ход срабатывает.
  function planReady(state, pi) {
    if (state.over) return false;
    state.plans[pi].ready = true;
    if (state.plans.every((pl) => pl.ready)) resolveRound(state);
    return true;
  }

  // ---------- Конец общего хода ----------
  function resolveRound(state) {
    state.lastCast = [];
    const order = [state.initiative, opp(state.initiative)];
    const acted = state.plans.some((pl) => pl.tiles.length); // способности сами по себе не двигают партию
    log(state, `— Ход ${state.round}: плетения срабатывают —`, 'sys');

    // 1) способности
    for (const pi of order) {
      const pl = state.plans[pi];
      if (pl.ability && !state.players[pi].neutralized) useAbility(state, pi, pl.ability);
    }

    // 2) выкладка; столкновение в одной клетке — оба плетения сгорают
    const byCell = new Map();
    for (const pi of order) for (const t of state.plans[pi].tiles) {
      const k = idx(state, t.x, t.y);
      if (!byCell.has(k)) byCell.set(k, []);
      byCell.get(k).push(t);
    }
    const placed = [];
    for (const [k, ts] of byCell) {
      if (state.board[k]) { // клетка занята (например, способность или взрыв) — плетение сгорает
        for (const t of ts) { toAsh(state, t); log(state, `${state.players[t.owner].name}: «${CARD_BY_ID[t.cardId].name}» не встаёт — клетка занята.`, 'move'); }
        continue;
      }
      if (ts.length > 1) {
        for (const t of ts) toAsh(state, t);
        const t0 = Object.assign({}, ts[0], { burnt: true, planned: false, ashed: true });
        state.board[k] = t0;
        log(state, `Столкновение в клетке ${ts[0].x + 1}:${ts[0].y + 1}: «${CARD_BY_ID[ts[0].cardId].name}» и «${CARD_BY_ID[ts[1].cardId].name}» сгорают.`, 'status');
        placed.push(t0);
        continue;
      }
      const t = Object.assign({}, ts[0], { planned: false });
      delete t.paid;
      state.board[k] = t;
      placed.push(t);
    }
    for (const pi of order) {
      const n = state.plans[pi].tiles.length;
      if (n) log(state, `${state.players[pi].name} выкладывает плетений: ${n}.`, 'move');
    }

    // 3) замкнутые узоры: кто замкнул — по большинству новых плетений, при равенстве — инициатива
    const newIds = new Set(placed.map((t) => t.id));
    const seen = new Set();
    const toCast = [];
    for (const t of placed) {
      const cands = [t];
      for (const d of DIRS) { const n = cell(state, t.x + d.dx, t.y + d.dy); if (n) cands.push(n); }
      for (const c of cands) {
        if (!c || c.burnt || seen.has(c.id)) continue;
        const g = groupOf(state, c);
        g.forEach((q) => seen.add(q.id));
        if (g.some((q) => q.charge) || openEnds(state, g).length) continue;
        const cnt = [0, 0];
        for (const q of g) if (newIds.has(q.id)) cnt[q.owner]++;
        const closer = cnt[0] > cnt[1] ? 0 : cnt[1] > cnt[0] ? 1 : state.initiative;
        toCast.push({ g, closer });
      }
    }
    toCast.sort((a, b) => (a.closer === state.initiative ? 0 : 1) - (b.closer === state.initiative ? 0 : 1));
    for (const { g, closer } of toCast) {
      if (g.some((q) => state.board[idx(state, q.x, q.y)] !== q || q.burnt || q.charge)) continue;
      cast(state, g, closer);
    }

    state.plans = [emptyPlan(), emptyPlan()];
    state.idleRounds = acted ? 0 : state.idleRounds + 1;
    if (checkEnd(state)) return;
    startRound(state);
  }

  // ---------- Начало нового хода ----------
  function startRound(state) {
    state.round++;
    state.initiative = opp(state.initiative);
    state.history.push({ round: state.round, mages: snapshotMages(state) });
    if (state.history.length > 16) state.history.shift();
    for (const pi of [0, 1]) tickMage(state, pi);
    if (checkEnd(state)) return;
    for (const pi of [state.initiative, opp(state.initiative)]) firePending(state, pi);
    if (checkEnd(state)) return;
    for (const pi of [0, 1]) {
      const m = state.players[pi];
      m.mana = Math.min(RULES.maxMana, m.mana + RULES.manaPerTurn);
      if (m.hand.length < RULES.handSize) draw(m, RULES.handSize - m.hand.length);
      // Заморозка: ход пропускается (2 → 1), и до следующего хода маг остаётся скованным —
      // окно, в которое Лёд превращает его в статую
      if (m.statuses.frozen === 1) delete m.statuses.frozen;
      const plan = state.plans[pi];
      if (m.statuses.frozen || m.statuses.stun) {
        const k = m.statuses.frozen ? 'frozen' : 'stun';
        if (k === 'frozen') m.statuses.frozen = 1; else delete m.statuses.stun;
        plan.skip = plan.ready = true;
        log(state, `${m.name} ${k === 'frozen' ? 'заморожен' : 'оглушён'} и пропускает ход.`, 'status');
      } else if (isExhausted(m) && !abilityOf(m)) {
        plan.skip = plan.ready = true;
        log(state, `${m.name} истощён и пропускает ход.`, 'status');
      }
    }
    if (state.players.every(isExhausted) && !state.pending.length && state.players.every((m) => !abilityOf(m) || m.mana < abilityOf(m).cost)) {
      checkEnd(state, true);
      return;
    }
    log(state, `Ход ${state.round}, инициатива у ${state.players[state.initiative].name}.`, 'sys');
    // оба пропускают ход — сразу срабатывает пустой ход
    if (state.plans.every((pl) => pl.ready)) resolveRound(state);
  }

  // Статусы и действия созданий в начале хода
  function tickMage(state, pi) {
    const m = state.players[pi];
    const out = [];
    for (const b of [m, ...m.creatures]) {
      if (b.statuses.burn) {
        if (b === m && (m.statuses.armor || hasGolem(m))) out.push('броня гасит горение');
        else { b.hp -= 1; out.push(`${who(m, b)} горит (−1)`); }
      }
      for (const k of ['wet', 'burn', 'chill', 'mire', 'blind', 'armor']) if (b.statuses[k]) { b.statuses[k]--; if (!b.statuses[k]) delete b.statuses[k]; }
    }
    m.creatures = m.creatures.filter((c) => { if (c.hp <= 0) { out.push(`${c.name} сгорает`); return false; } return true; });
    for (const c of m.creatures.slice()) {
      if (c.statuses.frozen === 1) delete c.statuses.frozen;
      if (c.statuses.frozen || c.statuses.stun) {
        if (c.statuses.frozen) c.statuses.frozen = 1;
        delete c.statuses.stun;
        out.push(`${c.name} скован и бездействует`);
        continue;
      }
      const o = state.players[opp(pi)];
      if (c.kind === 'fire' || c.kind === 'storm') {
        const dmg = c.kind === 'storm' && bearerOf(o).statuses.wet ? 2 : 1;
        const o2 = [];
        dealDamage(state, opp(pi), dmg, { power: dmg }, o2);
        out.push(`${c.name} атакует: ${o2.join(', ')}`);
      } else if (c.kind === 'water' && m.hp < RULES.maxHp) { m.hp += 1; out.push(`${c.name} лечит +1`); }
      else if (c.kind === 'earth') {
        m.shield += 1;
        const o2 = [];
        dealDamage(state, opp(pi), 1, { power: 1 }, o2);
        out.push(`${c.name}: щит +1, камень — ${o2.join(', ')}`);
      } else if (c.kind === 'ice') {
        const ob = bearerOf(o);
        if (!ob.statuses.chill && !ob.statuses.frozen && !ob.statuses.wet) { addStatus(ob, 'chill', RULES.chillDuration); out.push(`${c.name} студит ${who(o, ob)}`); }
      }
    }
    if (out.length) log(state, `${m.name}, начало хода: ${out.join('; ')}.`, 'tick');
  }

  // Отсроченные заклинания игрока pi, чей срок настал
  function firePending(state, pi) {
    const due = state.pending.filter((p) => p.who === pi && p.fireRound <= state.round);
    if (!due.length) return;
    state.pending = state.pending.filter((p) => !due.includes(p));
    const byId = new Map(state.board.filter(Boolean).map((t) => [t.id, t]));
    for (const p of due) {
      const tiles = p.ids.map((id) => byId.get(id));
      if (tiles.some((t) => !t || t.burnt || state.board[idx(state, t.x, t.y)] !== t)) {
        for (const t of tiles) if (t && !t.burnt && state.board[idx(state, t.x, t.y)] === t) { t.charge = null; extinguish(state, t); }
        log(state, `⏳ Отсроченное заклинание ${state.players[pi].name} развеяно: узор повреждён.`, 'status');
        continue;
      }
      for (const t of tiles) t.charge = null;
      cast(state, tiles, pi, { fireNow: true });
    }
  }

  function checkEnd(state, exhausted) {
    if (state.over) return true;
    const dead = state.players.map((m) => m.hp <= 0 || m.neutralized);
    if (dead[0] || dead[1]) {
      state.over = true;
      if (dead[0] && dead[1]) { state.winner = 'draw'; state.endReason = 'Оба мага нейтрализованы в один ход.'; }
      else {
        state.winner = dead[0] ? 1 : 0;
        const l = state.players[opp(state.winner)];
        state.endReason = l.neutralized ? `${l.name} обращён в ледяную статую.` : `${l.name} повержен.`;
      }
    } else if (state.board.every((x) => x)) {
      state.over = true; state.winner = 'draw'; state.endReason = 'Поле насыщено плетениями до предела.';
    } else if (state.idleRounds >= 3) {
      state.over = true; state.winner = 'draw'; state.endReason = 'Три хода подряд никто не выложил ни одного плетения.';
    } else if (exhausted) {
      state.over = true; state.winner = 'draw'; state.endReason = 'Обоим магам нечем плести: плетения кончились или нечем заплатить.';
    }
    if (state.over) log(state, 'Конец дуэли: ' + state.endReason + (state.winner === 'draw' ? ' Ничья.' : ` Победа: ${state.players[state.winner].name}.`), 'big');
    return state.over;
  }

  function clone(state) {
    return typeof structuredClone === 'function' ? structuredClone(state) : JSON.parse(JSON.stringify(state));
  }

  // Предпросмотр: что будет, если игрок pi добавит в план плетение (на поле с его планом)
  function previewPlacement(state, pi, handIndex, x, y, rot) {
    const cid = state.players[pi].hand[handIndex];
    if (!cid) return null;
    const card = CARD_BY_ID[cid];
    const conns = rotateMask(card.conns, rot);
    const cost = placeCost(state, pi, cid, x);
    if (!canPlace(state, x, y, conns, pi)) return { legal: false, cost };
    const s = viewState(state, pi);
    s.current = pi;
    const tile = { id: s.nextTileId++, cardId: cid, owner: pi, x, y, conns, rot, burnt: false };
    s.board[idx(s, x, y)] = tile;
    const g = groupOf(s, tile);
    const res = { legal: true, cost, affordable: canAfford(state.players[pi], cost.total), split: paySplit(state.players[pi], cost.total), group: g.map((t) => [t.x, t.y]), openEnds: openEnds(s, g).length, recipe: analyze(s, g, pi), casts: [] };
    const seen = new Set();
    for (const c of [tile, ...DIRS.map((d) => cell(s, x + d.dx, y + d.dy))]) {
      if (!c || c.burnt || seen.has(c.id)) continue;
      const gg = groupOf(s, c); gg.forEach((q) => seen.add(q.id));
      if (!gg.some((q) => q.charge) && openEnds(s, gg).length === 0) res.casts.push(forecast(s, gg, pi));
    }
    if (!res.casts.length) res.ifClosed = forecast(s, g, pi);
    return res;
  }

  const api = {
    DIRS, CREATURES, STATUS_NAMES, NEGATIVE,
    createGame, planMoves, planPlace, planUndo, planAbility, planReady, resolveRound,
    canUseAbility, abilityOf, abilityTargets, canPlace, rotateMask, uniqueRotations, placeCost, zoneSurcharge, colDistance,
    groupOf, openEnds, activeGroups, analyze, forecast, rewindSnapshot, canAfford, paySplit, clone, previewPlacement,
    isExhausted, focusDir, viewBoard, viewState, cell, idx,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DOM_ENGINE = api;
})(typeof self !== 'undefined' ? self : this);
