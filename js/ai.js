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
    let v = m.hp * 1.0 + m.shield * 0.6 + m.mana * 0.6;
    if (m.creature) v += m.creature.hp * 0.6 + (m.creature.kind === 'fire' || m.creature.kind === 'storm' ? 3 : 1);
    const s = (m.creature || m).statuses;
    if (m.statuses.frozen) v -= 7;
    if (m.statuses.stun) v -= 5;
    if (s.chill) v -= 4;
    if (s.wet) v -= 1.5;
    if (s.burn) v -= 1.2 * s.burn;
    if (m.statuses.mire) v -= 1.5 * m.statuses.mire;
    if (m.statuses.blind) v -= 2;
    return v;
  }

  // Грубая оценка вреда удара/чар по магу m (без копирования состояния)
  function harmEstimate(r, m, p, withDamage) {
    const b = m.creature || m;
    const s = b.statuses;
    const riders = r.S >= RULES.minStatusSize;
    let dmg = withDamage ? p : 0, extra = 0, pierce = false;
    const cold = (strong) => {
      if (!riders) return 0;
      if (s.frozen && b === m) return 500;
      if (strong || s.chill || s.wet) return b === m ? 8 : 3;
      return 4;
    };
    switch (r.element) {
      case 'fire': if (!s.wet) { if (withDamage) dmg += 2; if (riders) extra += 2.5; } break;
      case 'water': if (riders) extra += 2; break;
      case 'ice': extra += cold(false); break;
      case 'storm': if (withDamage) dmg += 1; if (s.wet) { dmg *= 2; if (riders) extra += 5; } break;
      case 'earth': if (withDamage) dmg += 1; pierce = true; break;
      case 'fire+water': if (riders) extra += 2.5; break;
      case 'earth+fire': if (withDamage) dmg += 2; if (riders) extra += 2.5; break;
      case 'fire+ice': dmg = Math.floor(dmg * 1.5); extra += m.shield * 0.6; break;
      case 'fire+storm': if (withDamage) dmg += 3; pierce = true; break;
      case 'ice+water': dmg = Math.floor(dmg / 2); extra += cold(true); break;
      case 'storm+water': if (withDamage) dmg += 1; if (riders) extra += 6; break;
      case 'earth+water': dmg = Math.floor(dmg / 2); if (riders) extra += 4; break;
      case 'ice+storm': if (withDamage) dmg += 1; extra += m.shield * 0.6 + cold(false); break;
      case 'earth+ice': if (withDamage) dmg += 2; extra += cold(false); break;
      case 'earth+storm': dmg = Math.floor(dmg / 2); break;
    }
    if (!pierce && m.shield) dmg -= Math.min(m.shield, dmg) * 0.6;
    if (m.creature) dmg *= 0.7;
    let v = dmg + extra;
    if (withDamage && m.hp - dmg <= 0) v += 200; // смертельно
    return v;
  }

  // Ценность узора для игрока me, если он сработает с такими лучами
  function recipeValue(state, r, me, beams) {
    let v = 0;
    for (const beam of beams) {
      if (beam.target == null) continue;
      const t = beam.target;
      const m = state.players[t];
      const p = r.beamPower;
      const sign = t === me ? -1 : 1; // вред противнику — хорошо
      if (r.action === 'strike') v += sign * harmEstimate(r, m, p, true);
      else if (!r.action) v += sign * harmEstimate(r, m, p, false);
      else if (r.action === 'ward') v -= sign * 0.6 * (p + 2 * r.essIds.length) * (r.essences.earth ? 2 : 1);
      else if (r.action === 'heal') v -= sign * Math.min(p + 2 * r.essIds.length, RULES.maxHp - m.hp + 1);
      else if (r.action === 'summon') v -= sign * (0.6 * (p + 2) + 2);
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
      if (r.kind === 'unstable' || (!r.actionIds.length && !r.essIds.length)) continue;
      let val;
      if (r.foci.length) val = recipeValue(state, r, me, r.beams);
      else {
        // фокуса ещё нет: считаем, что владелец узора направит его в противника
        const own = [0, 0];
        g.forEach((t) => own[t.owner]++);
        const builder = own[me] >= own[1 - me] ? me : 1 - me;
        val = 0.5 * recipeValue(state, Object.assign({}, r, { beamPower: r.P }), me, [{ target: 1 - builder }]);
      }
      // вероятность замкнуть: чем больше открытых связей, тем ниже
      let w = Math.pow(0.68, ends);
      // кто ходит следующим, тот первым может замкнуть выгодный себе узор
      if (ends === 1) w = val > 0 ? (toMove === me ? 0.85 : 0.6) : (toMove === me ? 0.6 : 0.85);
      v += val * w;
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

  function chooseMove(state, opts) {
    const me = state.current;
    const noise = (opts && opts.noise) != null ? opts.noise : 0.2;
    const moves = ENG.legalMoves(state);
    let best = null, bestScore = -Infinity;
    for (const mv of moves) {
      const s = ENG.clone(state);
      s.quiet = true;
      ENG.applyMove(s, mv);
      let score = evaluate(s, me);
      if (mv.type === 'discard') {
        const card = CARD_BY_ID[state.players[me].hand[mv.handIndex]];
        score -= 0.3 + (card.comps.length ? 0.2 : 0);
      } else if (mv.type === 'pass') score -= 3;
      score += (Math.random() - 0.5) * noise;
      if (score > bestScore) { bestScore = score; best = mv; }
    }
    return best || { type: 'pass' };
  }

  const api = { chooseMove, evaluate };
  if (isNode) module.exports = api;
  else root.DOM_AI = api;
})(typeof self !== 'undefined' ? self : this);
