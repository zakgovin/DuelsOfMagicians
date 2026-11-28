// Duels of Magicians — простой ИИ: перебор ходов + симуляция + эвристическая оценка.
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const DATA = isNode ? require('./cards.js') : root.DOM_DATA;
  const ENG = isNode ? require('./engine.js') : root.DOM_ENGINE;
  const { CARD_BY_ID, RULES } = DATA;

  function mageValue(m) {
    if (m.neutralized || m.hp <= 0) return -1000;
    let v = m.hp * 1.0 + m.shield * 0.6 + m.mana * 0.15;
    if (m.creature) v += m.creature.hp * 0.5 + (m.creature.kind === 'fire' || m.creature.kind === 'storm' ? 3 : 1);
    const s = (m.creature || m).statuses;
    if (m.statuses.frozen) v -= 6;
    if (m.statuses.stun) v -= 5;
    if (s.chill) v -= 3;
    if (s.wet) v -= 1.5;
    if (s.burn) v -= 1.5 * s.burn;
    return v;
  }

  // Потенциал недостроенных узоров: «угроза», которую они несут.
  function boardPotential(state, me, opts) {
    let v = 0;
    for (const g of ENG.activeGroups(state)) {
      const ends = ENG.openEnds(state, g).length;
      if (!ends) continue;
      const a = ENG.analyze(state, g, null);
      const hasPower = a.actions.size > 0 || a.essences.length > 0;
      if (!hasPower) continue;
      const harmful = a.actions.has('strike') || (a.actions.size === 0 && a.essences.length);
      const targetsEnemyOfCaster = a.rawTargets.has('enemy') || a.rawTargets.has('both') || (a.rawTargets.size === 0 && harmful);
      // ожидаемая мощь, если узор вырастет ещё на 1–2 плетения
      const grow = RULES.power(a.S + Math.min(2, ends));
      let worth = (grow + a.essences.length * 1.5) * (a.rawTargets.size ? 1 : 0.7);
      worth /= (1 + 0.5 * Math.max(0, ends - 2));
      if (!targetsEnemyOfCaster) worth *= 0.5;
      v += (a.caster === me ? opts.own : -opts.foe) * worth;
    }
    return v;
  }

  function evaluate(state, me, opts) {
    opts = Object.assign({ own: 0.6, foe: 0.35 }, opts || {});
    if (state.over) {
      if (state.winner === me) return 10000;
      if (state.winner === 'draw') return -50;
      return -10000;
    }
    const o = 1 - me;
    return mageValue(state.players[me]) - mageValue(state.players[o]) + boardPotential(state, me, opts);
  }

  function chooseMove(state, opts) {
    const me = state.current;
    const moves = ENG.legalMoves(state);
    const noise = (opts && opts.noise) != null ? opts.noise : 0.3;
    let best = null, bestScore = -Infinity;
    for (const mv of moves) {
      const s = ENG.clone(state);
      s.log = [];
      ENG.applyMove(s, mv);
      let score = evaluate(s, me, opts);
      if (mv.type === 'place') {
        const cid = state.players[me].hand[mv.handIndex];
        const card = CARD_BY_ID[cid];
        // небольшая тяга к соединению со своими плетениями
        const t = ENG.cell(s, mv.x, mv.y);
        if (t && !t.burnt) {
          const g = ENG.groupOf(s, t);
          if (g.length > 1 && g.filter((x) => x.owner === me).length > g.length / 2) score += 0.4;
        }
        score -= card.cost * 0.1;
      } else if (mv.type === 'discard') {
        const cid = state.players[me].hand[mv.handIndex];
        const card = CARD_BY_ID[cid];
        score -= 0.8 - card.cost * 0.2; // сбрасывать дорогие бесполезные карты — нормально
      } else {
        score -= 2.5;
      }
      score += (Math.random() - 0.5) * noise;
      if (score > bestScore) { bestScore = score; best = mv; }
    }
    return best || { type: 'pass' };
  }

  const api = { chooseMove, evaluate };
  if (isNode) module.exports = api;
  else root.DOM_AI = api;
})(typeof self !== 'undefined' ? self : this);
