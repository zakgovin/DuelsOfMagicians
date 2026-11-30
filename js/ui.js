// Duels of Magicians — интерфейс v0.2.
// Игрок 0 всегда снизу, игрок 1 — сверху.
(function () {
  'use strict';
  const D = window.DOM_DATA, E = window.DOM_ENGINE, AI = window.DOM_AI;
  const { CARDS, CARD_BY_ID, COMPONENTS, ELEMENTS, PRESET_DECKS, RULES } = D;

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const PLAYER_COLORS = ['#9b7bff', '#f2a93b'];
  const KIND_COLORS = { action: '#ff6b6b', space: '#ffd479', time: '#7fe3d4' };
  const ESS_COLORS = { fire: '#ff8a3d', water: '#4aa8ff', ice: '#bfe8ff', storm: '#ffe066', earth: '#c49a6c' };
  const compColor = (cid) => COMPONENTS[cid].kind === 'essence' ? ESS_COLORS[cid] : KIND_COLORS[COMPONENTS[cid].kind];
  const ACTION_DESC = {
    strike: `урон = мощь × ${RULES.strikeMul}`,
    ward: `щит = мощь, +2 за стихию, Земля ×2; со стихией — ещё и броня ${RULES.armorPerHit} на ${RULES.armorDuration} хода`,
    heal: 'лечит на мощь, +2 за стихию, снимает статусы',
    summon: 'существо со здоровьем мощь + 2, принимает удары на себя',
    insight: 'пепел цели замешивается в её колоду, затем она добирает 1 + мощь/3 плетений (+1 за стихию), рука до 8',
    channel: 'цель восстанавливает мощь + 2 маны (+2 за стихию), не выше стартового запаса',
    none: 'чары: эффекты стихии без урона',
  };
  const ROT_DEG = { 1: 0, 2: 90, 4: 180, 8: 270 };

  // ---------- Хранилище ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* без хранилища тоже работает */ } },
  };

  // ---------- SVG плетения ----------
  function tileSVG(conns, comps, owner, burnt) {
    const col = burnt ? '#4a4560' : owner == null ? '#8d84aa' : PLAYER_COLORS[owner];
    const bg = burnt ? '#141220' : owner == null ? '#221d33' : owner === 0 ? '#211a38' : '#2a2014';
    const ends = { 1: [50, 0], 2: [100, 50], 4: [50, 100], 8: [0, 50] };
    let lines = '';
    for (const b of [1, 2, 4, 8]) if (conns & b) {
      const [x, y] = ends[b];
      lines += `<line x1="50" y1="50" x2="${x}" y2="${y}" stroke="${col}" stroke-width="18"/>`;
      lines += `<line x1="50" y1="50" x2="${x}" y2="${y}" stroke="${burnt ? '#2a2638' : '#fff'}" stroke-opacity=".35" stroke-width="4"/>`;
    }
    const space = comps.find((c) => COMPONENTS[c].kind === 'space');
    const shown = comps.filter((c) => COMPONENTS[c].kind !== 'space');
    const gold = burnt ? '#5a5470' : '#ffd479';
    const head = (deg, small) => `<g transform="rotate(${deg} 50 50)"><polygon points="${small ? '50,4 39,18 61,18' : '50,3 33,24 67,24'}" fill="${gold}" stroke="#0d0b16" stroke-width="2"/></g>`;
    let arrow = '';
    const fd = space ? E.focusDir(conns) : null;
    if (space === 'focus' && fd) arrow = head(ROT_DEG[fd.bit]);
    else if (space === 'fan' && fd) arrow = head(ROT_DEG[fd.bit]) + head(ROT_DEG[fd.bit] - 45, true) + head(ROT_DEG[fd.bit] + 45, true);
    else if (space === 'nova') arrow = [0, 90, 180, 270].map((d) => head(d, true)).join('');
    const ring = shown.length ? compColor(shown[0]) : space ? '#ffd479' : col;
    const ring2 = shown[1] ? compColor(shown[1]) : ring;
    const g = (cid, x, fs) => `<text x="${x}" y="53" font-size="${fs}" fill="${burnt ? '#777' : compColor(cid)}" text-anchor="middle" dominant-baseline="middle">${COMPONENTS[cid].glyph}</text>`;
    let glyphs = '';
    if (shown.length === 1) glyphs = g(shown[0], 50, 26);
    else if (shown.length === 2) glyphs = g(shown[0], 38, 19) + g(shown[1], 63, 19);
    else if (space === 'seek') glyphs = g('seek', 50, 28);
    else if (space) glyphs = `<circle cx="50" cy="50" r="8" fill="${gold}"/>`;
    const r = comps.length ? 25 : 12;
    return `<svg class="tile-svg" viewBox="0 0 100 100" aria-hidden="true" style="${burnt ? 'filter:grayscale(1);opacity:.5' : ''}">
      <rect x="1" y="1" width="98" height="98" rx="8" fill="${bg}"/>
      ${lines}
      <circle cx="50" cy="50" r="${r}" fill="#0d0b16" stroke="${ring}" stroke-width="4"/>
      ${shown[1] ? `<path d="M50 25 A25 25 0 0 1 50 75" fill="none" stroke="${ring2}" stroke-width="4"/>` : ''}
      ${glyphs}${arrow}
    </svg>`;
  }

  function cardDesc(card) {
    if (!card.comps.length) return 'Связующее';
    return card.comps.map((c) => COMPONENTS[c].name).join(' + ');
  }
  // Подробное описание для конструктора и подсказок
  function cardRules(card) {
    if (!card.comps.length) return 'Без компонентов: удлиняет узор и растит его мощь.';
    return card.comps.map((c) => `${COMPONENTS[c].glyph} ${COMPONENTS[c].name} (${D.KIND_NAMES[COMPONENTS[c].kind].toLowerCase()}): ${COMPONENTS[c].desc}`).join('. ') + '.';
  }
  function cardKind(card) {
    if (!card.comps.length) return 'link';
    if (card.comps.length > 1) return 'combo';
    return COMPONENTS[card.comps[0]].kind;
  }
  const popcount = (m) => { let c = 0; while (m) { c += m & 1; m >>= 1; } return c; };

  // ---------- Колоды ----------
  const CLASSES = D.CLASSES;
  const CLASS_IDS = Object.keys(CLASSES);
  const classTitle = (c) => `${CLASSES[c].glyph} ${CLASSES[c].name} · ${CLASSES[c].archetype}`;
  // Колоды класса: готовая + собранные игроком для этого класса
  function decksFor(cls) {
    const out = [];
    if (PRESET_DECKS[cls]) out.push({ key: 'preset:' + cls, cls, name: `Готовая — ${PRESET_DECKS[cls].desc}`, cards: PRESET_DECKS[cls].cards });
    const custom = store.get('dom3_custom_decks', {});
    for (const [k, v] of Object.entries(custom)) {
      if (v.cls !== cls || v.cards.length !== RULES.deckSize) continue;
      if (!v.cards.every((id) => CARD_BY_ID[id] && D.cardAllowed(CARD_BY_ID[id], cls))) continue;
      out.push({ key: 'custom:' + k, cls, name: '★ ' + v.name, cards: v.cards });
    }
    return out;
  }
  function deckFor(cls, key) { const list = decksFor(cls); return list.find((d) => d.key === key) || list[0]; }

  // ---------- Меню ----------
  const setup = Object.assign({
    mode: 'ai', match: 'strict', burn: 'inactive',
    names: ['Маг Аметист', 'Маг Янтарь'], classes: ['keeper', 'pyro'], decks: ['preset:keeper', 'preset:pyro'],
  }, store.get('dom3_setup', {}));

  function bindSeg(id, key) {
    const seg = document.getElementById(id);
    seg.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', b.dataset.v === setup[key]);
      b.onclick = () => { setup[key] = b.dataset.v; seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); refreshMenu(); };
    });
  }
  function fillSelect(sel, items, value) {
    sel.innerHTML = '';
    for (const [v, label] of items) { const o = el('option', null, esc(label)); o.value = v; sel.appendChild(o); }
    sel.value = value;
    if (!sel.value) sel.selectedIndex = 0;
    return sel.value;
  }
  function refreshMenu() {
    $('#label-1').textContent = setup.mode === 'ai' ? 'ИИ · сверху' : 'Игрок 2 · сверху';
    for (const i of [0, 1]) {
      setup.classes[i] = fillSelect($('#class-' + i), CLASS_IDS.map((c) => [c, classTitle(c)]), setup.classes[i]);
      setup.decks[i] = fillSelect($('#deck-' + i), decksFor(setup.classes[i]).map((d) => [d.key, d.name]), setup.decks[i]);
      $('#name-' + i).value = setup.names[i];
      const ab = CLASSES[setup.classes[i]].ability;
      $('#class-' + i).title = `Способность «${ab.name}» (${ab.cost} маны): ${ab.desc}`;
    }
    store.set('dom3_setup', setup);
  }
  function initMenu() {
    bindSeg('opt-mode', 'mode'); bindSeg('opt-match', 'match'); bindSeg('opt-burn', 'burn');
    for (const i of [0, 1]) {
      $('#class-' + i).onchange = (e) => { setup.classes[i] = e.target.value; setup.decks[i] = 'preset:' + e.target.value; refreshMenu(); };
      $('#deck-' + i).onchange = (e) => { setup.decks[i] = e.target.value; store.set('dom3_setup', setup); };
      $('#name-' + i).oninput = (e) => { setup.names[i] = e.target.value || ('Маг ' + (i + 1)); store.set('dom3_setup', setup); };
    }
    document.querySelectorAll('[data-build]').forEach((b) => (b.onclick = () => openBuilder(+b.dataset.build)));
    $('#btn-start').onclick = startGame;
    $('#btn-rules').onclick = showRules;
    refreshMenu();
  }
  function show(id) { document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id)); }

  // ---------- Конструктор колоды ----------
  const builder = { who: 0, cls: 'pyro', counts: {}, filter: 'all' };
  function loadCounts(cards) { builder.counts = {}; for (const id of cards) builder.counts[id] = (builder.counts[id] || 0) + 1; }
  function openBuilder(who) {
    builder.who = who;
    builder.cls = setup.classes[who];
    loadCounts(deckFor(builder.cls, setup.decks[who]).cards);
    const ab = CLASSES[builder.cls].ability;
    $('#builder-who').innerHTML = `${esc(setup.names[who])} — ${classTitle(builder.cls)} <span class="class-hint">способность «${ab.name}» (${ab.cost}✦): ${ab.desc}</span>`;
    const ps = $('#builder-preset');
    ps.innerHTML = '<option value="">Загрузить готовую…</option>';
    for (const d of decksFor(builder.cls)) { const o = el('option', null, esc(d.name)); o.value = d.key; ps.appendChild(o); }
    ps.onchange = () => { if (!ps.value) return; loadCounts(deckFor(builder.cls, ps.value).cards); ps.value = ''; renderBuilder(); };
    document.querySelectorAll('#builder-filters button').forEach((b) => {
      b.onclick = () => { builder.filter = b.dataset.f; document.querySelectorAll('#builder-filters button').forEach((x) => x.classList.toggle('on', x === b)); renderBuilder(); };
    });
    $('#builder-back').onclick = () => show('screen-menu');
    $('#builder-save').onclick = saveBuilder;
    renderBuilder();
    show('screen-builder');
  }
  const builderTotal = () => Object.values(builder.counts).reduce((a, b) => a + b, 0);
  function renderBuilder() {
    const col = $('#collection');
    col.innerHTML = '';
    // сначала классовые плетения, потом нейтральные
    const pool = CARDS.filter((c) => D.cardAllowed(c, builder.cls)).sort((a, b) => (b.classes.length ? 1 : 0) - (a.classes.length ? 1 : 0));
    for (const card of pool) {
      if (builder.filter !== 'all' && cardKind(card) !== builder.filter && !card.comps.some((c) => COMPONENTS[c].kind === builder.filter)) continue;
      const n = builder.counts[card.id] || 0;
      const box = el('div', 'ccard' + (n ? ' in' : ''));
      const tag = card.classes.length ? `<div class="class-hint">${card.classes.map((c) => CLASSES[c].glyph + ' ' + CLASSES[c].name).join(', ')}</div>` : '<div class="class-hint">нейтральное</div>';
      box.innerHTML = `${tileSVG(card.conns, card.comps, null, false)}
        <div class="cname">${card.name}</div>${tag}
        <div class="cdesc">${cardRules(card)}<br>связей: ${popcount(card.conns)} · мана: ${card.cost}</div>`;
      const ctr = el('div', 'counter');
      const minus = el('button', null, '−'), plus = el('button', null, '+'), num = el('span', null, String(n));
      minus.setAttribute('aria-label', 'Убрать ' + card.name); plus.setAttribute('aria-label', 'Добавить ' + card.name);
      minus.onclick = () => { if (n > 0) { builder.counts[card.id] = n - 1; renderBuilder(); } };
      plus.onclick = () => { if (n < RULES.maxCopies && builderTotal() < RULES.deckSize) { builder.counts[card.id] = n + 1; renderBuilder(); } };
      minus.disabled = n === 0;
      plus.disabled = n >= RULES.maxCopies || builderTotal() >= RULES.deckSize;
      ctr.append(minus, num, plus);
      box.appendChild(ctr);
      col.appendChild(box);
    }
    const t = builderTotal();
    const c = $('#builder-count');
    c.textContent = `${t} / ${RULES.deckSize}`;
    c.className = 'pill ' + (t === RULES.deckSize ? 'good' : 'bad');
    $('#builder-save').disabled = t !== RULES.deckSize;
  }
  function saveBuilder() {
    const cards = [];
    for (const [id, n] of Object.entries(builder.counts)) for (let i = 0; i < n; i++) cards.push(id);
    if (cards.length !== RULES.deckSize) return;
    const custom = store.get('dom3_custom_decks', {});
    const key = builder.cls + '-p' + builder.who;
    custom[key] = { cls: builder.cls, name: `${CLASSES[builder.cls].name}: колода ${setup.names[builder.who]}`, cards };
    store.set('dom3_custom_decks', custom);
    setup.decks[builder.who] = 'custom:' + key;
    refreshMenu();
    show('screen-menu');
  }

  // ---------- Игра ----------
  const ui = { state: null, sel: null, rot: 0, hover: null, touchPending: null, revealed: null, aiTimer: null, lastPointer: 'mouse', cells: [] };

  function humanCanAct() {
    const s = ui.state;
    if (!s || s.over) return false;
    return !s.players[s.current].ai && ui.revealed === s.current;
  }
  // Чью руку и чьи зоны показываем
  function viewer() {
    if (setup.mode === 'ai') return 0;
    return ui.revealed != null ? ui.revealed : ui.state.current;
  }

  function startGame() {
    clearTimeout(ui.aiTimer);
    ui.state = E.createGame({
      decks: [deckFor(setup.classes[0], setup.decks[0]).cards, deckFor(setup.classes[1], setup.decks[1]).cards],
      players: [{ name: setup.names[0], cls: setup.classes[0] }, { name: setup.names[1], cls: setup.classes[1], ai: setup.mode === 'ai' }],
      options: { matchMode: setup.match, burnMode: setup.burn },
    });
    ui.sel = null; ui.rot = 0; ui.hover = null; ui.revealed = null;
    buildBoard();
    show('screen-game');
    afterMove(true);
  }

  function buildBoard() {
    const s = ui.state;
    const b = $('#board');
    b.innerHTML = '';
    b.style.setProperty('--cols', s.w);
    b.style.setProperty('--rows', s.h);
    $('#zones').style.setProperty('--rows', s.h);
    ui.cells = [];
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const c = el('div', 'cell');
      c.addEventListener('pointerdown', (e) => { ui.lastPointer = e.pointerType; });
      c.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { ui.hover = [x, y]; renderHover(); } });
      c.addEventListener('click', () => onCellClick(x, y));
      c.addEventListener('contextmenu', (e) => { e.preventDefault(); rotate(); });
      b.appendChild(c);
      ui.cells.push(c);
    }
    b.onpointerleave = () => { if (ui.lastPointer === 'mouse') { ui.hover = null; renderHover(); } };
  }

  function onCellClick(x, y) {
    const t = E.cell(ui.state, x, y);
    if (ui.targeting) {
      // прицел способности: выбрать активное плетение
      if (t && !t.burnt && humanCanAct()) {
        ui.targeting = false;
        if (E.applyMove(ui.state, { type: 'ability', x, y })) { afterMove(); return; }
      }
      flashInfo('<span class="bad">Выберите активное (не выгоревшее) плетение на поле. Esc — отмена.</span>');
      return;
    }
    if (ui.sel == null || !humanCanAct() || t) {
      ui.hover = [x, y]; ui.touchPending = null;
      renderHover();
      return;
    }
    if (ui.lastPointer !== 'mouse' && (!ui.touchPending || ui.touchPending[0] !== x || ui.touchPending[1] !== y)) {
      ui.touchPending = [x, y]; ui.hover = [x, y];
      renderHover();
      return;
    }
    tryPlace(x, y);
  }

  function selectedCard() {
    const s = ui.state;
    if (ui.sel == null) return null;
    const id = s.players[s.current].hand[ui.sel];
    return id ? CARD_BY_ID[id] : null;
  }

  function tryPlace(x, y) {
    const s = ui.state;
    const card = selectedCard();
    if (!card) return;
    const cost = E.placeCost(s, s.current, card.id, y);
    if (!E.canAfford(s.players[s.current], cost.total)) { flashInfo(`<span class="bad">Не хватает ни маны, ни здоровья: нужно ${cost.total}.</span>`); return; }
    if (!E.applyMove(s, { type: 'place', handIndex: ui.sel, x, y, rot: ui.rot })) {
      flashInfo('<span class="bad">Сюда это плетение не встаёт: стороны не совпадают с соседями. Поверните его (R).</span>');
      return;
    }
    ui.sel = null; ui.touchPending = null;
    afterMove();
  }

  function rotate() {
    if (ui.sel == null) return;
    ui.rot = (ui.rot + 1) % 4;
    renderHand(); renderHover();
  }

  function afterMove(initial) {
    const s = ui.state;
    renderAll();
    for (const c of s.lastCast) {
      for (const [x, y] of c.cells.concat(...c.beams)) {
        const node = ui.cells[y * s.w + x];
        node.classList.remove('flash'); void node.offsetWidth; node.classList.add('flash');
      }
    }
    if (s.over) { setTimeout(showGameOver, s.lastCast.length ? 900 : 200); return; }
    const p = s.players[s.current];
    if (p.ai) {
      ui.aiTimer = setTimeout(() => {
        E.applyMove(s, AI.chooseMove(s, { noise: 0.2 }));
        afterMove();
      }, s.lastCast.length ? 1200 : 600);
    } else if (setup.mode === 'hotseat' && ui.revealed !== s.current) {
      ui.revealed = null;
      renderAll();
      showHandover(initial);
    } else {
      ui.revealed = s.current;
      renderAll();
    }
  }

  // ---------- Что сейчас под курсором ----------
  // Возвращает { recipe, forecast, group, extra } для подсветки и пояснения
  function hoverModel() {
    const s = ui.state;
    if (!s || !ui.hover) return null;
    const key = [ui.hover, ui.sel, ui.rot, s.nextTileId, s.current, s.log.length, ui.revealed].join('|');
    if (ui._hmKey !== key) { ui._hmKey = key; ui._hm = computeHoverModel(s); }
    return ui._hm;
  }
  function computeHoverModel(s) {
    const [x, y] = ui.hover;
    const t = E.cell(s, x, y);
    if (t && !t.burnt) {
      const g = E.groupOf(s, t);
      const fc = E.forecast(s, g);
      return { kind: 'tile', tile: t, group: g.map((q) => [q.x, q.y]), recipe: fc.r, forecast: fc, open: E.openEnds(s, g).length };
    }
    if (t) return { kind: 'burnt', tile: t };
    const card = selectedCard();
    if (card && humanCanAct()) {
      const pv = E.previewPlacement(s, ui.sel, x, y, ui.rot);
      if (!pv) return null;
      if (!pv.legal) return { kind: 'ghost', pv, card };
      const fc = pv.casts[0] || pv.ifClosed;
      return { kind: 'ghost', pv, card, group: pv.group, recipe: fc.r, forecast: fc, closes: pv.casts.length > 0, open: pv.openEnds };
    }
    return { kind: 'empty' };
  }

  function beamClass(r) {
    if (r.kind !== 'spell') return 'neutral';
    return r.action && r.action !== 'strike' ? 'benef' : '';
  }

  // ---------- Рендер ----------
  function renderHover() { renderBoard(); renderMages(); renderInfo(); }
  function renderAll() { renderTurn(); renderMages(); renderZones(); renderBoard(); renderHand(); renderLog(); renderInfo(); }

  function renderTurn() {
    const s = ui.state;
    const p = s.players[s.current];
    $('#turn-label').innerHTML = s.over ? 'Дуэль окончена' :
      `<span class="dot" style="background:${PLAYER_COLORS[s.current]}"></span>Раунд ${s.turn} · ходит ${esc(p.name)}${p.ai ? ' (думает…)' : ''}`;
  }

  function mageHTML(i, hm) {
    const s = ui.state;
    const m = s.players[i];
    const st = Object.entries(m.statuses).map(([k, v]) => `<span class="status ${k}">${E.STATUS_NAMES[k]}${k !== 'statue' ? ' ' + v : ''}</span>`).join('');
    let cr = '';
    if (m.creature) {
      const c = m.creature;
      const cst = Object.entries(c.statuses).map(([k, v]) => `<span class="status ${k}">${E.STATUS_NAMES[k]} ${v}</span>`).join('');
      cr = `<span class="creature" title="${esc(E.CREATURES[c.kind].ability)}">${c.glyph} ${c.name} ${c.hp}/${c.maxHp} ${cst}</span>`;
    }
    return `
      <div class="mname"><span style="color:${PLAYER_COLORS[i]}">${esc(m.name)}</span><small>${m.cls ? CLASSES[m.cls].glyph + ' ' + CLASSES[m.cls].name + ' · ' : ''}${i === 1 ? 'сверху' : 'снизу'}${m.ai ? ' · ИИ' : ''}</small></div>
      <div class="mstat">♥ <div class="barv hp"><i style="width:${Math.max(0, m.hp) / RULES.maxHp * 100}%"></i></div><b>${m.hp}</b></div>
      <div class="mstat">✦ <div class="barv mana"><i style="width:${Math.min(100, m.mana / RULES.startMana * 100)}%"></i></div><b>${m.mana}</b></div>
      <div class="mstat">⛨ <b>${m.shield}</b></div>
      <div class="mstat">рука <b>${m.hand.length}</b></div>
      <div class="mstat">колода <b>${m.deck.length}</b></div>
      ${cr}
      <div class="statuses">${st}</div>`;
  }

  function renderMages() {
    const s = ui.state;
    const hm = hoverModel();
    const marks = [null, null];
    if (hm && hm.recipe && hm.recipe.kind === 'spell') {
      for (const b of hm.recipe.beams) if (b.target != null) marks[b.target] = beamClass(hm.recipe) === 'benef' ? 'benef' : 'harm';
    }
    for (const [id, i] of [['#mage-top', 1], ['#mage-bottom', 0]]) {
      const box = $(id);
      box.className = `mage-strip p${i}` + (s.current === i && !s.over ? ' active' : '') + (marks[i] ? ' ' + marks[i] : '');
      box.innerHTML = mageHTML(i, hm);
    }
  }

  function renderZones() {
    const s = ui.state;
    const v = viewer();
    const z = $('#zones');
    z.innerHTML = '';
    for (let y = 0; y < s.h; y++) {
      const c = E.zoneSurcharge(s, v, y);
      const span = el('span', 'z' + c, c ? '+' + c : '0');
      span.title = c ? `Доплата за дальность: +${c} маны` : 'Своя зона: без доплаты';
      z.appendChild(span);
    }
  }

  function legalSet() {
    const s = ui.state;
    const card = selectedCard();
    const set = new Set();
    if (!card || !humanCanAct()) return set;
    const conns = E.rotateMask(card.conns, ui.rot);
    for (let y = 0; y < s.h; y++) {
      if (!E.canAfford(s.players[s.current], E.placeCost(s, s.current, card.id, y).total)) continue;
      for (let x = 0; x < s.w; x++) if (E.canPlace(s, x, y, conns)) set.add(y * s.w + x);
    }
    return set;
  }

  function renderBoard() {
    const s = ui.state;
    if (!s) return;
    const legal = legalSet();
    const openSet = new Set();
    for (const g of E.activeGroups(s)) for (const e of E.openEnds(s, g)) openSet.add(e.y * s.w + e.x);
    const hm = hoverModel();
    const inGroup = new Set(), path = new Map();
    let pathCls = '';
    if (hm && hm.group) {
      for (const [x, y] of hm.group) inGroup.add(y * s.w + x);
      if (hm.recipe && hm.recipe.kind === 'spell') {
        pathCls = beamClass(hm.recipe);
        const own = new Set(hm.group.map(([x, y]) => y * s.w + x));
        for (const b of hm.recipe.beams) {
          let budget = hm.recipe.element === 'fire+storm+water' ? Infinity : Math.floor(hm.recipe.beamPower * RULES.extinguishShare);
          for (const [x, y] of b.cells) {
            const i = y * s.w + x;
            const t = s.board[i];
            let destroys = false;
            if (t && !t.burnt && !own.has(i) && budget > 0) { destroys = true; budget--; }
            const prev = path.get(i);
            path.set(i, { arrow: prev ? prev.arrow : b.dir.arrow, destroys: destroys || (prev && prev.destroys) });
          }
        }
      }
    }
    const card = selectedCard();
    const v = viewer();
    for (let i = 0; i < ui.cells.length; i++) {
      const node = ui.cells[i];
      const t = s.board[i];
      const x = i % s.w, y = Math.floor(i / s.w);
      const isHover = ui.hover && ui.hover[0] === x && ui.hover[1] === y;
      const zc = E.zoneSurcharge(s, v, y);
      let cls = 'cell' + (zc ? ' z' + zc : '');
      let html = '';
      if (t) {
        html = tileSVG(t.conns, CARD_BY_ID[t.cardId].comps, t.owner, t.burnt);
        if (t.charge) html += `<span class="charge" title="Отсроченное заклинание">⏳${Math.max(0, t.charge.fireTurn - s.turn)}</span>`;
      }
      else {
        if (legal.has(i)) cls += ' legal';
        if (openSet.has(i)) cls += ' open-end';
        if (isHover && card && humanCanAct()) {
          html = tileSVG(E.rotateMask(card.conns, ui.rot), card.comps, s.current, false);
          cls += ' ghost ' + (legal.has(i) ? 'ok' : 'bad');
        }
      }
      if (inGroup.has(i)) cls += ' ingroup';
      if (ui.targeting && t && !t.burnt) cls += ' target';
      const p = path.get(i);
      if (p) { cls += ' path' + (pathCls ? ' ' + pathCls : '') + (p.destroys ? ' destroy' : ''); html += `<span class="beam">${p.arrow}</span>`; }
      const flash = node.classList.contains('flash');
      node.className = cls + (flash ? ' flash' : '');
      if (node._html !== html) { node.innerHTML = html; node._html = html; }
    }
  }

  function renderHand() {
    const s = ui.state;
    const h = $('#hand');
    h.innerHTML = '';
    const vi = viewer();
    const p = s.players[vi];
    const hidden = setup.mode === 'hotseat' && ui.revealed == null;
    p.hand.forEach((id, i) => {
      const card = CARD_BY_ID[id];
      const box = el('div', 'hcard');
      if (hidden) { box.classList.add('hidden-card'); box.innerHTML = '<div style="height:58px"></div><div class="cname">?</div>'; h.appendChild(box); return; }
      const mine = vi === s.current && humanCanAct();
      if (ui.sel === i && mine) box.classList.add('sel');
      if (!E.canAfford(p, card.cost) || !mine) box.classList.add('dim');
      const rot = ui.sel === i ? ui.rot : defaultRotation(card, vi);
      box.innerHTML = `<span class="cost">${card.cost}✦</span>${tileSVG(E.rotateMask(card.conns, rot), card.comps, vi, false)}<div class="cname">${card.name}</div><div class="small-muted">${cardDesc(card)}</div>`;
      box.title = `${card.name}. ${cardRules(card)} Базовая стоимость ${card.cost} (+ доплата за дальность).`;
      box.onclick = () => {
        if (!mine) return;
        if (ui.sel === i) rotate();
        else { ui.sel = i; ui.targeting = false; ui.rot = defaultRotation(card); ui.touchPending = null; renderHand(); renderHover(); }
      };
      h.appendChild(box);
    });
    const can = humanCanAct();
    $('#btn-rotate').disabled = !can || ui.sel == null;
    $('#btn-pass').disabled = !can;
    // способность класса
    const me = s.players[vi];
    const ab = E.abilityOf(me);
    const btn = $('#btn-ability');
    btn.hidden = !ab;
    if (ab) {
      btn.textContent = `${CLASSES[me.cls].glyph} ${ab.name} · ${ab.cost}✦`;
      btn.title = `${ab.name} (${ab.cost} маны, раз за ход, ход не заканчивает): ${ab.desc}`;
      btn.disabled = !(vi === s.current && can && E.canUseAbility(s, vi));
      btn.classList.toggle('on', !!ui.targeting);
    }
  }

  // Фокус по умолчанию смотрит на противника
  function defaultRotation(card, who) {
    if (!card.comps.includes('focus') && !card.comps.includes('fan')) return 0;
    const want = (who != null ? who : ui.state.current) === 0 ? 1 : 4; // нижний стреляет вверх, верхний — вниз
    for (let r = 0; r < 4; r++) { const d = E.focusDir(E.rotateMask(card.conns, r)); if (d && d.bit === want) return r; }
    return 0;
  }

  function renderLog() {
    const s = ui.state;
    const box = $('#log');
    box.innerHTML = s.log.slice(-120).map((l) => `<div class="${l.kind}">${esc(l.text)}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  let infoFlash = null;
  function flashInfo(html) { infoFlash = html; renderInfo(); setTimeout(() => { infoFlash = null; renderInfo(); }, 2000); }

  // Состав узора → итог
  function recipeHTML(r) {
    const parts = [];
    for (const a of r.actionIds) parts.push(`${COMPONENTS[a].glyph} ${COMPONENTS[a].name}${r.actions[a] > 1 ? ' ×' + r.actions[a] : ''}`);
    for (const e of Object.keys(r.rawEssences).sort()) parts.push(`${COMPONENTS[e].glyph} ${COMPONENTS[e].name}${r.rawEssences[e] > 1 ? ' ×' + r.rawEssences[e] : ''}`);
    for (const nz of r.neutralized) parts.push(`<span class="bad">${COMPONENTS[nz.a].glyph}↔${COMPONENTS[nz.b].glyph} гасят друг друга${nz.n > 1 ? ' ×' + nz.n : ''}</span>`);
    const SPACE_TXT = { focus: 'фокус', fan: 'веер', nova: 'звезда', seek: 'гончая' };
    for (const sp of r.spaceIds) {
      const arrows = r.beams.filter((b) => b.comp === sp).map((b) => b.dir.arrow).join('');
      parts.push(`${COMPONENTS[sp].glyph} ${SPACE_TXT[sp]} ${arrows}${sp === 'seek' ? ' (в противника замкнувшего)' : ''}`);
    }
    for (const t of r.timeIds) parts.push(`${COMPONENTS[t].glyph} ${COMPONENTS[t].name.toLowerCase()}`);
    const comp = parts.join(' · ') || 'пустые связующие';
    let result;
    if (r.kind === 'unstable') result = `<span class="bad">Нестабильно (${r.reason}): при замыкании взорвётся и снесёт плетения вокруг.</span>`;
    else if (r.kind === 'fizzle') result = `<span class="bad">Рассеется: ${r.reason}.</span>`;
    else {
      const el = ELEMENTS[r.element];
      const act = ACTION_DESC[r.action || 'none'];
      const elDesc = r.element === 'pure' ? '' : ` · ${el.name}: ${el.desc}`;
      result = `<span class="spell">«${esc(r.name)}»</span> — ${act}${r.action === 'strike' || !r.action ? elDesc : ''}`;
      if (r.beams.length > 1) result += ` · мощь делится на ${r.beams.length} луча`;
      if (r.delay) result += ` · <b>сработает через ${RULES.delayRounds} раунда</b>, мощь ×${RULES.delayPowerMul}`;
      if (r.past) result += ` · цель сначала откатится на ${RULES.pastRounds} раунда назад`;
    }
    const pw = r.effP !== r.P ? `${r.effP} (с отсрочкой)` : r.P;
    return `<span class="recipe">${comp}</span> → ${result}<br>Узор: ${r.S} плет., мощь <b>${pw}</b>${r.beams.length > 1 ? ` (по ${r.beamPower} на луч)` : ''}. Луч гасит до ${r.element === 'fire+storm+water' ? 'всех' : Math.floor(r.beamPower * RULES.extinguishShare)} плетений на пути.`;
  }

  function renderInfo() {
    const s = ui.state;
    const box = $('#info');
    if (!s) return;
    if (infoFlash) { box.innerHTML = infoFlash; return; }
    if (ui.targeting) {
      const ab = E.abilityOf(s.players[s.current]);
      box.innerHTML = `<span class="spell">«${ab.name}»</span>: щёлкните активное плетение на поле, чтобы погасить его (${ab.cost} маны). Esc или кнопка способности — отмена.`;
      return;
    }
    const hm = hoverModel();
    const card = selectedCard();
    if (hm && hm.kind === 'burnt') {
      box.innerHTML = `Выгоревшее плетение «${CARD_BY_ID[hm.tile.cardId].name}». Связи, упёршиеся в него, закрыты.`;
      return;
    }
    if (hm && hm.kind === 'tile') {
      const c = CARD_BY_ID[hm.tile.cardId];
      const when = hm.tile.charge ? `Заряжен, сработает в начале раунда ${hm.tile.charge.fireTurn}` : hm.open ? `Если замкнуть сейчас (осталось связей: <b>${hm.open}</b>)` : 'Сработает';
      box.innerHTML = `«${c.name}» (${esc(s.players[hm.tile.owner].name)}).<br>${recipeHTML(hm.recipe)}<br>${when}: <b>${esc(hm.forecast.parts.join('; '))}</b>`;
      return;
    }
    if (hm && hm.kind === 'ghost') {
      const pv = hm.pv;
      const c = pv.cost;
      const costTxt = `Стоимость: ${c.base}` + (c.zone ? ` + ${c.zone} за дальность` : '') + (c.mire ? ' + 1 вязкость' : '') + (c.blind ? ' + 2 ослепление' : '') + ` = <b>${c.total}</b> маны`;
      if (!pv.legal) { box.innerHTML = `<span class="bad">Нельзя: стороны не совпадают с соседними плетениями.</span> Поверните плетение (R). ${costTxt}.`; return; }
      const payTxt = !pv.affordable ? ' <span class="bad">(не хватает ни маны, ни здоровья)</span>' : pv.split.hp ? ` <span class="bad">— маны мало: ${pv.split.mana} маной и ${pv.split.hp} здоровьем</span>` : '';
      let txt = `«${hm.card.name}» — ${costTxt}${payTxt}.<br>${recipeHTML(hm.recipe)}<br>`;
      txt += hm.closes ? `<span class="ok">✦ Замкнёт узор:</span> <b>${esc(hm.forecast.parts.join('; '))}</b>` :
        `Открытых связей останется: <b>${hm.open}</b>. Если замкнуть сейчас: ${esc(hm.forecast.parts.join('; '))}`;
      if (ui.lastPointer !== 'mouse') txt += '<br><i>Коснитесь ещё раз, чтобы сплести.</i>';
      box.innerHTML = txt;
      return;
    }
    if (hm && hm.kind === 'empty' && ui.hover) {
      const z = E.zoneSurcharge(s, viewer(), ui.hover[1]);
      box.innerHTML = (z ? `Доплата за дальность в этом ряду: <b>+${z}</b> маны за плетение.` : 'Ваша зона: без доплаты.') + ' Наведите на плетение, чтобы увидеть узор и траекторию.';
      return;
    }
    if (card && humanCanAct()) { box.innerHTML = `Выбрано «${card.name}» (${cardDesc(card)}). Наведите на клетку; R или правый клик — повернуть.`; return; }
    if (humanCanAct()) { box.innerHTML = 'Выберите плетение в руке. Наведите на плетение на поле — покажу узор, траекторию и итог.'; return; }
    box.innerHTML = s.over ? esc(s.endReason) : 'Ход противника…';
  }

  // ---------- Оверлеи ----------
  function overlay(html, actions) {
    const o = $('#overlay'), c = $('#overlay-card');
    c.innerHTML = html;
    const row = el('div', 'actions');
    for (const [label, cls, fn] of actions) { const b = el('button', cls, label); b.onclick = () => { o.classList.add('hidden'); fn && fn(); }; row.appendChild(b); }
    c.appendChild(row);
    o.classList.remove('hidden');
  }
  function showHandover() {
    const s = ui.state;
    const p = s.players[s.current];
    overlay(`<h2 style="color:${PLAYER_COLORS[s.current]}">Ход: ${esc(p.name)} (${s.current === 1 ? 'сверху' : 'снизу'})</h2><p>Передайте устройство. Рука противника скрыта.</p>`,
      [['Я готов', 'primary', () => { ui.revealed = s.current; renderAll(); }]]);
  }
  function showGameOver() {
    const s = ui.state;
    const title = s.winner === 'draw' ? 'Ничья' : `Победа: ${esc(s.players[s.winner].name)}`;
    overlay(`<h2>${title}</h2><p>${esc(s.endReason)}</p><p class="small-muted">Раундов: ${s.turn}. Здоровье: ${s.players.map((m) => esc(m.name) + ' ' + m.hp).join(' · ')}</p>`,
      [['Реванш', 'primary', startGame], ['В меню', 'ghost', () => show('screen-menu')], ['Посмотреть поле', 'ghost', null]]);
  }
  function showRules() {
    const row = ([k, v]) => `<tr><td>${k.split('+').map((e) => COMPONENTS[e].glyph).join(' + ')} ${v.name}</td><td>${v.desc}</td></tr>`;
    const triples = Object.entries(ELEMENTS).filter(([k]) => k.split('+').length === 3).map(row).join('');
    const combos = Object.entries(ELEMENTS).filter(([k]) => k.split('+').length === 2)
      .map(([k, v]) => `<tr><td>${k.split('+').map((e) => COMPONENTS[e].glyph).join(' + ')} ${v.name}</td><td>${v.desc}</td></tr>`).join('');
    const singles = ['fire', 'water', 'ice', 'storm', 'earth'].map((k) => `<tr><td>${COMPONENTS[k].glyph} ${ELEMENTS[k].name}</td><td>${ELEMENTS[k].desc}</td></tr>`).join('');
    overlay(`<div class="rules">
      <h2>Правила</h2>
      <p>Вы снизу, противник сверху. Поле ${RULES.height}×${RULES.width} (по вертикали × по горизонтали). По очереди выкладывайте <b>плетения</b> из руки. Плетения, соединённые совпадающими связями, образуют <b>узор</b>. Когда у узора не остаётся связей в пустые клетки, он срабатывает. Край поля и выгоревшие плетения закрывают связи.</p>
      <h3>Пространство — куда летит</h3>
      <p>Направление задают концевые плетения Пространства. <b>➤ Фокус</b> — один луч по стрелке. <b>⋔ Веер</b> — по стрелке и две диагонали. <b>✳ Звезда</b> — во все четыре стороны (и в себя тоже). <b>◎ Гончая</b> — в противника того, кто замкнул узор. Луч ушёл за верхний край — попал в верхнего мага, за нижний — в нижнего, вбок — мимо. Кто сплёл узор, не важно: важно направление. Без Пространства узор рассеивается. Мощь делится поровну между всеми лучами.</p>
      <p>Луч проходит сквозь плетения и <b>гасит</b> их — до стольких, какова его мощь, начиная с ближних. Погашенные плетения выгорают и становятся неактивными. Если из-за этого чужой узор лишился последних открытых связей, он срабатывает — <b>цепная реакция</b>.</p>
      <h3>Время — когда сработает</h3>
      <p>Без Времени — сразу. <b>⏳ Отсрочка</b>: узор заряжается и срабатывает в начале хода замкнувшего через ${RULES.delayRounds} раунда, с мощью ×${RULES.delayPowerMul}; если за это время луч погасит любое его плетение — заклинание развеется. <b>⟲ Откат</b> (экспериментально): цель сначала возвращается в состояние ${RULES.pastRounds} раунда назад — здоровье, щит, статусы, — а потом получает эффект. Отсрочка и Откат сочетаются: отсроченный откат вернёт цель в момент, когда узор был замкнут.</p>
      <h3>Что делает заклинание</h3>
      <p>Одно действие задаёт форму: ⚔ Удар, ⛨ Щит, ✚ Исцеление, ♞ Призыв, ◈ Прозрение (добор плетений), ✺ Подпитка (восстановление маны). Как и всё остальное, они действуют на того, в кого попал луч — направляйте их в себя. Без действия — чары (только эффект стихии). Сущности сплавляются в одну стихию. <b>Два разных действия</b> в узоре — он нестабилен и взорвётся при замыкании, снеся плетения вокруг. Так ломают чужие узоры.</p>
      <p>Мощь зависит от размера узора: 1→1, 2→2, 3→4, 4→6, 5→8, дальше +1. Узор из одного плетения не накладывает статусов.</p>
      <h3>Стихии</h3>
      <table>${singles}</table>
      <h3>Сплавы двух стихий</h3>
      <table>${combos}</table>
      <h3>Сплавы трёх стихий</h3>
      <table>${triples}</table>
      <h3>Противоположности</h3>
      <p><b>🔥 Огонь ↔ ❄ Лёд</b> и <b>⚡ Молния ↔ ⛰ Земля</b> гасят друг друга попарно: два Огня и один Лёд дают один Огонь. Вода нейтральна и сочетается со всеми. Встроить противоположную стихию в чужой узор — способ его ослабить.</p>
      <h3>Мана и дальность</h3>
      <p>Ближние 3 ряда — без доплаты, каждый следующий ряд дороже на 1 маны: +1, +2 … до +6 у края противника. Строить у себя дёшево, ломать чужое дорого. В начале каждого своего хода маг восстанавливает ${RULES.manaPerTurn} маны (не выше ${RULES.startMana}). Если маны не хватает, недостающее платится здоровьем 1:1 — но не ниже 1 здоровья. Сбрасывать плетения нельзя: если ходить нечем — пас.</p>
      <h3>Броня и пепел</h3>
      <p><b>Броня</b> (Щит со стихией): каждый удар по магу слабее на ${RULES.armorPerHit}, горение не действует, ${RULES.armorDuration} хода. Сильна против частых мелких ударов. Лёд, Время (Отсрочка, Откат) и удар мощностью ${RULES.armorBreakPower}+ раскалывают броню. <b>Пепел</b>: выгоревшие и разрушенные плетения уходят в пепел владельца; Прозрение замешивает пепел обратно в колоду — контроль, который добирает, не истощается.</p>
      <h3>Классы</h3>
      <p>Маг выбирает класс. В колоду можно брать плетения своего класса и нейтральные. Способность класса — раз за свой ход, за ману, ход не заканчивает (кнопка рядом с «Пас»).</p>
      <table>${CLASS_IDS.map((c) => `<tr><td>${classTitle(c)}</td><td>«${CLASSES[c].ability.name}» (${CLASSES[c].ability.cost}✦): ${CLASSES[c].ability.desc}</td></tr>`).join('')}</table>
      <h3>Стратегии</h3>
      <p><b>Агро</b> — дешёвые узоры из 2–3 плетений (Огненный дротик, Искра), жалящие существа и Гончая: успеть раньше, чем противник соберёт большое. <b>Контроль</b> — гасить чужие узоры лучами, гасить стихии противоположными, замораживать, добирать плетения и восполнять ману, а побеждать поздно и крупно. <b>Баланс</b> — существа, щиты, лечение и крепкие удары средней дальности. Готовые колоды в меню подписаны стратегией.</p>
      <h3>Конец</h3>
      <p>Победа — здоровье противника 0 или ледяная статуя. Ничья — поле заполнено, мана и плетения иссякли у обоих, два паса подряд.</p>
      <h3>Управление</h3>
      <p>Клик по плетению в руке — выбрать, повторный клик / R / правый клик — повернуть. Фокус сразу смотрит на противника. 1–5 — выбор карты, Esc — отмена. Наведите на плетение на поле, чтобы увидеть узор, траекторию и итог. На тач-экране: касание — предпросмотр, второе касание — сплести.</p>
    </div>`, [['Понятно', 'primary', null]]);
  }

  // ---------- Кнопки ----------
  function initGameControls() {
    $('#btn-rotate').onclick = rotate;
    $('#btn-ability').onclick = () => {
      if (!humanCanAct()) return;
      const ab = E.abilityOf(ui.state.players[ui.state.current]);
      if (ab && ab.target === 'tile') {
        ui.targeting = !ui.targeting;
        ui.sel = null;
        renderHand(); renderHover();
        return;
      }
      if (E.applyMove(ui.state, { type: 'ability' })) afterMove();
    };
    $('#btn-pass').onclick = () => {
      if (!humanCanAct()) return;
      E.applyMove(ui.state, { type: 'pass' });
      ui.sel = null; afterMove();
    };
    $('#btn-menu').onclick = () => overlay('<h2>Меню</h2><p>Выйти из дуэли? Текущая партия будет потеряна.</p>', [
      ['Выйти', 'primary', () => { clearTimeout(ui.aiTimer); show('screen-menu'); }], ['Продолжить', 'ghost', null]]);
    $('#btn-help').onclick = showRules;
    document.addEventListener('keydown', (e) => {
      if (!$('#screen-game').classList.contains('active') || !$('#overlay').classList.contains('hidden')) return;
      if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') rotate();
      else if (e.key === 'Escape') { ui.sel = null; ui.targeting = false; renderHand(); renderHover(); }
      else if (/^[1-5]$/.test(e.key) && humanCanAct()) {
        const i = +e.key - 1;
        const hand = ui.state.players[ui.state.current].hand;
        if (i < hand.length) { ui.sel = i; ui.rot = defaultRotation(CARD_BY_ID[hand[i]]); renderHand(); renderHover(); }
      }
    });
  }

  initMenu();
  initGameControls();
  window.DOM_UI = { ui, renderAll }; // для отладки и автотестов интерфейса
})();
