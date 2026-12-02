// Duels of Magicians — интерфейс v0.8.
// Игрок 0 слева, игрок 1 — справа. Ходы планируются одновременно и срабатывают в конце общего хода.
(function () {
  'use strict';
  const D = window.DOM_DATA, E = window.DOM_ENGINE, AI = window.DOM_AI;
  const { CARDS, CARD_BY_ID, COMPONENTS, ELEMENTS, PRESET_GRIMOIRES, RULES } = D;

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const PLAYER_COLORS = ['#9b7bff', '#f2a93b'];
  const KIND_COLORS = { action: '#ff6b6b', space: '#ffd479', time: '#7fe3d4', blood: '#e0405a' };
  const ESS_COLORS = { fire: '#ff8a3d', water: '#4aa8ff', ice: '#bfe8ff', storm: '#ffe066', earth: '#c49a6c', life: '#6fd67a' };
  const compColor = (cid) => COMPONENTS[cid].kind === 'essence' ? ESS_COLORS[cid] : KIND_COLORS[COMPONENTS[cid].kind];
  const ACTION_DESC = {
    strike: `урон = мощь × ${RULES.strikeMul}`,
    ward: `щит = мощь, +2 за стихию, Земля ×2; со стихией — ещё и броня ${RULES.armorPerHit} на ${RULES.armorDuration} хода`,
    heal: 'лечит на мощь, +2 за стихию, снимает статусы',
    summon: 'создание со здоровьем мощь + 2 встаёт в линию созданий и ловит удары, направленные в мага',
    force: 'чистая сила: урон = мощь × 1,5 мимо брони, гасит на пути вдвое больше; стихии не действуют',
    construct: 'Барьер: неживое создание, здоровье мощь + 2, встаёт первым, статусов не принимает',
    age: 'в противника — старение: урон = мощь мимо щита, брони и созданий; в себя — омоложение: +мощь + 2 здоровья, статусы сняты',
    charm: 'первое живое создание цели переходит к замкнувшему (если мощь × 2 ≥ его здоровья, иначе урон ему = мощь); нет созданий — Искушение: цель теряет заряд самого дорогого плетения',
    reflect: 'на себя — Зеркало: следующее вредное заклинание уйдёт в противника; в противника — Захват: его следующее полезное заклинание достанется вам',
    divine: 'цель выбирает одно из израсходованных плетений (из 2 + мощь/3) — его заряд возвращается сразу',
    foresee: 'в следующий ход цель видит одно плетение из скрытого плана противника',
    insight: 'цель досрочно восстанавливает 1 + мощь/3 израсходованных зарядов (+1 за стихию)',
    channel: `цель восстанавливает мощь + 2 маны (+2 за стихию), не выше ${RULES.maxMana}`,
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
    if ((space === 'focus' || space === 'bend') && fd) arrow = head(ROT_DEG[fd.bit], space === 'bend');
    const ring = shown.length ? compColor(shown[0]) : space ? '#ffd479' : col;
    const ring2 = shown[1] ? compColor(shown[1]) : ring;
    const g = (cid, x, fs) => `<text x="${x}" y="53" font-size="${fs}" fill="${burnt ? '#777' : compColor(cid)}" text-anchor="middle" dominant-baseline="middle">${COMPONENTS[cid].glyph}</text>`;
    let glyphs = '';
    if (shown.length === 1) glyphs = g(shown[0], 50, 26);
    else if (shown.length === 2) glyphs = g(shown[0], 38, 19) + g(shown[1], 63, 19);
    else if (space === 'seek' || space === 'bend') glyphs = g(space, 50, 28);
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
  const classTitle = (c) => `${CLASSES[c].glyph} ${CLASSES[c].name} (${CLASSES[c].school}, ${CLASSES[c].archetype.toLowerCase()})`;
  const classHint = (c) => { const k = CLASSES[c], ab = k.ability; return `${k.school}: ${k.desc}. Способность «${ab.name}» (${abilityCost(ab)}): ${ab.desc}`; };
  const abilityCost = (ab) => ab.hpCost ? `${ab.hpCost}♥` : `${ab.cost}✦`;
  // Гримуары школы: три готовых (агро, баланс, контроль) + собранные игроком для этой школы
  function decksFor(cls) {
    const out = [];
    for (const g of Object.values(PRESET_GRIMOIRES)) if (g.cls === cls) out.push({ key: 'preset:' + g.key, cls, name: `Готовый, ${g.archetype.toLowerCase()}: ${g.desc}`, entries: g.entries });
    const custom = store.get('dom3_custom_grimoires', {});
    for (const [k, v] of Object.entries(custom)) {
      if (v.cls !== cls || !Array.isArray(v.entries) || D.grimoireError(v.entries, cls)) continue;
      out.push({ key: 'custom:' + k, cls, name: '★ ' + v.name, entries: v.entries });
    }
    return out;
  }
  function deckFor(cls, key) { const list = decksFor(cls); return list.find((d) => d.key === key) || list.find((d) => d.key === 'preset:' + D.defaultGrimoire(cls)) || list[0]; }

  // ---------- Меню ----------
  // Игрок всегда слева, ИИ — справа
  const NAMES = ['Игрок', 'ИИ'];
  const saved = store.get('dom3_setup', {});
  const setup = {
    classes: Array.isArray(saved.classes) && saved.classes.every((c) => CLASSES[c]) ? saved.classes : ['druid', 'elemental'],
    decks: Array.isArray(saved.decks) ? saved.decks : [],
  };
  for (const i of [0, 1]) if (!setup.decks[i] || !decksFor(setup.classes[i]).some((d) => d.key === setup.decks[i])) setup.decks[i] = 'preset:' + D.defaultGrimoire(setup.classes[i]);
  setup.openGrimoire = saved.openGrimoire !== false; // опция: гримуар ИИ открыт (и ИИ знает ваш) или скрыт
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
      $('#class-' + i).title = classHint(setup.classes[i]);
      $('#class-hint-' + i).textContent = classHint(setup.classes[i]);
    }
    store.set('dom3_setup', setup);
  }
  function initMenu() {
    for (const i of [0, 1]) {
      $('#class-' + i).onchange = (e) => { setup.classes[i] = e.target.value; setup.decks[i] = 'preset:' + D.defaultGrimoire(e.target.value); refreshMenu(); };
      $('#deck-' + i).onchange = (e) => { setup.decks[i] = e.target.value; store.set('dom3_setup', setup); };
    }
    document.querySelectorAll('#opt-grimoire button').forEach((b) => {
      b.classList.toggle('on', (b.dataset.v === 'open') === setup.openGrimoire);
      b.onclick = () => { setup.openGrimoire = b.dataset.v === 'open'; document.querySelectorAll('#opt-grimoire button').forEach((x) => x.classList.toggle('on', x === b)); store.set('dom3_setup', setup); };
    });
    document.querySelectorAll('[data-build]').forEach((b) => (b.onclick = () => openBuilder(+b.dataset.build)));
    $('#btn-start').onclick = startGame;
    $('#btn-rules').onclick = showRules;
    refreshMenu();
  }
  function show(id) { document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id)); }

  // ---------- Конструктор гримуара ----------
  // counts — заряды по видам плетений; связующие есть всегда и в гримуар не входят
  const builder = { who: 0, cls: 'elemental', counts: {}, filter: 'all' };
  function loadCounts(entries) { builder.counts = {}; for (const e of entries) builder.counts[e.cardId] = e.charges; }
  const builderEntries = () => Object.entries(builder.counts).filter(([, n]) => n > 0).map(([cardId, charges]) => ({ cardId, charges }));
  function openBuilder(who) {
    builder.who = who;
    builder.cls = setup.classes[who];
    loadCounts(deckFor(builder.cls, setup.decks[who]).entries);
    const ab = CLASSES[builder.cls].ability;
    $('#builder-who').innerHTML = `${NAMES[who]} — ${classTitle(builder.cls)} <span class="class-hint">способность «${ab.name}» (${abilityCost(ab)}): ${ab.desc}. Связующие (${D.LINK_IDS.map((id) => CARD_BY_ID[id].name).join(', ')}) есть всегда.</span>`;
    const ps = $('#builder-preset');
    ps.innerHTML = '<option value="">Загрузить готовый…</option>';
    for (const d of decksFor(builder.cls)) { const o = el('option', null, esc(d.name)); o.value = d.key; ps.appendChild(o); }
    ps.onchange = () => { if (!ps.value) return; loadCounts(deckFor(builder.cls, ps.value).entries); ps.value = ''; renderBuilder(); };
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
    const entries = builderEntries();
    const threads = D.threadCost(entries), types = entries.length;
    // сначала плетения школы, потом нейтральные; связующие не показываем — они есть всегда
    const pool = CARDS.filter((c) => D.cardAllowed(c, builder.cls) && !D.isLink(c.id)).sort((a, b) => (b.classes.length ? 1 : 0) - (a.classes.length ? 1 : 0));
    for (const card of pool) {
      if (builder.filter !== 'all' && cardKind(card) !== builder.filter && !card.comps.some((c) => COMPONENTS[c].kind === builder.filter)) continue;
      const n = builder.counts[card.id] || 0;
      const box = el('div', 'ccard' + (n ? ' in' : ''));
      const tag = card.classes.length ? `<div class="class-hint">${card.classes.map((c) => CLASSES[c].glyph + ' ' + CLASSES[c].name).join(', ')}</div>` : '<div class="class-hint">нейтральное</div>';
      box.innerHTML = `${tileSVG(card.conns, card.comps, null, false)}
        <div class="cname">${card.name}</div>${tag}
        <div class="cdesc">${cardRules(card)}<br>связей: ${popcount(card.conns)}, мана: ${card.cost}, заряд стоит нитей: ${card.cost}</div>`;
      const ctr = el('div', 'counter');
      const minus = el('button', null, '−'), plus = el('button', null, '+'), num = el('span', null, String(n));
      minus.setAttribute('aria-label', 'Убрать заряд ' + card.name); plus.setAttribute('aria-label', 'Добавить заряд ' + card.name);
      const canAdd = n < RULES.maxCharges && threads + card.cost <= RULES.threadBudget && (n > 0 || types < RULES.grimoireTypes);
      minus.onclick = () => { if (n > 0) { builder.counts[card.id] = n - 1; renderBuilder(); } };
      plus.onclick = () => { if (canAdd) { builder.counts[card.id] = n + 1; renderBuilder(); } };
      minus.disabled = n === 0;
      plus.disabled = !canAdd;
      ctr.append(minus, num, plus);
      box.appendChild(ctr);
      col.appendChild(box);
    }
    const c = $('#builder-count');
    c.textContent = `нити ${threads}/${RULES.threadBudget}, видов ${types}/${RULES.grimoireTypes}`;
    const ok = !D.grimoireError(entries, builder.cls);
    c.className = 'pill ' + (ok ? 'good' : 'bad');
    $('#builder-save').disabled = !ok;
  }
  function saveBuilder() {
    const entries = builderEntries();
    if (D.grimoireError(entries, builder.cls)) return;
    const custom = store.get('dom3_custom_grimoires', {});
    const key = builder.cls + '-p' + builder.who;
    custom[key] = { cls: builder.cls, name: `${CLASSES[builder.cls].name}: гримуар ${builder.who ? 'ИИ' : 'игрока'}`, entries };
    store.set('dom3_custom_grimoires', custom);
    setup.decks[builder.who] = 'custom:' + key;
    refreshMenu();
    show('screen-menu');
  }

  // ---------- Игра ----------
  // planner — 0, пока игрок планирует ход; null, пока думает ИИ или срабатывает ход
  const ui = { state: null, planner: null, sel: null, rot: 0, hover: null, touchPending: null, targeting: false, aiTimer: null, lastPointer: 'mouse', cells: [] };

  const canPlan = () => ui.state && !ui.state.over && ui.planner != null && !ui.state.plans[ui.planner].ready;
  // Рука и доплаты всегда показываются для игрока
  const viewer = () => 0;
  // Поле, которое видит текущий зритель (с его планом)
  function shownBoard() { return ui.planner != null ? E.viewBoard(ui.state, ui.planner) : ui.state.board; }
  // Состояние для подсказок: план планирующего уже на поле
  function hintState() {
    const s = ui.state;
    const key = [s.nextTileId, s.log.length, ui.planner, s.round, s.plans[0].tiles.length, s.plans[1].tiles.length].join('|');
    if (ui._hsKey !== key) { ui._hsKey = key; ui._hs = ui.planner != null ? E.viewState(s, ui.planner) : s; }
    return ui._hs;
  }

  function startGame() {
    clearTimeout(ui.aiTimer);
    ui.aiJob = null; ui.aiNotes = null;
    ui.state = E.createGame({
      grimoires: [deckFor(setup.classes[0], setup.decks[0]).entries, deckFor(setup.classes[1], setup.decks[1]).entries],
      players: [{ name: NAMES[0], cls: setup.classes[0] }, { name: NAMES[1], cls: setup.classes[1], ai: true }],
    });
    resetSelection(); ui.planner = null;
    buildBoard();
    show('screen-game');
    step();
  }
  function resetSelection() { ui.sel = null; ui.rot = 0; ui.hover = null; ui.touchPending = null; ui.targeting = false; }

  // ---------- ИИ в фоновом потоке ----------
  // Настройки ИИ в игре: в фоне можно думать дольше, чем в синхронном запасном режиме
  const AI_OPTS_WORKER = { budgetMs: 1800, samples: 4, predictMs: 180, lookahead: 6, lookMs: 110 };
  const AI_OPTS_SYNC = {};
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
        // однофайловая сборка: код движка и ИИ берём из встроенных скриптов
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
  // ИИ начинает думать в начале хода — по полю без плана игрока; игрок тем временем планирует свой ход
  // known — плетения из плана игрока, которые ИИ видит благодаря Предвидению
  function startAi(known) {
    const s = ui.state;
    const job = { id: ++aiJobId, game: s, round: s.round, known: known || null };
    ui.aiJob = job;
    const w = getWorker();
    if (w) {
      try { w.postMessage({ id: job.id, state: aiView(s), me: 1, opts: Object.assign({ known: job.known, hidden: !setup.openGrimoire }, AI_OPTS_WORKER) }); return; } catch (err) { aiWorker = null; }
    }
    ui.aiTimer = setTimeout(() => runAiSync(job), 30);
  }
  // Что ИИ получает на вход: партия без плана игрока (его план скрыт)
  function aiView(s) {
    const st = E.clone(s);
    st.plans[0] = { tiles: [], ability: null, ready: false, skip: false };
    return st;
  }
  function runAiSync(job) {
    const s = aiView(job.game);
    const res = AI.planTurn(s, 1, Object.assign({ known: job.known, hidden: !setup.openGrimoire }, AI_OPTS_SYNC));
    finishAi(job, { tiles: s.plans[1].tiles, ability: s.plans[1].ability, notes: res ? res.notes : [] });
  }
  // План ИИ переносится в настоящую партию; если игрок уже закончил — ход срабатывает
  function finishAi(job, res) {
    if (ui.aiJob !== job) return;
    ui.aiJob = null;
    const s = ui.state;
    if (s !== job.game || s.over || s.round !== job.round || s.plans[1].ready) return;
    for (const t of res.tiles) E.planPlace(s, 1, s.players[1].hand.indexOf(t.cardId), t.x, t.y, t.rot);
    if (res.ability) E.planAbility(s, 1, res.ability.x != null ? { x: res.ability.x, y: res.ability.y } : null);
    ui.aiNotes = { round: job.round, notes: res.notes };
    // Предвидение игрока: видно одно плетение из плана ИИ
    if (s.players[0].statuses.foresight && res.tiles.length) {
      const t = res.tiles[Math.floor(Math.random() * res.tiles.length)];
      ui.foreseen = { round: job.round, tile: t };
      s.log.push({ round: job.round, text: `👁 Предвидение: ИИ выложит «${CARD_BY_ID[t.cardId].name}» в клетку ${t.x + 1}:${t.y + 1}.`, kind: 'ai' });
      if (!s.plans[0].ready) flashInfo(`<span class="spell">👁 Предвидение:</span> ИИ выложит «${CARD_BY_ID[t.cardId].name}» в клетку ${t.x + 1}:${t.y + 1} (отмечено на поле).`);
    }
    E.planReady(s, 1);
    if (s.round !== job.round || s.over) onResolved(job.round);
    else renderAll();
  }

  // Двигает партию: ИИ думает в фоне, игрок планирует одновременно
  function step() {
    const s = ui.state;
    if (s.over) { ui.planner = null; renderAll(); setTimeout(showGameOver, 500); return; }
    const round = s.round;
    // ИИ с Предвидением думает после игрока: ему откроется одно плетение из плана игрока
    const aiWaits = !!s.players[1].statuses.foresight && !s.plans[0].ready;
    if (!s.plans[1].ready && !aiWaits && !(ui.aiJob && ui.aiJob.round === round && ui.aiJob.game === s)) startAi();
    if (s.plans[0].ready) { ui.planner = null; renderAll(); return; } // игрок пропускает ход — ждём ИИ
    ui.planner = 0; resetSelection(); renderAll();
    if (aiWaits) flashInfo('<span class="spell">👁 У ИИ Предвидение:</span> он увидит одно плетение из вашего плана и будет думать после вас.');
    if (s.players[0].prophecy && s.players[0].prophecy.length) showProphecy();
  }
  // Прорицание: выбрать израсходованное плетение, чей заряд вернётся сразу
  function showProphecy() {
    const s = ui.state;
    const list = s.players[0].prophecy;
    const cards = list.map((id) => { const c = CARD_BY_ID[id]; return `<div class="hcard">${tileSVG(c.conns, c.comps, 0, false)}<div class="cname">${c.name}</div><div class="small-muted">${cardDesc(c)}</div></div>`; }).join('');
    overlay(`<h2>☉ Прорицание</h2><p>Выберите плетение — его заряд вернётся в гримуар сразу.</p><div class="hand" style="min-height:0">${cards}</div>`,
      list.map((id, i) => [CARD_BY_ID[id].name, i ? 'ghost' : 'primary', () => { E.chooseProphecy(s, 0, i); renderAll(); }]));
  }

  // Замысел ИИ раскрывается в хронике, когда ход сработал (сразу после строки «плетения срабатывают»)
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
    for (const c of s.lastCast) {
      for (const [x, y] of c.cells.concat(...c.beams)) {
        const node = ui.cells[y * s.w + x];
        node.classList.remove('flash'); void node.offsetWidth; node.classList.add('flash');
      }
    }
    if (s.over) { setTimeout(showGameOver, s.lastCast.length ? 1100 : 300); return; }
    ui.aiTimer = setTimeout(step, s.lastCast.length ? 700 : 200);
  }

  function endTurn() {
    if (!canPlan()) return;
    const s = ui.state;
    const round = s.round;
    const pi = ui.planner;
    ui.planner = null; resetSelection();
    const tiles = s.plans[pi].tiles;
    E.planReady(s, pi);
    if (s.round !== round || s.over) { onResolved(round); return; }
    // ИИ ждал игрока (Предвидение): теперь он видит одно плетение из его плана
    if (!s.plans[1].ready && !ui.aiJob) startAi(tiles.length ? [Object.assign({}, tiles[Math.floor(Math.random() * tiles.length)])] : []);
    renderAll(); // ИИ ещё думает — ход сработает, когда он закончит
  }
  function undo() {
    if (!canPlan()) return;
    if (E.planUndo(ui.state, ui.planner)) { ui.sel = null; ui.targeting = false; renderAll(); }
  }

  function buildBoard() {
    const s = ui.state;
    const b = $('#board');
    b.innerHTML = '';
    b.style.setProperty('--cols', s.w);
    b.style.setProperty('--rows', s.h);
    $('#zones').style.setProperty('--cols', s.w);
    $('.center').style.width = '';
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
    const s = ui.state;
    const t = shownBoard()[y * s.w + x];
    if (ui.targeting) {
      // прицел способности: активное плетение на настоящем поле
      const real = E.cell(s, x, y);
      if (real && !real.burnt && canPlan() && E.planAbility(s, ui.planner, { x, y })) { ui.targeting = false; renderAll(); return; }
      flashInfo('<span class="bad">Выберите активное (не выгоревшее) плетение на поле — не запланированное. Esc — отмена.</span>');
      return;
    }
    if (ui.sel == null || !canPlan() || t) {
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
    if (ui.sel == null || ui.planner == null) return null;
    const id = ui.state.players[ui.planner].hand[ui.sel];
    return id ? CARD_BY_ID[id] : null;
  }

  function tryPlace(x, y) {
    const s = ui.state;
    const card = selectedCard();
    if (!card) return;
    const pi = ui.planner;
    const cost = E.placeCost(s, pi, card.id, x);
    if (!E.canAfford(s.players[pi], cost.total)) { flashInfo(`<span class="bad">Не хватает ни маны, ни здоровья: нужно ${cost.total}.</span>`); return; }
    if (!E.planPlace(s, pi, ui.sel, x, y, ui.rot)) {
      flashInfo('<span class="bad">Сюда это плетение не встаёт: стороны не совпадают с соседями. Поверните его (R).</span>');
      return;
    }
    ui.sel = null; ui.touchPending = null;
    renderAll();
  }

  function rotate() {
    if (ui.sel == null) return;
    ui.rot = (ui.rot + 1) % 4;
    renderHand(); renderHover();
  }

  // ---------- Что сейчас под курсором ----------
  function hoverModel() {
    const s = ui.state;
    if (!s || !ui.hover) return null;
    const key = [ui.hover, ui.sel, ui.rot, s.nextTileId, s.log.length, ui.planner, s.round, ui.planner != null ? s.plans[ui.planner].tiles.length : -1].join('|');
    if (ui._hmKey !== key) { ui._hmKey = key; ui._hm = computeHoverModel(s); }
    return ui._hm;
  }
  function computeHoverModel(s) {
    const [x, y] = ui.hover;
    const hs = hintState();
    const t = E.cell(hs, x, y);
    const closer = ui.planner != null ? ui.planner : viewer() != null ? viewer() : s.initiative;
    if (t && !t.burnt) {
      const g = E.groupOf(hs, t);
      const fc = E.forecast(hs, g, closer);
      return { kind: 'tile', tile: t, planned: !!t.planned, group: g.map((q) => [q.x, q.y]), recipe: fc.r, forecast: fc, open: E.openEnds(hs, g).length };
    }
    if (t) return { kind: 'burnt', tile: t };
    const card = selectedCard();
    if (card && canPlan()) {
      const pv = E.previewPlacement(s, ui.planner, ui.sel, x, y, ui.rot);
      if (!pv) return null;
      if (!pv.legal) return { kind: 'ghost', pv, card };
      const fc = pv.casts[0] || pv.ifClosed;
      return { kind: 'ghost', pv, card, group: pv.group, recipe: fc.r, forecast: fc, closes: pv.casts.length > 0, open: pv.openEnds };
    }
    return { kind: 'empty' };
  }

  // Цвет траектории: красная — вред, зелёная — польза. Старение и Зеркало вредны, если летят в противника.
  function beamClass(r) {
    if (r.kind !== 'spell') return 'neutral';
    if (!r.action || ['strike', 'force', 'charm'].includes(r.action)) return '';
    if (r.action === 'age' || r.action === 'reflect') return r.beams.some((b) => b.target != null && b.target !== r.closer) ? '' : 'benef';
    return 'benef';
  }

  // ---------- Рендер ----------
  function renderHover() { renderBoard(); renderMages(); renderInfo(); }
  function renderAll() { renderTurn(); renderMages(); renderZones(); renderBoard(); renderHand(); renderLog(); renderInfo(); }

  function renderTurn() {
    $('#btn-grimoire').hidden = !setup.openGrimoire;
    const s = ui.state;
    let txt;
    if (s.over) txt = 'Дуэль окончена';
    else {
      txt = `Ход ${s.round}. Инициатива: <span class="dot" style="background:${PLAYER_COLORS[s.initiative]}"></span>${esc(s.players[s.initiative].name)}`;
      if (ui.planner != null) txt += `. Планирует <b style="color:${PLAYER_COLORS[ui.planner]}">${esc(s.players[ui.planner].name)}</b>`;
      else if (s.players.some((m, i) => m.ai && !s.plans[i].ready)) txt += '. ИИ думает…';
    }
    $('#turn-label').innerHTML = txt;
  }

  const statusChips = (b) => Object.entries(b.statuses).map(([k, v]) => `<span class="status ${k}">${E.STATUS_NAMES[k]}${k !== 'statue' ? ' ' + v : ''}</span>`).join('');

  function mageHTML(i) {
    const s = ui.state;
    const m = s.players[i];
    const plan = s.plans[i];
    let badge = '';
    if (!s.over) {
      if (plan.skip) badge = '<div class="plan-badge skip">пропускает ход</div>';
      else if (plan.ready) badge = '<div class="plan-badge ready">✓ ход готов</div>';
      else if (ui.planner === i) badge = `<div class="plan-badge">планирует, плетений: ${plan.tiles.length}${plan.ability ? ' + способность' : ''}</div>`;
      else badge = '<div class="plan-badge">думает…</div>';
    }
    return `
      <div class="mname"><span style="color:${PLAYER_COLORS[i]}">${esc(m.name)}</span><small>${m.cls ? CLASSES[m.cls].glyph + ' ' + CLASSES[m.cls].name : ''}</small></div>
      <div class="mstat" title="Здоровье">♥ <div class="barv hp"><i style="width:${Math.max(0, m.hp) / RULES.maxHp * 100}%"></i></div><b>${m.hp}</b></div>
      <div class="mstat" title="Мана (максимум ${RULES.maxMana}, +${RULES.manaPerTurn} за ход)">✦ <div class="barv mana"><i style="width:${Math.min(100, m.mana / RULES.maxMana * 100)}%"></i></div><b>${m.mana}</b></div>
      <div class="mstat" title="Щит поглощает урон до здоровья">⛨ щит <b>${m.shield}</b></div>
      <div class="mstat minor" title="Заряды плетений гримуара (связующие есть всегда)">заряды <b>${charges(m)}</b></div>
      <div class="mstat minor" title="Заряды выгоревших плетений, которые скоро вернутся">перезарядка <b>${m.recharge.length}</b></div>
      <div class="mstat compact">заряды ${charges(m)}, перезарядка ${m.recharge.length}</div>
      ${i === 1 ? grimoireList(m) : ''}
      <div class="statuses">${statusChips(m)}</div>
      ${badge}`;
  }

  const charges = (m) => m.grimoire.reduce((a, g) => a + g.charges, 0);
  // Гримуар ИИ — виден, только если включена опция «открыт»
  function grimoireList(m) {
    if (!setup.openGrimoire) return '<div class="grim"><div class="grim-title">📖 Гримуар ИИ скрыт</div></div>';
    return `<div class="grim"><button class="grim-title" data-grimoire title="Открыть гримуар ИИ с описанием плетений">📖 Гримуар ИИ ▸</button>${m.grimoire.map((g) => `<div class="${g.charges ? '' : 'spent'}" title="${esc(cardRules(CARD_BY_ID[g.cardId]))}">${esc(CARD_BY_ID[g.cardId].name)} <b>${g.charges}/${g.max}</b></div>`).join('')}</div>`;
  }
  // Окно с гримуаром ИИ: карточки плетений, заряды, перезарядка
  function showAiGrimoire() {
    const s = ui.state;
    if (!s || !setup.openGrimoire) return;
    const m = s.players[1];
    const cards = m.grimoire.map((g) => {
      const c = CARD_BY_ID[g.cardId];
      const soon = m.recharge.filter((x) => x.cardId === g.cardId).map((x) => Math.max(1, x.round - s.round));
      const st = g.charges ? `заряды ${g.charges}/${g.max}` : `0/${g.max}`;
      const back = soon.length ? `, ↻ через ${Math.min(...soon)}` : '';
      return `<div class="hcard${g.charges ? '' : ' dim'}" title="${esc(cardRules(c))}"><span class="cost">${c.cost}✦</span>${tileSVG(E.rotateMask(c.conns, defaultRotation(c, 1)), c.comps, 1, false)}<div class="cname">${c.name}</div><div class="small-muted">${st}${back}</div><div class="small-muted">${cardDesc(c)}</div></div>`;
    }).join('');
    overlay(`<h2>📖 Гримуар ИИ (${CLASSES[m.cls].glyph} ${CLASSES[m.cls].name})</h2>
      <p class="small-muted">Плетения, заряды и перезарядка. Связующие есть у ИИ всегда. Наведите на карточку — описание компонентов.</p>
      <div class="grim-cards">${cards}</div>`, [['Закрыть', 'primary', null]]);
  }
  function lineHTML(i) {
    const m = ui.state.players[i];
    let h = `<div class="lname">Линия созданий</div>`;
    if (!m.creatures.length) return h + '<div class="crt-empty">пусто — удары идут прямо в мага</div>';
    m.creatures.forEach((c, k) => {
      h += `<div class="crt${k === 0 ? ' first' : ''}" title="${esc(c.name)}: ${esc(E.CREATURES[c.kind].ability)}${k === 0 ? '. Стоит первым — ловит направленные в мага заклинания.' : ''}">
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
    if (hm && hm.recipe && hm.recipe.kind === 'spell') {
      for (const b of hm.recipe.beams) if (b.target != null) marks[b.target] = beamClass(hm.recipe) === 'benef' ? 'benef' : 'harm';
    }
    for (const i of [0, 1]) {
      const box = $('#mage-' + i);
      box.className = `mage-col p${i}` + (ui.planner === i ? ' active' : '') + (marks[i] ? ' ' + marks[i] : '');
      box.innerHTML = mageHTML(i);
      const line = $('#line-' + i);
      const hitsLine = marks[i] && s.players[i].creatures.length;
      line.className = `creature-line p${i}` + (hitsLine ? ' ' + marks[i] : '');
      line.innerHTML = lineHTML(i);
    }
  }

  function renderZones() {
    const s = ui.state;
    const v = viewer();
    const z = $('#zones');
    z.innerHTML = '';
    for (let x = 0; x < s.w; x++) {
      const c = v == null ? 0 : E.zoneSurcharge(s, v, x);
      const span = el('span', c ? 'z' + Math.min(6, c) : '', v == null ? '' : c ? '+' + c : '0');
      span.title = v == null ? '' : c ? `Доплата за дальность: +${c} маны` : 'Своя зона: без доплаты';
      z.appendChild(span);
    }
  }

  function legalSet() {
    const s = ui.state;
    const card = selectedCard();
    const set = new Set();
    if (!card || !canPlan()) return set;
    const pi = ui.planner;
    const conns = E.rotateMask(card.conns, ui.rot);
    for (let x = 0; x < s.w; x++) {
      if (!E.canAfford(s.players[pi], E.placeCost(s, pi, card.id, x).total)) continue;
      for (let y = 0; y < s.h; y++) if (E.canPlace(s, x, y, conns, pi)) set.add(y * s.w + x);
    }
    return set;
  }

  function renderBoard() {
    const s = ui.state;
    if (!s) return;
    const board = shownBoard();
    const hs = hintState();
    const legal = legalSet();
    const openSet = new Set();
    for (const g of E.activeGroups(hs)) for (const e of E.openEnds(hs, g)) openSet.add(e.y * s.w + e.x);
    const hm = hoverModel();
    const inGroup = new Set(), path = new Map();
    let pathCls = '';
    if (hm && hm.group) {
      for (const [x, y] of hm.group) inGroup.add(y * s.w + x);
      if (hm.recipe && hm.recipe.kind === 'spell') {
        pathCls = beamClass(hm.recipe);
        const rev = hm.recipe.revive;
        for (const b of hm.recipe.beams) {
          let budget = E.pathBudget(hm.recipe);
          b.cells.forEach(([x, y], k) => {
            const i = y * s.w + x;
            const t = board[i];
            let destroys = false, revives = false;
            if (t && !inGroup.has(i) && budget > 0) {
              if (rev && t.burnt) { revives = true; budget--; }
              else if (!rev && !t.burnt && !E.isBend(t)) { destroys = true; budget--; }
            }
            const prev = path.get(i);
            path.set(i, { arrow: prev ? prev.arrow : (b.arrows ? b.arrows[k] : b.dir.arrow), destroys: destroys || (prev && prev.destroys), revives: revives || (prev && prev.revives) });
          });
        }
      }
    }
    const card = selectedCard();
    const v = viewer();
    const targets = ui.targeting ? new Set(E.abilityTargets(s).map(([x, y]) => y * s.w + x)) : null;
    for (let i = 0; i < ui.cells.length; i++) {
      const node = ui.cells[i];
      const t = board[i];
      const x = i % s.w, y = Math.floor(i / s.w);
      const isHover = ui.hover && ui.hover[0] === x && ui.hover[1] === y;
      const zc = v == null ? 0 : E.zoneSurcharge(s, v, x);
      let cls = 'cell' + (zc ? ' z' + Math.min(6, zc) : '');
      let html = '';
      if (t) {
        html = tileSVG(t.conns, CARD_BY_ID[t.cardId].comps, t.owner, t.burnt);
        if (t.planned) cls += ' planned';
        if (t.charge) html += `<span class="charge" title="Отсроченное заклинание: сработает в начале хода ${t.charge.fireRound}">⏳${Math.max(0, t.charge.fireRound - s.round)}</span>`;
      } else {
        if (legal.has(i)) cls += ' legal';
        if (openSet.has(i)) cls += ' open-end';
        if (isHover && card && canPlan()) {
          html = tileSVG(E.rotateMask(card.conns, ui.rot), card.comps, ui.planner, false);
          cls += ' ghost ' + (legal.has(i) ? 'ok' : 'bad');
        }
      }
      if (inGroup.has(i)) cls += ' ingroup';
      if (targets && targets.has(i)) cls += ' target';
      const p = path.get(i);
      if (p) { cls += ' path' + (pathCls ? ' ' + pathCls : '') + (p.destroys ? ' destroy' : '') + (p.revives ? ' revive' : ''); html += `<span class="beam">${p.arrow}</span>`; }
      const fs = ui.foreseen && ui.foreseen.round === s.round && !s.over ? ui.foreseen.tile : null;
      if (fs && fs.x === x && fs.y === y && !t) { cls += ' foreseen'; html = tileSVG(fs.conns, CARD_BY_ID[fs.cardId].comps, 1, false) + '<span class="beam">👁</span>'; }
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
    const can = canPlan();
    {
      // Гримуар: по карточке на вид плетения с зарядами (пустые — с отсчётом перезарядки), затем связующие
      const p = s.players[vi];
      ui.slots = handSlots(p);
      ui.slots.forEach((slot) => {
        const card = CARD_BY_ID[slot.cardId];
        const i = p.hand.indexOf(slot.cardId);
        const box = el('div', 'hcard' + (slot.link ? ' link' : ''));
        if (i >= 0 && ui.sel === i && can) box.classList.add('sel');
        if (i < 0 || !E.canAfford(p, card.cost) || !can) box.classList.add('dim');
        const rot = i >= 0 && ui.sel === i ? ui.rot : defaultRotation(card, vi);
        const badge = slot.link ? '∞' : slot.charges ? `×${slot.charges}` : (slot.back ? `↻${slot.back}` : '×0');
        box.innerHTML = `<span class="cost">${card.cost}✦</span><span class="charges${slot.charges || slot.link ? '' : ' none'}">${badge}</span>${tileSVG(E.rotateMask(card.conns, rot), card.comps, vi, false)}<div class="cname">${card.name}</div><div class="small-muted">${cardDesc(card)}</div>`;
        box.title = `${card.name}. ${cardRules(card)} Базовая стоимость ${card.cost} (+ доплата за дальность). ` +
          (slot.link ? 'Связующее: есть всегда.' : `Заряды: ${slot.charges} из ${slot.max}${slot.back ? `; ближайший вернётся через ${slot.back} ход.` : '.'}`);
        box.onclick = () => {
          if (!can || i < 0) return;
          if (ui.sel === i) rotate();
          else { ui.sel = i; ui.targeting = false; ui.rot = defaultRotation(card, vi); ui.touchPending = null; renderHand(); renderHover(); }
        };
        h.appendChild(box);
      });
    }
    const plan = ui.planner != null ? s.plans[ui.planner] : null;
    $('#btn-rotate').disabled = !can || ui.sel == null;
    $('#btn-undo').disabled = !can || !(plan.tiles.length || plan.ability);
    const be = $('#btn-end');
    be.disabled = !can;
    be.textContent = can && plan.tiles.length ? `Завершить ход (${plan.tiles.length})` : 'Завершить ход';
    // способность класса
    const btn = $('#btn-ability');
    const me = vi != null ? s.players[vi] : null;
    const ab = me ? E.abilityOf(me) : null;
    btn.hidden = !ab;
    if (ab) {
      const planned = plan && plan.ability;
      btn.textContent = planned ? `✓ ${ab.name}` : `${CLASSES[me.cls].glyph} ${ab.name} (${abilityCost(ab)})`;
      btn.title = `${ab.name} (${abilityCost(ab)}, раз за ход${ab.instant ? ', действует сразу' : ', срабатывает в конце хода первой'}): ${ab.desc}`;
      btn.disabled = !(can && E.canUseAbility(s, ui.planner));
      btn.classList.toggle('on', !!ui.targeting || !!planned);
    }
  }

  // Карточки руки: виды гримуара (заряды, перезарядка) и связующие
  function handSlots(p) {
    const s = ui.state;
    const out = p.grimoire.map((g) => {
      const soon = p.recharge.filter((x) => x.cardId === g.cardId).map((x) => Math.max(1, x.round - s.round));
      return { cardId: g.cardId, charges: g.charges, max: g.max, back: soon.length ? Math.min(...soon) : 0 };
    });
    for (const id of D.LINK_IDS) out.push({ cardId: id, link: true });
    return out;
  }

  // Поворот по умолчанию — горизонтально, по линии «свой край → противник»:
  // фокус смотрит на противника, у остальных связи — влево-вправо,
  // а у концевых плетений связь смотрит к противнику (они хвост узора), у Пространства — к себе (голова узора).
  function defaultRotation(card, who) {
    const toward = who === 1 ? 8 : 2, back = who === 1 ? 2 : 8;
    const isSpace = card.comps.some((c) => COMPONENTS[c].kind === 'space');
    let best = 0, bestScore = -1;
    for (const r of E.uniqueRotations(card.conns)) {
      const m = E.rotateMask(card.conns, r);
      let score = popcount(m & 10) * 4;
      if (m & (isSpace ? back : toward)) score += 2;
      if (m & 4) score += 1; // при прочих равных — вниз (стабильный выбор)
      if (score > bestScore) { bestScore = score; best = r; }
    }
    return best;
  }

  function renderLog() {
    const s = ui.state;
    const box = $('#log');
    box.innerHTML = s.log.slice(-150).map((l) => `<div class="${l.kind}">${esc(l.text)}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  let infoFlash = null;
  function flashInfo(html) { infoFlash = html; renderInfo(); setTimeout(() => { infoFlash = null; renderInfo(); }, 2200); }

  // Состав узора → итог
  function recipeHTML(r) {
    const parts = [];
    for (const a of r.actionIds) parts.push(`${COMPONENTS[a].glyph} ${COMPONENTS[a].name}${r.actions[a] > 1 ? ' ×' + r.actions[a] : ''}`);
    for (const e of Object.keys(r.rawEssences).sort()) parts.push(`${COMPONENTS[e].glyph} ${COMPONENTS[e].name}${r.rawEssences[e] > 1 ? ' ×' + r.rawEssences[e] : ''}`);
    for (const nz of r.neutralized) parts.push(`<span class="bad">${COMPONENTS[nz.a].glyph}↔${COMPONENTS[nz.b].glyph} гасят друг друга${nz.n > 1 ? ' ×' + nz.n : ''}</span>`);
    const SPACE_TXT = { focus: 'фокус', seek: 'гончая' };
    for (const sp of r.spaceIds) {
      const arrows = r.beams.filter((b) => b.comp === sp).map((b) => b.dir.arrow).join('');
      parts.push(`${COMPONENTS[sp].glyph} ${SPACE_TXT[sp]} ${arrows}${sp === 'seek' ? ' (в противника замкнувшего)' : ''}`);
    }
    for (const t of r.timeIds) parts.push(`${COMPONENTS[t].glyph} ${COMPONENTS[t].name.toLowerCase()}`);
    if (r.blood) parts.push(`🩸 кровь${r.blood > 1 ? ' ×' + r.blood : ''} (+${RULES.pactPower * r.blood} мощи, −${RULES.pactCost * r.blood} здоровья замкнувшему)`);
    const comp = parts.join(', ') || 'пустые связующие';
    let result;
    if (r.kind === 'unstable') result = `<span class="bad">Нестабильно (${r.reason}): при замыкании взорвётся и снесёт плетения вокруг.</span>`;
    else if (r.kind === 'fizzle') result = `<span class="bad">Рассеется: ${r.reason}.</span>`;
    else {
      const elx = D.elementInfo(r.element);
      const act = ACTION_DESC[r.action || 'none'];
      const elDesc = r.element === 'pure' ? '' : `; ${elx.name}: ${elx.desc}`;
      result = `<span class="spell">«${esc(r.name)}»</span> — ${act}${r.action === 'strike' || !r.action ? elDesc : ''}`;
      if (r.beams.length > 1) result += `; мощь делится на ${r.beams.length} луча`;
      if (r.delay) result += `; <b>сработает через ${RULES.delayRounds} хода</b>, мощь ×${RULES.delayPowerMul}`;
      if (r.past) result += `; цель сначала откатится на ${RULES.pastRounds} хода назад`;
    }
    const pw = r.effP !== r.P ? `${r.effP} (с отсрочкой)` : r.P;
    let line = `<span class="recipe">${comp}</span> → ${result}<br>Узор: ${r.S} плет., мощь <b>${pw}</b>${r.beams.length > 1 ? ` (по ${r.beamPower} на луч)` : ''}. ${r.revive ? `Луч возвращает до ${E.pathBudget(r)} выгоревших плетений на пути.` : `Луч гасит до ${r.element === 'fire+storm+water' ? 'всех' : E.pathBudget(r)} плетений на пути.`}`;
    if (r.kind === 'spell' && r.action === 'strike') {
      line += (r.beamPower >= RULES.overflowPower) ? ` <b>Мощь ≥ ${RULES.overflowPower}: урон сверх создания пройдёт в мага.</b>` : ` Мощь < ${RULES.overflowPower}: остановится на первом создании.`;
    }
    return line;
  }

  function renderInfo() {
    const s = ui.state;
    const box = $('#info');
    if (!s) return;
    if (infoFlash) { box.innerHTML = infoFlash; return; }
    if (ui.targeting && ui.planner != null) {
      const ab = E.abilityOf(s.players[ui.planner]);
      box.innerHTML = `<span class="spell">«${ab.name}»</span> (${abilityCost(ab)}): щёлкните активное плетение на поле — ${ab.desc}. Сработает в конце хода. Esc или кнопка способности — отмена.`;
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
      const when = hm.tile.charge ? `Заряжен, сработает в начале хода ${hm.tile.charge.fireRound}` : hm.open ? `Если замкнуть (осталось связей: <b>${hm.open}</b>)` : 'Сработает в конце хода';
      const pl = hm.planned ? ' <i>— ваш план, появится в конце хода</i>' : '';
      box.innerHTML = `«${c.name}» (${esc(s.players[hm.tile.owner].name)})${pl}.<br>${recipeHTML(hm.recipe)}<br>${when}: <b>${esc(hm.forecast.parts.join('; '))}</b>`;
      return;
    }
    if (hm && hm.kind === 'ghost') {
      const pv = hm.pv;
      const c = pv.cost;
      const costTxt = `Стоимость: ${c.base}` + (c.zone ? ` + ${c.zone} за дальность` : '') + (c.mire ? ' + 1 вязкость' : '') + (c.blind ? ' + 2 ослепление' : '') + ` = <b>${c.total}</b> маны`;
      if (!pv.legal) { box.innerHTML = `<span class="bad">Нельзя: стороны не совпадают с соседними плетениями.</span> Поверните плетение (R). ${costTxt}.`; return; }
      const payTxt = !pv.affordable ? ' <span class="bad">(не хватает ни маны, ни здоровья)</span>' : pv.split.hp ? ` <span class="bad">— маны мало: ${pv.split.mana} маной и ${pv.split.hp} здоровьем</span>` : '';
      let txt = `«${hm.card.name}» — ${costTxt}${payTxt}.<br>${recipeHTML(hm.recipe)}<br>`;
      txt += hm.closes ? `<span class="ok">✦ Замкнёт узор — сработает в конце хода</span> (если противник не помешает): <b>${esc(hm.forecast.parts.join('; '))}</b>` :
        `Открытых связей останется: <b>${hm.open}</b>. Если замкнуть: ${esc(hm.forecast.parts.join('; '))}`;
      if (ui.lastPointer !== 'mouse') txt += '<br><i>Коснитесь ещё раз, чтобы запланировать.</i>';
      box.innerHTML = txt;
      return;
    }
    if (hm && hm.kind === 'empty' && ui.hover && viewer() != null) {
      const z = E.zoneSurcharge(s, viewer(), ui.hover[0]);
      box.innerHTML = (z ? `Доплата за дальность в этой колонке: <b>+${z}</b> маны за плетение.` : 'Ваша зона: без доплаты.') + ' Наведите на плетение, чтобы увидеть узор и траекторию.';
      return;
    }
    if (card && canPlan()) { box.innerHTML = `Выбрано «${card.name}» (${cardDesc(card)}). Наведите на клетку; R или правый клик — повернуть.`; return; }
    if (canPlan()) {
      const n = s.plans[ui.planner].tiles.length;
      box.innerHTML = `Планируйте ход: выкладывайте сколько угодно плетений из руки (плата сразу, пунктир — ваш план, противник его не видит). ` +
        (n ? `Запланировано: <b>${n}</b>. ` : '') + 'Нажмите «Завершить ход» — план обоих магов появится на поле одновременно и сработает.';
      return;
    }
    box.innerHTML = s.over ? esc(s.endReason) : 'Противник планирует ход…';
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
    const row = ([k, v]) => `<tr><td>${k.split('+').map((e) => COMPONENTS[e].glyph).join(' + ')} ${v.name}</td><td>${v.desc}</td></tr>`;
    const triples = Object.entries(ELEMENTS).filter(([k]) => k.split('+').length === 3).map(row).join('');
    const combos = Object.entries(ELEMENTS).filter(([k]) => k.split('+').length === 2).map(row).join('');
    const singles = ['fire', 'water', 'ice', 'storm', 'earth', 'life'].map((k) => `<tr><td>${COMPONENTS[k].glyph} ${ELEMENTS[k].name}</td><td>${ELEMENTS[k].desc}</td></tr>`).join('');
    const zc = RULES.zoneCost;
    overlay(`<div class="rules">
      <h2>Правила</h2>
      <p>Вы слева, ИИ справа. Поле ${RULES.height}×${RULES.width} (по вертикали × по горизонтали). Плетения, соединённые совпадающими связями, образуют <b>узор</b>. Когда у узора не остаётся связей в пустые клетки, он срабатывает. Край поля и выгоревшие плетения закрывают связи.</p>
      <h3>Одновременный ход</h3>
      <p>Оба мага планируют ход <b>одновременно и втайне</b>: можно выложить сколько угодно плетений из гримуара и применить способность школы. Плата списывается сразу; запланированное видно только вам (пунктир), «Отменить» возвращает последнее. Когда оба нажали «Завершить ход», всё срабатывает разом: сначала способности, затем плетения обоих появляются на поле, затем срабатывают замкнутые узоры. Узор «замкнул» тот, чьих новых плетений в нём больше (при равенстве — у кого инициатива; она переходит каждый ход). Если оба выложили плетение в одну клетку — <b>оба сгорают</b>.</p>
      <h3>Гримуар</h3>
      <p>Колоды и случайного добора нет: маг заранее сплетает <b>гримуар</b> из ${RULES.threadBudget} нитей силы — до ${RULES.grimoireTypes} видов плетений своей школы и нейтральных, у каждого 1–${RULES.maxCharges} <b>заряда</b>; заряд стоит столько нитей, сколько базовая мана плетения. Весь гримуар доступен каждый ход. Выкладка тратит заряд; когда плетение выгорит, заряд вернётся через ${RULES.rechargeRounds} хода (↻ на карточке). <b>Связующие</b> (${D.LINK_IDS.map((id) => CARD_BY_ID[id].name).join(', ')}) есть всегда и без зарядов. Гримуар ИИ можно сделать открытым или скрытым (в меню); скрытый ИИ тоже не знает ваш. Открытый гримуар ИИ — кнопка <b>📖 Гримуар ИИ</b> вверху или ссылка в панели ИИ.</p>
      <h3>Линия созданий</h3>
      <p>Между магом и полем — линия созданий (до ${RULES.maxCreatures}). Все заклинания, направленные в мага, сначала ловит <b>первое</b> создание: кто призван первым, тот и ловит. Создание с <b>самопожертвованием</b> (Ледяной страж, Медведь, Барьер) встаёт в начало линии. <b>Барьер</b> — неживое создание: статусов не принимает, очаровать его нельзя. Урон сверх здоровья создания проходит в мага, только если мощь луча не меньше ${RULES.overflowPower} (огненный шторм пробьёт, огненная стрела — нет). Нет созданий — весь удар в мага.</p>
      <h3>Пространство — куда летит</h3>
      <p>Направление задают концевые плетения Пространства. <b>➤ Фокус</b> — луч по стрелке. <b>◎ Гончая</b> — в противника того, кто замкнул узор. <b>↪ Излом</b> (Арканист) сам лучей не пускает: любой луч, проходящий через него, поворачивает по его стрелке, а сам Излом луч не гасит. Луч ушёл за левый край — попал в левого мага, за правый — в правого, вверх или вниз — мимо. Важно направление, а не автор. Без Пространства узор рассеивается. Мощь делится поровну между лучами.</p>
      <p>Луч проходит сквозь плетения и <b>гасит</b> их — до половины своей мощи, начиная с ближних. Если чужой узор лишился последних открытых связей, он срабатывает — <b>цепная реакция</b>.</p>
      <h3>Время — когда сработает</h3>
      <p>Без Времени — в конце хода. <b>⏳ Отсрочка</b>: узор заряжается и срабатывает в начале хода через ${RULES.delayRounds}, с мощью ×${RULES.delayPowerMul}; если луч погасит его плетение — развеется. <b>⟲ Откат</b>: цель сначала возвращается в состояние ${RULES.pastRounds} хода назад, потом получает эффект. Сочетаются. <b>↺ Возврат</b>: луч не гасит плетения на пути, а оживляет выгоревшие — они становятся вашими. Призыв с Отсрочкой приводит <b>Стража грядущего</b>, Призыв с Откатом — <b>Эхо</b> последнего погибшего создания цели.</p>
      <h3>Что делает заклинание</h3>
      <p>Действие задаёт форму: ⚔ Удар, ⛨ Щит, ✚ Исцеление, ♞ Призыв (создание в линию), ◈ Прозрение (добор), ✺ Подпитка (мана) и действия школ: ✦ Сила, ▦ Барьер, ◐ Зеркало, ⌛ Старение, ☉ Прорицание, 👁 Предвидение, ♥ Очарование. Действуют на того, в кого попал луч — направляйте их в себя.</p>
      <table>${Object.entries(ACTION_DESC).filter(([k]) => COMPONENTS[k]).map(([k, v]) => `<tr><td>${COMPONENTS[k].glyph} ${COMPONENTS[k].name}</td><td>${v}</td></tr>`).join('')}</table>
      <p> Без действия — чары. Сущности сплавляются в одну стихию. <b>Два разных действия</b> — узор нестабилен и взорвётся, снеся плетения вокруг.</p>
      <p>Мощь зависит от размера узора: 1→1, 2→2, 3→4, 4→6, 5→8, … до ${RULES.maxPower}. Узор из одного плетения не накладывает статусов.</p>
      <h3>Стихии</h3>
      <table>${singles}</table>
      <h3>Сплавы двух стихий</h3>
      <table>${combos}</table>
      <h3>Сплавы трёх стихий</h3>
      <table>${triples}</table>
      <h3>Противоположности</h3>
      <p><b>🔥 Огонь ↔ ❄ Лёд</b> и <b>⚡ Молния ↔ ⛰ Земля</b> гасят друг друга попарно. Вода и 🌿 Жизнь сочетаются со всеми. Исключение — Демонолог: у него огонь и лёд сплавляются в <b>Пламя бездны</b>.</p>
      <h3>Кровь</h3>
      <p><b>🩸 Кровь</b> (Демонолог): каждое такое плетение даёт узору +${RULES.pactPower} к мощи, но замкнувший платит ${RULES.pactCost} здоровья.</p>
      <h3>Мана и дальность</h3>
      <p>Ближние 3 колонки от себя — без доплаты, дальше каждая колонка дороже на 1: +${zc[3]}, +${zc[4]} … до +${zc[zc.length - 1]} у края противника. Старт — ${RULES.startMana} маны, каждый ход +${RULES.manaPerTurn} (не выше ${RULES.maxMana}). Не хватает маны — недостающее платится здоровьем 1:1, но не ниже 1.</p>
      <h3>Броня и заряды</h3>
      <p><b>Броня</b>: каждый удар слабее на ${RULES.armorPerHit}, горение не действует. Лёд, Время и удар мощью ${RULES.armorBreakPower}+ раскалывают её. <b>Прозрение</b> досрочно возвращает израсходованные заряды, <b>Прорицание</b> — заряд выбранного плетения сразу, <b>Искушение</b> отнимает у противника заряд.</p>
      <h3>Школы магии</h3>
      <p>В гримуар можно брать плетения своей школы и нейтральные. У каждой школы есть готовые гримуары агро, баланса и контроля; школа предрасположена к одной из стратегий. Способность школы — раз за ход, за ману (Жертва — за здоровье).</p>
      <table>${CLASS_IDS.map((c) => `<tr><td>${classTitle(c)}</td><td>${CLASSES[c].desc}. «${CLASSES[c].ability.name}» (${abilityCost(CLASSES[c].ability)}): ${CLASSES[c].ability.desc}</td></tr>`).join('')}</table>
      <h3>Создания</h3>
      <table>${Object.values(E.CREATURES).map((c) => `<tr><td>${c.glyph} ${c.name}</td><td>${c.ability}</td></tr>`).join('')}</table>
      <h3>Истощение</h3>
      <p>После ${RULES.fatigueStart}-го хода оба мага в начале каждого хода теряют 1, затем 2, 3… здоровья — затяжная дуэль обязательно кончится.</p>
      <h3>Конец</h3>
      <p>Победа — здоровье противника 0 или ледяная статуя. Ничья — оба пали в один ход, поле заполнено, три хода подряд без новых плетений, или обоим нечем плести.</p>
      <h3>Управление</h3>
      <p>Клик по плетению в руке — выбрать, повторный клик / R / правый клик — повернуть. Фокус сразу смотрит на противника. 1–9 — выбор плетения, Backspace — отменить последнее, Enter — завершить ход, Esc — снять выбор. Наведите на плетение, чтобы увидеть узор, траекторию и итог. На тач-экране: касание — предпросмотр, второе касание — запланировать.</p>
    </div>`, [['Понятно', 'primary', null]]);
  }

  // ---------- Кнопки ----------
  function initGameControls() {
    $('#btn-rotate').onclick = rotate;
    $('#btn-undo').onclick = undo;
    $('#btn-end').onclick = endTurn;
    $('#btn-ability').onclick = () => {
      if (!canPlan()) return;
      const s = ui.state;
      const ab = E.abilityOf(s.players[ui.planner]);
      if (!ab || !E.canUseAbility(s, ui.planner)) return;
      if (ab.target === 'tile') { ui.targeting = !ui.targeting; ui.sel = null; renderHand(); renderHover(); return; }
      if (E.planAbility(s, ui.planner, null)) renderAll();
    };
    $('#btn-menu').onclick = () => overlay('<h2>Меню</h2><p>Выйти из дуэли? Текущая партия будет потеряна.</p>', [
      ['Выйти', 'primary', () => { clearTimeout(ui.aiTimer); ui.aiJob = null; show('screen-menu'); }], ['Продолжить', 'ghost', null]]);
    $('#btn-help').onclick = showRules;
    $('#btn-grimoire').onclick = showAiGrimoire;
    $('#mage-1').addEventListener('click', (e) => { if (e.target.closest('[data-grimoire]')) showAiGrimoire(); });
    document.addEventListener('keydown', (e) => {
      if (!$('#screen-game').classList.contains('active') || !$('#overlay').classList.contains('hidden')) return;
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') rotate();
      else if (e.key === 'Escape') { ui.sel = null; ui.targeting = false; renderHand(); renderHover(); }
      else if (e.key === 'Backspace') { e.preventDefault(); undo(); }
      else if (e.key === 'Enter') { e.preventDefault(); endTurn(); }
      else if (/^[1-9]$/.test(e.key) && canPlan()) {
        const i = +e.key - 1;
        const hand = ui.state.players[ui.planner].hand;
        const slot = (ui.slots || []).filter((x) => x.link || x.charges)[i];
        const hi = slot ? hand.indexOf(slot.cardId) : -1;
        if (hi >= 0) { ui.sel = hi; ui.targeting = false; ui.rot = defaultRotation(CARD_BY_ID[hand[hi]], ui.planner); renderHand(); renderHover(); }
      }
    });
  }

  initMenu();
  initGameControls();
  window.DOM_UI = { ui, renderAll, endTurn, undo, aiMode: () => (aiWorker ? 'worker' : aiWorker === null ? 'sync' : 'not started') }; // для отладки и автотестов интерфейса
})();
