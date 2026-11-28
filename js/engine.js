// Duels of Magicians — игровой движок v0.2 (чистая логика, без DOM).
// Игрок 0 — внизу поля, игрок 1 — вверху.
(function (root) {
  'use strict';

  const DATA = (typeof module !== 'undefined' && module.exports) ? require('./cards.js') : root.DOM_DATA;
  const { RULES, COMPONENTS, CARD_BY_ID, ELEMENTS } = DATA;

  const DIRS = [
    { bit: 1, dx: 0, dy: -1, opp: 4, arrow: '↑' },
    { bit: 2, dx: 1, dy: 0, opp: 8, arrow: '→' },
    { bit: 4, dx: 0, dy: 1, opp: 1, arrow: '↓' },
    { bit: 8, dx: -1, dy: 0, opp: 2, arrow: '←' },
  ];
  const DIR_BY_BIT = Object.fromEntries(DIRS.map((d) => [d.bit, d]));

  const NEGATIVE = ['wet', 'burn', 'chill', 'stun', 'mire', 'blind'];

  const CREATURES = {
    none:  { name: 'Фамильяр', glyph: '🦉', bonusHp: 0, ability: 'только защищает' },
    fire:  { name: 'Саламандра', glyph: '🦎', bonusHp: 0, ability: '1 урона противнику в начале хода хозяина' },
    water: { name: 'Ундина', glyph: '🧜', bonusHp: 0, ability: '+1 здоровья хозяину в начале хода' },
    ice:   { name: 'Ледяной страж', glyph: '🧊', bonusHp: 3, ability: 'крепкий: +3 здоровья' },
    storm: { name: 'Искровик', glyph: '✨', bonusHp: 0, ability: '1 урона противнику (2 — мокрому)' },
    earth: { name: 'Голем', glyph: '🗿', bonusHp: 4, ability: 'очень крепкий: +4 здоровья' },
  };

  const STATUS_NAMES = {
    wet: 'Мокрый', burn: 'Горение', chill: 'Озноб', frozen: 'Заморожен', stun: 'Оглушён',
    mire: 'Вязкость', blind: 'Ослеплён', statue: 'Ледяная статуя',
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

  // ---------- Создание ----------
  function newMage(name, deckIds, ai) {
    return {
      name, ai: !!ai,
      hp: RULES.maxHp, shield: 0, mana: RULES.startMana,
      statuses: {}, creature: null,
      deck: deckIds.slice(), hand: [], discard: [],
      neutralized: false,
    };
  }

  function createGame(opts) {
    const options = Object.assign({ burnMode: 'inactive', matchMode: 'strict' }, opts.options || {});
    const state = {
      rng: (opts.seed != null ? opts.seed : Math.floor(Math.random() * 2 ** 31)) | 0,
      options,
      w: RULES.width,
      h: RULES.height,
      board: Array.from({ length: RULES.width * RULES.height }, () => null),
      players: [
        newMage(opts.players[0].name, opts.decks[0], opts.players[0].ai),
        newMage(opts.players[1].name, opts.decks[1], opts.players[1].ai),
      ],
      current: 0,
      turn: 1,
      passes: 0,
      over: false,
      winner: null, // 0 | 1 | 'draw'
      endReason: '',
      log: [],
      lastCast: [],
      nextTileId: 1,
      quiet: false,
    };
    for (const p of state.players) {
      shuffle(state, p.deck);
      draw(p, RULES.handSize);
    }
    state.current = opts.first != null ? opts.first : (rand(state) < 0.5 ? 0 : 1);
    log(state, `Дуэль начинается. Первым ходит ${state.players[state.current].name}.`, 'sys');
    startTurn(state);
    return state;
  }

  function log(state, text, kind, extra) {
    if (state.quiet) return;
    state.log.push(Object.assign({ turn: state.turn, text, kind: kind || 'info' }, extra || {}));
    if (state.log.length > 300) state.log.shift();
  }

  function draw(p, n) {
    for (let i = 0; i < n && p.deck.length; i++) p.hand.push(p.deck.pop());
  }

  // ---------- Поле ----------
  const idx = (s, x, y) => y * s.w + x;
  const inside = (s, x, y) => x >= 0 && y >= 0 && x < s.w && y < s.h;
  function cell(s, x, y) { return inside(s, x, y) ? s.board[idx(s, x, y)] : undefined; }

  // Расстояние ряда y от края игрока pi (0 — ближний ряд)
  function rowDistance(s, pi, y) { return pi === 0 ? s.h - 1 - y : y; }
  function zoneSurcharge(s, pi, y) {
    const d = rowDistance(s, pi, y);
    return RULES.zoneCost[Math.min(d, RULES.zoneCost.length - 1)];
  }
  // Полная стоимость выкладки плетения игроком pi в ряд y
  function placeCost(s, pi, cardId, y) {
    const m = s.players[pi];
    const card = CARD_BY_ID[cardId];
    const parts = { base: card.cost, zone: zoneSurcharge(s, pi, y), mire: m.statuses.mire ? 1 : 0, blind: m.statuses.blind ? 2 : 0 };
    parts.total = parts.base + parts.zone + parts.mire + parts.blind;
    return parts;
  }

  function canPlace(state, x, y, conns) {
    if (!inside(state, x, y) || state.board[idx(state, x, y)]) return false;
    if (state.options.matchMode !== 'strict') return true;
    for (const d of DIRS) {
      const n = cell(state, x + d.dx, y + d.dy);
      if (!n || n.burnt) continue;
      if (((conns & d.bit) !== 0) !== ((n.conns & d.opp) !== 0)) return false;
    }
    return true;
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

  // Траектория луча: клетки от фокуса до края и кто окажется на выходе
  function tracePath(state, x, y, dir) {
    const cells = [];
    let cx = x + dir.dx, cy = y + dir.dy;
    while (inside(state, cx, cy)) { cells.push([cx, cy]); cx += dir.dx; cy += dir.dy; }
    let target = null;
    if (cy < 0) target = 1; else if (cy >= state.h) target = 0;
    return { cells, target, exit: target == null ? 'side' : 'mage' };
  }

  // ---------- Разбор узора ----------
  // Возвращает «рецепт» заклинания. Ничего не меняет.
  function analyze(state, group) {
    const actions = {}, essences = {};
    const foci = [];
    for (const t of group) {
      for (const cid of CARD_BY_ID[t.cardId].comps) {
        const k = COMPONENTS[cid].kind;
        if (k === 'action') actions[cid] = (actions[cid] || 0) + 1;
        else if (k === 'essence') essences[cid] = (essences[cid] || 0) + 1;
        else if (k === 'focus') {
          const dir = focusDir(t.conns);
          if (dir) foci.push({ x: t.x, y: t.y, dir });
        }
      }
    }
    const S = group.length;
    const P = RULES.power(S);
    const actionIds = Object.keys(actions);
    const essIds = Object.keys(essences).sort();
    const r = { S, P, actions, essences, actionIds, essIds, foci, cells: group.map((t) => [t.x, t.y]) };

    if (actionIds.length > 1) {
      r.kind = 'unstable';
      r.reason = 'конфликт действий: ' + actionIds.map((a) => COMPONENTS[a].name).join(' и ');
    } else if (essIds.length > 2) {
      r.kind = 'unstable';
      r.reason = 'слишком много стихий: ' + essIds.map((e) => COMPONENTS[e].name).join(', ');
    } else if (!actionIds.length && !essIds.length) {
      r.kind = 'fizzle'; r.reason = 'нет ни действия, ни стихии';
    } else if (!foci.length) {
      r.kind = 'fizzle'; r.reason = 'нет фокуса — заклинанию некуда лететь';
    } else {
      r.kind = 'spell';
    }
    r.action = actionIds[0] || null;
    r.element = essIds.length ? essIds.join('+') : 'pure';
    r.beamPower = Math.max(1, Math.floor(P / Math.max(1, foci.length)));
    r.beams = foci.map((f) => Object.assign({ from: [f.x, f.y], dir: f.dir }, tracePath(state, f.x, f.y, f.dir)));
    r.name = spellName(r);
    return r;
  }

  function spellName(r) {
    if (r.kind === 'unstable') return 'Нестабильный узор';
    if (r.kind === 'fizzle') return 'Рассеивание';
    const el = ELEMENTS[r.element].name;
    const pure = r.element === 'pure';
    switch (r.action) {
      case 'strike': return pure ? 'Удар' : `Удар: ${el}`;
      case 'ward': return r.essences.earth ? 'Каменная кожа' : pure ? 'Щит' : `Щит: ${el}`;
      case 'heal': return pure ? 'Исцеление' : `Исцеление: ${el}`;
      case 'summon': return 'Призыв: ' + CREATURES[dominantEssence(r)].name;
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
  const bearerOf = (m) => m.creature || m;
  const who = (m, b) => (b === m ? m.name : `${b.name} (${m.name})`);

  function addStatus(b, key, dur) { b.statuses[key] = Math.max(b.statuses[key] || 0, dur); }

  // Нанести урон магу mi с учётом существа и щита. Возвращает текстовые фрагменты.
  function dealDamage(state, mi, amount, opts, out) {
    const m = state.players[mi];
    if (amount <= 0) return;
    let left = amount;
    if (m.creature) {
      const c = m.creature;
      const d = Math.min(c.hp, left);
      c.hp -= d; left -= d;
      if (c.hp <= 0) { out.push(`${c.name} погибает, приняв ${d}`); m.creature = null; }
      else out.push(`${c.name} принимает ${d}`);
    }
    if (left > 0 && m.shield > 0 && !(opts && opts.pierce)) {
      const d = Math.min(m.shield, left);
      m.shield -= d; left -= d;
      out.push(`щит поглощает ${d}`);
    }
    if (left > 0) { m.hp -= left; out.push(`${left} урона`); }
  }

  function makeStatue(state, mi, b, out) {
    const m = state.players[mi];
    if (b === m) { m.statuses = { statue: 1 }; m.neutralized = true; out.push('обращён в ледяную статую!'); }
    else { out.push(`${b.name} обращается в лёд и рассыпается`); m.creature = null; }
  }

  // Лестница холода. strong — сразу заморозить (Оковы).
  function applyCold(state, mi, b, strong, out) {
    const s = b.statuses;
    if (s.frozen) { makeStatue(state, mi, b, out); return; }
    if (strong || s.chill || s.wet) {
      delete s.chill; delete s.wet; s.frozen = 1;
      out.push(b === state.players[mi] ? 'заморожен' : `${b.name} заморожен`);
    } else { addStatus(b, 'chill', RULES.chillDuration); out.push('озноб'); }
  }

  // Удар/чары стихией по магу mi. dmgOn=false для чар без действия (только эффекты).
  function applyHit(state, r, mi, p, dmgOn, out) {
    const m = state.players[mi];
    const b = bearerOf(m);
    const s = b.statuses;
    const riders = r.S >= RULES.minStatusSize;
    let dmg = p, pierce = false, breakShield = false;
    const tag = (t) => out.push(b === m ? t : `${b.name}: ${t}`);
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
        if (riders) applyCold(state, mi, b, false, out);
        break;
      case 'storm':
        dmg += 1;
        if (s.wet) { dmg *= 2; tag('разряд по мокрому ×2'); if (riders) { addStatus(b, 'stun', 1); tag('оглушён'); } }
        break;
      case 'earth': dmg += 1; pierce = true; break;
      case 'fire+water':
        if (riders) { addStatus(m, 'blind', RULES.blindDuration); out.push('ослеплён'); }
        break;
      case 'earth+fire':
        dmg += 2; if (riders) { addStatus(b, 'burn', RULES.burnDuration); tag('горение'); }
        break;
      case 'fire+ice': dmg = Math.floor(dmg * 1.5); breakShield = true; break;
      case 'fire+storm': dmg += 3; pierce = true; break;
      case 'ice+water':
        dmg = Math.floor(dmg / 2);
        if (riders) applyCold(state, mi, b, true, out);
        break;
      case 'storm+water':
        dmg += 1;
        if (riders) { addStatus(b, 'stun', 1); addStatus(b, 'wet', RULES.wetDuration); tag('оглушён и мокрый'); }
        break;
      case 'earth+water':
        dmg = Math.floor(dmg / 2);
        if (riders) { addStatus(m, 'mire', RULES.mireDuration); out.push('вязкость'); }
        break;
      case 'ice+storm':
        dmg += 1; breakShield = true;
        if (riders) applyCold(state, mi, b, false, out);
        break;
      case 'earth+ice':
        dmg += 2; if (riders) applyCold(state, mi, b, false, out);
        break;
      case 'earth+storm': dmg = Math.floor(dmg / 2); break;
    }
    if (m.neutralized) return;
    if (breakShield && m.shield) { m.shield = 0; out.push('щит расколот'); }
    if (dmgOn) dealDamage(state, mi, dmg, { pierce }, out);
    if (pierce && dmgOn) out.push('сквозь щит');
  }

  function applyWard(state, r, mi, p, out) {
    const m = state.players[mi];
    let amt = p + 2 * r.essIds.length;
    if (r.essences.earth) amt *= 2;
    m.shield += amt;
    out.push(`щит +${amt}`);
  }

  function applyHeal(state, r, mi, p, out) {
    const m = state.players[mi];
    const amt = p + 2 * r.essIds.length + (r.essences.water ? 2 : 0);
    const before = m.hp;
    m.hp = Math.min(RULES.maxHp, m.hp + amt);
    let cleared = 0;
    for (const b of [m, m.creature].filter(Boolean)) for (const k of NEGATIVE) if (b.statuses[k]) { delete b.statuses[k]; cleared++; }
    out.push(`+${m.hp - before} здоровья` + (cleared ? ', статусы сняты' : ''));
  }

  function applySummon(state, r, mi, p, out) {
    const m = state.players[mi];
    const kind = dominantEssence(r);
    const def = CREATURES[kind];
    const hp = p + 2 + def.bonusHp;
    m.creature = { kind, name: def.name, glyph: def.glyph, hp, maxHp: hp, statuses: {} };
    out.push(`появляется ${def.name} (${hp} здоровья)`);
  }

  // Эффекты на траектории (Магма, Землетрясение). Возвращает число уничтоженных плетений.
  function applyPathEffects(state, r, beam, own) {
    let cells = [];
    if (r.element === 'earth+fire') cells = beam.cells;
    else if (r.element === 'earth+storm') {
      const side = beam.dir.dx === 0 ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]];
      for (const [x, y] of beam.cells) { cells.push([x, y]); for (const [dx, dy] of side) cells.push([x + dx, y + dy]); }
    } else return 0;
    let k = 0;
    for (const [x, y] of cells) {
      const t = cell(state, x, y);
      if (t && !own.has(t.id)) { state.board[idx(state, x, y)] = null; k++; }
    }
    return k;
  }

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

  // Применить узор. Возвращает итог: { r, lines: [{target, text}] , summary }
  function cast(state, group, closer) {
    const r = analyze(state, group);
    const res = { r, parts: [] };
    const own = new Set(group.map((t) => t.id));
    if (r.kind === 'unstable') {
      const k = explode(state, group);
      res.parts.push(`${r.reason} — узор взрывается${k ? `, задето плетений: ${k}` : ''}`);
    } else if (r.kind === 'fizzle') {
      res.parts.push(r.reason);
    } else {
      for (const beam of r.beams) {
        const out = [];
        const destroyed = applyPathEffects(state, r, beam, own);
        if (beam.target == null) out.push('улетает за край поля');
        else {
          const mi = beam.target;
          if (!state.players[mi].neutralized) {
            if (r.action === 'strike') applyHit(state, r, mi, r.beamPower, true, out);
            else if (r.action === 'ward') applyWard(state, r, mi, r.beamPower, out);
            else if (r.action === 'heal') applyHeal(state, r, mi, r.beamPower, out);
            else if (r.action === 'summon') applySummon(state, r, mi, r.beamPower, out);
            else applyHit(state, r, mi, r.beamPower, false, out);
          }
        }
        if (destroyed) out.push(`разрушено плетений на пути: ${destroyed}`);
        const tname = beam.target == null ? '' : ` → ${state.players[beam.target].name}`;
        res.parts.push(`${beam.dir.arrow}${tname}: ${out.join(', ') || 'без эффекта'}`);
      }
    }
    // Выгорание (кроме взорвавшихся — их уже нет)
    for (const t of group) {
      if (state.board[idx(state, t.x, t.y)] !== t) continue;
      if (state.options.burnMode === 'clear') state.board[idx(state, t.x, t.y)] = null;
      else t.burnt = true;
    }
    res.summary = `«${r.name}» (узор ${r.S}, мощь ${r.P}) ${res.parts.join('; ')}`;
    if (closer != null) {
      log(state, `✦ ${state.players[closer].name} замыкает ${res.summary}`, 'spell');
      state.lastCast.push({ cells: r.cells, beams: r.beams.map((b) => b.cells), name: r.name });
    }
    return res;
  }

  // Прогноз: что сделает узор, если замкнуть его сейчас (на копии состояния)
  function forecast(state, group) {
    const s = clone(state);
    s.quiet = true;
    const g = group.map((t) => s.board[idx(s, t.x, t.y)]);
    const before = s.players.map((m) => ({ hp: m.hp, shield: m.shield }));
    const res = cast(s, g, null);
    res.delta = s.players.map((m, i) => ({ hp: m.hp - before[i].hp, shield: m.shield - before[i].shield, neutralized: m.neutralized }));
    return res;
  }

  // ---------- Ходы ----------
  function uniqueRotations(mask) {
    const seen = new Set(), out = [];
    for (let r = 0; r < 4; r++) { const m = rotateMask(mask, r); if (!seen.has(m)) { seen.add(m); out.push(r); } }
    return out;
  }

  // Фокус и любые плетения, где поворот важен: для фокуса нужны все 4 поворота (это направление)
  function rotationsFor(card) { return uniqueRotations(card.conns); }

  function legalMoves(state) {
    const pi = state.current;
    const p = state.players[pi];
    const moves = [];
    p.hand.forEach((cid, hi) => {
      const card = CARD_BY_ID[cid];
      if (p.hand.indexOf(cid) !== hi) return; // дубликаты в руке дают те же ходы
      const rots = rotationsFor(card);
      for (let y = 0; y < state.h; y++) {
        if (placeCost(state, pi, cid, y).total > p.mana) continue;
        for (let x = 0; x < state.w; x++) {
          if (state.board[idx(state, x, y)]) continue;
          for (const rot of rots) if (canPlace(state, x, y, rotateMask(card.conns, rot))) moves.push({ type: 'place', handIndex: hi, x, y, rot });
        }
      }
    });
    p.hand.forEach((cid, hi) => { if (p.hand.indexOf(cid) === hi) moves.push({ type: 'discard', handIndex: hi }); });
    moves.push({ type: 'pass' });
    return moves;
  }

  function isExhausted(p) {
    if (p.mana <= 0) return true;
    if (p.hand.length === 0 && p.deck.length === 0) return true;
    const cheapest = Math.min(...p.hand.concat(p.deck).map((id) => CARD_BY_ID[id].cost));
    return cheapest > p.mana;
  }

  function applyMove(state, move) {
    if (state.over) return false;
    const pi = state.current;
    const p = state.players[pi];
    state.lastCast = [];
    if (move.type === 'place') {
      const cid = p.hand[move.handIndex];
      if (!cid) return false;
      const card = CARD_BY_ID[cid];
      const conns = rotateMask(card.conns, move.rot || 0);
      const cost = placeCost(state, pi, cid, move.y);
      if (cost.total > p.mana || !canPlace(state, move.x, move.y, conns)) return false;
      p.hand.splice(move.handIndex, 1);
      p.mana -= cost.total;
      if (p.statuses.blind) delete p.statuses.blind;
      const tile = { id: state.nextTileId++, cardId: cid, owner: pi, x: move.x, y: move.y, conns, rot: move.rot || 0, burnt: false };
      state.board[idx(state, move.x, move.y)] = tile;
      state.passes = 0;
      log(state, `${p.name} сплетает «${card.name}», −${cost.total} маны.`, 'move');
      resolveAround(state, tile, pi);
    } else if (move.type === 'discard') {
      const cid = p.hand.splice(move.handIndex, 1)[0];
      if (!cid) return false;
      p.discard.push(cid);
      state.passes = 0;
      log(state, `${p.name} сбрасывает «${CARD_BY_ID[cid].name}».`, 'move');
    } else {
      state.passes++;
      log(state, `${p.name} пасует.`, 'move');
    }
    if (p.hand.length < RULES.handSize) draw(p, RULES.handSize - p.hand.length);
    if (!checkEnd(state)) endTurn(state);
    return true;
  }

  function completedGroupsAround(state, tile) {
    const candidates = [tile];
    for (const d of DIRS) { const n = cell(state, tile.x + d.dx, tile.y + d.dy); if (n && !n.burnt) candidates.push(n); }
    const done = new Set();
    const groups = [];
    for (const c of candidates) {
      if (done.has(c.id) || c.burnt) continue;
      const g = groupOf(state, c);
      g.forEach((t) => done.add(t.id));
      if (openEnds(state, g).length === 0) groups.push(g);
    }
    return groups;
  }

  function resolveAround(state, tile, closer) {
    for (const g of completedGroupsAround(state, tile)) {
      if (g.some((t) => state.board[idx(state, t.x, t.y)] !== t || t.burnt)) continue;
      cast(state, g, closer);
      if (state.players.some((m) => m.hp <= 0 || m.neutralized)) break;
    }
  }

  function checkEnd(state) {
    const dead = state.players.map((m) => m.hp <= 0 || m.neutralized);
    if (dead[0] || dead[1]) {
      state.over = true;
      if (dead[0] && dead[1]) { state.winner = 'draw'; state.endReason = 'Оба мага нейтрализованы.'; }
      else {
        state.winner = dead[0] ? 1 : 0;
        const l = state.players[opp(state.winner)];
        state.endReason = l.neutralized ? `${l.name} обращён в ледяную статую.` : `${l.name} повержен.`;
      }
    } else if (state.board.every((x) => x)) {
      state.over = true; state.winner = 'draw'; state.endReason = 'Поле насыщено плетениями до предела.';
    } else if (state.passes >= 2) {
      state.over = true; state.winner = 'draw'; state.endReason = 'Оба мага пасовали подряд.';
    } else if (state.players.every(isExhausted)) {
      state.over = true; state.winner = 'draw'; state.endReason = 'Запас маны и плетений у обоих магов иссяк.';
    }
    if (state.over) log(state, 'Конец дуэли: ' + state.endReason + (state.winner === 'draw' ? ' Ничья.' : ` Победа: ${state.players[state.winner].name}.`), 'big');
    return state.over;
  }

  function endTurn(state) {
    for (let guard = 0; guard < 6 && !state.over; guard++) {
      state.current = opp(state.current);
      if (state.current === 0) state.turn++;
      if (!startTurn(state) || state.over) return;
    }
  }

  // Начало хода: статусы, существо. Возвращает true, если ход пропущен.
  function startTurn(state) {
    const pi = state.current;
    const m = state.players[pi];
    const out = [];
    for (const b of [m, m.creature].filter(Boolean)) {
      if (b.statuses.burn) {
        b.hp -= 1; out.push(`${who(m, b)} горит (−1)`);
        if (b !== m && b.hp <= 0) { out.push(`${b.name} сгорает`); m.creature = null; }
      }
      for (const k of ['wet', 'burn', 'chill', 'mire', 'blind']) if (b.statuses[k]) { b.statuses[k]--; if (!b.statuses[k]) delete b.statuses[k]; }
    }
    const c = m.creature;
    if (c) {
      if (c.statuses.frozen || c.statuses.stun) { delete c.statuses.frozen; delete c.statuses.stun; out.push(`${c.name} скован и бездействует`); }
      else if (c.kind === 'fire' || c.kind === 'storm') {
        const o = state.players[opp(pi)];
        const dmg = c.kind === 'storm' && bearerOf(o).statuses.wet ? 2 : 1;
        const o2 = [];
        dealDamage(state, opp(pi), dmg, null, o2);
        out.push(`${c.name} атакует ${o.name}: ${o2.join(', ')}`);
      } else if (c.kind === 'water' && m.hp < RULES.maxHp) { m.hp += 1; out.push(`${c.name} лечит +1`); }
    }
    if (out.length) log(state, `${m.name}, начало хода: ${out.join('; ')}.`, 'tick');
    if (checkEnd(state)) return false;
    if (m.statuses.frozen || m.statuses.stun) {
      const k = m.statuses.frozen ? 'frozen' : 'stun';
      delete m.statuses[k];
      log(state, `${m.name} ${k === 'frozen' ? 'заморожен' : 'оглушён'} и пропускает ход.`, 'status');
      return true;
    }
    if (isExhausted(m)) {
      log(state, `${m.name} истощён и пропускает ход.`, 'status');
      if (state.players.every(isExhausted)) checkEnd(state);
      return true;
    }
    return false;
  }

  function clone(state) {
    return typeof structuredClone === 'function' ? structuredClone(state) : JSON.parse(JSON.stringify(state));
  }

  // Предпросмотр выкладки: стоимость, узор, прогноз срабатывания
  function previewPlacement(state, handIndex, x, y, rot) {
    const pi = state.current;
    const cid = state.players[pi].hand[handIndex];
    if (!cid) return null;
    const card = CARD_BY_ID[cid];
    const conns = rotateMask(card.conns, rot);
    const cost = placeCost(state, pi, cid, y);
    if (!canPlace(state, x, y, conns)) return { legal: false, cost };
    const s = clone(state);
    s.quiet = true;
    const tile = { id: s.nextTileId++, cardId: cid, owner: pi, x, y, conns, rot, burnt: false };
    s.board[idx(s, x, y)] = tile;
    const g = groupOf(s, tile);
    const res = { legal: true, cost, affordable: cost.total <= state.players[pi].mana, group: g.map((t) => [t.x, t.y]), openEnds: openEnds(s, g).length, recipe: analyze(s, g), casts: [] };
    for (const cg of completedGroupsAround(s, tile)) res.casts.push(forecast(s, cg));
    if (!res.casts.length) res.ifClosed = forecast(s, g);
    return res;
  }

  const api = {
    DIRS, CREATURES, STATUS_NAMES, NEGATIVE,
    createGame, applyMove, legalMoves, canPlace, rotateMask, uniqueRotations, placeCost, zoneSurcharge, rowDistance,
    groupOf, openEnds, activeGroups, analyze, forecast, clone, previewPlacement, isExhausted, focusDir,
    cell, idx,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DOM_ENGINE = api;
})(typeof self !== 'undefined' ? self : this);
