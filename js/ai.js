// Duels of Magicians — ИИ v2: планирует целый ход (плетения в пределах времени каста и способность)
// поиском лучом по планам; план противника не видит, предсказывает его.
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const DATA = isNode ? require('./cards.js') : root.DOM_DATA;
  const ENG = isNode ? require('./engine.js') : root.DOM_ENGINE;
  const { CARD_BY_ID, RULES } = DATA;

  // Веса оценки позиции
  const W = {
    shield: 0.6, mana: 0.45, crHp: 0.6, golem: 5, frozen: 7, stun: 5, chill: 3, wet: 1.5, wetVsElem: 4,
    burn: 1.2, armor: 0.8, blind: 1.5, slow: 2, tempo: 0.55, foeTempo: 0.7, zonePen: 0.3, aggro: 1.0,
  };

  function mageValue(m, foeCls) {
    if (m.neutralized || m.hp <= 0) return -1000;
    const useful = RULES.manaPerTurn ? Math.max(0, RULES.maxMana - RULES.manaPerTurn) : RULES.maxMana;
    let v = m.hp + m.shield * W.shield * 0.75 + Math.min(m.mana, useful) * W.mana + Math.max(0, m.mana - useful) * 0.03;
    for (const c of m.creatures) v += c.hp * W.crHp + creatureBonus(c);
    const s = m.statuses;
    // статусы на создании: оно пропустит действие или понемногу теряет здоровье
    for (const c of m.creatures) {
      if (c.statuses.frozen || c.statuses.stun) v -= 0.5 + creatureBonus(c) * 0.7;
      if (c.statuses.burn) v -= 0.5 * c.statuses.burn;
      if (c.statuses.chill || c.statuses.wet) v -= 0.5;
    }
    if (m.statuses.frozen) v -= W.frozen;
    if (m.statuses.stun) v -= W.stun;
    if (s.chill) v -= W.chill;
    if (s.wet) v -= foeCls === 'elemental' ? W.wetVsElem : W.wet;
    if (s.burn) v -= W.burn * s.burn;
    if (m.statuses.blind) v -= W.blind;
    if (m.statuses.slow) v -= W.slow;
    if (m.statuses.armor) v += W.armor * m.statuses.armor;
    return v;
  }

  // Ценность создания сверх здоровья: что оно делает каждый ход
  function creatureBonus(c) {
    const acts = c.double ? 2 : 1;
    return 0.5 + acts * (1.5 * (c.atk || 0) + (c.burn ? 1 : 0) + (c.chill ? 1 : 0) + (c.wet ? 1 : 0) + (c.shield ? 1.2 * c.shield : 0)) + (c.noFade ? 1 : 0);
  }

  // Грубая оценка вреда удара/чар мощью p по магу m (без копирования партии)
  function harmEstimate(r, m, p, dmgOn) {
    const E = r.elements, M = r.mods;
    const b = m.creatures[0] || m, s = b.statuses;
    const riders = r.S >= RULES.minStatusSize;
    let dmg = dmgOn ? Math.ceil(p * RULES.strikeMul) : 0, extra = 0, pierce = false;
    if (E.stone && dmgOn) { dmg += 2; pierce = true; }
    if (E.metal && dmgOn) dmg += 1;
    if (M.shrink && dmgOn) { dmg -= 1; pierce = true; }
    if (E.air && M.haste && s.wet) { dmg *= 2; if (riders) extra += 5; }
    if (M.heat) { if (s.wet) extra += riders ? 1.5 : 0; else { if (dmgOn) dmg += 2; if (riders) extra += 2.5; } }
    if (E.water && !M.heat && !M.cold && riders) extra += 2;
    if (M.cold) { if (dmgOn) dmg += 1; if (riders) extra += (s.frozen && b === m && p >= RULES.statuePower) ? 500 : (E.water || s.chill || s.wet) ? (b === m ? 8 : 3) : 3; }
    if (M.slow && riders) extra += 2;
    const armored = m.statuses.armor;
    if (armored && dmgOn && !pierce && !M.shrink) { dmg = Math.max(0, dmg - RULES.armorPerHit); extra -= 1; }
    if (m.shield && !pierce) dmg -= Math.min(m.shield, dmg) * 0.6;
    if (m.creatures.length && !M.haste && p < RULES.overflowPower) dmg = 0.6 * Math.min(dmg, m.creatures[0].hp);
    else if (m.creatures.length) dmg = Math.max(0, dmg - m.creatures[0].hp) + 0.6 * Math.min(dmg, m.creatures[0].hp);
    let v = dmg + (b === m ? extra : extra * 0.4);   // эффекты на создании стоят меньше, чем на маге
    if (dmgOn && m.hp - dmg <= 0) v += 200;
    return v;
  }
  // Ценность заклинания r (с мощью p) для игрока me
  function recipeValue(state, r, me, p) {
    if (r.kind !== 'spell' || r.target == null) return 0;
    const m = state.players[r.target];
    const sign = r.target === me ? -1 : 1; // вред противнику — хорошо, польза себе — хорошо (ниже знак меняется)
    switch (r.action) {
      case 'strike': return sign * harmEstimate(r, m, p, true);
      case 'ward': return -sign * (0.6 * (p + r.elemIds.length + r.modIds.length) * (r.elements.stone ? 1.5 : 1) + ((r.elements.metal || r.elements.stone || r.mods.cold) && !m.statuses.armor ? RULES.armorDuration * 1.2 : 0));
      case 'summon': { const c = ENG.makeCreature(r, p); return -sign * (c.hp * W.crHp + creatureBonus(c)); }
      case 'channel': return -sign * 0.4 * Math.min(p + 2, RULES.maxMana - m.mana);
      default: return sign * harmEstimate(r, m, p, false);
    }
  }

  // Потенциал узоров на поле. Узор с Фокусом сработает в конце хода — считаем полностью.
  // Заготовка (без Фокуса) — по мощи, которую она получит с Фокусом, со скидкой на темп; чужая — как угроза.
  function boardPotential(state, me) {
    let v = 0;
    for (const g of ENG.activeGroups(state)) {
      const owner = ENG.ownerOf(state, g, null);
      const r = ENG.analyze(state, g, owner);
      if (r.kind === 'unstable') {
        // мина: при запуске снесёт плетения вокруг
        const ids = new Set(g.map((t) => t.id));
        let mine = 0, theirs = 0;
        for (const t of g) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const n = ENG.cell(state, t.x + dx, t.y + dy);
          if (!n || n.burnt || ids.has(n.id)) continue;
          if (n.owner === me) mine++; else theirs++;
        }
        v += 0.4 * (theirs - mine);
        continue;
      }
      if (r.kind !== 'spell') {
        // одни связующие / Фокус без содержимого: основа будущего узора
        if (!r.armed) v += (owner === me ? 1 : -1) * 0.3 * g.length;
        continue;
      }
      if (r.armed) { v += recipeValue(state, r, me, r.beamPower * r.beams.length); continue; }
      // Заготовку запустит тот, кто первым положит к ней Фокус — обычно тот, кому дешевле дотянуться.
      // Её эффект достаётся запустившему: свой Удар — в противника, чужой щит — себе.
      const future = Math.min(RULES.maxPower, RULES.power(g.length + 1) + 2 * (r.mods.grow || 0));
      const [aMe, aFoe] = [me, 1 - me].map((pi) => armCost(state, g, pi));
      if (aMe == null && aFoe == null) continue;
      const pMe = aMe == null ? 0.1 : aFoe == null ? 0.9 : 0.5 + Math.max(-0.4, Math.min(0.4, (aFoe - aMe) / 8));
      const asIf = (closer) => { const rr = ENG.analyze(state, g, closer); return recipeValue(state, Object.assign({}, rr, { beamPower: future, beams: [{}] }), me, future); };
      v += W.tempo * (pMe * asIf(me) + (1 - pMe) * asIf(1 - me));
    }
    return v;
  }

  // Сколько игроку pi стоит положить Фокус рядом с узором g (null — некуда)
  function armCost(state, g, pi) {
    let best = null;
    for (const t of g) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = t.x + dx, y = t.y + dy;
      if (x < 0 || y < 0 || x >= state.w || y >= state.h || state.board[ENG.idx(state, x, y)]) continue;
      const c = 1 + ENG.zoneSurcharge(state, pi, x);
      if (best == null || c < best) best = c;
    }
    return best;
  }

  function evaluate(state, me) {
    if (state.over) return state.winner === me ? 100000 : state.winner === 'draw' ? -30 : -100000;
    const P = state.players;
    return mageValue(P[me], P[1 - me].cls) - W.aggro * mageValue(P[1 - me], P[me].cls) + boardPotential(state, me);
  }

  // Полная оценка: план выкладывается и ход срабатывает (opp — предсказанный план противника или пустой)
  function fullScore(state, me, opp) {
    const s = ENG.clone(state);
    s.quiet = true;
    s.plans[1 - me] = { tiles: opp ? opp.tiles.map((t) => Object.assign({}, t)) : [], ability: opp && opp.ability ? Object.assign({}, opp.ability) : null, ready: false, skip: false };
    ENG.resolveRound(s);
    return evaluate(s, me);
  }
  function robustScore(state, me, preds) {
    const vals = [fullScore(state, me, null)];
    for (const p of preds || []) vals.push(fullScore(state, me, p));
    if (vals.length === 1) return vals[0];
    const mean = vals.slice(1).reduce((a, b) => a + b, 0) / (vals.length - 1);
    return 0.25 * vals[0] + 0.5 * mean + 0.25 * Math.min(...vals);
  }

  // Предсказания: несколько раз планируем за противника упрощённым поиском с шумом
  function predictOpponent(state, me, samples, budgetMs, hidden) {
    const o = 1 - me;
    if (state.plans[o].skip) return [];
    const out = [];
    for (let k = 0; k < samples; k++) {
      const s = ENG.clone(state);
      s.quiet = true;
      if (hidden) guessGrimoire(s, o);
      s.plans[o] = { tiles: [], ability: null, ready: false, skip: false };
      s.plans[me] = { tiles: [], ability: null, ready: false, skip: false };
      planTurn(s, o, { width: 3, budgetMs, verify: 6, predict: false, explain: false, noise: 0.4 });
      out.push({ tiles: s.plans[o].tiles, ability: s.plans[o].ability });
    }
    return out;
  }
  // Скрытый гримуар: вместо настоящего — типовой гримуар школы противника
  function guessGrimoire(s, o) {
    const key = DATA.defaultGrimoire(s.players[o].cls);
    if (key) s.players[o].grimoire = DATA.PRESET_GRIMOIRES[key].ids.slice();
  }

  // Кандидатные клетки: своя бесплатная зона и клетки рядом с активными плетениями (там растут и
  // перехватываются узоры)
  function candidateCells(state, me) {
    const board = ENG.viewBoard(state, me);
    const keep = new Set();
    for (let y = 0; y < state.h; y++) for (let x = 0; x < state.w; x++) {
      if (board[ENG.idx(state, x, y)]) continue;
      if (ENG.colDistance(state, me, x) <= 2) { keep.add(x + ',' + y); continue; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const t = board[ENG.idx(state, x + dx, y + dy)];
        if (x + dx >= 0 && x + dx < state.w && y + dy >= 0 && y + dy < state.h && t && !t.burnt) { keep.add(x + ',' + y); break; }
      }
    }
    return keep;
  }
  const planKey = (st, me) => st.plans[me].tiles.map((t) => `${t.x},${t.y},${t.cardId}`).sort().join('|');

  // Планирование хода игрока me: поиск лучом по планам (быстрая оценка без копирования партии),
  // лучшие планы проверяются полной симуляцией конца хода против предсказаний противника.
  function planTurn(real, me, opts) {
    opts = opts || {};
    let state = real;
    if (opts.hidden) { state = ENG.clone(real); state.quiet = true; guessGrimoire(state, 1 - me); }
    const noise = opts.noise != null ? opts.noise : 0.05;
    const width = opts.width || 6;
    const budget = opts.budgetMs || 900;
    if (state.plans[me].ready || state.plans[me].skip) return null;
    const preds = opts.predict === false ? [] : predictOpponent(state, me, opts.samples || 2, opts.predictMs || 150, opts.hidden);
    const t0 = Date.now();
    const root = { s: ENG.clone(state), q: 0, pen: 0 };
    root.s.quiet = true;
    root.q = evaluate(Object.assign({}, root.s, { board: ENG.viewBoard(root.s, me) }), me);
    const visited = [root];
    const seen = new Set();
    let beam = [root];
    for (let depth = 0; depth < RULES.timePerTurn && beam.length; depth++) {
      const children = [];
      for (const node of beam) {
        if (Date.now() - t0 > budget) break;
        const cells = candidateCells(node.s, me);
        const board = ENG.viewBoard(node.s, me);
        const meP = node.s.players[me];
        const baseKey = planKey(node.s, me);
        for (const mv of ENG.planMoves(node.s, me, cells)) {
          const k = (baseKey ? baseKey + '|' : '') + `${mv.x},${mv.y},${mv.cardId}`;
          const sk = k.split('|').sort().join('|');
          if (seen.has(sk)) continue;
          seen.add(sk);
          const cost = ENG.placeCost(node.s, me, mv.cardId, mv.x);
          const split = ENG.paySplit(meP, cost.total);
          const b2 = board.slice();
          b2[ENG.idx(node.s, mv.x, mv.y)] = { id: -1 - depth, cardId: mv.cardId, owner: me, x: mv.x, y: mv.y, burnt: false, planned: true };
          const pen = node.pen + W.zonePen * cost.zone;
          const pay = W.mana * split.mana + split.hp;
          const q = evaluate(Object.assign({}, node.s, { board: b2 }), me) - pen - pay + (Math.random() - 0.5) * noise;
          children.push({ mv, q, pen, parent: node });
        }
      }
      if (!children.length) break;
      children.sort((a, b) => b.q - a.q);
      beam = [];
      for (const c of children) {
        if (beam.length >= width) break;
        const s = ENG.clone(c.parent.s);
        if (!ENG.planPlace(s, me, c.mv.cardId, c.mv.x, c.mv.y)) continue;
        beam.push({ s, q: c.q, pen: c.pen });
      }
      visited.push(...beam);
    }
    visited.sort((a, b) => b.q - a.q);
    const finalists = visited.slice(0, opts.verify || 12);
    if (!finalists.includes(root)) finalists.push(root);
    let best = root, bestScore = -Infinity;
    for (const n of finalists) {
      const f = robustScore(n.s, me, preds) - n.pen;
      if (f > bestScore) { bestScore = f; best = n; }
    }
    for (const t of best.s.plans[me].tiles) {
      ENG.planPlace(state, me, t.cardId, t.x, t.y);
      if (real !== state) ENG.planPlace(real, me, t.cardId, t.x, t.y);
    }
    // Способность — если улучшает итог хода
    if (opts.ability !== false && ENG.canUseAbility(state, me)) {
      const s = ENG.clone(state);
      s.quiet = true;
      ENG.planAbility(s, me);
      if (robustScore(s, me, preds) > robustScore(state, me, preds) + 0.3) {
        ENG.planAbility(state, me);
        if (real !== state) ENG.planAbility(real, me);
      }
    }
    return opts.explain === false ? null : { notes: explainPlan(real, me) };
  }

  // Что ИИ делает каждым узором, который затрагивает его план (для хроники)
  function explainPlan(state, me) {
    const notes = [];
    const plan = state.plans[me];
    const view = ENG.viewState(state, me);
    const planned = new Set(plan.tiles.map((t) => t.x + ',' + t.y));
    const seen = new Set();
    for (const pt of plan.tiles) {
      const t0 = ENG.cell(view, pt.x, pt.y);
      if (!t0 || seen.has(t0.id)) continue;
      const g = ENG.groupAt(view, pt.x, pt.y);
      g.forEach((q) => seen.add(q.id));
      const added = g.filter((q) => planned.has(q.x + ',' + q.y)).length;
      const theirs = g.filter((q) => q.owner !== me).length;
      const his = theirs > 0 && theirs >= g.length - theirs - added;
      const r = ENG.analyze(view, g, me);
      const tiles = `${added} плет.`;
      let n;
      if (r.kind === 'unstable') n = his ? `взрывает узор противника (${r.reason})` : `закладывает нестабильный узор-мину (${r.reason})`;
      else if (r.kind !== 'spell') n = `закладывает основу узора (${tiles})`;
      else if (r.armed) n = `${his ? 'перехватывает заготовку противника и запускает' : 'запускает'} «${r.name}» (${tiles}): ${ENG.forecast(view, g, me).parts.join('; ')}`;
      else n = `${his ? 'встраивается в узор противника' : 'готовит'} «${r.name}» (${tiles}, без Фокуса — заготовка)`;
      notes.push(n);
    }
    if (plan.ability) notes.push(`способность «${ENG.abilityOf(state.players[me]).name}»`);
    if (!notes.length) notes.push('копит ману');
    return notes;
  }

  const api = { planTurn, evaluate, explainPlan, W };
  if (isNode) module.exports = api;
  else root.DOM_AI = api;
})(typeof self !== 'undefined' ? self : this);
