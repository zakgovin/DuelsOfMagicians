// Duels of Magicians — игровой движок (чистая логика, без DOM).
(function (root) {
  'use strict';

  const DATA = (typeof module !== 'undefined' && module.exports) ? require('./cards.js') : root.DOM_DATA;
  const { RULES, COMPONENTS, CARD_BY_ID, ESSENCE_ORDER } = DATA;

  const DIRS = [
    { bit: 1, dx: 0, dy: -1, opp: 4, name: 'N' },
    { bit: 2, dx: 1, dy: 0, opp: 8, name: 'E' },
    { bit: 4, dx: 0, dy: 1, opp: 1, name: 'S' },
    { bit: 8, dx: -1, dy: 0, opp: 2, name: 'W' },
  ];

  const NEGATIVE = ['wet', 'burn', 'chill', 'frozen', 'stun'];

  const CREATURES = {
    none:  { name: 'Фамильяр', glyph: '🦉', bonusHp: 0 },
    fire:  { name: 'Саламандра', glyph: '🦎', bonusHp: 0 },
    water: { name: 'Ундина', glyph: '🧜', bonusHp: 0 },
    ice:   { name: 'Ледяной страж', glyph: '🧊', bonusHp: 3 },
    storm: { name: 'Искровик', glyph: '✨', bonusHp: 0 },
    earth: { name: 'Голем', glyph: '🗿', bonusHp: 3 },
  };

  const STATUS_NAMES = {
    wet: 'Мокрый', burn: 'Горение', chill: 'Озноб', frozen: 'Заморожен', stun: 'Оглушён', statue: 'Ледяная статуя',
  };

  // ---------- RNG ----------
  function rand(state) {
    // mulberry32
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
    const size = RULES.boardSize;
    const state = {
      rng: (opts.seed != null ? opts.seed : Math.floor(Math.random() * 2 ** 31)) | 0,
      options,
      size,
      board: Array.from({ length: size * size }, () => null),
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
    };
    for (const p of state.players) {
      shuffle(state, p.deck);
      draw(state, p, RULES.handSize);
    }
    state.current = opts.first != null ? opts.first : (rand(state) < 0.5 ? 0 : 1);
    log(state, `Дуэль начинается. Первым ходит ${state.players[state.current].name}.`, 'sys');
    startTurn(state);
    return state;
  }

  function log(state, text, kind) {
    state.log.push({ turn: state.turn, text, kind: kind || 'info' });
    if (state.log.length > 300) state.log.shift();
  }

  function draw(state, p, n) {
    for (let i = 0; i < n && p.deck.length; i++) p.hand.push(p.deck.pop());
  }
  function refill(state, p) {
    if (p.hand.length < RULES.handSize) draw(state, p, RULES.handSize - p.hand.length);
  }

  // ---------- Поле ----------
  const idx = (s, x, y) => y * s.size + x;
  const inside = (s, x, y) => x >= 0 && y >= 0 && x < s.size && y < s.size;
  function cell(s, x, y) { return inside(s, x, y) ? s.board[idx(s, x, y)] : undefined; }

  function canPlace(state, x, y, conns) {
    if (!inside(state, x, y) || state.board[idx(state, x, y)]) return false;
    if (state.options.matchMode !== 'strict') return true;
    for (const d of DIRS) {
      const n = cell(state, x + d.dx, y + d.dy);
      if (!n || n.burnt) continue;
      const mine = (conns & d.bit) !== 0;
      const theirs = (n.conns & d.opp) !== 0;
      if (mine !== theirs) return false;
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

  // ---------- Анализ узора ----------
  function analyze(state, group, closer) {
    const count = [0, 0];
    const actions = new Set(), essences = [], targets = new Set();
    for (const t of group) {
      count[t.owner]++;
      for (const cid of CARD_BY_ID[t.cardId].comps) {
        const k = COMPONENTS[cid].kind;
        if (k === 'action') actions.add(cid);
        else if (k === 'essence') { if (!essences.includes(cid)) essences.push(cid); }
        else targets.add(cid);
      }
    }
    const caster = count[0] > count[1] ? 0 : count[1] > count[0] ? 1 : (closer != null ? closer : group[group.length - 1].owner);
    const ess = ESSENCE_ORDER.filter((e) => essences.includes(e));
    const firstEssence = essences[0] || null; // в порядке появления — для вида существа
    let tg = new Set(targets);
    if (tg.size === 0) {
      if (actions.has('strike') || actions.size === 0) tg.add('enemy');
      else tg.add('self');
    }
    return { S: group.length, P: RULES.power(group.length), caster, actions, essences: ess, firstEssence, targets: tg, rawTargets: targets };
  }

  function spellName(a) {
    const has = (x) => a.actions.has(x), e = (x) => a.essences.includes(x), t = (x) => a.targets.has(x);
    if (a.actions.size === 0 && a.essences.length === 0) return 'Рассеивание';
    if (has('summon')) return 'Призыв: ' + CREATURES[a.firstEssence || 'none'].name;
    if (e('water') && t('field') && !has('strike')) return 'Лужа';
    if (e('water') && t('both') && !has('strike')) return 'Дождь';
    if (e('water') && e('ice')) return 'Ледяные оковы';
    if (has('strike') && e('fire')) return 'Огненный удар';
    if (has('strike') && e('ice')) return 'Ледяной удар';
    if (has('strike') && e('storm')) return 'Удар молнии';
    if (has('ward') && e('earth')) return 'Каменная кожа';
    if (has('cleanse') && t('enemy')) return 'Развеивание';
    const parts = [...a.actions].map((x) => COMPONENTS[x].name).concat(a.essences.map((x) => COMPONENTS[x].name));
    return parts.join(' + ');
  }

  // ---------- Эффекты ----------
  function opp(i) { return 1 - i; }

  // Возвращает носитель вредного эффекта: существо или маг
  function harmBearer(mage) { return mage.creature || mage; }

  function damageMage(state, mi, amount, src) {
    if (amount <= 0) return;
    const m = state.players[mi];
    let left = amount;
    if (m.creature) {
      const c = m.creature;
      const d = Math.min(c.hp, left);
      c.hp -= d; left -= d;
      log(state, `${c.name} (${m.name}) получает ${d} урона${src ? ' — ' + src : ''}.`, 'dmg');
      if (c.hp <= 0) { log(state, `${c.name} рассеивается.`, 'dmg'); m.creature = null; }
    }
    if (left > 0 && m.shield > 0) {
      const d = Math.min(m.shield, left);
      m.shield -= d; left -= d;
      log(state, `Щит ${m.name} поглощает ${d}.`, 'info');
    }
    if (left > 0) {
      m.hp -= left;
      log(state, `${m.name} получает ${left} урона${src ? ' — ' + src : ''}.`, 'dmg');
    }
  }

  function setStatus(state, bearer, mageName, key, dur) {
    bearer.statuses[key] = Math.max(bearer.statuses[key] || 0, dur);
    log(state, `${bearer.name === mageName ? mageName : bearer.name + ' (' + mageName + ')'}: ${STATUS_NAMES[key]}.`, 'status');
  }
  function clearStatus(bearer, key) { delete bearer.statuses[key]; }

  function makeStatue(state, mi, bearer) {
    const m = state.players[mi];
    if (bearer === m) {
      m.statuses = { statue: 1 };
      m.neutralized = true;
      log(state, `${m.name} обращается в ледяную статую!`, 'big');
    } else {
      log(state, `${bearer.name} (${m.name}) обращается в лёд и рассыпается.`, 'dmg');
      m.creature = null;
    }
  }

  function applyHarm(state, a, mi) {
    const m = state.players[mi];
    const has = (x) => a.actions.has(x);
    let dmg = has('strike') ? a.P : 0;
    const note = [];
    const rider = a.S >= RULES.minStatusSize; // слабый узор не накладывает статусы

    if (has('cleanse')) {
      if (m.shield) { log(state, `Щит ${m.name} развеян.`, 'info'); m.shield = 0; }
      if (m.creature) damageCreatureOnly(state, mi, a.P);
    }
    for (const e of a.essences) {
      const bear = harmBearer(m); // существо могло погибнуть
      const s = bear.statuses;
      if (!rider && (e === 'water' || e === 'ice')) continue;
      if (e === 'water') {
        if (s.burn) { clearStatus(bear, 'burn'); note.push('огонь потушен'); }
        setStatus(state, bear, m.name, 'wet', RULES.wetDuration);
      } else if (e === 'ice') {
        if (s.frozen) { makeStatue(state, mi, bear); if (m.neutralized) return; }
        else if (s.chill || s.wet) {
          clearStatus(bear, 'chill'); clearStatus(bear, 'wet');
          setStatus(state, bear, m.name, 'frozen', 1);
        } else setStatus(state, bear, m.name, 'chill', RULES.chillDuration);
      } else if (e === 'storm') {
        dmg += 1;
        if (s.wet) { dmg *= 2; note.push('разряд по мокрому ×2'); if (rider) setStatus(state, bear, m.name, 'stun', 1); }
      } else if (e === 'fire') {
        if (s.wet) { clearStatus(bear, 'wet'); note.push('пар'); }
        else if (s.chill || s.frozen) { clearStatus(bear, 'chill'); clearStatus(bear, 'frozen'); note.push('оттаивание'); }
        else { dmg += 2; if (rider) setStatus(state, bear, m.name, 'burn', RULES.burnDuration); }
      } else if (e === 'earth') {
        dmg += 1;
      }
    }
    if (note.length) log(state, `(${note.join(', ')})`, 'info');
    damageMage(state, mi, dmg, a.name);
  }

  function damageCreatureOnly(state, mi, amount) {
    const m = state.players[mi];
    if (!m.creature) return;
    m.creature.hp -= amount;
    log(state, `${m.creature.name} (${m.name}) теряет ${amount} — развеивание.`, 'dmg');
    if (m.creature.hp <= 0) { log(state, `${m.creature.name} рассеивается.`, 'dmg'); m.creature = null; }
  }

  function applyBenefit(state, a, mi) {
    const m = state.players[mi];
    const bonus = 2 * a.essences.length;
    const e = (x) => a.essences.includes(x);
    if (e('fire')) { for (const b of [m, m.creature].filter(Boolean)) { clearStatus(b, 'chill'); clearStatus(b, 'frozen'); } }
    if (e('water')) { for (const b of [m, m.creature].filter(Boolean)) clearStatus(b, 'burn'); }
    if (a.actions.has('heal')) {
      const amt = a.P + bonus + (e('water') ? 2 : 0);
      const before = m.hp;
      m.hp = Math.min(RULES.maxHp, m.hp + amt);
      log(state, `${m.name} восстанавливает ${m.hp - before} здоровья.`, 'heal');
    }
    if (a.actions.has('ward')) {
      const amt = a.P + bonus + (e('earth') ? a.P : 0);
      m.shield += amt;
      log(state, `${m.name} получает щит ${amt}.`, 'heal');
    }
    if (a.actions.has('cleanse')) {
      for (const b of [m, m.creature].filter(Boolean)) for (const k of NEGATIVE) clearStatus(b, k);
      log(state, `${m.name} очищен от негативных статусов.`, 'heal');
    }
  }

  function applySummon(state, a) {
    const m = state.players[a.caster];
    const kind = a.firstEssence || 'none';
    const def = CREATURES[kind];
    const hp = a.P + 2 * a.essences.length + def.bonusHp;
    m.creature = { kind, name: def.name, glyph: def.glyph, hp, maxHp: hp, statuses: {} };
    log(state, `${m.name} призывает: ${def.name} (${hp} здоровья).`, 'heal');
  }

  function applyField(state, a, group) {
    const ids = new Set(group.map((t) => t.id));
    const hood = new Set();
    for (const t of group) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const n = cell(state, t.x + dx, t.y + dy);
      if (n && !ids.has(n.id)) hood.add(n);
    }
    if (a.actions.has('strike') || a.essences.includes('fire')) {
      let k = 0;
      for (const n of hood) { state.board[idx(state, n.x, n.y)] = null; k++; }
      log(state, `Разрушение: удалено плетений вокруг узора — ${k}.`, 'field');
    } else if (a.actions.has('cleanse')) {
      let k = 0;
      for (const n of hood) if (n.burnt) { state.board[idx(state, n.x, n.y)] = null; k++; }
      log(state, `Очищение поля: убрано выгоревших плетений — ${k}.`, 'field');
    }
    if (a.essences.includes('water') && a.S >= RULES.minStatusSize) {
      const o = state.players[opp(a.caster)];
      setStatus(state, harmBearer(o), o.name, 'wet', RULES.puddleWetDuration);
      log(state, `Под ногами ${o.name} разливается лужа.`, 'field');
    }
  }

  function isHarmfulFor(a, isCasterTarget) {
    if (a.actions.has('strike')) return true;
    if (a.actions.has('cleanse') && !isCasterTarget) return true;
    const benef = ['heal', 'ward', 'cleanse', 'summon'].some((x) => a.actions.has(x));
    return !benef && a.essences.length > 0;
  }

  function cast(state, group, closer) {
    const a = analyze(state, group, closer);
    a.name = spellName(a);
    const caster = state.players[a.caster];
    const tnames = [...a.targets].map((x) => COMPONENTS[x].name).join(', ');
    log(state, `✦ ${caster.name} применяет «${a.name}» (узор ${a.S}, мощь ${a.P}; ${tnames}).`, 'spell');
    state.lastCast.push({ cells: group.map((t) => [t.x, t.y]), name: a.name, caster: a.caster });

    if (a.actions.size || a.essences.length) {
      if (a.actions.has('summon')) applySummon(state, a);
      const who = new Set();
      if (a.targets.has('self')) who.add(a.caster);
      if (a.targets.has('enemy')) who.add(opp(a.caster));
      if (a.targets.has('both')) { who.add(0); who.add(1); }
      const nonSummon = [...a.actions].some((x) => x !== 'summon') || (a.actions.size === 0);
      if (nonSummon) {
        for (const mi of who) {
          if (state.players[mi].neutralized) continue;
          const self = mi === a.caster;
          if (isHarmfulFor(a, self)) applyHarm(state, a, mi);
          if (['heal', 'ward'].some((x) => a.actions.has(x)) || (a.actions.has('cleanse') && self)) applyBenefit(state, a, mi);
        }
      }
      if (a.targets.has('field')) applyField(state, a, group);
    } else {
      log(state, 'Узор рассеивается без эффекта.', 'info');
    }

    // Выгорание
    for (const t of group) {
      const cur = state.board[idx(state, t.x, t.y)];
      if (cur !== t) continue; // уже разрушено
      if (state.options.burnMode === 'clear') state.board[idx(state, t.x, t.y)] = null;
      else t.burnt = true;
    }
    return a;
  }

  // ---------- Ходы ----------
  function placementsFor(state, cardId) {
    const card = CARD_BY_ID[cardId];
    const res = [];
    const rots = uniqueRotations(card.conns);
    for (let y = 0; y < state.size; y++) for (let x = 0; x < state.size; x++) {
      if (state.board[idx(state, x, y)]) continue;
      for (const rot of rots) if (canPlace(state, x, y, rotateMask(card.conns, rot))) res.push({ x, y, rot });
    }
    return res;
  }

  function uniqueRotations(mask) {
    const seen = new Set(), out = [];
    for (let r = 0; r < 4; r++) { const m = rotateMask(mask, r); if (!seen.has(m)) { seen.add(m); out.push(r); } }
    return out;
  }

  function legalMoves(state) {
    const p = state.players[state.current];
    const moves = [];
    p.hand.forEach((cid, hi) => {
      if (CARD_BY_ID[cid].cost > p.mana) return;
      for (const pl of placementsFor(state, cid)) moves.push({ type: 'place', handIndex: hi, x: pl.x, y: pl.y, rot: pl.rot });
    });
    p.hand.forEach((cid, hi) => moves.push({ type: 'discard', handIndex: hi }));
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
      if (card.cost > p.mana || !canPlace(state, move.x, move.y, conns)) return false;
      p.hand.splice(move.handIndex, 1);
      p.mana -= card.cost;
      const tile = { id: state.nextTileId++, cardId: cid, owner: pi, x: move.x, y: move.y, conns, rot: move.rot || 0, burnt: false };
      state.board[idx(state, move.x, move.y)] = tile;
      state.passes = 0;
      log(state, `${p.name} сплетает «${card.name}» (${move.x + 1}:${move.y + 1}), −${card.cost} маны.`, 'move');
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
    refill(state, p);
    if (!checkEnd(state)) endTurn(state);
    return true;
  }

  function resolveAround(state, tile, closer) {
    const candidates = [tile];
    for (const d of DIRS) { const n = cell(state, tile.x + d.dx, tile.y + d.dy); if (n && !n.burnt) candidates.push(n); }
    const done = new Set();
    const groups = [];
    for (const c of candidates) {
      if (done.has(c.id) || state.board[idx(state, c.x, c.y)] !== c || c.burnt) continue;
      const g = groupOf(state, c);
      g.forEach((t) => done.add(t.id));
      if (openEnds(state, g).length === 0) groups.push(g);
    }
    for (const g of groups) {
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
    if (state.over) {
      log(state, 'Конец дуэли: ' + state.endReason + (state.winner === 'draw' ? ' Ничья.' : ` Победа: ${state.players[state.winner].name}.`), 'big');
    }
    return state.over;
  }

  function endTurn(state) {
    for (let guard = 0; guard < 6 && !state.over; guard++) {
      state.current = opp(state.current);
      if (state.current === 0) state.turn++;
      const skipped = startTurn(state);
      if (state.over || !skipped) return;
    }
  }

  // Возвращает true, если ход пропущен
  function startTurn(state) {
    const pi = state.current;
    const m = state.players[pi];
    const o = state.players[opp(pi)];
    // тик статусов мага и существа
    for (const b of [m, m.creature].filter(Boolean)) {
      if (b.statuses.burn) {
        const who = b === m ? m.name : `${b.name} (${m.name})`;
        log(state, `${who} горит.`, 'dmg');
        if (b === m) { m.hp -= 1; } else { b.hp -= 1; if (b.hp <= 0) { log(state, `${b.name} сгорает.`, 'dmg'); m.creature = null; } }
      }
      for (const k of ['wet', 'burn', 'chill']) if (b.statuses[k]) { b.statuses[k]--; if (!b.statuses[k]) delete b.statuses[k]; }
    }
    // существо
    const c = m.creature;
    if (c) {
      if (c.statuses.frozen) { delete c.statuses.frozen; log(state, `${c.name} скован льдом и бездействует.`, 'status'); }
      else if (c.statuses.stun) { delete c.statuses.stun; }
      else if (c.kind === 'fire') damageMage(state, opp(pi), 1, c.name);
      else if (c.kind === 'storm') damageMage(state, opp(pi), harmBearer(o).statuses.wet ? 2 : 1, c.name);
      else if (c.kind === 'water' && m.hp < RULES.maxHp) { m.hp += 1; log(state, `${c.name} исцеляет ${m.name} на 1.`, 'heal'); }
    }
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

  // Предпросмотр: какое заклинание сработает, если поставить плетение
  function previewPlacement(state, cardId, x, y, rot) {
    const s = clone(state);
    s.log = []; s.lastCast = [];
    const p = s.players[s.current];
    const hi = p.hand.indexOf(cardId);
    if (hi < 0) return null;
    const card = CARD_BY_ID[cardId];
    const conns = rotateMask(card.conns, rot);
    if (!canPlace(s, x, y, conns)) return { legal: false };
    const tile = { id: s.nextTileId++, cardId, owner: s.current, x, y, conns, rot, burnt: false };
    s.board[idx(s, x, y)] = tile;
    const g = groupOf(s, tile);
    const ends = openEnds(s, g);
    const res = { legal: true, groupSize: g.length, openEnds: ends.length, casts: [] };
    const candidates = [tile];
    for (const d of DIRS) { const n = cell(s, x + d.dx, y + d.dy); if (n && !n.burnt) candidates.push(n); }
    const done = new Set();
    for (const c of candidates) {
      if (done.has(c.id)) continue;
      const gg = groupOf(s, c); gg.forEach((t) => done.add(t.id));
      if (openEnds(s, gg).length === 0) {
        const a = analyze(s, gg, s.current);
        res.casts.push({ name: spellName(a), S: a.S, P: a.P, caster: a.caster, targets: [...a.targets] });
      }
    }
    return res;
  }

  const api = {
    DIRS, CREATURES, STATUS_NAMES, NEGATIVE,
    createGame, applyMove, legalMoves, placementsFor, canPlace, rotateMask, uniqueRotations,
    groupOf, openEnds, activeGroups, analyze, spellName, clone, previewPlacement, isExhausted,
    cell, idx,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DOM_ENGINE = api;
})(typeof self !== 'undefined' ? self : this);
