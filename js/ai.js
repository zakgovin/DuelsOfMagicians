// Duels of Magicians — ИИ v1.0: планирует целый ход (несколько плетений и способность)
// поиском лучом по планам; руку и план противника не видит.
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const DATA = isNode ? require('./cards.js') : root.DOM_DATA;
  const ENG = isNode ? require('./engine.js') : root.DOM_ENGINE;
  const { CARD_BY_ID, RULES } = DATA;

  // Веса оценки позиции (подобраны самоигрой, см. docs/SPEC.md §10)
  const W = {
    shield: 0.6, mana: 0.45, cards: 0.12, crHp: 0.6, crBonus: 3, golem: 6,
    frozen: 7, chill: 4, wet: 1.5, wetCryo: 8, burn: 1.2, armor: 0.8,
    foundation: 0.6, endDecay: 0.75, mineOpen: 0.35, mineClosed: 0.8, pending: 0.85,
    aggro: 1.0, zonePen: 0.3, hpPen: 0.5, tempo: 0.6,
  };
  // foeCls — класс противника: против Криоманта быть мокрым опасно — заморозят сразу
  function mageValue(m, foeCls) {
    const wetDanger = foeCls === 'elemental' ? W.wetCryo : W.wet; // мокрого Элементалист замораживает и бьёт молнией вдвое
    if (m.neutralized || m.hp <= 0) return -1000;
    // мана: копить выше «потолок − восстановление» бессмысленно — излишек сгорит при восстановлении;
    // плетения: рука всё равно доберётся до 5, ценен только общий запас (колода + рука)
    const useful = Math.max(0, RULES.maxMana - RULES.manaPerTurn);
    let v = m.hp * 1.0 + m.shield * W.shield + Math.min(m.mana, useful) * W.mana + Math.max(0, m.mana - useful) * 0.03 + chargeValue(m);
    const beasts = m.creatures.filter((c) => ENG.CREATURES[c.kind].beast).length;
    for (const c of m.creatures) v += c.hp * W.crHp + creatureBonus(c, beasts);
    if (m.creatures.some((c) => c.kind === 'golem')) v += W.golem; // голем — постоянная броня
    const s = (m.creatures[0] || m).statuses;
    if (m.statuses.frozen) v -= W.frozen;
    if (m.statuses.stun) v -= 5;
    if (s.chill) v -= W.chill;
    if (s.wet) v -= wetDanger;
    if (s.burn) v -= W.burn * s.burn;
    if (m.statuses.mire) v -= 1.5 * m.statuses.mire;
    if (m.statuses.blind) v -= 2;
    if (m.statuses.armor) v += W.armor * m.statuses.armor;
    if (m.statuses.mirror) v += 3;
    if (m.statuses.snare) v -= 3;
    if (m.statuses.regen) v += RULES.regenAmount * m.statuses.regen;
    if (m.statuses.foresight) v += 1;
    return v;
  }
  // Запас плетений: заряды гримуара (перезаряжающиеся — вполовину)
  function chargeValue(m) {
    let n = 0;
    for (const g of m.grimoire) n += g.charges;
    return W.cards * (n + 0.5 * m.recharge.length); // заряды возвращаются — потратить заряд почти ничего не стоит
  }
  // Ценность создания сверх его здоровья: сколько оно делает каждый ход
  const CREATURE_BONUS = { salamander: 3, sparkler: 3, imp: 3, golem: 3, frostfiend: 4, hellhound: 4, future: 5, treant: 4, lakespirit: 2.5, undine: 2.5, iceguard: 2, bear: 1.5, familiar: 1, echo: 1, barrier: 0.5 };
  function creatureBonus(c, beasts) {
    if (c.kind === 'wolf') return 2 + 1.5 * (beasts - 1);
    return CREATURE_BONUS[c.kind] != null ? CREATURE_BONUS[c.kind] : W.crBonus;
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
      case 'life': if (withDamage) dmg += 1; extra += 2; break;
      case 'earth+life': if (withDamage) dmg += 2; extra += 2 + (riders ? 4 : 0); break;
      case 'life+water': if (withDamage) dmg += 1; extra += 3 + (riders ? 2 : 0); break;
      case 'earth+life+water': if (withDamage) dmg += 2; extra += 2 + (riders ? 6 : 0); break;
      case 'fire+ice': if (withDamage) dmg += 3; if (riders) extra += 2.5 + cold(false) * 0.5; break;
      case 'pure': break;
      default: if (withDamage) dmg += r.essIds.length;
    }
    const armored = m.statuses.armor || m.creatures.some((c) => c.kind === 'earth');
    if (!pierce && r.action !== 'force' && armored && withDamage && !r.essIds.includes('ice') && !r.timeIds.length && p < RULES.armorBreakPower) { dmg = Math.max(0, dmg - RULES.armorPerHit); extra -= RULES.armorThorns * 1.2; }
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
      const self = t === r.closer;
      if (r.action === 'strike' || r.action === 'force') v += sign * harmEstimate(r, m, p, true);
      else if (r.action === 'age') v += self ? -sign * Math.min(p + 2, RULES.maxHp - m.hp + 1) : sign * (p + (m.hp - p <= 0 ? 200 : 0));
      else if (r.action === 'construct') v -= sign * (0.6 * (2 * p + 2) + 1);
      else if (r.action === 'charm') {
        const c = m.creatures.find((x) => !ENG.CREATURES[x.kind].construct);
        v += sign * (c ? (p * RULES.charmRatio >= c.hp ? 2 * (c.hp * W.crHp + creatureBonus(c, 1)) : Math.min(p, c.hp) * W.crHp) : 0.45 * Math.min(p, m.mana));
      }
      else if (r.action === 'reflect') v += self ? -sign * 3 : sign * 3;
      else if (r.action === 'divine') v -= sign * 2;
      else if (r.action === 'foresee') v -= sign * 1.5;
      else if (!r.action) v += sign * harmEstimate(r, m, p, false);
      else if (r.action === 'ward') v -= sign * (0.6 * (p + 2 * r.essIds.length) * (r.essences.earth ? 2 : 1) + (r.essIds.length && !m.statuses.armor ? RULES.armorDuration * 1.5 : 0));
      else if (r.action === 'heal') v -= sign * Math.min(p + 2 * r.essIds.length, RULES.maxHp - m.hp + 1);
      else if (r.action === 'summon') v -= sign * (0.6 * (p + 2) + 3 + (r.creature === 'future' ? 4 : 0));
      else if (r.action === 'insight') v -= sign * 0.9 * Math.min(1 + Math.floor(p / 3) + r.essIds.length, m.recharge.length);
      else if (r.action === 'channel') v -= sign * 0.4 * Math.min(p + 2 + 2 * r.essIds.length, RULES.maxMana - m.mana);
    }
    // Кровь: замкнувший платит здоровьем
    if (r.blood && r.closer != null) v += (r.closer === me ? -1 : 1) * RULES.pactCost * r.blood;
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
        v += (ends ? W.mineOpen : W.mineClosed) * (theirs - mine);
        continue;
      }
      const sign = builder === me ? 1 : -1;
      if (!r.actionIds.length && !r.essIds.length) {
        if (!ends) { v -= 1.0; continue; } // пустышка
        // заготовка (фокус, связующие): ценна как основа будущего узора
        v += sign * (W.foundation + 0.25 * g.length) * (r.beams.length ? 1.3 : 1);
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
      // свой недостроенный узор — синица в небе: удар откладывается на ход, его могут перехватить или сломать
      const w = Math.pow(W.endDecay, ends) * (sign > 0 ? W.tempo : 1);
      v += val * w;
    }
    // заряженные (отсроченные) узоры почти наверняка сработают
    const byId = new Map(state.board.filter(Boolean).map((t) => [t.id, t]));
    for (const p of state.pending) {
      const g = p.ids.map((id) => byId.get(id));
      if (g.some((t) => !t || t.burnt)) continue;
      const r = ENG.analyze(state, g, p.who);
      if (r.kind === 'spell') v += W.pending * recipeValue(state, r, me, r.beams);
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
    return mageValue(P[me], P[1 - me].cls) - W.aggro * mageValue(P[1 - me], P[me].cls) + boardPotential(state, me);
  }

  // Быстрая оценка: поле с планом игрока, без срабатывания (без копирования состояния)
  function quickScore(state, me) {
    return evaluate(Object.assign({}, state, { board: ENG.viewBoard(state, me) }), me);
  }

  // Полная оценка: план выкладывается и ход срабатывает (соперник — пустой план; его план скрыт)
  // opp — предсказанный план противника { tiles, ability } (или null — пустой план)
  function fullScore(state, me, opp) {
    const s = ENG.clone(state);
    s.quiet = true;
    s.plans[1 - me] = { tiles: opp ? opp.tiles.map((t) => Object.assign({}, t)) : [], ability: opp && opp.ability ? Object.assign({}, opp.ability) : null, ready: false, skip: false };
    ENG.resolveRound(s);
    return evaluate(s, me);
  }
  // Устойчивая оценка плана: против «противник ничего не сделал» и против каждого предсказания.
  // Среднее плюс штраф за худший случай — план должен быть хорош при любом разумном ответе.
  function robustScore(state, me, preds) {
    const vals = [fullScore(state, me, null)];
    for (const p of preds || []) vals.push(fullScore(state, me, p));
    if (vals.length === 1) return vals[0];
    const predMean = vals.slice(1).reduce((x, y) => x + y, 0) / (vals.length - 1);
    return 0.25 * vals[0] + 0.5 * predMean + 0.25 * Math.min(...vals);
  }

  // Предсказания хода противника: несколько раз планируем за него упрощённым поиском (с шумом — разные
  // разумные ответы). Гримуар противника ИИ знает, если он открыт; если скрыт — предполагает типовой для его школы.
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
      planTurn(s, o, { width: 2, budgetMs, verify: 6, predict: false, threats: false, explain: false, lookahead: 0, noise: 0.3 });
      out.push({ tiles: s.plans[o].tiles, ability: s.plans[o].ability });
    }
    return out;
  }
  // Скрытый гримуар: вместо настоящего — типовой гримуар школы, полностью заряженный
  function guessGrimoire(s, o) {
    const m = s.players[o];
    const key = DATA.defaultGrimoire(m.cls);
    if (!key) return;
    m.grimoire = DATA.PRESET_GRIMOIRES[key].entries.map((e) => ({ cardId: e.cardId, max: e.charges, charges: e.charges }));
    m.recharge = [];
    ENG.rebuildHand(m);
  }

  // Какое плетение взять по Прорицанию: самое дорогое, при равенстве — с действием
  function chooseProphecyIndex(state, me) {
    const list = state.players[me].prophecy;
    let best = 0, bestV = -1;
    list.forEach((id, i) => { const c = CARD_BY_ID[id]; const v = c.cost * 2 + c.comps.length + (c.creature ? 1 : 0); if (v > bestV) { bestV = v; best = i; } });
    return best;
  }

  // Скрыть то, чего ИИ знать не может: при скрытом гримуаре — гримуар противника
  function hideInfo(s, me, hidden) {
    if (hidden) guessGrimoire(s, 1 - me);
  }

  // Взгляд на ход вперёд: ход срабатывает (с планом противника opp), затем оба мага
  // планируют следующий ход упрощённым поиском, он тоже срабатывает — оцениваем итог.
  // Так ИИ видит, что заготовку можно замкнуть в следующий ход, а недостроенный узор — перехватят.
  function lookahead(state, me, opp, budgetMs, hidden) {
    const s = ENG.clone(state);
    s.quiet = true;
    hideInfo(s, me, hidden);
    s.plans[1 - me] = { tiles: opp ? opp.tiles.map((t) => Object.assign({}, t)) : [], ability: opp && opp.ability ? Object.assign({}, opp.ability) : null, ready: false, skip: false };
    ENG.resolveRound(s);
    if (s.over) return evaluate(s, me);
    const mini = { width: 2, budgetMs, verify: 5, predict: false, threats: false, explain: false, lookahead: 0, noise: 0.1 };
    for (const pi of [me, 1 - me]) if (!s.over && !s.plans[pi].ready) planTurn(s, pi, mini);
    if (!s.over) {
      for (const pi of [0, 1]) s.plans[pi].ready = true;
      ENG.resolveRound(s);
    }
    return evaluate(s, me);
  }

  // Угрозы: узоры противника с 1–2 открытыми связями, которые, если он их замкнёт, навредят нам.
  // Возвращает клетки их открытых связей — туда ищутся прицельные ответы.
  function threatCells(state, me) {
    const foe = 1 - me;
    const cells = new Set();
    for (const g of ENG.activeGroups(state)) {
      if (g.some((t) => t.charge)) continue;
      const theirs = g.filter((t) => t.owner === foe).length;
      if (theirs * 2 < g.length) continue;
      const ends = ENG.openEnds(state, g);
      if (!ends.length || ends.length > 2) continue;
      const r = ENG.analyze(state, g, foe);
      if (r.kind !== 'spell' || !r.beams.length) continue;
      const future = RULES.power(g.length + ends.length);
      const v = recipeValue(state, Object.assign({}, r, { beamPower: Math.max(1, Math.floor(future / r.beams.length)) }), me, r.beams);
      if (v < -2) for (const e of ends) cells.add(e.x + ',' + e.y);
    }
    return cells;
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
    return W.zonePen * cost.zone + W.hpPen * ENG.paySplit(state.players[me], cost.total).hp;
  }

  const planKey = (st, me) => st.plans[me].tiles.map((t) => `${t.x},${t.y},${t.cardId},${t.conns}`).sort().join('|');

  // Планирование хода игрока me — поиск лучом по планам:
  // на каждом шаге каждый план из луча пробует добавить ещё одно плетение (быстрая оценка),
  // лучшие продолжения идут дальше. Так находятся узоры, которые окупаются только целиком
  // (2–5 плетений, замыкаемых в этот же ход). Итог выбирается полной симуляцией конца хода.
  function planTurn(real, me, opts) {
    opts = opts || {};
    // Скрытый гримуар противника: ИИ думает на копии, где у противника — типовой гримуар его школы
    let state = real;
    if (opts.hidden) { state = ENG.clone(real); state.quiet = true; guessGrimoire(state, 1 - me); }
    const noise = opts.noise != null ? opts.noise : 0.05;
    const width = opts.width || 5;
    const budget = opts.budgetMs || 900;
    const maxTiles = opts.maxTiles || 8;
    const plan0 = state.plans[me];
    if (plan0.ready || plan0.skip) return null;
    // Прорицание: выбрать плетение из отложенных (самое дорогое — обычно самое сильное)
    if (real.players[me].prophecy && real.players[me].prophecy.length) {
      const pi = chooseProphecyIndex(real, me);
      if (state !== real) ENG.chooseProphecy(state, me, pi);
      ENG.chooseProphecy(real, me, pi);
    }

    let preds = opts.predict === false ? [] : predictOpponent(state, me, opts.samples || 3, opts.predictMs || 120, opts.hidden);
    // Предвидение: известные плетения из плана противника добавляются в каждое предсказание
    const known = opts.known && opts.known.length ? opts.known : null;
    if (known) {
      const taken = new Set(known.map((t) => t.x + ',' + t.y));
      preds = [{ tiles: known, ability: null }].concat(preds.map((p) => ({ tiles: known.concat(p.tiles.filter((t) => !taken.has(t.x + ',' + t.y))), ability: p.ability })));
    }
    const t0 = Date.now();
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
        // Быстрая оценка без копирования партии: поле с планом + новое плетение, плата — отдельным штрафом
        const cells = candidateCells(node.s, me);
        const board = ENG.viewBoard(node.s, me);
        const meP = node.s.players[me];
        const baseKey = planKey(node.s, me);
        for (const mv of ENG.planMoves(node.s, me)) {
          if (!cells.has(mv.x + ',' + mv.y)) continue;
          const cid = meP.hand[mv.handIndex];
          const card = CARD_BY_ID[cid];
          const conns = ENG.rotateMask(card.conns, mv.rot);
          const key = baseKey + '|' + `${mv.x},${mv.y},${cid},${conns}`;
          const sk = key.split('|').filter(Boolean).sort().join('|');
          if (seen.has(sk)) continue;
          seen.add(sk);
          const cost = ENG.placeCost(node.s, me, cid, mv.x);
          const split = ENG.paySplit(meP, cost.total);
          const b2 = board.slice();
          b2[ENG.idx(node.s, mv.x, mv.y)] = { id: -1, cardId: cid, owner: me, x: mv.x, y: mv.y, conns, rot: mv.rot, burnt: false, planned: true };
          // штраф дальности копится в плане; плату этого плетения (мана, здоровье, заряд) вычитаем приблизительно —
          // в состоянии узла она ещё не списана
          const pen = node.pen + movePenalty(node.s, me, mv);
          const pay = W.mana * split.mana + split.hp + (DATA.isLink(cid) ? 0 : W.cards);
          const q = evaluate(Object.assign({}, node.s, { board: b2 }), me) - pen - pay + (Math.random() - 0.5) * noise;
          children.push({ mv, q, pen, parent: node });
        }
      }
      if (!children.length) break;
      children.sort((a, b) => b.q - a.q);
      // лучшие продолжения превращаем в настоящие планы (копия партии + выкладка)
      beam = [];
      for (const c of children) {
        if (beam.length >= width) break;
        const s = ENG.clone(c.parent.s);
        if (!ENG.planPlace(s, me, c.mv.handIndex, c.mv.x, c.mv.y, c.mv.rot)) continue;
        beam.push({ s, q: c.q, pen: c.pen, parent: c.parent });
      }
      visited.push(...beam);
    }

    // Итог: лучшие планы по быстрой оценке проверяются полной симуляцией
    visited.sort((a, b) => b.q - a.q);
    const finalists = visited.slice(0, opts.verify || 14);
    if (!finalists.includes(root)) finalists.push(root);
    let best = root, bestScore = -Infinity;
    for (const n of finalists) {
      n.f = robustScore(n.s, me, preds) - n.pen;
      if (n.f > bestScore) { bestScore = n.f; best = n; }
    }
    // Прицельные ответы на угрозы: к лучшим планам добавляем по плетению в клетки открытых связей
    // опасных узоров противника (перехват, взрыв, гашение стихии, преждевременное замыкание)
    if (opts.threats !== false) {
      const tc = threatCells(state, me);
      if (tc.size) {
        finalists.sort((a, b) => b.f - a.f);
        for (const n of finalists.slice(0, 3)) {
          for (const mv of ENG.planMoves(n.s, me)) {
            if (!tc.has(mv.x + ',' + mv.y)) continue;
            const s2 = ENG.clone(n.s);
            const pen = n.pen + movePenalty(s2, me, mv);
            if (!ENG.planPlace(s2, me, mv.handIndex, mv.x, mv.y, mv.rot)) continue;
            const f = robustScore(s2, me, preds) - pen;
            if (f > bestScore) { bestScore = f; best = { s: s2, pen, f }; }
            if (f > bestScore - 3) finalists.push({ s: s2, pen, f });
          }
        }
      }
    }
    // Взгляд на ход вперёд для нескольких лучших планов: итог = среднее между «после этого хода»
    // и «после следующего» (против одного из предсказаний)
    const K = opts.lookahead != null ? opts.lookahead : 4;
    if (K > 0) {
      finalists.sort((a, b) => b.f - a.f);
      let bestLa = -Infinity;
      for (const n of finalists.slice(0, K)) {
        const la = lookahead(n.s, me, preds[0] || null, opts.lookMs || 70, opts.hidden) - n.pen;
        const v = 0.5 * n.f + 0.5 * la;
        if (v > bestLa) { bestLa = v; best = n; }
      }
    }
    // Переносим выбранный план в настоящее состояние
    for (const t of best.s.plans[me].tiles) {
      ENG.planPlace(state, me, state.players[me].hand.indexOf(t.cardId), t.x, t.y, t.rot);
      if (real !== state) ENG.planPlace(real, me, real.players[me].hand.indexOf(t.cardId), t.x, t.y, t.rot);
    }

    // Способность: применить, если это улучшает итог хода
    if (opts.ability !== false && ENG.canUseAbility(state, me)) {
      const ab = ENG.abilityOf(state.players[me]);
      const base = robustScore(state, me, preds);
      let bestAb = null, bestAbScore = base + 0.3;
      const targets = ab.target === 'tile' ? ENG.abilityTargets(state).map(([x, y]) => ({ x, y })) : [null];
      for (const tg of targets.slice(0, 60)) {
        const s = ENG.clone(state);
        s.quiet = true;
        if (!ENG.planAbility(s, me, tg)) continue;
        const f = robustScore(s, me, preds);
        if (f > bestAbScore) { bestAbScore = f; bestAb = tg || {}; }
      }
      if (bestAb) {
        ENG.planAbility(state, me, bestAb.x != null ? bestAb : null);
        if (real !== state) ENG.planAbility(real, me, bestAb.x != null ? bestAb : null);
      }
    }
    return opts.explain === false ? null : { notes: explainPlan(real, me) };
  }

  // Объяснение плана: что ИИ делает каждым узором, который затрагивает его план (для хроники и отладки)
  function explainPlan(state, me) {
    const notes = [];
    const plan = state.plans[me];
    const view = ENG.viewState(state, me);
    const planned = new Set(plan.tiles.map((t) => t.x + ',' + t.y));
    const seen = new Set();
    for (const pt of plan.tiles) {
      const t0 = ENG.cell(view, pt.x, pt.y);
      if (!t0 || seen.has(t0.id)) continue;
      const g = ENG.groupOf(view, t0);
      g.forEach((q) => seen.add(q.id));
      const added = g.filter((q) => planned.has(q.x + ',' + q.y)).length;
      const theirs = g.filter((q) => q.owner !== me).length;
      const oldMine = g.length - theirs - added;
      const his = theirs > 0 && theirs >= oldMine; // узор был в основном чужим
      const ends = ENG.openEnds(view, g).length;
      const r = ENG.analyze(view, g, me);
      const what = ENG.forecast(view, g, me).parts.join('; ');
      const tiles = `${added} плет.`;
      let n;
      if (r.kind === 'unstable') {
        n = his ? `взрывает ваш узор (${tiles}: ${r.reason})${ends ? ', рванёт, когда узор замкнут' : ''}` : `закладывает нестабильный узор-мину (${r.reason})`;
      } else if (!ends) {
        if (r.kind !== 'spell') n = his ? `замыкает ваш узор раньше времени — он рассеется (${tiles})` : `замыкает пустой узор (${tiles})`;
        else if (r.delay) n = `заряжает отсроченное «${r.name}» (${tiles}): ${what}`;
        else n = (his ? `перехватывает ваш узор и замыкает: «${r.name}»` : `замыкает «${r.name}»`) + ` (${tiles}): ${what}`;
      } else if (his) {
        n = r.neutralized.length ? `гасит стихию вашего узора противоположной (${tiles})` : `встраивается в ваш узор (${tiles}); если замкнуть: ${what}`;
      } else if (r.kind !== 'spell') {
        n = `закладывает основу узора (${tiles}, открытых связей: ${ends})`;
      } else {
        n = `готовит «${r.name}» (${tiles}, открытых связей: ${ends}); если замкнуть: ${what}`;
      }
      notes.push(n);
    }
    if (plan.ability) {
      const ab = ENG.abilityOf(state.players[me]);
      const t = plan.ability.x != null ? ENG.cell(state, plan.ability.x, plan.ability.y) : null;
      notes.push(`способность «${ab.name}»` + (t ? ` по «${CARD_BY_ID[t.cardId].name}» (${t.x + 1}:${t.y + 1})` : ''));
    }
    if (!notes.length) notes.push('копит ману и плетения');
    return notes;
  }

  const api = { planTurn, evaluate, explainPlan, chooseProphecyIndex, W };
  if (isNode) module.exports = api;
  else root.DOM_AI = api;
})(typeof self !== 'undefined' ? self : this);
