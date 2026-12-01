// Duels of Magicians — ИИ v0.9: планирует целый ход (несколько плетений и способность)
// поиском лучом по планам; руку и план противника не видит.
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const DATA = isNode ? require('./cards.js') : root.DOM_DATA;
  const ENG = isNode ? require('./engine.js') : root.DOM_ENGINE;
  const { CARD_BY_ID, RULES } = DATA;

  // foeCls — класс противника: против Криоманта быть мокрым опасно — заморозят сразу
  let opts_manaW = 0.45;
  function mageValue(m, foeCls) {
    const wetDanger = foeCls === 'cryo' ? 8 : 1.5;
    if (m.neutralized || m.hp <= 0) return -1000;
    // мана: копить выше «потолок − восстановление» бессмысленно — излишек сгорит при восстановлении;
    // плетения: рука всё равно доберётся до 5, ценен только общий запас (колода + рука)
    const useful = Math.max(0, RULES.maxMana - RULES.manaPerTurn);
    let v = m.hp * 1.0 + m.shield * 0.6 + Math.min(m.mana, useful) * (opts_manaW) + Math.max(0, m.mana - useful) * 0.03 + (m.hand.length + m.deck.length) * 0.12;
    for (const c of m.creatures) v += c.hp * 0.6 + (c.kind === 'fire' || c.kind === 'storm' || c.kind === 'earth' ? 3 : 1);
    if (m.creatures.some((c) => c.kind === 'earth')) v += 6; // голем — постоянная броня
    const s = (m.creatures[0] || m).statuses;
    if (m.statuses.frozen) v -= 7;
    if (m.statuses.stun) v -= 5;
    if (s.chill) v -= 4;
    if (s.wet) v -= wetDanger;
    if (s.burn) v -= 1.2 * s.burn;
    if (m.statuses.mire) v -= 1.5 * m.statuses.mire;
    if (m.statuses.blind) v -= 2;
    if (m.statuses.armor) v += 0.8 * m.statuses.armor;
    v += Math.min(m.ash.length, 10) * 0.05;
    return v;
  }

  // Грубая оценка вреда удара/чар по магу m (без копирования состояния)
  function harmEstimate(r, m, p, withDamage) {
    const b = m.creatures[0] || m;
    const s = b.statuses;
    const riders = r.S >= RULES.minStatusSize;
    let dmg = withDamage ? Math.ceil(p * RULES.strikeMul) : 0, extra = 0, pierce = false;
    const cold = (strong) => {
      if (!riders) return 0;
      if (s.frozen && b === m) return 500;
      if (strong || s.chill || s.wet) return b === m ? 8 : 3;
      return 4;
    };
    switch (r.element) {
      case 'fire': if (!s.wet) { if (withDamage) dmg += 2; if (riders) extra += 2.5; } break;
      case 'water': if (riders) extra += 2; break;
      case 'ice': if (withDamage) dmg += 2; extra += cold(false); break;
      case 'storm': if (withDamage) dmg += 2; if (s.wet) { dmg *= 2; if (riders) extra += 5; } break;
      case 'earth': if (withDamage) dmg += 2; pierce = true; break;
      case 'fire+water': if (riders) extra += 2.5; break;
      case 'earth+fire': if (withDamage) dmg += 2; if (riders) extra += 2.5; break;
      case 'fire+storm': if (withDamage) dmg += 3; pierce = true; break;
      case 'ice+water': dmg = Math.max(0, dmg - 1); extra += cold(true); break;
      case 'storm+water': if (withDamage) dmg += 2; if (riders) extra += 6; break;
      case 'earth+water': dmg = Math.floor(dmg / 2); if (riders) extra += 4; break;
      case 'ice+storm': if (withDamage) dmg += 1; extra += m.shield * 0.6 + cold(false); break;
      case 'earth+ice': if (withDamage) dmg += 2; extra += cold(false); break;
      case 'earth+fire+water': if (withDamage) dmg += 2; if (riders) extra += 2.5; break;
      case 'earth+ice+water': extra += cold(true) + (riders ? 4 : 0); break;
      case 'fire+storm+water': if (withDamage) dmg += 3; break;
      case 'ice+storm+water': if (withDamage) dmg += 2; extra += cold(true); break;
    }
    const armored = m.statuses.armor || m.creatures.some((c) => c.kind === 'earth');
    if (!pierce && armored && withDamage && !r.essIds.includes('ice') && !r.timeIds.length && p < RULES.armorBreakPower) { dmg = Math.max(0, dmg - RULES.armorPerHit); extra -= RULES.armorThorns * 1.2; }
    if (!pierce && m.shield) dmg -= Math.min(m.shield, dmg) * 0.6;
    // линия созданий: слабый луч останавливается на первом создании
    if (m.creatures.length) dmg = p >= RULES.overflowPower ? Math.max(0, dmg - m.creatures[0].hp) + 0.6 * Math.min(dmg, m.creatures[0].hp) : 0.6 * Math.min(dmg, m.creatures[0].hp);
    let v = dmg + extra;
    if (withDamage && m.hp - dmg <= 0) v += 200; // смертельно
    return v;
  }

  // Ценность узора для игрока me, если он сработает с такими лучами
  function recipeValue(state, r, me, beams) {
    let v = 0;
    for (const t of [0, 1]) {
      const n = beams.filter((b) => b.target === t).length;
      if (!n) continue;
      const m = state.players[t];
      const p = r.beamPower * n;
      const sign = t === me ? -1 : 1; // вред противнику — хорошо
      if (r.past) {
        const snap = ENG.rewindSnapshot(state, t);
        if (snap) v += -sign * ((snap.hp - m.hp) + 0.6 * (snap.shield - m.shield));
      }
      if (r.action === 'strike') v += sign * harmEstimate(r, m, p, true);
      else if (!r.action) v += sign * harmEstimate(r, m, p, false);
      else if (r.action === 'ward') v -= sign * (0.6 * (p + 2 * r.essIds.length) * (r.essences.earth ? 2 : 1) + (r.essIds.length && !m.statuses.armor ? RULES.armorDuration * 1.5 : 0));
      else if (r.action === 'heal') v -= sign * Math.min(p + 2 * r.essIds.length, RULES.maxHp - m.hp + 1);
      else if (r.action === 'summon') v -= sign * (0.6 * (p + 2) + 3);
      else if (r.action === 'insight') v -= sign * (1.2 * Math.min(1 + Math.floor(p / 3) + r.essIds.length, m.deck.length + m.ash.length, RULES.maxHand - m.hand.length) + 0.25 * m.ash.length);
      else if (r.action === 'channel') v -= sign * 0.4 * Math.min(p + 2 + 2 * r.essIds.length, RULES.maxMana - m.mana);
    }
    return v;
  }

  // Потенциал узоров на поле. Замкнутые (в поле с планом) сработают в конце хода — считаем полностью.
  function boardPotential(state, me) {
    let v = 0;
    for (const g of ENG.activeGroups(state)) {
      if (g.some((t) => t.charge)) continue;
      const ends = ENG.openEnds(state, g).length;
      const own = g.filter((t) => t.owner === me).length;
      const builder = own * 2 >= g.length ? me : 1 - me;
      const r = ENG.analyze(state, g, builder);
      if (r.kind === 'unstable') {
        // нестабильный узор — мина: при замыкании снесёт всё вокруг
        const ids = new Set(g.map((t) => t.id));
        let mine = 0, theirs = 0;
        for (const t of g) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const n = ENG.cell(state, t.x + dx, t.y + dy);
          if (!n || n.burnt || (ids.has(n.id) && (dx || dy))) continue;
          if (n.owner === me) mine++; else theirs++;
        }
        v += (ends ? 0.35 : 0.8) * (theirs - mine);
        continue;
      }
      const sign = builder === me ? 1 : -1;
      if (!r.actionIds.length && !r.essIds.length) {
        if (!ends) { v -= 1.0; continue; } // пустышка
        // заготовка (фокус, связующие): ценна как основа будущего узора
        v += sign * (0.6 + 0.25 * g.length) * (r.beams.length ? 1.3 : 1);
        continue;
      }
      let val;
      if (!ends) {
        // замкнут (в поле с планом) — сработает в конце хода
        val = r.beams.length ? recipeValue(state, r, me, r.beams) : 0;
        v += val;
        continue;
      }
      // недостроенный: оцениваем по мощи, до которой он дорастёт, если замкнуть открытые связи
      const future = RULES.power(g.length + Math.min(ends, 3) + (r.beams.length ? 0 : 1));
      if (r.beams.length) {
        val = recipeValue(state, Object.assign({}, r, { beamPower: Math.max(1, Math.floor(future / r.beams.length)) }), me, r.beams);
      } else {
        val = 0.6 * recipeValue(state, Object.assign({}, r, { beamPower: future }), me, [{ target: 1 - builder }]);
      }
      const w = Math.pow(0.75, ends);
      v += val * w;
    }
    // заряженные (отсроченные) узоры почти наверняка сработают
    const byId = new Map(state.board.filter(Boolean).map((t) => [t.id, t]));
    for (const p of state.pending) {
      const g = p.ids.map((id) => byId.get(id));
      if (g.some((t) => !t || t.burnt)) continue;
      const r = ENG.analyze(state, g, p.who);
      if (r.kind === 'spell') v += 0.85 * recipeValue(state, r, me, r.beams);
    }
    return v;
  }

  function evaluate(state, me) {
    if (state.over) {
      if (state.winner === me) return 100000;
      if (state.winner === 'draw') return -30;
      return -100000;
    }
    const P = state.players;
    return mageValue(P[me], P[1 - me].cls) - mageValue(P[1 - me], P[me].cls) + boardPotential(state, me);
  }

  // Быстрая оценка: поле с планом игрока, без срабатывания (без копирования состояния)
  function quickScore(state, me) {
    return evaluate(Object.assign({}, state, { board: ENG.viewBoard(state, me) }), me);
  }

  // Полная оценка: план выкладывается и ход срабатывает (соперник — пустой план; его план скрыт)
  // oppTiles — предсказанный план противника (или пустой)
  function fullScore(state, me, oppTiles) {
    const s = ENG.clone(state);
    s.quiet = true;
    s.plans[1 - me] = { tiles: oppTiles ? oppTiles.map((t) => Object.assign({}, t)) : [], ability: null, ready: false, skip: false };
    ENG.resolveRound(s);
    return evaluate(s, me);
  }
  // Устойчивая оценка: среднее между «противник ничего не сделал» и «сделал предсказанное»
  function robustScore(state, me, oppTiles) {
    const a = fullScore(state, me, null);
    return oppTiles && oppTiles.length ? 0.5 * a + 0.5 * fullScore(state, me, oppTiles) : a;
  }

  // Предсказание хода противника: его рука скрыта, поэтому берём случайную руку того же размера
  // из всех его ещё не сыгранных плетений (рука + колода) и планируем за него упрощённым поиском.
  function predictOpponent(state, me) {
    const o = 1 - me;
    if (state.plans[o].ready && !state.plans[o].tiles.length) return null;
    const s = ENG.clone(state);
    s.quiet = true;
    const op = s.players[o];
    const pool = op.hand.concat(op.deck);
    const n = op.hand.length;
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    op.hand = pool.slice(0, n);
    s.plans[o] = { tiles: [], ability: null, ready: false, skip: false };
    s.plans[me] = { tiles: [], ability: null, ready: false, skip: false };
    planTurn(s, o, { width: 2, budgetMs: 150, verify: 6, predict: false, ability: false });
    return s.plans[o].tiles;
  }

  // Кандидатные клетки: рядом с активными плетениями (там узоры растут и замыкаются)
  // и своя бесплатная зона (там начинаются новые узоры)
  function candidateCells(state, me) {
    const board = ENG.viewBoard(state, me);
    const keep = new Set();
    for (let y = 0; y < state.h; y++) for (let x = 0; x < state.w; x++) {
      if (board[ENG.idx(state, x, y)]) continue;
      if (ENG.colDistance(state, me, x) <= 2) { keep.add(x + ',' + y); continue; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= state.w || ny >= state.h) continue;
        const t = board[ENG.idx(state, nx, ny)];
        if (t && !t.burnt) { keep.add(x + ',' + y); break; }
      }
    }
    return keep;
  }

  // Штраф выкладки: дальность (дорогая мана) и оплата здоровьем — сверх того, что видно в оценке
  function movePenalty(state, me, mv) {
    const cost = ENG.placeCost(state, me, state.players[me].hand[mv.handIndex], mv.x);
    return 0.3 * cost.zone + 0.5 * ENG.paySplit(state.players[me], cost.total).hp;
  }

  const planKey = (st, me) => st.plans[me].tiles.map((t) => `${t.x},${t.y},${t.cardId},${t.conns}`).sort().join('|');

  // Планирование хода игрока me — поиск лучом по планам:
  // на каждом шаге каждый план из луча пробует добавить ещё одно плетение (быстрая оценка),
  // лучшие продолжения идут дальше. Так находятся узоры, которые окупаются только целиком
  // (2–5 плетений, замыкаемых в этот же ход). Итог выбирается полной симуляцией конца хода.
  function planTurn(state, me, opts) {
    opts = opts || {};
    const noise = opts.noise != null ? opts.noise : 0.05;
    const width = opts.width || 5;
    const budget = opts.budgetMs || 900;
    const maxTiles = opts.maxTiles || RULES.maxHand;
    const t0 = Date.now();
    const plan0 = state.plans[me];
    if (plan0.ready || plan0.skip) return;

    const opp = opts.predict === false ? null : predictOpponent(state, me);
    const root = { s: ENG.clone(state), q: 0, pen: 0 };
    root.s.quiet = true;
    root.q = quickScore(root.s, me);
    const visited = [root];
    const seen = new Set(['']);
    let beam = [root];
    for (let depth = 0; depth < maxTiles && beam.length; depth++) {
      const children = [];
      for (const node of beam) {
        if (Date.now() - t0 > budget) break;
        const cells = candidateCells(node.s, me);
        for (const mv of ENG.planMoves(node.s, me)) {
          if (!cells.has(mv.x + ',' + mv.y)) continue;
          const s = ENG.clone(node.s);
          const pen = node.pen + movePenalty(s, me, mv);
          if (!ENG.planPlace(s, me, mv.handIndex, mv.x, mv.y, mv.rot)) continue;
          const key = planKey(s, me);
          if (seen.has(key)) continue;
          seen.add(key);
          const q = quickScore(s, me) - pen + (Math.random() - 0.5) * noise;
          children.push({ s, q, pen, parent: node });
        }
      }
      if (!children.length) break;
      children.sort((a, b) => b.q - a.q);
      beam = children.slice(0, width);
      visited.push(...beam);
    }

    // Итог: лучшие планы по быстрой оценке проверяются полной симуляцией
    visited.sort((a, b) => b.q - a.q);
    const finalists = visited.slice(0, opts.verify || 14);
    if (!finalists.includes(root)) finalists.push(root);
    let best = root, bestScore = -Infinity;
    for (const n of finalists) {
      const f = robustScore(n.s, me, opp) - n.pen;
      if (f > bestScore) { bestScore = f; best = n; }
    }
    // Переносим выбранный план в настоящее состояние
    for (const t of best.s.plans[me].tiles) {
      const hi = state.players[me].hand.indexOf(t.cardId);
      ENG.planPlace(state, me, hi, t.x, t.y, t.rot);
    }

    // Способность: применить, если это улучшает итог хода
    if (opts.ability !== false && ENG.canUseAbility(state, me)) {
      const ab = ENG.abilityOf(state.players[me]);
      const base = robustScore(state, me, opp);
      let bestAb = null, bestAbScore = base + 0.3;
      const targets = ab.target === 'tile' ? ENG.abilityTargets(state).map(([x, y]) => ({ x, y })) : [null];
      for (const tg of targets.slice(0, 60)) {
        const s = ENG.clone(state);
        s.quiet = true;
        if (!ENG.planAbility(s, me, tg)) continue;
        const f = robustScore(s, me, opp);
        if (f > bestAbScore) { bestAbScore = f; bestAb = tg || {}; }
      }
      if (bestAb) ENG.planAbility(state, me, bestAb.x != null ? bestAb : null);
    }
  }

  const api = { planTurn, evaluate };
  if (isNode) module.exports = api;
  else root.DOM_AI = api;
})(typeof self !== 'undefined' ? self : this);
