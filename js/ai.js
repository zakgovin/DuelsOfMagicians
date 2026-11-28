// Duels of Magicians — ИИ: перебор всех ходов, симуляция и оценка позиции.
// Недостроенные узоры оцениваются по тому, что они сделают при замыкании
// (кого ударят и насколько сильно), с поправкой на то, сколько связей осталось замкнуть.
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const DATA = isNode ? require('./cards.js') : root.DOM_DATA;
  const ENG = isNode ? require('./engine.js') : root.DOM_ENGINE;
  const { CARD_BY_ID, RULES } = DATA;

  function mageValue(m) {
    if (m.neutralized || m.hp <= 0) return -1000;
    // плетения — ресурс: выбросить плетение в пустой узор — потеря
    let v = m.hp * 1.0 + m.shield * 0.6 + m.mana * 0.35 + Math.min(m.hand.length, 6) * 0.5 + (m.hand.length + m.deck.length) * 0.45;
    if (m.creature) v += m.creature.hp * 0.6 + (m.creature.kind === 'fire' || m.creature.kind === 'storm' || m.creature.kind === 'earth' ? 3 : 1);
    const s = (m.creature || m).statuses;
    if (m.statuses.frozen) v -= 7;
    if (m.statuses.stun) v -= 5;
    if (s.chill) v -= 4;
    if (s.wet) v -= 1.5;
    if (s.burn) v -= 1.2 * s.burn;
    if (m.statuses.mire) v -= 1.5 * m.statuses.mire;
    if (m.statuses.blind) v -= 2;
    if (m.statuses.armor) v += 1.5 * m.statuses.armor;
    v += Math.min(m.ash.length, 10) * 0.05; // пепел — запас для Прозрения
    return v;
  }

  // Грубая оценка вреда удара/чар по магу m (без копирования состояния)
  function harmEstimate(r, m, p, withDamage) {
    const b = m.creature || m;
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
    if (!pierce && m.statuses.armor && withDamage && !r.essIds.includes('ice') && !r.timeIds.length && p < RULES.armorBreakPower) { dmg = Math.max(0, dmg - RULES.armorPerHit); extra -= RULES.armorThorns * 1.2; }
    if (!pierce && m.shield) dmg -= Math.min(m.shield, dmg) * 0.6;
    if (m.creature) dmg *= 0.7;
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
        // Откат: цель возвращается к прошлому здоровью и щиту
        const snap = ENG.rewindSnapshot(state, t);
        if (snap) v += -sign * ((snap.hp - m.hp) + 0.6 * (snap.shield - m.shield));
      }
      if (r.action === 'strike') v += sign * harmEstimate(r, m, p, true);
      else if (!r.action) v += sign * harmEstimate(r, m, p, false);
      else if (r.action === 'ward') v -= sign * (0.6 * (p + 2 * r.essIds.length) * (r.essences.earth ? 2 : 1) + (r.essIds.length && !m.statuses.armor ? RULES.armorDuration * 1.5 : 0));
      else if (r.action === 'heal') v -= sign * Math.min(p + 2 * r.essIds.length, RULES.maxHp - m.hp + 1);
      else if (r.action === 'summon') v -= sign * (0.6 * (p + 2) + 2);
      else if (r.action === 'insight') v -= sign * (1.2 * Math.min(1 + Math.floor(p / 3) + r.essIds.length, m.deck.length + m.ash.length, RULES.maxHand - m.hand.length) + 0.25 * m.ash.length);
      else if (r.action === 'channel') v -= sign * 0.5 * Math.min(p + 2 + 2 * r.essIds.length, RULES.startMana - m.mana);
    }
    return v;
  }

  // Потенциал всех недостроенных узоров на поле
  function boardPotential(state, me) {
    let v = 0;
    const toMove = state.current;
    for (const g of ENG.activeGroups(state)) {
      const ends = ENG.openEnds(state, g).length;
      if (!ends) continue;
      const r = ENG.analyze(state, g);
      if (r.kind === 'unstable') continue;
      if (!r.actionIds.length && !r.essIds.length) {
        // заготовка: свой фокус без содержимого — безопасное начало узора (перехватывать в нём нечего)
        if (r.beams.length) {
          const own = g.filter((t) => t.owner === me).length;
          if (own * 2 >= g.length) v += 1.2;
        }
        continue;
      }
      let val;
      if (r.beams.length) val = recipeValue(state, r, me, r.beams);
      else {
        // Фокуса ещё нет: направит тот, кто замкнёт. С одной открытой связью первым успеет
        // тот, кто ходит следующим, — и развернёт узор в соперника. Иначе — в противника строителя.
        const own = [0, 0];
        g.forEach((t) => own[t.owner]++);
        const builder = own[me] >= own[1 - me] ? me : 1 - me;
        const aimer = ends === 1 ? toMove : builder;
        const rr = Object.assign({}, r, { beamPower: r.P });
        val = (ends === 1 ? 0.8 : 0.5) * recipeValue(state, rr, me, [{ target: 1 - aimer }]);
        if (ends === 1) { v += val; continue; }
      }
      // вероятность замкнуть: чем больше открытых связей, тем ниже
      let w = Math.pow(0.68, ends);
      // кто ходит следующим, тот первым может замкнуть выгодный себе узор
      if (ends === 1) w = val > 0 ? (toMove === me ? 0.85 : 0.6) : (toMove === me ? 0.6 : 0.85);
      if (r.delay) w *= 0.8; // ещё ждать и могут развеять
      v += val * w;
    }
    // Заряженные (отсроченные) узоры: почти наверняка сработают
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
    return mageValue(state.players[me]) - mageValue(state.players[1 - me]) + boardPotential(state, me);
  }

  // Типовые плетения, которыми противник может замкнуть открытый узор (его руку ИИ не подсматривает)
  const VIRTUAL_REPLIES = ['f_plain', 'n_end'];

  // Худший для меня ответ противника, который замыкает какой-нибудь узор (или null, если таких нет)
  function worstReply(s1, me) {
    if (s1.over || s1.current === me) return null;
    const opp = s1.current;
    const P = s1.players[opp];
    const cells = new Map();
    for (const g of ENG.activeGroups(s1)) for (const e of ENG.openEnds(s1, g)) cells.set(e.x + ',' + e.y, e);
    let worst = null;
    for (const e of cells.values()) {
      for (const cid of VIRTUAL_REPLIES) {
        const card = CARD_BY_ID[cid];
        if (!ENG.canAfford(P, ENG.placeCost(s1, opp, cid, e.y).total)) continue;
        for (const rot of ENG.uniqueRotations(card.conns)) {
          if (!ENG.canPlace(s1, e.x, e.y, ENG.rotateMask(card.conns, rot))) continue;
          const s2 = ENG.clone(s1);
          s2.quiet = true;
          s2.players[opp].hand = [cid].concat(s2.players[opp].hand.slice(0, RULES.handSize - 1));
          ENG.applyMove(s2, { type: 'place', handIndex: 0, x: e.x, y: e.y, rot });
          if (!s2.lastCast || !s2.lastCast.length) continue;
          const v = evaluate(s2, me);
          if (worst == null || v < worst) worst = v;
        }
      }
    }
    return worst;
  }

  function chooseMove(state, opts) {
    const me = state.current;
    const noise = (opts && opts.noise) != null ? opts.noise : 0.2;
    const moves = ENG.legalMoves(state);
    const scored = [];
    for (const mv of moves) {
      const s = ENG.clone(state);
      s.quiet = true;
      ENG.applyMove(s, mv);
      let score = evaluate(s, me);
      if (mv.type === 'pass') score -= 1.0;
      else if (mv.type === 'place') {
        // выложить плетение, которое тут же рассеется без эффекта, — выбросить ресурс
        if (s.lastCast && s.lastCast.length && s.lastCast.every((c) => c.name === 'Рассеивание')) score -= 1.5;
        // доплата за дальность — отдельный штраф: лезть к противнику оправдано только ощутимой выгодой
        score -= 0.5 * ENG.zoneSurcharge(state, me, mv.y);
        // оплата здоровьем — ещё дороже, чем кажется
        const cost = ENG.placeCost(state, me, state.players[me].hand[mv.handIndex], mv.y).total;
        score -= 0.5 * ENG.paySplit(state.players[me], cost).hp;
      }
      score += (Math.random() - 0.5) * noise;
      scored.push({ mv, score, s });
    }
    // Взгляд на ход вперёд для лучших кандидатов: что противник сделает с оставленными открытыми узорами
    scored.sort((a, b) => b.score - a.score);
    const K = Math.min(opts && opts.lookahead != null ? opts.lookahead : 6, scored.length);
    let best = scored[0];
    let bestFinal = -Infinity;
    for (let i = 0; i < K; i++) {
      const c = scored[i];
      const w = worstReply(c.s, me);
      const final = w == null ? c.score : c.score - 0.7 * Math.max(0, c.score - w);
      if (final > bestFinal) { bestFinal = final; best = c; }
    }
    return best ? best.mv : { type: 'pass' };
  }


  const api = { chooseMove, evaluate };
  if (isNode) module.exports = api;
  else root.DOM_AI = api;
})(typeof self !== 'undefined' ? self : this);
