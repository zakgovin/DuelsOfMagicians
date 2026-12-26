// Duels of Magicians — интерфейс v2.
// Игрок слева, ИИ справа. Плетения кладутся без поворота; узор — соседние плетения; Фокус запускает.
(function () {
  'use strict';
  const D = window.DOM_DATA, E = window.DOM_ENGINE, AI = window.DOM_AI;
  const { CARDS, CARD_BY_ID, COMPONENTS, PRESET_GRIMOIRES, RULES, CLASSES } = D;

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const PLAYER_COLORS = ['#9b7bff', '#f2a93b'];
  const KIND_COLORS = { action: '#ff6b6b', element: '#7fc8ff', modifier: '#ffd479', focus: '#ffd479' };
  const compColor = (cid) => KIND_COLORS[COMPONENTS[cid].kind];
  const NAMES = ['Игрок', 'ИИ'];
  const CLASS_IDS = Object.keys(CLASSES);

  // ---------- Хранилище ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* без хранилища тоже работает */ } },
  };

  // ---------- Плетение: квадрат со значками компонентов ----------
  function tileSVG(comps, owner, burnt) {
    const col = burnt ? '#4a4560' : owner == null ? '#8d84aa' : PLAYER_COLORS[owner];
    const bg = burnt ? '#141220' : owner == null ? '#221d33' : owner === 0 ? '#211a38' : '#2a2014';
    const glyph = (cid) => COMPONENTS[cid].glyph;
    const fill = (cid) => (burnt ? '#777' : compColor(cid));
    let g;
    if (!comps.length) g = `<circle cx="50" cy="50" r="9" fill="${col}"/>`;
    else if (comps.length === 1) g = `<text x="50" y="56" font-size="38" text-anchor="middle" dominant-baseline="middle" fill="${fill(comps[0])}">${glyph(comps[0])}</text>`;
    else g = comps.slice(0, 2).map((c, i) => `<text x="${i ? 68 : 32}" y="56" font-size="28" text-anchor="middle" dominant-baseline="middle" fill="${fill(c)}">${glyph(c)}</text>`).join('');
    return `<svg class="tile-svg" viewBox="0 0 100 100" aria-hidden="true" style="${burnt ? 'filter:grayscale(1);opacity:.5' : ''}">
      <rect x="4" y="4" width="92" height="92" rx="14" fill="${bg}" stroke="${col}" stroke-width="5"/>${g}</svg>`;
  }
  const cardDesc = (card) => (card.comps.length ? card.comps.map((c) => COMPONENTS[c].name).join(' + ') : 'Связующее');
  function cardRules(card) {
    if (!card.comps.length) return 'Без компонентов: растит узор (и его мощь), соединяет плетения.';
    return card.comps.map((c) => `${COMPONENTS[c].glyph} ${COMPONENTS[c].name}${COMPONENTS[c].param ? ` (${COMPONENTS[c].param} ${COMPONENTS[c].dir})` : ''}: ${COMPONENTS[c].desc}`).join('. ') + '.';
  }
  const cardKind = (card) => (!card.comps.length ? 'link' : card.comps.length > 1 ? 'combo' : COMPONENTS[card.comps[0]].kind);

  // ---------- Гримуары ----------
  const classTitle = (c) => `${CLASSES[c].glyph} ${CLASSES[c].name} (${CLASSES[c].school})`;
  const classHint = (c) => { const k = CLASSES[c], ab = k.ability; return `${k.school}: ${k.desc}. Способность «${ab.name}» (${ab.cost}✦): ${ab.desc}`; };
  function decksFor(cls) {
    const out = [];
    for (const g of Object.values(PRESET_GRIMOIRES)) if (g.cls === cls) out.push({ key: 'preset:' + g.key, cls, name: `Готовый, ${g.archetype.toLowerCase()}: ${g.desc}`, ids: g.ids });
    const custom = store.get('dom4_custom_grimoires', {});
    for (const [k, v] of Object.entries(custom)) {
      if (v.cls !== cls || !Array.isArray(v.ids) || D.grimoireError(v.ids, cls)) continue;
      out.push({ key: 'custom:' + k, cls, name: '★ ' + v.name, ids: v.ids });
    }
    return out;
  }
  function deckFor(cls, key) { const list = decksFor(cls); return list.find((d) => d.key === key) || list.find((d) => d.key === 'preset:' + D.defaultGrimoire(cls)) || list[0]; }

  // ---------- Меню ----------
  const saved = store.get('dom4_setup', {});
  const setup = {
    classes: Array.isArray(saved.classes) && saved.classes.every((c) => CLASSES[c]) ? saved.classes : [CLASS_IDS[0], CLASS_IDS[0]],
    decks: Array.isArray(saved.decks) ? saved.decks : [],
    openGrimoire: saved.openGrimoire !== false,
  };
  for (const i of [0, 1]) if (!setup.decks[i] || !decksFor(setup.classes[i]).some((d) => d.key === setup.decks[i])) setup.decks[i] = 'preset:' + D.defaultGrimoire(setup.classes[i]);
  function fillSelect(sel, items, value) {
    sel.innerHTML = '';
    for (const [v, label] of items) { const o = el('option', null, esc(label)); o.value = v; sel.appendChild(o); }
    sel.value = value;
    if (!sel.value) sel.selectedIndex = 0;
    return sel.value;
  }
  function refreshMenu() {
    for (const i of [0, 1]) {
      setup.classes[i] = fillSelect($('#class-' + i), CLASS_IDS.map((c) => [c, classTitle(c)]), setup.classes[i]);
      setup.decks[i] = fillSelect($('#deck-' + i), decksFor(setup.classes[i]).map((d) => [d.key, d.name]), setup.decks[i]);
      $('#class-hint-' + i).textContent = classHint(setup.classes[i]);
    }
    store.set('dom4_setup', setup);
  }
  function initMenu() {
    for (const i of [0, 1]) {
      $('#class-' + i).onchange = (e) => { setup.classes[i] = e.target.value; setup.decks[i] = 'preset:' + D.defaultGrimoire(e.target.value); refreshMenu(); };
      $('#deck-' + i).onchange = (e) => { setup.decks[i] = e.target.value; store.set('dom4_setup', setup); };
    }
    document.querySelectorAll('#opt-grimoire button').forEach((b) => {
      b.classList.toggle('on', (b.dataset.v === 'open') === setup.openGrimoire);
      b.onclick = () => { setup.openGrimoire = b.dataset.v === 'open'; document.querySelectorAll('#opt-grimoire button').forEach((x) => x.classList.toggle('on', x === b)); store.set('dom4_setup', setup); };
    });
    document.querySelectorAll('[data-build]').forEach((b) => (b.onclick = () => openBuilder(+b.dataset.build)));
    $('#btn-start').onclick = startGame;
    $('#btn-rules').onclick = showRules;
    refreshMenu();
  }
  function show(id) { document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id)); }

  // ---------- Конструктор гримуара ----------
  const builder = { who: 0, cls: CLASS_IDS[0], ids: [], filter: 'all' };
  function openBuilder(who) {
    builder.who = who;
    builder.cls = setup.classes[who];
    builder.ids = deckFor(builder.cls, setup.decks[who]).ids.slice();
    $('#builder-who').innerHTML = `${NAMES[who]} — ${classTitle(builder.cls)} <span class="class-hint">Фокус и Нить есть всегда. Вид плетения стоит в нитях столько, сколько его мана.</span>`;
    const ps = $('#builder-preset');
    ps.innerHTML = '<option value="">Загрузить готовый…</option>';
    for (const d of decksFor(builder.cls)) { const o = el('option', null, esc(d.name)); o.value = d.key; ps.appendChild(o); }
    ps.onchange = () => { if (!ps.value) return; builder.ids = deckFor(builder.cls, ps.value).ids.slice(); ps.value = ''; renderBuilder(); };
    document.querySelectorAll('#builder-filters button').forEach((b) => {
      b.onclick = () => { builder.filter = b.dataset.f; document.querySelectorAll('#builder-filters button').forEach((x) => x.classList.toggle('on', x === b)); renderBuilder(); };
    });
    $('#builder-back').onclick = () => show('screen-menu');
    $('#builder-save').onclick = saveBuilder;
    renderBuilder();
    show('screen-builder');
  }
  function renderBuilder() {
    const col = $('#collection');
    col.innerHTML = '';
    const threads = D.threadCost(builder.ids), types = builder.ids.length;
    for (const card of CARDS.filter((c) => D.cardAllowed(c, builder.cls))) {
      if (builder.filter !== 'all' && cardKind(card) !== builder.filter) continue;
      const on = builder.ids.includes(card.id);
      const box = el('div', 'ccard' + (on ? ' in' : ''));
      box.innerHTML = `${tileSVG(card.comps, null, false)}<div class="cname">${card.name}</div>
        <div class="cdesc">${cardRules(card)}<br>время каста ${card.time}, нитей ${card.threads}</div>`;
      const btn = el('button', on ? 'ghost small' : 'primary small', on ? 'Убрать' : 'Взять');
      const canAdd = types < RULES.grimoireTypes && threads + card.threads <= RULES.threadBudget;
      btn.disabled = !on && !canAdd;
      btn.onclick = () => { builder.ids = on ? builder.ids.filter((x) => x !== card.id) : builder.ids.concat(card.id); renderBuilder(); };
      box.appendChild(btn);
      col.appendChild(box);
    }
    const c = $('#builder-count');
    c.textContent = `нити ${threads}/${RULES.threadBudget}, видов ${types}/${RULES.grimoireTypes}`;
    const ok = !D.grimoireError(builder.ids, builder.cls);
    c.className = 'pill ' + (ok ? 'good' : 'bad');
    $('#builder-save').disabled = !ok;
  }
  function saveBuilder() {
    if (D.grimoireError(builder.ids, builder.cls)) return;
    const custom = store.get('dom4_custom_grimoires', {});
    const key = builder.cls + '-p' + builder.who;
    custom[key] = { cls: builder.cls, name: `${CLASSES[builder.cls].name}: гримуар ${builder.who ? 'ИИ' : 'игрока'}`, ids: builder.ids.slice() };
    store.set('dom4_custom_grimoires', custom);
    setup.decks[builder.who] = 'custom:' + key;
    refreshMenu();
    show('screen-menu');
  }

  // ---------- Игра ----------
  // planner — 0, пока игрок планирует; null, пока ход срабатывает или ждём ИИ
  const ui = { state: null, planner: null, sel: null, hover: null, touchPending: null, aiTimer: null, lastPointer: 'mouse', cells: [] };
  const canPlan = () => ui.state && !ui.state.over && ui.planner != null && !ui.state.plans[ui.planner].ready;
  const shownBoard = () => (ui.planner != null ? E.viewBoard(ui.state, 0) : ui.state.board);
  // Состояние для подсказок: план игрока уже на поле
  function hintState() {
    const s = ui.state;
    const key = [s.round, s.log.length, ui.planner, s.plans[0].tiles.length, s.nextTileId].join('|');
    if (ui._hsKey !== key) { ui._hsKey = key; ui._hs = ui.planner != null ? E.viewState(s, 0) : s; }
    return ui._hs;
  }
  function resetSelection() { ui.sel = null; ui.hover = null; ui.touchPending = null; }

  function startGame() {
    clearTimeout(ui.aiTimer);
    ui.aiJob = null; ui.aiNotes = null;
    ui.state = E.createGame({
      grimoires: [deckFor(setup.classes[0], setup.decks[0]).ids, deckFor(setup.classes[1], setup.decks[1]).ids],
      players: [{ name: NAMES[0], cls: setup.classes[0] }, { name: NAMES[1], cls: setup.classes[1], ai: true }],
    });
    resetSelection(); ui.planner = null;
    buildBoard();
    show('screen-game');
    step();
  }

  // ---------- ИИ в фоновом потоке ----------
  const AI_OPTS_WORKER = { budgetMs: 1500, samples: 3, predictMs: 200 };
  const AI_OPTS_SYNC = { budgetMs: 600, samples: 1, predictMs: 100 };
  let aiWorker;
  function getWorker() {
    if (aiWorker !== undefined) return aiWorker;
    aiWorker = null;
    try {
      const handler = `self.onmessage = (e) => {
        const { id, state, me, opts } = e.data;
        const res = self.DOM_AI.planTurn(state, me, opts);
        self.postMessage({ id, tiles: state.plans[me].tiles, ability: state.plans[me].ability, notes: res ? res.notes : [] });
      };`;
      const inline = ['cards', 'engine', 'ai'].map((k) => document.querySelector(`script[data-ai="${k}"]`));
      if (inline.every((x) => x && x.textContent.trim())) {
        const src = inline.map((x) => x.textContent).join('\n;\n') + '\n' + handler;
        aiWorker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      } else {
        aiWorker = new Worker('js/ai-worker.js');
      }
      aiWorker.onerror = (e) => { e.preventDefault && e.preventDefault(); aiWorker = null; if (ui.aiJob) runAiSync(ui.aiJob); };
      aiWorker.onmessage = (e) => { if (ui.aiJob && e.data.id === ui.aiJob.id) finishAi(ui.aiJob, e.data); };
    } catch (err) { aiWorker = null; }
    return aiWorker;
  }
  let aiJobId = 0;
  // ИИ думает с начала хода по полю без плана игрока; игрок тем временем планирует свой ход
  function startAi() {
    const s = ui.state;
    const job = { id: ++aiJobId, game: s, round: s.round };
    ui.aiJob = job;
    const w = getWorker();
    if (w) {
      try { w.postMessage({ id: job.id, state: aiView(s), me: 1, opts: Object.assign({ hidden: !setup.openGrimoire }, AI_OPTS_WORKER) }); return; } catch (err) { aiWorker = null; }
    }
    ui.aiTimer = setTimeout(() => runAiSync(job), 30);
  }
  function aiView(s) {
    const st = E.clone(s);
    st.plans[0] = { tiles: [], ability: null, ready: false, skip: false };
    return st;
  }
  function runAiSync(job) {
    const s = aiView(job.game);
    const res = AI.planTurn(s, 1, Object.assign({ hidden: !setup.openGrimoire }, AI_OPTS_SYNC));
    finishAi(job, { tiles: s.plans[1].tiles, ability: s.plans[1].ability, notes: res ? res.notes : [] });
  }
  function finishAi(job, res) {
    if (ui.aiJob !== job) return;
    ui.aiJob = null;
    const s = ui.state;
    if (s !== job.game || s.over || s.round !== job.round || s.plans[1].ready) return;
    for (const t of res.tiles) E.planPlace(s, 1, t.cardId, t.x, t.y);
    if (res.ability) E.planAbility(s, 1);
    ui.aiNotes = { round: job.round, notes: res.notes };
    E.planReady(s, 1);
    if (s.round !== job.round || s.over) onResolved(job.round);
    else renderAll();
  }

  function step() {
    const s = ui.state;
    if (s.over) { ui.planner = null; renderAll(); setTimeout(showGameOver, 500); return; }
    if (!s.plans[1].ready && !(ui.aiJob && ui.aiJob.round === s.round && ui.aiJob.game === s)) startAi();
    if (s.plans[0].ready) { ui.planner = null; renderAll(); return; } // игрок пропускает ход — ждём ИИ
    ui.planner = 0; resetSelection(); renderAll();
  }
  function revealAiNotes(round) {
    const s = ui.state;
    if (!ui.aiNotes || ui.aiNotes.round !== round) return;
    const at = s.log.findIndex((l) => l.kind === 'sys' && l.text.startsWith(`— Ход ${round}:`));
    const lines = ui.aiNotes.notes.map((t) => ({ round, text: `🧠 ИИ ${t}.`, kind: 'ai' }));
    if (at >= 0) s.log.splice(at + 1, 0, ...lines); else s.log.push(...lines);
    ui.aiNotes = null;
  }
  function onResolved(round) {
    const s = ui.state;
    revealAiNotes(round);
    ui.planner = null; resetSelection();
    renderAll();
    for (const c of s.lastCast) for (const [x, y] of c.cells.concat(...c.beams)) {
      const node = ui.cells[y * s.w + x];
      node.classList.remove('flash'); void node.offsetWidth; node.classList.add('flash');
    }
    if (s.over) { setTimeout(showGameOver, s.lastCast.length ? 1100 : 300); return; }
    ui.aiTimer = setTimeout(step, s.lastCast.length ? 700 : 200);
  }
  function endTurn() {
    if (!canPlan()) return;
    const s = ui.state, round = s.round;
    ui.planner = null; resetSelection();
    E.planReady(s, 0);
    if (s.round !== round || s.over) { onResolved(round); return; }
    renderAll(); // ИИ ещё думает — ход сработает, когда он закончит
  }
  function undo() { if (canPlan() && E.planUndo(ui.state, 0)) { ui.sel = null; renderAll(); } }

  function buildBoard() {
    const s = ui.state;
    const b = $('#board');
    b.innerHTML = '';
    b.style.setProperty('--cols', s.w);
    b.style.setProperty('--rows', s.h);
    $('#zones').style.setProperty('--cols', s.w);
    ui.cells = [];
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const c = el('div', 'cell');
      c.addEventListener('pointerdown', (e) => { ui.lastPointer = e.pointerType; });
      c.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { ui.hover = [x, y]; renderHover(); } });
      c.addEventListener('click', () => onCellClick(x, y));
      b.appendChild(c);
      ui.cells.push(c);
    }
    b.onpointerleave = () => { if (ui.lastPointer === 'mouse') { ui.hover = null; renderHover(); } };
  }
  function onCellClick(x, y) {
    const occupied = shownBoard()[y * ui.state.w + x];
    if (ui.sel == null || !canPlan() || occupied) { ui.hover = [x, y]; ui.touchPending = null; renderHover(); return; }
    if (ui.lastPointer !== 'mouse' && (!ui.touchPending || ui.touchPending[0] !== x || ui.touchPending[1] !== y)) {
      ui.touchPending = [x, y]; ui.hover = [x, y]; renderHover(); return;
    }
    tryPlace(x, y);
  }
  function tryPlace(x, y) {
    const s = ui.state, cid = ui.sel;
    const pv = E.previewPlacement(s, 0, cid, x, y);
    if (!pv.legal) {
      if (CARD_BY_ID[cid].time > E.timeLeft(s, 0)) flashInfo(`<span class="bad">Не хватает времени: у плетения ⏱${CARD_BY_ID[cid].time}, осталось ${E.timeLeft(s, 0)}.</span>`);
      else if (!pv.affordable) flashInfo(`<span class="bad">Не хватает ни маны, ни здоровья: нужно ${pv.cost.total}.</span>`);
      return;
    }
    E.planPlace(s, 0, cid, x, y);
    ui.touchPending = null;
    // плетение остаётся выбранным, пока хватает времени — удобно выкладывать подряд
    if (CARD_BY_ID[cid].time > E.timeLeft(s, 0)) ui.sel = null;
    renderAll();
  }

  // ---------- Что под курсором ----------
  function hoverModel() {
    const s = ui.state;
    if (!s || !ui.hover) return null;
    const key = [ui.hover, ui.sel, s.round, s.log.length, ui.planner, s.plans[0].tiles.length].join('|');
    if (ui._hmKey !== key) { ui._hmKey = key; ui._hm = computeHoverModel(s); }
    return ui._hm;
  }
  function computeHoverModel(s) {
    const [x, y] = ui.hover;
    const hs = hintState();
    const t = E.cell(hs, x, y);
    if (t && !t.burnt) {
      const g = E.groupAt(hs, x, y);
      const owner = E.ownerOf(hs, g, null);
      const r = E.analyze(hs, g, owner);
      return { kind: 'tile', tile: t, group: g.map((q) => [q.x, q.y]), recipe: r, forecast: r.armed ? E.forecast(hs, g, owner) : null, owner };
    }
    if (t) return { kind: 'burnt', tile: t };
    if (ui.sel && canPlan()) {
      const pv = E.previewPlacement(s, 0, ui.sel, x, y);
      return { kind: 'ghost', pv, card: CARD_BY_ID[ui.sel], group: pv.group, recipe: pv.recipe, forecast: pv.fires ? pv.forecast : null };
    }
    return { kind: 'empty' };
  }
  const beamClass = (r) => (r.kind !== 'spell' ? 'neutral' : r.harmful ? '' : 'benef');

  // ---------- Рендер ----------
  function renderHover() { renderBoard(); renderMages(); renderInfo(); }
  function renderAll() { renderTurn(); renderMages(); renderZones(); renderBoard(); renderHand(); renderLog(); renderInfo(); }

  function renderTurn() {
    const s = ui.state;
    $('#btn-grimoire').hidden = !setup.openGrimoire;
    let txt = s.over ? 'Дуэль окончена' : `Ход ${s.round}. Инициатива: <span class="dot" style="background:${PLAYER_COLORS[s.initiative]}"></span>${esc(s.players[s.initiative].name)}`;
    if (!s.over && ui.planner != null) txt += `. Время: <b>⏱ ${E.timeLeft(s, 0)}/${E.timeBudget(s.players[0])}</b>`;
    else if (!s.over && !s.plans[1].ready) txt += '. ИИ думает…';
    $('#turn-label').innerHTML = txt;
  }
  const statusChips = (b) => Object.entries(b.statuses).map(([k, v]) => `<span class="status ${k}">${E.STATUS_NAMES[k]}${k !== 'statue' ? ' ' + v : ''}</span>`).join('');
  function mageHTML(i) {
    const s = ui.state, m = s.players[i], plan = s.plans[i];
    let badge = '';
    if (!s.over) {
      if (plan.skip) badge = '<div class="plan-badge skip">пропускает ход</div>';
      else if (plan.ready) badge = '<div class="plan-badge ready">✓ ход готов</div>';
      else if (ui.planner === i) badge = `<div class="plan-badge">планирует, плетений: ${plan.tiles.length}</div>`;
      else badge = '<div class="plan-badge">думает…</div>';
    }
    return `
      <div class="mname"><span style="color:${PLAYER_COLORS[i]}">${esc(m.name)}</span><small>${CLASSES[m.cls].glyph} ${CLASSES[m.cls].name}</small></div>
      <div class="mstat" title="Здоровье">♥ <div class="barv hp"><i style="width:${Math.max(0, m.hp) / RULES.maxHp * 100}%"></i></div><b>${m.hp}</b></div>
      <div class="mstat" title="Мана: единый запас на весь бой (${RULES.startMana}), не восполняется; кончится — платите здоровьем">✦ <div class="barv mana"><i style="width:${Math.min(100, m.mana / RULES.maxMana * 100)}%"></i></div><b>${m.mana}</b></div>
      <div class="mstat" title="Щит поглощает урон; в начале хода теряет половину">⛨ щит <b>${m.shield}</b></div>
      <div class="mstat" title="Время каста на ход">⏱ время <b>${E.timeBudget(m)}</b></div>
      <div class="statuses">${statusChips(m)}</div>
      ${i === 1 ? grimoireList(m) : ''}
      ${badge}`;
  }
  function grimoireList(m) {
    if (!setup.openGrimoire) return '<div class="grim"><div class="grim-title">📖 Гримуар ИИ скрыт</div></div>';
    return `<div class="grim"><button class="grim-title" data-grimoire>📖 Гримуар ИИ ▸</button>${m.grimoire.map((id) => `<div title="${esc(cardRules(CARD_BY_ID[id]))}">${esc(CARD_BY_ID[id].name)}</div>`).join('')}</div>`;
  }
  function showAiGrimoire() {
    const s = ui.state;
    if (!s || !setup.openGrimoire) return;
    const m = s.players[1];
    const cards = m.grimoire.concat(D.ALWAYS).map((id) => { const c = CARD_BY_ID[id]; return `<div class="hcard" title="${esc(cardRules(c))}"><span class="cost">${c.cost}✦</span><span class="charges">⏱${c.time}</span>${tileSVG(c.comps, 1, false)}<div class="cname">${c.name}</div><div class="small-muted">${cardDesc(c)}</div></div>`; }).join('');
    overlay(`<h2>📖 Гримуар ИИ (${CLASSES[m.cls].glyph} ${CLASSES[m.cls].name})</h2><p class="small-muted">Все плетения доступны ИИ каждый ход; ✦ — мана, ⏱ — время каста. Наведите на карточку — что делают компоненты.</p><div class="grim-cards">${cards}</div>`, [['Закрыть', 'primary', null]]);
  }
  function lineHTML(i) {
    const m = ui.state.players[i];
    let h = '<div class="lname">Линия созданий</div>';
    if (!m.creatures.length) return h + '<div class="crt-empty">пусто — удары идут прямо в мага</div>';
    m.creatures.forEach((c, k) => {
      h += `<div class="crt${k === 0 ? ' first' : ''}" title="${esc(c.name)}: ${esc(c.desc || '')}.">
        <span class="cg">${c.glyph}</span><span>${esc(c.name)}${k === 0 ? ' ①' : ''}</span>
        <div class="barv hp"><i style="width:${Math.max(0, c.hp) / c.maxHp * 100}%"></i></div><b>${c.hp}/${c.maxHp}</b>
        <div class="statuses">${statusChips(c)}</div></div>`;
    });
    return h;
  }
  function renderMages() {
    const s = ui.state;
    const hm = hoverModel();
    const marks = [null, null];
    if (hm && hm.recipe && hm.recipe.kind === 'spell' && hm.recipe.target != null) marks[hm.recipe.target] = hm.recipe.harmful ? 'harm' : 'benef';
    for (const i of [0, 1]) {
      const box = $('#mage-' + i);
      box.className = `mage-col p${i}` + (ui.planner === i ? ' active' : '') + (marks[i] ? ' ' + marks[i] : '');
      box.innerHTML = mageHTML(i);
      const line = $('#line-' + i);
      line.className = `creature-line p${i}` + (marks[i] && s.players[i].creatures.length ? ' ' + marks[i] : '');
      line.innerHTML = lineHTML(i);
    }
  }
  function renderZones() {
    const s = ui.state;
    const z = $('#zones');
    z.innerHTML = '';
    for (let x = 0; x < s.w; x++) {
      const c = E.zoneSurcharge(s, 0, x);
      const span = el('span', c ? 'z' + Math.min(6, c) : '', c ? '+' + c : '0');
      span.title = c ? `Доплата за дальность: +${c} маны` : 'Своя зона: без доплаты';
      z.appendChild(span);
    }
  }
  function legalSet() {
    const s = ui.state, set = new Set();
    if (!ui.sel || !canPlan()) return set;
    const board = E.viewBoard(s, 0);
    for (let x = 0; x < s.w; x++) for (let y = 0; y < s.h; y++) if (E.canPlan(s, 0, ui.sel, x, y, board)) set.add(y * s.w + x);
    return set;
  }
  function renderBoard() {
    const s = ui.state;
    if (!s) return;
    const board = shownBoard();
    const legal = legalSet();
    const hm = hoverModel();
    const inGroup = new Set(), path = new Map();
    let pathCls = '';
    if (hm && hm.group) {
      for (const [x, y] of hm.group) inGroup.add(y * s.w + x);
      const r = hm.recipe;
      if (r && r.kind === 'spell' && r.armed) {
        pathCls = beamClass(r);
        for (const b of r.beams) {
          let budget = E.pathBudget(r);
          for (const [x, y] of b.cells) {
            const i = y * s.w + x, t = board[i];
            let destroys = false;
            if (t && !t.burnt && !inGroup.has(i) && budget > 0) { destroys = true; budget--; }
            path.set(i, { arrow: b.arrow, destroys: destroys || (path.get(i) || {}).destroys });
          }
        }
      }
    }
    for (let i = 0; i < ui.cells.length; i++) {
      const node = ui.cells[i];
      const t = board[i];
      const x = i % s.w, y = Math.floor(i / s.w);
      const zc = E.zoneSurcharge(s, 0, x);
      let cls = 'cell' + (zc ? ' z' + Math.min(6, zc) : '');
      let html = '';
      if (t) {
        html = tileSVG(CARD_BY_ID[t.cardId].comps, t.owner, t.burnt);
        if (t.planned) cls += ' planned';
      } else {
        if (legal.has(i)) cls += ' legal';
        const isHover = ui.hover && ui.hover[0] === x && ui.hover[1] === y;
        if (isHover && ui.sel && canPlan()) { html = tileSVG(CARD_BY_ID[ui.sel].comps, 0, false); cls += ' ghost ' + (legal.has(i) ? 'ok' : 'bad'); }
      }
      if (inGroup.has(i)) cls += ' ingroup';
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
    const p = s.players[0];
    const can = canPlan();
    const left = E.timeLeft(s, 0);
    E.available(p).forEach((id, k) => {
      const card = CARD_BY_ID[id];
      const box = el('div', 'hcard' + (D.ALWAYS.includes(id) ? ' link' : ''));
      if (ui.sel === id && can) box.classList.add('sel');
      if (!can || card.time > left || !E.canAfford(p, card.cost)) box.classList.add('dim');
      box.innerHTML = `<span class="cost">${card.cost}✦</span><span class="charges">⏱${card.time}</span>${tileSVG(card.comps, 0, false)}<div class="cname">${card.name}</div><div class="small-muted">${cardDesc(card)}</div>`;
      box.title = `${card.name}. ${cardRules(card)} Мана ${card.cost} из общего запаса (+ доплата за дальность), время каста ${card.time}.${k < 9 ? ` Клавиша ${k + 1}.` : ''}`;
      box.onclick = () => { if (!can) return; ui.sel = ui.sel === id ? null : id; ui.touchPending = null; renderHand(); renderHover(); };
      h.appendChild(box);
    });
    const plan = s.plans[0];
    $('#btn-undo').disabled = !can || !(plan.tiles.length || plan.ability);
    const be = $('#btn-end');
    be.disabled = !can;
    be.textContent = can && plan.tiles.length ? `Завершить ход (${plan.tiles.length})` : 'Завершить ход';
    const btn = $('#btn-ability');
    const ab = E.abilityOf(p);
    btn.hidden = !ab;
    if (ab) {
      btn.textContent = plan.ability ? `✓ ${ab.name}` : `${ab.glyph || ''} ${ab.name} (${ab.cost}✦)`.trim();
      btn.title = `${ab.name} (${ab.cost} маны, раз за ход, срабатывает в конце хода первой): ${ab.desc}`;
      btn.disabled = !(can && E.canUseAbility(s, 0));
      btn.classList.toggle('on', !!plan.ability);
    }
  }
  function renderLog() {
    const box = $('#log');
    box.innerHTML = ui.state.log.slice(-150).map((l) => `<div class="${l.kind}">${esc(l.text)}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }
  let infoFlash = null;
  function flashInfo(html) { infoFlash = html; renderInfo(); setTimeout(() => { infoFlash = null; renderInfo(); }, 2400); }

  // Состав узора → заклинание
  function recipeHTML(r) {
    const parts = [];
    for (const a of r.actionIds) parts.push(`${COMPONENTS[a].glyph} ${COMPONENTS[a].name}${r.actions[a] > 1 ? ' ×' + r.actions[a] : ''}`);
    for (const e of r.elemIds) parts.push(`${COMPONENTS[e].glyph} ${COMPONENTS[e].name}${r.elements[e] > 1 ? ' ×' + r.elements[e] : ''}`);
    for (const m of r.modIds) parts.push(`${COMPONENTS[m].glyph} ${COMPONENTS[m].name}${r.mods[m] > 1 ? ' ×' + r.mods[m] : ''}`);
    for (const c of r.cancelled) parts.push(`<span class="bad">${COMPONENTS[c.a].glyph}↔${COMPONENTS[c.b].glyph} гасят друг друга</span>`);
    if (r.focusCount) parts.push(`➤ Фокус${r.focusCount > 1 ? ' ×' + r.focusCount : ''}`);
    const comp = parts.join(', ') || 'только связующие';
    let res;
    if (r.kind === 'unstable') res = `<span class="bad">Нестабильно (${r.reason}): при запуске взорвётся и снесёт плетения вокруг.</span>`;
    else if (r.kind === 'fizzle') res = `<span class="bad">Рассеется: ${r.reason}.</span>`;
    else {
      const dest = r.target == null ? '' : r.harmful ? ' — в противника' : ' — на себя';
      // у Призыва части узора — это свойства создания, а не эффекты удара
      const fx = r.action === 'summon' ? E.makeCreature(r, r.P).desc : r.elemIds.concat(r.modIds).map((c) => `${COMPONENTS[c].name.toLowerCase()}: ${COMPONENTS[c].desc}`).join('; ');
      res = `<span class="spell">«${esc(r.name)}»</span>${dest}${fx ? ` (${fx})` : ''}`;
    }
    const fire = r.armed ? '<span class="ok">с Фокусом — сработает в конце хода</span>' : '<b>без Фокуса — заготовка</b>: добавьте ➤ Фокус, чтобы запустить';
    return `<span class="recipe">${comp}</span> → ${res}<br>Узор: ${r.S} плет., мощь <b>${r.P}</b>. ${fire}.`;
  }
  function renderInfo() {
    const s = ui.state;
    const box = $('#info');
    if (!s) return;
    if (infoFlash) { box.innerHTML = infoFlash; return; }
    const hm = hoverModel();
    if (hm && hm.kind === 'burnt') { box.innerHTML = `Выгоревшее плетение «${CARD_BY_ID[hm.tile.cardId].name}»: ни с чем не соединяется и разрывает узоры.`; return; }
    if (hm && hm.kind === 'tile') {
      const c = CARD_BY_ID[hm.tile.cardId];
      const mine = hm.owner === 0 ? 'ваш узор' : 'узор ИИ';
      const pl = hm.tile.planned ? ' — ваш план, появится в конце хода' : '';
      let txt = `«${c.name}» (${mine}${pl}).<br>${recipeHTML(hm.recipe)}`;
      if (hm.forecast) txt += `<br>Итог: <b>${esc(hm.forecast.parts.join('; '))}</b>`;
      else if (hm.recipe.kind === 'spell' && hm.owner !== 0) txt += '<br><i>Положите свой Фокус рядом с чужой заготовкой — и она сработает от вашего имени.</i>';
      box.innerHTML = txt;
      return;
    }
    if (hm && hm.kind === 'ghost') {
      const pv = hm.pv, c = pv.cost;
      if (pv.occupied) { box.innerHTML = 'Клетка занята.'; return; }
      const costTxt = `Мана: ${c.base}` + (c.zone ? ` + ${c.zone} за дальность` : '') + (c.blind ? ' + 2 ослепление' : '') + ` = <b>${c.total}</b> из запаса ${ui.state.players[0].mana}, время ⏱${pv.time} (осталось ${pv.timeLeft})`;
      if (!pv.legal) { box.innerHTML = `<span class="bad">Нельзя:</span> ${pv.time > pv.timeLeft ? 'не хватает времени каста' : 'не хватает ни маны, ни здоровья'}. ${costTxt}.`; return; }
      const payTxt = pv.split.hp ? ` <span class="bad">— маны мало: ${pv.split.mana} маной и ${pv.split.hp} здоровьем</span>` : '';
      let txt = `«${hm.card.name}» — ${costTxt}${payTxt}.<br>${recipeHTML(hm.recipe)}`;
      if (hm.forecast) txt += `<br><span class="ok">✦ Итог:</span> <b>${esc(hm.forecast.parts.join('; '))}</b>`;
      if (ui.lastPointer !== 'mouse') txt += '<br><i>Коснитесь ещё раз, чтобы запланировать.</i>';
      box.innerHTML = txt;
      return;
    }
    if (ui.sel && canPlan()) { const c = CARD_BY_ID[ui.sel]; box.innerHTML = `Выбрано «${c.name}» (${cardDesc(c)}, ⏱${c.time}). Щёлкните клетку на поле.`; return; }
    if (canPlan()) {
      box.innerHTML = `Выкладывайте плетения: соседние по сторонам образуют <b>узор</b>, а узор с <b>➤ Фокусом</b> сработает в конце хода. Удар летит в противника, щит и призыв — на вас. Время на ход: ⏱${E.timeLeft(s, 0)}. Противник ваш план не видит.`;
      return;
    }
    box.innerHTML = s.over ? esc(s.endReason) : 'ИИ думает…';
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
  function showGameOver() {
    const s = ui.state;
    const title = s.winner === 'draw' ? 'Ничья' : `Победа: ${esc(s.players[s.winner].name)}`;
    overlay(`<h2>${title}</h2><p>${esc(s.endReason)}</p><p class="small-muted">Ходов: ${s.round}. Здоровье: ${s.players.map((m) => esc(m.name) + ' ' + m.hp).join(', ')}</p>`,
      [['Реванш', 'primary', startGame], ['В меню', 'ghost', () => show('screen-menu')], ['Посмотреть поле', 'ghost', null]]);
  }
  function showRules() {
    const row = (k) => `<tr><td>${COMPONENTS[k].glyph} ${COMPONENTS[k].name}${COMPONENTS[k].param ? ` <span class="small-muted">(${COMPONENTS[k].param} ${COMPONENTS[k].dir})</span>` : ''}</td><td>${COMPONENTS[k].desc}</td></tr>`;
    const byKind = (kind) => Object.keys(COMPONENTS).filter((k) => COMPONENTS[k].kind === kind).map(row).join('');
    const named = Object.entries(D.NAMED).map(([k, v]) => `${k.split('+').map((c) => COMPONENTS[c].glyph).join('')} ${v}`).join(', ');
    const zc = RULES.zoneCost;
    overlay(`<div class="rules">
      <h2>Правила (v2)</h2>
      <p>Вы слева, ИИ справа. Поле ${RULES.height}×${RULES.width}. Плетение просто кладётся на свободную клетку — без поворотов и связей. <b>Узор</b> — плетения, соседние по сторонам (не по диагонали). Выгоревшие плетения ни с чем не соединяются.</p>
      <h3>Запуск</h3>
      <p>Узор с <b>➤ Фокусом</b> срабатывает в конце хода. Без Фокуса узор — <b>заготовка</b>: её можно растить несколько ходов (мощь растёт с размером: 1→1, 2→2, 3→4, 4→6, 5→8…). Но противник может положить свой Фокус к вашей заготовке и запустить её от своего имени: Удар полетит в вас, Щит достанется ему.</p>
      <h3>Цель и луч</h3>
      <p>Вредное (Удар, чары без действия) летит в противника того, кто запускает; полезное (Щит, Призыв, Подпитка) — в него самого. Луч идёт по ряду от Фокуса к краю цели и гасит чужие плетения на пути — до половины мощи (с Воздухом — всю мощь). Сначала срабатывают узоры игрока с инициативой; погашенный ими Фокус чужого узора не даёт тому сработать.</p>
      <h3>Одновременный ход, время и мана</h3>
      <p>Оба планируют втайне и одновременно. У каждого плетения есть <b>время каста</b> (⏱): за ход можно выложить плетений на ${RULES.timePerTurn} времени. <b>Мана</b> — единый запас на весь бой: ${RULES.startMana}, по ходам не восполняется (только Подпитка). Плетение стоит ✦ маны плюс доплата за дальность (ближние 3 колонки бесплатно, дальше +1 за колонку, до +${zc[zc.length - 1]}). Кончилась мана — недостающее платится здоровьем, но не ниже 1. Две выкладки в одну клетку сгорают.</p>
      <h3>Гримуар</h3>
      <p>Колоды и случайности нет: маг заранее выбирает до ${RULES.grimoireTypes} видов плетений на ${RULES.threadBudget} нитей (простой вид — 1 нить, Призыв — 2). Все виды доступны каждый ход, сколько угодно раз. ➤ Фокус и Нить есть всегда.</p>
      <h3>Заклинание = действие + элемент + модификатор</h3>
      <table>${byKind('action')}</table>
      <h3>Элементы</h3><table>${byKind('element')}</table>
      <h3>Модификаторы (параметр и направление)</h3><table>${byKind('modifier')}</table>
      <p>Противоположные модификаторы (Жар↔Холод, Ускорение↔Замедление, Рост↔Сжатие) гасят друг друга. Эффекты складываются; у узнаваемых сочетаний есть имена: ${named}. Два разных действия — узор нестабилен и взрывается.</p>
      <h3>Линия созданий и щит</h3>
      <p>Между магом и полем — линия созданий (до ${RULES.maxCreatures}). Удар в мага ловит первое создание; урон сверх его здоровья проходит в мага, только если мощь ${RULES.overflowPower}+ или есть ⚡ Ускорение. <b>Эффекты тоже достаются первому созданию, а не магу</b>: замедленное или ослеплённое паром создание пропускает своё следующее действие. Создания тают на 1 здоровья каждый ход, кроме первого (малые не тают совсем). Щит в начале хода теряет половину.</p>
      <p><b>Призыв</b> = ♞ Призыв + элемент (кто придёт) + модификаторы (каким он будет). Без элемента — Жар или Холод задают огненного или ледяного духа. Здоровье = мощь узора × ${RULES.summonMul} + бонусы элементов. Пример: Призыв + Жар + Рост — <b>Ифрит</b>.</p>
      <table>${Object.values(E.CREATURE_BASES).map((c) => `<tr><td>${c.glyph} ${c.name}</td><td>${c.by}; ${c.hp ? `+${c.hp} здоровья; ` : ''}${c.desc}</td></tr>`).join('')}</table>
      <p>Два элемента поровну — <b>смешанное создание</b>, трое и больше — химера. Свойства дают все элементы узора, даже если вид решил другой.</p>
      <table>${Object.entries(E.MIXED).map(([k, v]) => `<tr><td>${v.name[2]} ${v.name[0]}</td><td>${k === 'chimera' ? 'три и больше элемента поровну' : k.split('+').map((e) => COMPONENTS[e].name.toLowerCase()).join(' + ')}; с Жаром — ${v.heat[0]}, с Холодом — ${v.cold[0]}, с Ростом — ${v.grow[0]}</td></tr>`).join('')}</table>
      <table>${Object.entries(E.CREATURE_MODS).map(([k, v]) => `<tr><td>${COMPONENTS[k].glyph} ${COMPONENTS[k].name}</td><td>${v}</td></tr>`).join('')}</table>
      <h3>Конец</h3>
      <p>Победа — здоровье противника 0 или ледяная статуя. После ${RULES.fatigueStart}-го хода — истощение: оба теряют 1, 2, 3… здоровья. Пали оба в один ход — побеждает тот, у кого осталось больше здоровья.</p>
      <h3>Управление</h3>
      <p>Клик по плетению в руке — выбрать (остаётся выбранным, пока хватает времени), клик по клетке — выложить. 1–9 — выбор плетения, Backspace — отменить последнее, Enter — завершить ход, Esc — снять выбор. Наведите на плетение на поле — узор, цель, луч и итог. На тач-экране: касание — предпросмотр, второе — выложить.</p>
    </div>`, [['Понятно', 'primary', null]]);
  }

  // ---------- Кнопки ----------
  function initGameControls() {
    $('#btn-undo').onclick = undo;
    $('#btn-end').onclick = endTurn;
    $('#btn-ability').onclick = () => { if (canPlan() && E.planAbility(ui.state, 0)) renderAll(); };
    $('#btn-menu').onclick = () => overlay('<h2>Меню</h2><p>Выйти из дуэли? Текущая партия будет потеряна.</p>', [
      ['Выйти', 'primary', () => { clearTimeout(ui.aiTimer); ui.aiJob = null; show('screen-menu'); }], ['Продолжить', 'ghost', null]]);
    $('#btn-help').onclick = showRules;
    $('#btn-grimoire').onclick = showAiGrimoire;
    $('#mage-1').addEventListener('click', (e) => { if (e.target.closest('[data-grimoire]')) showAiGrimoire(); });
    document.addEventListener('keydown', (e) => {
      if (!$('#screen-game').classList.contains('active') || !$('#overlay').classList.contains('hidden')) return;
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === 'Escape') { ui.sel = null; renderHand(); renderHover(); }
      else if (e.key === 'Backspace') { e.preventDefault(); undo(); }
      else if (e.key === 'Enter') { e.preventDefault(); endTurn(); }
      else if (/^[1-9]$/.test(e.key) && canPlan()) {
        const id = E.available(ui.state.players[0])[+e.key - 1];
        if (id) { ui.sel = id; renderHand(); renderHover(); }
      }
    });
  }

  // Обновление страницы (новая версия) не должно стирать идущую партию
  function resumeGame(state) {
    clearTimeout(ui.aiTimer);
    ui.aiJob = null; ui.aiNotes = null;
    ui.state = state;
    state.plans = state.plans.map((pl) => (pl.skip ? pl : { tiles: [], ability: null, ready: false, skip: false }));
    resetSelection(); ui.planner = null;
    buildBoard();
    show('screen-game');
    if (state.over) { renderAll(); return; }
    step();
  }
  function initHot() {
    const hot = window.claude && window.claude.hot;
    if (!hot) return;
    try {
      hot.snapshot(() => (ui.state && !ui.state.quiet ? { state: ui.state } : {}));
      hot.ready((d) => { if (d && d.state && d.state.players && d.state.board) resumeGame(d.state); });
    } catch (e) { /* без сохранения тоже работает */ }
  }

  initMenu();
  initGameControls();
  initHot();
  window.DOM_UI = { ui, renderAll, endTurn, undo, aiMode: () => (aiWorker ? 'worker' : aiWorker === null ? 'sync' : 'not started') };
})();
