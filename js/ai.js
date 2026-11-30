// Duels of Magicians — ИИ v0.8: планирует целый ход (несколько плетений и способность).
// Быстрая оценка кандидатов по полю с планом, затем проверка лучших полной симуляцией конца хода
// (при допущении, что соперник ничего не сделает — его план скрыт).
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const DATA = isNode ? require('./cards.js') : root.DOM_DATA;
  const ENG = isNode ? require('./engine.js') : root.DOM_ENGINE;
  const { CARD_BY_ID, RULES } = DATA;

  // foeCls — класс противника: против Криоманта быть мокрым опасно — заморозят сразу
  function mageValue(m, foeCls) {
    const wetDanger = foeCls === 'cryo' ? 8 : 1.5;
    if (m.neutralized || m.hp <= 0) return -1000;
    // мана: копить выше «потолок − восстановление» бессмысленно — излишек сгорит при восстановлении;
    // плетения: рука всё равно доберётся до 5, ценен только общий запас (колода + рука)
    const useful = Math.max(0, RULES.maxMana - RULES.manaPerTurn);
    let v = m.hp * 1.0 + m.shield * 0.6 + Math.min(m.mana, useful) * 0.25 + Math.max(0, m.mana - useful) * 0.03 + (m.hand.length + m.deck.length) * 0.12;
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
    if (m.statuses.armor) v += 1.5 * m.statuses.armor;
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

  // Быстрая оценка: поле с планом игрока, без срабатывания
  function quickScore(state, me) {
    const s = ENG.viewState(state, me);
    return evaluate(s, me);
  }

  // Полная оценка: план выкладывается и ход срабатывает (соперник — пустой план)
  function fullScore(state, me) {
    const s = ENG.clone(state);
    s.quiet = true;
    s.plans[1 - me] = { tiles: [], ability: null, ready: false, skip: false };
    ENG.resolveRound(s);
    return evaluate(s, me);
  }

  // Кандидатные клетки: рядом с плетениями и открытыми связями, плюс своя бесплатная зона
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

  // Планирование хода игрока me: жадно добавляем плетения, пока это выгодно; затем способность
  function planTurn(state, me, opts) {
    opts = opts || {};
    const noise = opts.noise != null ? opts.noise : 0.2;
    const maxTiles = opts.maxTiles || 8;
    for (let step = 0; step < maxTiles; step++) {
      const plan = state.plans[me];
      if (plan.ready || plan.skip) break;
      const base = fullScore(state, me);
      const cells = candidateCells(state, me);
      const scored = [];
      for (const mv of ENG.planMoves(state, me)) {
        if (!cells.has(mv.x + ',' + mv.y)) continue;
        const s = ENG.clone(state);
        s.quiet = true;
        if (!ENG.planPlace(s, me, mv.handIndex, mv.x, mv.y, mv.rot)) continue;
        // доплата за дальность и здоровье — отдельный штраф
        const cost = ENG.placeCost(state, me, state.players[me].hand[mv.handIndex], mv.x);
        let q = quickScore(s, me) - 0.4 * cost.zone - 0.5 * ENG.paySplit(state.players[me], cost.total).hp;
        q += (Math.random() - 0.5) * noise;
        scored.push({ mv, q, s });
      }
      if (!scored.length) break;
      scored.sort((a, b) => b.q - a.q);
      let best = null, bestScore = -Infinity;
      for (const c of scored.slice(0, opts.verify || 6)) {
        const f = fullScore(c.s, me) + 0.5 * (c.q - quickScore(state, me)) * 0; // полная оценка решает
        if (f > bestScore) { bestScore = f; best = c; }
      }
      // берём плетение, если оно не хуже, чем остановиться (с учётом будущего потенциала)
      const gainQuick = best.q - quickScore(state, me);
      if (bestScore + 0.6 * Math.max(0, gainQuick) <= base - 0.1) break;
      ENG.planPlace(state, me, best.mv.handIndex, best.mv.x, best.mv.y, best.mv.rot);
    }
    // способность: применить, если это улучшает итог хода
    if (ENG.canUseAbility(state, me)) {
      const ab = ENG.abilityOf(state.players[me]);
      const base = fullScore(state, me);
      let best = null, bestScore = base + 0.3;
      const targets = ab.target === 'tile' ? ENG.abilityTargets(state).map(([x, y]) => ({ x, y })) : [null];
      for (const tg of targets.slice(0, 40)) {
        const s = ENG.clone(state);
        s.quiet = true;
        if (!ENG.planAbility(s, me, tg)) continue;
        const f = fullScore(s, me);
        if (f > bestScore) { bestScore = f; best = tg || {}; }
      }
      if (best) ENG.planAbility(state, me, best.x != null ? best : null);
    }
  }

  const api = { planTurn, evaluate };
  if (isNode) module.exports = api;
  else root.DOM_AI = api;
})(typeof self !== 'undefined' ? self : this);
