// Duels of Magicians — интерфейс.
(function () {
  'use strict';
  const D = window.DOM_DATA, E = window.DOM_ENGINE, AI = window.DOM_AI;
  const { CARDS, CARD_BY_ID, COMPONENTS, PRESET_DECKS, RULES } = D;

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  const PLAYER_COLORS = ['#9b7bff', '#f2a93b'];
  const KIND_COLORS = { action: '#ff6b6b', target: '#e9e1ff' };
  const ESS_COLORS = { fire: '#ff8a3d', water: '#4aa8ff', ice: '#bfe8ff', storm: '#ffe066', earth: '#c49a6c' };
  const compColor = (cid) => COMPONENTS[cid].kind === 'essence' ? ESS_COLORS[cid] : KIND_COLORS[COMPONENTS[cid].kind];

  // ---------- Хранилище ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* нет хранилища — не страшно */ } },
  };

  // ---------- SVG плетения ----------
  function tileSVG(conns, comps, owner, burnt) {
    const col = burnt ? '#4a4560' : owner == null ? '#8d84aa' : PLAYER_COLORS[owner];
    const bg = burnt ? '#141220' : owner == null ? '#221d33' : owner === 0 ? '#211a38' : '#2a2014';
    const ends = { 1: [50, 0], 2: [100, 50], 4: [50, 100], 8: [0, 50] };
    let lines = '';
    for (const b of [1, 2, 4, 8]) if (conns & b) {
      const [x, y] = ends[b];
      lines += `<line x1="50" y1="50" x2="${x}" y2="${y}" stroke="${col}" stroke-width="18" stroke-linecap="butt"/>`;
      lines += `<line x1="50" y1="50" x2="${x}" y2="${y}" stroke="${burnt ? '#2a2638' : '#fff'}" stroke-opacity=".35" stroke-width="4"/>`;
    }
    const ring = comps.length ? compColor(comps[0]) : col;
    const ring2 = comps[1] ? compColor(comps[1]) : ring;
    let glyphs = '';
    const g = (cid, x, fs) => `<text x="${x}" y="53" font-size="${fs}" fill="${compColor(cid)}" text-anchor="middle" dominant-baseline="middle">${COMPONENTS[cid].glyph}</text>`;
    if (comps.length === 1) glyphs = g(comps[0], 50, 28);
    else if (comps.length === 2) glyphs = g(comps[0], 38, 20) + g(comps[1], 63, 20);
    return `<svg class="tile-svg" viewBox="0 0 100 100" aria-hidden="true" style="${burnt ? 'filter:grayscale(1);opacity:.55' : ''}">
      <rect x="1" y="1" width="98" height="98" rx="8" fill="${bg}"/>
      ${lines}
      <circle cx="50" cy="50" r="27" fill="#0d0b16" stroke="${ring}" stroke-width="4"/>
      ${comps[1] ? `<path d="M50 23 A27 27 0 0 1 50 77" fill="none" stroke="${ring2}" stroke-width="4"/>` : ''}
      ${glyphs}
    </svg>`;
  }

  function cardDesc(card) {
    return card.comps.map((c) => COMPONENTS[c].name).join(' + ');
  }
  function cardKind(card) {
    if (card.comps.length > 1) return 'combo';
    return COMPONENTS[card.comps[0]].kind;
  }

  // ---------- Колоды ----------
  function allDecks() {
    const out = Object.entries(PRESET_DECKS).map(([k, v]) => ({ key: 'preset:' + k, name: v.name + ' — ' + v.desc, cards: v.cards }));
    const custom = store.get('dom_custom_decks', {});
    for (const [k, v] of Object.entries(custom)) out.push({ key: 'custom:' + k, name: '★ ' + v.name, cards: v.cards });
    return out;
  }
  function deckByKey(key) { return allDecks().find((d) => d.key === key) || allDecks()[0]; }

  // ---------- Настройки меню ----------
  const setup = store.get('dom_setup', {
    mode: 'ai', match: 'strict', burn: 'inactive',
    names: ['Маг Аметист', 'Маг Янтарь'], decks: ['preset:pyro', 'preset:storm'],
  });

  function bindSeg(id, key) {
    const seg = document.getElementById(id);
    seg.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', b.dataset.v === setup[key]);
      b.onclick = () => { setup[key] = b.dataset.v; seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); refreshMenu(); };
    });
  }

  function fillDeckSelect(sel, value) {
    sel.innerHTML = '';
    for (const d of allDecks()) { const o = el('option', null, d.name); o.value = d.key; sel.appendChild(o); }
    sel.value = value;
    if (!sel.value) sel.selectedIndex = 0;
  }

  function refreshMenu() {
    $('#label-1').textContent = setup.mode === 'ai' ? 'ИИ' : 'Игрок 2';
    for (const i of [0, 1]) {
      fillDeckSelect($('#deck-' + i), setup.decks[i]);
      $('#name-' + i).value = setup.names[i];
    }
    store.set('dom_setup', setup);
  }

  function initMenu() {
    bindSeg('opt-mode', 'mode'); bindSeg('opt-match', 'match'); bindSeg('opt-burn', 'burn');
    for (const i of [0, 1]) {
      $('#deck-' + i).onchange = (e) => { setup.decks[i] = e.target.value; store.set('dom_setup', setup); };
      $('#name-' + i).oninput = (e) => { setup.names[i] = e.target.value || ('Маг ' + (i + 1)); store.set('dom_setup', setup); };
    }
    document.querySelectorAll('[data-build]').forEach((b) => (b.onclick = () => openBuilder(+b.dataset.build)));
    $('#btn-start').onclick = startGame;
    $('#btn-rules').onclick = showRules;
    refreshMenu();
  }

  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  }

  // ---------- Конструктор колоды ----------
  const builder = { who: 0, counts: {}, filter: 'all' };

  function openBuilder(who) {
    builder.who = who;
    builder.counts = {};
    for (const id of deckByKey(setup.decks[who]).cards) builder.counts[id] = (builder.counts[id] || 0) + 1;
    $('#builder-who').textContent = setup.names[who];
    const ps = $('#builder-preset');
    ps.innerHTML = '<option value="">Загрузить готовую…</option>';
    for (const d of allDecks()) { const o = el('option', null, d.name); o.value = d.key; ps.appendChild(o); }
    ps.onchange = () => {
      if (!ps.value) return;
      builder.counts = {};
      for (const id of deckByKey(ps.value).cards) builder.counts[id] = (builder.counts[id] || 0) + 1;
      ps.value = '';
      renderBuilder();
    };
    document.querySelectorAll('#builder-filters button').forEach((b) => {
      b.onclick = () => { builder.filter = b.dataset.f; document.querySelectorAll('#builder-filters button').forEach((x) => x.classList.toggle('on', x === b)); renderBuilder(); };
    });
    $('#builder-back').onclick = () => show('screen-menu');
    $('#builder-save').onclick = saveBuilder;
    renderBuilder();
    show('screen-builder');
  }

  function builderTotal() { return Object.values(builder.counts).reduce((a, b) => a + b, 0); }

  function renderBuilder() {
    const col = $('#collection');
    col.innerHTML = '';
    for (const card of CARDS) {
      if (builder.filter !== 'all' && cardKind(card) !== builder.filter) continue;
      const n = builder.counts[card.id] || 0;
      const box = el('div', 'ccard' + (n ? ' in' : ''));
      box.innerHTML = `${tileSVG(card.conns, card.comps, null, false)}
        <div class="cname">${card.name}</div>
        <div class="cdesc">${cardDesc(card)}<br>связей: ${popcount(card.conns)} · мана: ${card.cost}</div>`;
      const ctr = el('div', 'counter');
      const minus = el('button', null, '−'), plus = el('button', null, '+'), num = el('span', null, String(n));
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
    const custom = store.get('dom_custom_decks', {});
    const key = 'p' + builder.who;
    custom[key] = { name: 'Колода ' + setup.names[builder.who], cards };
    store.set('dom_custom_decks', custom);
    setup.decks[builder.who] = 'custom:' + key;
    refreshMenu();
    show('screen-menu');
  }

  function popcount(m) { let c = 0; while (m) { c += m & 1; m >>= 1; } return c; }

  // ---------- Игра ----------
  const ui = { state: null, sel: null, rot: 0, hover: null, touchPending: null, hoverTile: null, revealed: null, aiTimer: null, lastPointer: 'mouse', cells: [] };

  function humanCanAct() {
    const s = ui.state;
    if (!s || s.over) return false;
    const p = s.players[s.current];
    return !p.ai && ui.revealed === s.current;
  }

  // Чью руку показываем
  function viewer() {
    const s = ui.state;
    if (setup.mode === 'ai') return 0;
    return ui.revealed != null ? ui.revealed : s.current;
  }

  function startGame() {
    clearTimeout(ui.aiTimer);
    const decks = [deckByKey(setup.decks[0]).cards, deckByKey(setup.decks[1]).cards];
    ui.state = E.createGame({
      decks,
      players: [{ name: setup.names[0] }, { name: setup.names[1], ai: setup.mode === 'ai' }],
      options: { matchMode: setup.match, burnMode: setup.burn },
    });
    ui.sel = null; ui.rot = 0; ui.hover = null; ui.revealed = null;
    buildBoard();
    show('screen-game');
    afterMove(true);
  }

  function buildBoard() {
    const b = $('#board');
    b.innerHTML = '';
    ui.cells = [];
    const n = ui.state.size;
    b.style.setProperty('--n', n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const c = el('div', 'cell');
      c.dataset.x = x; c.dataset.y = y;
      c.addEventListener('pointerdown', (e) => { ui.lastPointer = e.pointerType; });
      c.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { ui.hover = [x, y]; renderBoard(); renderInfo(); } });
      c.addEventListener('click', () => onCellClick(x, y));
      c.addEventListener('contextmenu', (e) => { e.preventDefault(); rotate(); });
      b.appendChild(c);
      ui.cells.push(c);
    }
    b.onpointerleave = () => { if (ui.lastPointer === 'mouse') { ui.hover = null; renderBoard(); renderInfo(); } };
  }

  function onCellClick(x, y) {
    const s = ui.state;
    const t = E.cell(s, x, y);
    if (ui.sel == null || !humanCanAct() || t) {
      ui.hover = [x, y]; ui.touchPending = null;
      renderBoard(); renderInfo();
      return;
    }
    if (ui.lastPointer !== 'mouse') {
      // на тач-экране: первое касание — предпросмотр, второе — подтверждение
      if (!ui.touchPending || ui.touchPending[0] !== x || ui.touchPending[1] !== y) {
        ui.touchPending = [x, y]; ui.hover = [x, y];
        renderBoard(); renderInfo();
        return;
      }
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
    const p = s.players[s.current];
    if (card.cost > p.mana) { flashInfo('<span class="bad">Не хватает маны.</span>'); return; }
    const ok = E.applyMove(s, { type: 'place', handIndex: ui.sel, x, y, rot: ui.rot });
    if (!ok) { flashInfo('<span class="bad">Сюда это плетение не встаёт: стороны не совпадают с соседями.</span>'); return; }
    ui.sel = null; ui.touchPending = null;
    afterMove();
  }

  function rotate() {
    if (ui.sel == null) return;
    ui.rot = (ui.rot + 1) % 4;
    renderHand(); renderBoard(); renderInfo();
  }

  function afterMove(initial) {
    const s = ui.state;
    renderAll();
    for (const c of s.lastCast) for (const [x, y] of c.cells) {
      const node = ui.cells[y * s.size + x];
      node.classList.remove('flash'); void node.offsetWidth; node.classList.add('flash');
    }
    if (s.over) { setTimeout(showGameOver, s.lastCast.length ? 900 : 200); return; }
    const p = s.players[s.current];
    if (p.ai) {
      ui.aiTimer = setTimeout(() => {
        const mv = AI.chooseMove(s, { noise: 0.4 });
        E.applyMove(s, mv);
        afterMove();
      }, s.lastCast.length ? 1100 : 650);
    } else if (setup.mode === 'hotseat' && ui.revealed !== s.current) {
      ui.revealed = null;
      renderAll();
      showHandover(initial);
    } else {
      ui.revealed = s.current;
      renderAll();
    }
  }

  // ---------- Рендер ----------
  function renderAll() { renderTurn(); renderMages(); renderBoard(); renderHand(); renderLog(); renderInfo(); }

  function renderTurn() {
    const s = ui.state;
    const p = s.players[s.current];
    $('#turn-label').innerHTML = s.over ? 'Дуэль окончена' :
      `<span class="dot" style="background:${PLAYER_COLORS[s.current]}"></span>Раунд ${s.turn} · ходит ${esc(p.name)}${p.ai ? ' (думает…)' : ''}`;
  }

  function renderMages() {
    const s = ui.state;
    s.players.forEach((m, i) => {
      const box = $('#mage-' + i);
      box.className = `mage-panel p${i}` + (s.current === i && !s.over ? ' active' : '');
      const st = Object.entries(m.statuses).map(([k, v]) => `<span class="status ${k}">${E.STATUS_NAMES[k]}${k !== 'statue' ? ' ' + v : ''}</span>`).join('');
      let cr = '';
      if (m.creature) {
        const c = m.creature;
        const cst = Object.entries(c.statuses).map(([k, v]) => `<span class="status ${k}">${E.STATUS_NAMES[k]} ${v}</span>`).join('');
        cr = `<div class="creature">${c.glyph} <b>${c.name}</b> — ${c.hp}/${c.maxHp}<div class="statuses">${cst}</div></div>`;
      }
      box.innerHTML = `
        <h3><span style="color:${PLAYER_COLORS[i]}">${esc(m.name)}</span><span class="small-muted">${m.ai ? 'ИИ' : ''}</span></h3>
        <div class="stat">Здоровье <div class="barv hp"><i style="width:${Math.max(0, m.hp) / RULES.maxHp * 100}%"></i></div><b>${m.hp}</b></div>
        <div class="stat">Мана <div class="barv mana"><i style="width:${m.mana / RULES.startMana * 100}%"></i></div><b>${m.mana}</b></div>
        <div class="stat">Щит <span></span><b>${m.shield}</b></div>
        <div class="small-muted">Колода: ${m.deck.length} · Рука: ${m.hand.length}</div>
        <div class="statuses">${st || '<span class="small-muted">без статусов</span>'}</div>
        ${cr}`;
    });
  }

  function legalSet() {
    const s = ui.state;
    const card = selectedCard();
    const set = new Set();
    if (!card || !humanCanAct()) return set;
    const conns = E.rotateMask(card.conns, ui.rot);
    for (let y = 0; y < s.size; y++) for (let x = 0; x < s.size; x++) if (E.canPlace(s, x, y, conns)) set.add(y * s.size + x);
    return set;
  }

  function renderBoard() {
    const s = ui.state;
    if (!s) return;
    const legal = legalSet();
    const openSet = new Set();
    for (const g of E.activeGroups(s)) for (const e of E.openEnds(s, g)) openSet.add(e.y * s.size + e.x);
    let groupIds = new Set();
    const hv = ui.hover && E.cell(s, ui.hover[0], ui.hover[1]);
    if (hv && !hv.burnt) groupIds = new Set(E.groupOf(s, hv).map((t) => t.id));
    const card = selectedCard();
    for (let i = 0; i < ui.cells.length; i++) {
      const node = ui.cells[i];
      const t = s.board[i];
      const x = i % s.size, y = Math.floor(i / s.size);
      const isHover = ui.hover && ui.hover[0] === x && ui.hover[1] === y;
      let cls = 'cell';
      let html = '';
      if (t) {
        html = tileSVG(t.conns, CARD_BY_ID[t.cardId].comps, t.owner, t.burnt);
        if (groupIds.has(t.id)) cls += ' ingroup';
      } else {
        if (legal.has(i)) cls += ' legal';
        if (openSet.has(i)) cls += ' open-end';
        if (isHover && card && humanCanAct()) {
          html = tileSVG(E.rotateMask(card.conns, ui.rot), card.comps, s.current, false);
          cls += ' ghost ' + (legal.has(i) && card.cost <= s.players[s.current].mana ? 'ok' : 'bad');
        }
      }
      if (node.className.replace(' flash', '') !== cls) node.className = cls + (node.classList.contains('flash') ? ' flash' : '');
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
      if (hidden) { box.classList.add('hidden-card'); box.innerHTML = '<div style="height:60px"></div><div class="cname">?</div>'; h.appendChild(box); return; }
      const mine = vi === s.current && humanCanAct();
      if (ui.sel === i && mine) box.classList.add('sel');
      if (card.cost > p.mana || !mine) box.classList.add('dim');
      const rot = ui.sel === i ? ui.rot : 0;
      box.innerHTML = `<span class="cost">${card.cost}✦</span>${tileSVG(E.rotateMask(card.conns, rot), card.comps, vi, false)}<div class="cname">${card.name}</div><div class="small-muted">${cardDesc(card)}</div>`;
      box.title = `${card.name}: ${cardDesc(card)}. Стоимость ${card.cost}.`;
      box.onclick = () => {
        if (!mine) return;
        if (ui.sel === i) rotate();
        else { ui.sel = i; ui.rot = 0; ui.touchPending = null; renderHand(); renderBoard(); renderInfo(); }
      };
      h.appendChild(box);
    });
    const can = humanCanAct();
    $('#btn-rotate').disabled = !can || ui.sel == null;
    $('#btn-discard').disabled = !can || ui.sel == null;
    $('#btn-pass').disabled = !can;
  }

  function renderLog() {
    const s = ui.state;
    const box = $('#log');
    box.innerHTML = s.log.slice(-120).map((l) => `<div class="${l.kind}">${esc(l.text)}</div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  let infoFlash = null;
  function flashInfo(html) { infoFlash = html; renderInfo(); setTimeout(() => { infoFlash = null; renderInfo(); }, 1800); }

  function describeGroup(s, g) {
    const a = E.analyze(s, g, null);
    const ends = E.openEnds(s, g).length;
    const parts = [];
    if (a.actions.size) parts.push([...a.actions].map((x) => COMPONENTS[x].name).join(', '));
    if (a.essences.length) parts.push(a.essences.map((x) => COMPONENTS[x].name).join(', '));
    const tg = [...a.targets].map((x) => COMPONENTS[x].name).join(', ') + (a.rawTargets.size ? '' : ' (по умолч.)');
    return `Узор: <b>${g.length}</b> плетений (мощь ${a.P}) · ${parts.join(' · ') || 'без действий'} → ${tg} · заклинатель: <b>${esc(s.players[a.caster].name)}</b> · открытых связей: <b>${ends}</b>`;
  }

  function renderInfo() {
    const s = ui.state;
    const box = $('#info');
    if (!s) return;
    if (infoFlash) { box.innerHTML = infoFlash; return; }
    const hv = ui.hover;
    const card = selectedCard();
    if (hv) {
      const t = E.cell(s, hv[0], hv[1]);
      if (t) {
        const c = CARD_BY_ID[t.cardId];
        box.innerHTML = t.burnt ? `Выгоревшее плетение «${c.name}» (${esc(s.players[t.owner].name)}). Связи в него закрыты.` :
          `«${c.name}» — ${cardDesc(c)} (${esc(s.players[t.owner].name)})<br>${describeGroup(s, E.groupOf(s, t))}`;
        return;
      }
      if (card && humanCanAct()) {
        const pv = E.previewPlacement(s, s.players[s.current].hand[ui.sel], hv[0], hv[1], ui.rot);
        if (!pv || !pv.legal) { box.innerHTML = '<span class="bad">Нельзя: стороны не совпадают с соседними плетениями.</span> Поверните плетение (R).'; return; }
        if (card.cost > s.players[s.current].mana) { box.innerHTML = '<span class="bad">Не хватает маны.</span>'; return; }
        let txt = `«${card.name}»: узор станет из <b>${pv.groupSize}</b> плетений, открытых связей: <b>${pv.openEnds}</b>.`;
        for (const c of pv.casts) {
          txt += `<br><span class="ok">✦ Замкнёт заклинание «${c.name}»</span> (мощь ${c.P}) → ${c.targets.map((x) => COMPONENTS[x].name).join(', ')}, заклинатель: <b>${esc(s.players[c.caster].name)}</b>`;
        }
        if (ui.lastPointer !== 'mouse') txt += '<br><i>Коснитесь ещё раз, чтобы сплести.</i>';
        box.innerHTML = txt;
        return;
      }
    }
    if (card && humanCanAct()) { box.innerHTML = `Выбрано «${card.name}» (${cardDesc(card)}, ${card.cost} маны). Наведите на клетку; R или правый клик — повернуть.`; return; }
    if (humanCanAct()) { box.innerHTML = 'Выберите плетение в руке. Наведите на плетение на поле, чтобы увидеть его узор.'; return; }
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
    overlay(`<h2 style="color:${PLAYER_COLORS[s.current]}">Ход: ${esc(p.name)}</h2><p>Передайте устройство. Рука противника скрыта.</p>`,
      [['Я готов', 'primary', () => { ui.revealed = s.current; renderAll(); }]]);
  }

  function showGameOver() {
    const s = ui.state;
    const title = s.winner === 'draw' ? 'Ничья' : `Победа: ${esc(s.players[s.winner].name)}`;
    overlay(`<h2>${title}</h2><p>${esc(s.endReason)}</p><p class="small-muted">Раундов: ${s.turn}. Здоровье: ${s.players.map((m) => esc(m.name) + ' ' + m.hp).join(' · ')}</p>`,
      [['Реванш', 'primary', startGame], ['В меню', 'ghost', () => show('screen-menu')], ['Посмотреть поле', 'ghost', null]]);
  }

  function showRules() {
    overlay(`<div class="rules">
      <h2>Правила кратко</h2>
      <p>Поле 10×10. Игроки по очереди выкладывают <b>плетения</b> из руки. У плетения 0–4 <b>связи</b> и компоненты: <b>Действие</b> (что делать), <b>Сущность</b> (чем) и <b>Цель</b> (на кого).</p>
      <h3>Узоры</h3>
      <p>Плетения, соединённые совпадающими связями, образуют <b>узор</b>. Когда у узора не остаётся связей, смотрящих в пустые клетки, он замыкается и срабатывает как <b>заклинание</b>. Связь, упёршаяся в край поля или в выгоревшее плетение, закрыта.</p>
      <p>Мощь растёт быстрее размера: 1→1, 2→2, 3→4, 4→6, 5→8, дальше +1. Узор из одного плетения не накладывает статусов.</p>
      <p><b>Заклинатель</b> — владелец большинства плетений узора (при равенстве — тот, кто замкнул). «На себя»/«На противника» считаются от заклинателя. Встраивайтесь в чужие узоры, чтобы перенаправить или ослабить их!</p>
      <h3>Сущности</h3>
      <table>
        <tr><td>💧 Вода</td><td>Мокрый (3 хода)</td></tr>
        <tr><td>❄ Лёд</td><td>Озноб → Заморожен (пропуск хода) → Ледяная статуя (поражение). Мокрого сразу замораживает.</td></tr>
        <tr><td>⚡ Молния</td><td>+1 урона; по мокрому ×2 и оглушение</td></tr>
        <tr><td>🔥 Огонь</td><td>+2 урона и горение; по мокрому — пар (без бонуса); растапливает лёд</td></tr>
        <tr><td>⛰ Земля</td><td>+1 урона; щит с Землёй вдвое сильнее; голем крепче</td></tr>
      </table>
      <h3>Действия</h3>
      <p>⚔ Удар — урон = мощь. ✚ Исцеление, ⛨ Щит, ♞ Призыв существа (принимает удары на себя), ✧ Очищение (на себя — снимает статусы; на врага — развеивает щит).</p>
      <h3>Цели</h3>
      <p>◎ противник, ☉ себя, ☯ оба мага, ▦ поле (Удар/Огонь — разрушает плетения вокруг; Вода — лужа под противником).</p>
      <h3>Конец</h3>
      <p>Победа — здоровье противника 0 или ледяная статуя. Ничья — поле заполнено, мана и плетения у обоих иссякли или два паса подряд.</p>
      <h3>Управление</h3>
      <p>Клик по плетению в руке — выбрать, повторный клик / R / правый клик — повернуть. 1–5 — выбор карты, Esc — отмена. На тач-экране: касание клетки — предпросмотр, второе касание — сплести.</p>
    </div>`, [['Понятно', 'primary', null]]);
  }

  function esc(t) { return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  // ---------- Кнопки игры ----------
  function initGameControls() {
    $('#btn-rotate').onclick = rotate;
    $('#btn-discard').onclick = () => {
      if (ui.sel == null || !humanCanAct()) return;
      E.applyMove(ui.state, { type: 'discard', handIndex: ui.sel });
      ui.sel = null; afterMove();
    };
    $('#btn-pass').onclick = () => {
      if (!humanCanAct()) return;
      E.applyMove(ui.state, { type: 'pass' });
      ui.sel = null; afterMove();
    };
    $('#btn-menu').onclick = () => {
      overlay('<h2>Меню</h2><p>Выйти из дуэли? Прогресс будет потерян.</p>', [
        ['Выйти', 'primary', () => { clearTimeout(ui.aiTimer); show('screen-menu'); }], ['Продолжить', 'ghost', null]]);
    };
    $('#btn-help').onclick = showRules;
    document.addEventListener('keydown', (e) => {
      if (!$('#screen-game').classList.contains('active') || !$('#overlay').classList.contains('hidden')) return;
      if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') rotate();
      else if (e.key === 'Escape') { ui.sel = null; renderHand(); renderBoard(); renderInfo(); }
      else if (/^[1-5]$/.test(e.key) && humanCanAct()) {
        const i = +e.key - 1;
        if (i < ui.state.players[ui.state.current].hand.length) { ui.sel = i; ui.rot = 0; renderHand(); renderBoard(); renderInfo(); }
      }
    });
  }

  initMenu();
  initGameControls();
})();
