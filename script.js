/* ==========================================================================
   script.js — l'affichage et les interactions.
   Règle de sécurité : tout texte saisi passe par textContent (fonction `h`),
   jamais par innerHTML. Un nom comme « <img onerror=…> » reste donc du texte.
   ========================================================================== */
(() => {
  'use strict';
  const C = window.Core;
  const KEY = 'taches.v3';
  const LEGACY = ['tasks', 'archivedTasks', 'categories', 'contacts', 'dailyNotes'];
  const $ = id => document.getElementById(id);
  const today = () => C.toDay(new Date());

  /* ---------- Petits outils d'affichage ---------- */
  // h('button.btn.primary', { onclick }, 'Texte') → crée l'élément correspondant
  function h(sel, props, ...kids) {
    const [tag, ...cls] = sel.split('.');
    const el = document.createElement(tag || 'div');
    if (cls.length) el.className = cls.join(' ');
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
      else if (['value', 'checked', 'selected', 'open', 'disabled', 'multiple', 'textContent'].includes(k)) el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    add(el, kids);
    // La valeur d'une liste ne peut être posée qu'une fois ses options présentes.
    if (tag === 'select' && props && props.value != null) el.value = props.value;
    return el;
  }
  function add(el, kids) { kids.flat(9).forEach(k => { if (k != null && k !== false && k !== '') el.append(k); }); return el; }
  function icon(name) {
    const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), u = document.createElementNS(NS, 'use');
    s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '#i-' + name); s.append(u);
    return s;
  }
  const btn = (label, onclick, cls, ic, props) => h('button.btn' + (cls ? '.' + cls : ''), { type: 'button', onclick, ...props }, ic && icon(ic), label);
  const iconBtn = (label, ic, onclick, props) => h('button.btn.icon', { type: 'button', 'aria-label': label, title: label, onclick, ...props }, icon(ic));
  // Un vrai <button> empêche le glisser-déposer dans Firefox : on en reproduit le comportement.
  const pressable = fn => ({ role: 'button', tabindex: '0', onclick: fn, onkeydown: e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); fn(); } } });
  const plural = (n, one, many) => `${n} ${n > 1 ? (many || one + 's') : one}`;
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const fmt = (day, o) => C.fromDay(day).toLocaleDateString('fr-FR', o);
  const fmtTime = t => { const [a, b] = t.split(':'); return `${+a} h${b === '00' ? '' : ' ' + b}`; };
  const fmtStamp = s => new Date(s).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const fmtSize = n => n < 1024 ? `${n} o` : n < 1048576 ? `${Math.round(n / 1024)} Ko` : `${(n / 1048576).toFixed(1).replace('.', ',')} Mo`;
  function human(day) {
    const n = C.diffDays(day, today());
    const near = { '-1': 'hier', 0: "aujourd'hui", 1: 'demain', 2: 'après-demain' }[n];
    if (near) return near;
    if (n > 2 && n < 7) return fmt(day, { weekday: 'long' });
    return fmt(day, { weekday: 'short', day: 'numeric', month: 'short', ...(day.slice(0, 4) !== today().slice(0, 4) ? { year: 'numeric' } : {}) });
  }

  /* ---------- Pièces jointes : IndexedDB ----------
     Le stockage simple du navigateur est limité à 5 Mo environ ; une seule photo
     pouvait bloquer toutes les sauvegardes. Les fichiers vont donc à part. */
  const Files = {
    open() {
      return this.db || (this.db = new Promise((ok, ko) => {
        const r = indexedDB.open('taches', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'id' });
        r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); r.onblocked = () => ko(new Error('bloqué'));
      }));
    },
    async run(mode, fn) {
      const db = await this.open();
      return new Promise((ok, ko) => {
        const tx = db.transaction('files', mode), req = fn(tx.objectStore('files'));
        tx.oncomplete = () => ok(req && req.result); tx.onerror = tx.onabort = () => ko(tx.error);
      });
    },
    put(id, blob) { return this.run('readwrite', s => s.put({ id, blob, at: Date.now() })); },
    get(id) { return this.run('readonly', s => s.get(id)); },
    // Efface les fichiers qui n'appartiennent plus à aucune tâche (avec un jour de marge pour « Annuler »).
    async clean(used) {
      const all = await this.run('readonly', s => s.getAll());
      for (const f of all) if (f.id !== 'sauvegarde-ancienne-version' && !used.has(f.id) && Date.now() - f.at > 86400000) await this.run('readwrite', s => s.delete(f.id));
    }
  };
  // Décodage direct (et non fetch) pour marcher aussi quand la page est ouverte depuis un fichier.
  function dataToBlob(url) {
    const [head, body] = [url.slice(0, url.indexOf(',')), url.slice(url.indexOf(',') + 1)];
    const type = (/^data:([^;,]*)/.exec(head) || [])[1] || '';
    if (!/;base64/.test(head)) return new Blob([decodeURIComponent(body)], { type });
    const bin = atob(body), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
  }
  const blobToData = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(r.error); r.readAsDataURL(b); });
  async function attachmentBlob(a) {
    if (a.content) return dataToBlob(a.content);
    const f = await Files.get(a.id);
    if (!f) throw new Error('Fichier introuvable');
    return f.blob;
  }
  // Sort les fichiers contenus dans les tâches (ancienne version, import) vers IndexedDB.
  async function hoistFiles(s) {
    for (const t of [...s.tasks, ...s.archived]) for (const a of t.attachments) {
      if (!a.content) continue;
      try { await Files.put(a.id, dataToBlob(a.content)); delete a.content; }
      catch (e) { console.warn('Pièce jointe gardée dans la tâche', e); }
    }
  }

  /* ---------- État et sauvegarde ---------- */
  let state;
  const ui = { view: 'today', fold: {}, filter: { q: '', cat: '', prio: '', person: '', status: '', group: 'date', done: false }, month: null, day: null, note: null, period: 7, shownDay: null };

  function readLegacy() {
    const d = { theme: localStorage.getItem('theme') };
    LEGACY.forEach(k => { try { d[k] = JSON.parse(localStorage.getItem(k)); } catch (e) { console.warn('Donnée illisible ignorée :', k); } });
    return d;
  }
  async function load() {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      try { state = C.normalise(JSON.parse(raw), today()); return; }
      catch (e) { localStorage.setItem(KEY + '.illisible', raw); banner("Tes données étaient abîmées. Une copie a été mise de côté ; importe ta dernière sauvegarde depuis les réglages."); }
    }
    const old = readLegacy();
    state = C.normalise(old, today());
    if (!state.categories.length) state.categories = [['Projets', '#2f6fdb'], ['Réunions', '#1f9d63'], ['Administratif', '#d9822b']].map(([name, color]) => ({ id: C.uid(), name, color }));
    await hoistFiles(state);
    // Les anciennes données ne sont pas effacées : elles restent un filet de sécurité.
    const n = state.tasks.length + state.archived.length;
    const removed = state.removed;
    await save();
    if (n) toast(`${plural(n, 'tâche reprise', 'tâches reprises')} de l'ancienne version${removed ? `, ${plural(removed, 'doublon retiré', 'doublons retirés')}` : ''}.`);
  }
  async function save() {
    const { removed, ...data } = state;
    const json = JSON.stringify(data);
    try { localStorage.setItem(KEY, json); banner(''); return true; }
    catch (e) {
      // Plus de place : on déplace la copie de l'ancienne version, puis on réessaie.
      if (LEGACY.some(k => localStorage.getItem(k))) {
        try {
          await Files.put('sauvegarde-ancienne-version', new Blob([JSON.stringify(readLegacy())], { type: 'application/json' }));
          LEGACY.forEach(k => localStorage.removeItem(k));
          localStorage.setItem(KEY, JSON.stringify((({ removed, ...d }) => d)(state)));
          banner(''); return true;
        } catch (e2) { console.error(e2); }
      }
      console.error(e);
      banner("Tes dernières modifications ne sont pas enregistrées : le navigateur refuse ou n'a plus de place.", btn('Télécharger une sauvegarde', exportJSON));
      return false;
    }
  }
  /* Toute modification passe par ici : sauvegarde, réaffichage, et « Annuler » si un message est donné. */
  function act(label, fn, extra) {
    const before = JSON.stringify(state);
    const msg = fn();
    save(); render();
    const text = msg || label;
    if (text) toast(text, 'Annuler', () => { state = JSON.parse(before); save(); render(); }, extra);
  }

  /* ---------- Messages ---------- */
  let toastTimer;
  function toast(text, action, fn) {
    clearTimeout(toastTimer);
    const el = h('div.toast', null, h('span', null, text.replace(/\.\.$/, '.')), action && h('button', { type: 'button', onclick: () => { el.remove(); fn(); } }, action));
    $('toasts').replaceChildren(el);
    const arm = () => { clearTimeout(toastTimer); toastTimer = setTimeout(() => el.remove(), action ? 8000 : 5000); };
    // Le message attend tant qu'on le survole ou qu'on y est au clavier.
    el.addEventListener('pointerenter', () => clearTimeout(toastTimer)); el.addEventListener('pointerleave', arm);
    el.addEventListener('focusin', () => clearTimeout(toastTimer)); el.addEventListener('focusout', arm);
    arm();
  }
  function banner(text, action) { const b = $('banner'); b.hidden = !text; b.replaceChildren(); if (text) add(b, [h('span', null, text), action]); }

  /* ---------- Fenêtres ---------- */
  function openDialog(title, cls, body, foot, onclose) {
    const opener = document.activeElement;
    const d = h('dialog.' + cls, { 'aria-label': title });
    const close = () => d.close();
    add(d, [h('div.dlg', null, h('div.dlg-head', null, h('h2', null, title), iconBtn('Fermer', 'x', close)), h('div.dlg-body', null, body), foot && h('div.dlg-foot', null, foot))]);
    let down = null;
    // On ne ferme que si le clic commence ET finit dehors (sinon, sélectionner du texte ferme la fenêtre).
    d.addEventListener('pointerdown', e => { down = e.target; });
    d.addEventListener('click', e => { if (e.target === d && down === d) close(); });
    d.addEventListener('close', () => { d.remove(); if (onclose) onclose(); if (opener && opener.isConnected) opener.focus(); });
    document.body.append(d);
    d.showModal();
    return d;
  }

  /* ---------- Recherche d'éléments ---------- */
  const findTask = id => state.tasks.find(t => t.id === id) || state.archived.find(t => t.id === id);
  const cat = id => state.categories.find(c => c.id === id);
  const person = id => state.people.find(p => p.id === id);
  // Couleurs données dans l'ordre aux nouvelles catégories
  const PALETTE = ['#2f6fdb', '#1f9d63', '#d9822b', '#9b4fc4', '#c93a5b', '#16909c', '#8a6d1f', '#5b6472'];
  const nextColor = list => PALETTE.find(c => !list.some(x => x.color === c)) || PALETTE[list.length % PALETTE.length];
  function matchName(list, word) {
    if (!word) return null;
    const w = C.fold(word);
    return list.find(x => C.fold(x.name).replace(/\s+/g, '-') === w) || (w.length > 2 && list.find(x => C.fold(x.name).startsWith(w))) || null;
  }
  const byUrgency = (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '99').localeCompare(b.time || '99') || C.PRIORITY_RANK[a.priority] - C.PRIORITY_RANK[b.priority] || a.createdAt.localeCompare(b.createdAt);

  /* ---------- Actions sur une tâche ---------- */
  function setStatus(id, status, force) {
    const t = findTask(id);
    if (!t || t.status === status) return;
    const wait = status === 'done' ? C.blockers(state, t) : [];
    if (wait.length && !force) return toast(`À faire avant : ${wait.map(x => x.name).join(', ')}.`, 'Terminer quand même', () => setStatus(id, status, true));
    act(null, () => {
      const next = C.setStatus(state, t, status, today());
      if (next) return `C'est fait. Prochaine fois : ${human(next.date)}.`;
      return status === 'done' ? "C'est fait." : `« ${t.name} » : ${C.STATUSES[status].toLowerCase()}.`;
    });
  }
  const toggle = t => setStatus(t.id, t.status === 'done' ? 'todo' : 'done');
  function moveTo(id, day) {
    const t = findTask(id);
    if (!t || t.date === day) return;
    act(`Déplacée à ${human(day)}.`, () => { t.date = day; t.anchorDay = null; C.log(t, `Date : ${human(day)}`); });
  }
  function removeTask(t) {
    act('Tâche supprimée.', () => { state.tasks = state.tasks.filter(x => x.id !== t.id); state.archived = state.archived.filter(x => x.id !== t.id); });
  }

  /* ---------- Affichage d'une tâche ---------- */
  function metaOf(t, o) {
    const now = new Date(), late = C.isLate(t, now), c = cat(t.categoryId), wait = C.blockers(state, t), out = [];
    if (t.date && !(o.hideToday && t.date === today() && !t.time)) out.push(h('span' + (late ? '.late' : ''), null, late && icon('late'), o.hideToday && t.date === today() ? fmtTime(t.time) : human(t.date) + (t.time ? ' à ' + fmtTime(t.time) : '')));
    if (t.priority === 'urgent') out.push(h('span.urgent', null, icon('flag'), 'Urgente'));
    if (t.priority === 'high') out.push(h('span.high', null, icon('flag'), 'Haute'));
    if (!o.hideStatus && (t.status === 'inprogress' || t.status === 'review')) out.push(h('span', null, C.STATUSES[t.status]));
    if (c) out.push(h('span', null, h('span.dot', { style: { background: c.color } }), c.name));
    if (t.assignees.length) out.push(h('span', null, icon('user'), t.assignees.map(a => (person(a) || {}).name).filter(Boolean).join(', ')));
    if (t.recurrence) out.push(h('span', null, icon('repeat'), C.RECURRENCES[t.recurrence]));
    if (wait.length) out.push(h('span', null, icon('lock'), 'Attend : ' + wait.map(x => x.name).join(', ')));
    if (t.attachments.length) out.push(h('span', { title: plural(t.attachments.length, 'pièce jointe', 'pièces jointes') }, icon('clip'), String(t.attachments.length)));
    if (t.comments.length) out.push(h('span', { title: plural(t.comments.length, 'commentaire') }, icon('comment'), String(t.comments.length)));
    return out;
  }
  function taskRow(t, o) {
    o = o || {};
    const done = t.status === 'done', meta = metaOf(t, o);
    return h((o.tag || 'li') + '.task' + (done ? '.done' : ''), null,
      h('button.check' + (C.blockers(state, t).length ? '.blocked' : ''), { type: 'button', role: 'checkbox', 'aria-checked': String(done), 'aria-label': `Terminée : ${t.name}`, 'data-fk': 'check-' + t.id, disabled: !!o.archived, onclick: () => toggle(t) }, h('span', null, icon('check'))),
      h('div.open', { ...pressable(() => taskDialog(t)), 'data-fk': 'open-' + t.id }, h('span.task-name', null, t.name), meta.length > 0 && h('span.meta', null, meta)),
      o.side && h('div.side', null, o.side));
  }
  function group(title, tasks, o) {
    o = o || {};
    if (!tasks.length) return null;
    const key = o.key || title, folded = key in ui.fold ? ui.fold[key] : !!o.folded;
    const inner = [icon('right'), h('h2', null, title), h('span.n', null, String(tasks.length))];
    return h('section', null,
      h('div.group-head' + (o.late ? '.late' : ''), null, h('button.fold', { type: 'button', 'aria-expanded': String(!folded), 'data-fk': 'fold-' + key, onclick: () => { ui.fold[key] = !folded; render(); } }, inner), o.action),
      !folded && h('ul', null, tasks.map(t => taskRow(t, typeof o.row === 'function' ? o.row(t) : o.row))));
  }

  /* ---------- Écran : Aujourd'hui ---------- */
  const VIEWS = {};
  VIEWS.today = {
    label: "Aujourd'hui", icon: 'today', quick: true,
    title: () => cap(fmt(today(), { weekday: 'long', day: 'numeric', month: 'long' })),
    subtitle() {
      const left = state.tasks.filter(t => t.status !== 'done' && t.date && t.date <= today()).length, done = doneToday().length;
      if (!left && !done) return '';
      return left ? `Encore ${plural(left, 'tâche')}${done ? `, ${plural(done, 'faite')}` : ''}.` : `Tout est fait pour aujourd'hui. Bravo !`;
    },
    render(root) {
      const d = today(), open = state.tasks.filter(t => t.status !== 'done').sort(byUrgency);
      const late = open.filter(t => t.date && t.date < d), now = open.filter(t => t.date === d);
      const soon = open.filter(t => t.date > d && C.diffDays(t.date, d) <= 7), none = open.filter(t => !t.date);
      if (!state.tasks.length) return add(root, [welcome(), h('div.blank')]);
      add(root, [
        group('En retard', late, { late: true, key: 'late', row: t => ({ side: btn("Aujourd'hui", () => moveTo(t.id, d), '', null, { 'aria-label': `Reporter « ${t.name} » à aujourd'hui` }) }),
          action: late.length > 1 && btn("Tout reporter", () => act(`${plural(late.length, 'tâche reportée', 'tâches reportées')}.`, () => late.forEach(t => { t.date = d; C.log(t, "Reportée à aujourd'hui"); })), 'link', null, { 'aria-label': "Tout reporter à aujourd'hui" }) }),
        group("Aujourd'hui", now, { key: 'now', row: { hideToday: true } }),
        !late.length && !now.length && h('p.empty', null, h('strong', null, "Rien de prévu aujourd'hui."), soon.length ? 'Voici la suite de ta semaine.' : 'Note une tâche ci-dessus, ou profite de ta journée.'),
        group('Dans les 7 jours', soon, { key: 'soon' }),
        group('Sans date', none, { key: 'none', folded: none.length > 6 }),
        group("Fait aujourd'hui", doneToday(), { key: 'done', folded: true }),
        h('div.blank')
      ]);
    }
  };
  const doneToday = () => state.tasks.filter(t => t.status === 'done' && t.completedAt && C.toDay(new Date(t.completedAt)) === today()).sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  function welcome() {
    const ex = ["Réunion d'équipe lundi à 10h #réunions", 'Envoyer le compte rendu avant vendredi !urgent', "Point d'avancement tous les mardis à 9h"];
    return h('div.empty', null, h('strong', null, 'Ton cahier est vide.'),
      h('p', null, "Écris une tâche comme tu la dirais : la date, l'heure et la répétition sont comprises toutes seules. Essaie avec :"),
      h('div.examples', null, ex.map(t => btn(t, () => { const i = $('quickInput'); i.value = t; i.focus(); refreshQuick(); }))));
  }

  /* ---------- Écran : Toutes les tâches ---------- */
  VIEWS.list = {
    label: 'Toutes les tâches', short: 'Tâches', icon: 'list', quick: true,
    title: () => 'Toutes les tâches',
    subtitle: () => `${plural(state.tasks.filter(t => t.status !== 'done').length, 'tâche')} à faire`,
    actions: () => [btn('Imprimer', () => print(), '', 'print', { class: 'btn only-big' })],
    render(root) {
      const f = ui.filter, results = h('div', { class: 'view' });
      const refresh = () => { results.replaceChildren(); listResults(results); count(); };
      const sel = (label, key, opts) => h('div.field', null, h('label', { for: 'f-' + key }, label), h('select', { id: 'f-' + key, 'data-fk': 'f-' + key, value: f[key], onchange: e => { f[key] = e.target.value; refresh(); } }, opts.map(([v, l]) => h('option', { value: v }, l))));
      const all = l => [['', l]];
      const clear = btn('Effacer les filtres', () => { Object.assign(f, { q: '', cat: '', prio: '', person: '', status: '' }); render(); }, 'link');
      const tag = h('span'), count = () => { const n = ['cat', 'prio', 'person', 'status'].filter(k => f[k]).length; tag.textContent = n ? `Filtrer (${n})` : 'Filtrer'; clear.hidden = !n && !f.q; };
      add(root, [h('div.filters', null,
        h('div.filter-line', null, h('label.sr', { for: 'search' }, 'Rechercher'), h('input', { id: 'search', type: 'search', placeholder: 'Rechercher une tâche', 'data-fk': 'search', value: f.q, oninput: e => { f.q = e.target.value; refresh(); } })),
        h('details.more', { open: !!ui.filtersOpen, ontoggle: e => { ui.filtersOpen = e.target.open; } }, h('summary', null, icon('right'), tag),
          h('div', null, h('div.filter-grid', null,
            sel('Catégorie', 'cat', [...all('Toutes'), ...state.categories.map(c => [c.id, c.name]), ['none', 'Sans catégorie']]),
            sel('Priorité', 'prio', [...all('Toutes'), ...Object.entries(C.PRIORITIES)]),
            sel('Statut', 'status', [...all('Tous'), ...Object.entries(C.STATUSES)]),
            state.people.length > 0 && sel('Personne', 'person', [...all('Toutes'), ...state.people.map(p => [p.id, p.name])]),
            sel('Ranger par', 'group', [['date', 'Date'], ['cat', 'Catégorie'], ['prio', 'Priorité'], ['name', 'Nom (A à Z)']]),
            h('label.inline', null, h('input', { type: 'checkbox', checked: f.done, 'data-fk': 'f-done', onchange: e => { f.done = e.target.checked; refresh(); } }), 'Montrer les terminées')))),
        clear), results]);
      refresh();
    }
  };
  function listResults(root) {
    const f = ui.filter, q = C.fold(f.q.trim()), d = today();
    const hay = t => C.fold([t.name, t.description, (cat(t.categoryId) || {}).name, ...t.assignees.map(a => (person(a) || {}).name), ...t.comments.map(c => c.text)].filter(Boolean).join(' '));
    const ok = t => (!q || q.split(/\s+/).every(w => hay(t).includes(w))) && (!f.cat || (f.cat === 'none' ? !cat(t.categoryId) : t.categoryId === f.cat)) && (!f.prio || t.priority === f.prio) && (!f.person || t.assignees.includes(f.person)) && (!f.status || t.status === f.status);
    // Une recherche regarde aussi dans ce qui est terminé ou archivé.
    const showDone = f.done || q || f.status === 'done';
    const found = state.tasks.filter(ok).sort(byUrgency), open = found.filter(t => t.status !== 'done');
    const done = showDone ? found.filter(t => t.status === 'done').sort((a, b) => b.completedAt.localeCompare(a.completedAt)) : [];
    const arch = q ? state.archived.filter(ok) : [];
    if (!open.length && !done.length && !arch.length) {
      add(root, [state.tasks.length || q ? h('p.empty', null, h('strong', null, 'Aucune tâche ici.'), q || f.cat || f.prio || f.person || f.status ? 'Essaie un autre mot ou efface les filtres.' : 'Tout est terminé.') : welcome(), h('div.blank')]);
      return;
    }
    let groups;
    if (f.group === 'cat') groups = [...state.categories.map(c => [c.name, open.filter(t => t.categoryId === c.id)]), ['Sans catégorie', open.filter(t => !cat(t.categoryId))]];
    else if (f.group === 'prio') groups = Object.keys(C.PRIORITY_RANK).map(p => ['Priorité ' + C.PRIORITIES[p].toLowerCase(), open.filter(t => t.priority === p)]);
    else if (f.group === 'name') groups = [['De A à Z', open.slice().sort((a, b) => a.name.localeCompare(b.name, 'fr'))]];
    else {
      const n = t => C.diffDays(t.date, d);
      groups = [['En retard', open.filter(t => t.date && t.date < d), true], ["Aujourd'hui", open.filter(t => t.date === d)], ['Demain', open.filter(t => t.date && n(t) === 1)],
        ['Dans les 7 jours', open.filter(t => t.date && n(t) > 1 && n(t) <= 7)], ['Plus tard', open.filter(t => t.date && n(t) > 7)], ['Sans date', open.filter(t => !t.date)]];
    }
    add(root, [groups.map(([l, ts, late]) => group(l, ts, { late, key: 'l-' + l })), group('Terminées', done, { key: 'l-done' }), group('Archivées', arch, { key: 'l-arch', row: { archived: true } }), h('div.blank')]);
  }

  /* ---------- Écran : Tableau ---------- */
  function draggable(el, id) {
    el.draggable = true;
    el.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => el.classList.add('dragging')); });
    el.addEventListener('dragend', () => el.classList.remove('dragging'));
    return el;
  }
  function dropZone(el, fn) {
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('over'); });
    el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('over'); });
    el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('over'); const id = e.dataTransfer.getData('text/plain'); if (state.tasks.some(t => t.id === id)) fn(id); });
    return el;
  }
  VIEWS.board = {
    label: 'Tableau', icon: 'board', quick: true, wide: true,
    title: () => 'Tableau', subtitle: () => 'Change le statut sous chaque tâche, ou glisse-la à la souris.',
    render(root) {
      add(root, [h('div.board', null, Object.entries(C.STATUSES).map(([st, label]) => {
        let ts = state.tasks.filter(t => t.status === st).sort(byUrgency);
        const n = ts.length;
        if (st === 'done') ts = ts.sort((a, b) => b.completedAt.localeCompare(a.completedAt)).slice(0, 20);
        return dropZone(h('section.col', { 'aria-label': label }, h('h2', null, label, h('span', null, String(n))),
          ts.map(t => draggable(h('div.card', null, taskRow(t, { tag: 'div', hideStatus: true }),
            h('select', { 'aria-label': `Statut de ${t.name}`, 'data-fk': 'st-' + t.id, value: st, onchange: e => { const v = e.target.value; e.target.value = st; setStatus(t.id, v); } }, Object.entries(C.STATUSES).map(([v, l]) => h('option', { value: v }, l)))), t.id)),
          !n && h('p', null, 'Rien ici.'), n > ts.length && h('p', null, `et ${n - ts.length} autres`)), id => setStatus(id, st));
      }))]);
    }
  };

  /* ---------- Écran : Calendrier ---------- */
  VIEWS.calendar = {
    label: 'Calendrier', icon: 'calendar', quick: true, wide: true,
    title: () => cap(fmt(ui.month, { month: 'long', year: 'numeric' })),
    subtitle: () => '',
    actions: () => [iconBtn('Mois précédent', 'left', () => shiftMonth(-1), { 'data-fk': 'm-' }), btn("Aujourd'hui", () => { ui.month = today(); ui.day = today(); render(); }, '', null, { 'data-fk': 'm0' }), iconBtn('Mois suivant', 'right', () => shiftMonth(1), { 'data-fk': 'm+' })],
    render(root) {
      const first = ui.month.slice(0, 8) + '01', lead = (C.fromDay(first).getDay() + 6) % 7, d0 = C.addDays(first, -lead);
      const days = C.diffDays(C.addMonths(first, 1), first), cells = Math.ceil((lead + days) / 7) * 7, by = {}, now = new Date();
      state.tasks.forEach(t => { if (t.date) (by[t.date] = by[t.date] || []).push(t); });
      const grid = h('div.cal', null, ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'].map(x => h('div.dow', null, x)));
      for (let i = 0; i < cells; i++) {
        const day = C.addDays(d0, i), ts = (by[day] || []).sort((a, b) => (a.status === 'done') - (b.status === 'done') || byUrgency(a, b));
        grid.append(dropZone(h('div.day' + (day.slice(0, 7) !== first.slice(0, 7) ? '.out' : '') + (day === today() ? '.now' : ''), { ...pressable(() => { ui.day = day; render(); }), 'aria-pressed': String(day === ui.day), 'aria-label': `${fmt(day, { weekday: 'long', day: 'numeric', month: 'long' })}, ${plural(ts.length, 'tâche')}`, 'data-fk': 'd-' + day },
          h('span.num', null, String(+day.slice(8))),
          ts.length > 0 && h('span.evs', null, ts.slice(0, 3).map(t => draggable(h('span.ev' + (t.status === 'done' ? '.done' : C.isLate(t, now) ? '.late' : ''), null, t.name), t.id))),
          ts.length > 3 && h('span.more', null, `+ ${ts.length - 3}`)), id => moveTo(id, day)));
      }
      const sel = (by[ui.day] || []);
      add(root, [h('div.cal-wrap', null, grid),
        h('div.group-head', { style: { 'padding-left': '1.5rem' } }, h('h2', null, cap(fmt(ui.day, { weekday: 'long', day: 'numeric', month: 'long' }))), h('span.n', null, sel.length ? String(sel.length) : '')),
        sel.length ? h('ul', null, sel.map(t => taskRow(t, { hideToday: true }))) : h('p.empty', null, 'Rien ce jour-là. Une tâche ajoutée ci-dessus ira à cette date.')]);
    }
  };
  function shiftMonth(n) { ui.month = C.addMonths(ui.month.slice(0, 8) + '01', n); render(); }

  /* ---------- Écran : Notes du jour ---------- */
  let noteTimer;
  VIEWS.notes = {
    label: 'Notes du jour', short: 'Notes', icon: 'notes', small: true, wide: true,
    title: () => cap(fmt(ui.note, { weekday: 'long', day: 'numeric', month: 'long' })), subtitle: () => "Ce que tu veux retenir de la journée. C'est enregistré au fur et à mesure.",
    actions: () => [iconBtn('Jour précédent', 'left', () => goNote(C.addDays(ui.note, -1)), { 'data-fk': 'n-' }), btn("Aujourd'hui", () => goNote(today()), '', null, { 'data-fk': 'n0' }), iconBtn('Jour suivant', 'right', () => goNote(C.addDays(ui.note, 1)), { 'data-fk': 'n+' })],
    render(root) {
      const day = ui.note, others = Object.keys(state.notes).filter(k => k !== day).sort().reverse();
      add(root, [h('div.pad', null,
        h('textarea.note', { 'aria-label': 'Note du jour', 'data-fk': 'note', placeholder: "Que s'est-il passé aujourd'hui ?", value: state.notes[day] || '', oninput: e => {
          if (e.target.value.trim()) state.notes[day] = e.target.value; else delete state.notes[day];
          clearTimeout(noteTimer); noteTimer = setTimeout(save, 400);
        } }),
        others.length > 0 && h('div.section', null, h('h2', null, 'Autres notes'), h('div.note-list', null, others.map(k => h('button', { type: 'button', onclick: () => goNote(k) }, h('strong', null, cap(fmt(k, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))), h('p', null, state.notes[k].slice(0, 140)))))))]);
    }
  };
  function goNote(day) { flushNote(); ui.note = day; render(); }
  function flushNote() { if (noteTimer) { clearTimeout(noteTimer); noteTimer = null; save(); } }

  /* ---------- Écran : Bilan ---------- */
  VIEWS.report = {
    label: 'Bilan', icon: 'report', small: true, wide: true,
    title: () => ui.period === 7 ? 'Bilan de la semaine' : 'Bilan du mois',
    subtitle: () => `Du ${fmt(C.addDays(today(), 1 - ui.period), { day: 'numeric', month: 'long' })} au ${fmt(today(), { day: 'numeric', month: 'long', year: 'numeric' })}`,
    actions: () => [btn('7 jours', () => { ui.period = 7; render(); }, ui.period === 7 ? 'primary' : '', null, { 'data-fk': 'p7', 'aria-pressed': String(ui.period === 7) }), btn('30 jours', () => { ui.period = 30; render(); }, ui.period === 30 ? 'primary' : '', null, { 'data-fk': 'p30', 'aria-pressed': String(ui.period === 30) }), btn('Imprimer ou enregistrer en PDF', () => print(), '', 'print')],
    render(root) {
      const from = C.addDays(today(), 1 - ui.period), all = [...state.tasks, ...state.archived], dayOf = t => C.toDay(new Date(t.completedAt));
      const done = all.filter(t => t.status === 'done' && dayOf(t) >= from && dayOf(t) <= today()).sort((a, b) => b.completedAt.localeCompare(a.completedAt));
      const added = all.filter(t => C.toDay(new Date(t.createdAt)) >= from).length, late = state.tasks.filter(t => C.isLate(t, new Date())).length;
      const dated = done.filter(t => t.date), onTime = dated.filter(t => dayOf(t) <= t.date).length;
      const days = Array.from({ length: ui.period }, (_, i) => C.addDays(from, i)), n = days.map(d => done.filter(t => dayOf(t) === d).length), max = Math.max(1, ...n);
      const cats = [...state.categories.map(c => [c.name, done.filter(t => t.categoryId === c.id).length]), ['Sans catégorie', done.filter(t => !cat(t.categoryId)).length]].filter(x => x[1]).sort((a, b) => b[1] - a[1]);
      const cmax = Math.max(1, ...cats.map(c => c[1])), few = ui.period === 7;
      const b = x => h('b', null, x);
      add(root, [h('div.pad', null,
        h('p.lead', null, b(plural(done.length, 'tâche terminée', 'tâches terminées')), ` et ${plural(added, 'ajoutée')} sur la période. `, dated.length > 0 && [b(`${onTime} sur ${dated.length}`), ' à temps. '], late ? [b(plural(late, 'tâche')), ' en retard en ce moment.'] : 'Aucun retard en ce moment.'),
        done.length ? [
          h('div.section', null, h('h2', null, 'Tâches terminées par jour'),
            h('div.bars', { role: 'img', 'aria-label': days.map((d, i) => `${human(d)} : ${n[i]}`).join(', ') }, days.map((d, i) => h('div.bar', { title: `${cap(fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }))} : ${n[i]}` }, n[i] > 0 && (few || n[i] === max) && h('b', null, String(n[i])), n[i] > 0 && h('i', { style: { height: `${n[i] / max * 82}%` } })))),
            h('div.bar-x', { 'aria-hidden': 'true' }, days.map((d, i) => h('span', null, few ? fmt(d, { weekday: 'short', day: 'numeric' }) : i % 5 === 4 ? String(+d.slice(8)) : '')))),
          h('div.section', null, h('h2', null, 'Par catégorie'), cats.map(([l, v]) => h('div.hbar', null, h('span', { title: l }, l), h('span.track', null, h('i', { style: { width: `${v / cmax * 100}%` } })), h('span', null, String(v))))),
          h('div.section', null, h('h2', null, 'Détail'), h('table', null, h('thead', null, h('tr', null, h('th', null, 'Tâche'), h('th', null, 'Terminée'))), h('tbody', null, done.map(t => h('tr', null, h('td', null, t.name), h('td', null, fmt(dayOf(t), { day: 'numeric', month: 'short' }))))))) 
        ] : h('p.muted', { style: { 'margin-top': '1rem' } }, 'Coche des tâches et ton bilan se remplira ici.'))]);
    }
  };

  /* ---------- Écran : Archives ---------- */
  VIEWS.archive = {
    label: 'Archives', icon: 'archive', small: true, title: () => 'Archives',
    subtitle: () => `Les tâches terminées arrivent ici après ${C.ARCHIVE_DAYS} jours.`,
    actions: () => state.tasks.some(t => t.status === 'done') && btn('Archiver les terminées', () => act('Tâches terminées archivées.', () => { const done = state.tasks.filter(t => t.status === 'done'); done.forEach(t => { t.archivedAt = new Date().toISOString(); }); state.archived.push(...done); state.tasks = state.tasks.filter(t => t.status !== 'done'); }), '', 'archive'),
    render(root) {
      const ts = state.archived.slice().sort((a, b) => (b.archivedAt || '').localeCompare(a.archivedAt || ''));
      add(root, [ts.length ? h('ul', { style: { 'border-top': '1px solid var(--rule)' } }, ts.map(t => taskRow(t, { archived: true, side: [iconBtn(`Remettre « ${t.name} » dans les tâches`, 'restore', () => act('Remise dans tes tâches.', () => restore(t))), iconBtn(`Supprimer « ${t.name} »`, 'trash', () => removeTask(t))] }))) : h('p.empty', null, h('strong', null, 'Aucune archive.')), h('div.blank')]);
    }
  };
  function restore(t) {
    state.archived = state.archived.filter(x => x.id !== t.id);
    delete t.archivedAt;
    // Remise « à faire », sinon elle repartirait aussitôt aux archives.
    t.status = 'todo'; t.completedAt = null; C.log(t, 'Sortie des archives'); state.tasks.push(t);
  }

  /* ---------- Écran : Réglages ---------- */
  const radios = (legend, name, opts, value, onchange) => h('fieldset.seg', null, h('legend', null, legend), opts.map(([v, l, sw]) => h('label', null, h('input', { type: 'radio', name, value: v, checked: v === value, 'data-fk': name + v, onchange: () => onchange(v) }), sw && h('span.swatch', { style: { background: sw } }), l)));
  function entityEditor(list, o) {
    const add1 = h('form.edit-row', { onsubmit: e => { e.preventDefault(); const i = e.target.querySelector('input'); const name = i.value.trim(); if (!name) return i.focus(); if (list().some(x => C.fold(x.name) === C.fold(name))) return toast(`« ${name} » existe déjà.`); act(null, () => { list().push({ id: C.uid(), name, color: nextColor(list()), ...(o.people ? { email: '' } : {}) }); }); } },
      h('input', { type: 'text', maxlength: 80, placeholder: o.placeholder, 'aria-label': o.placeholder, 'data-fk': 'add-' + o.key }), btn('Ajouter', null, '', 'plus', { type: 'submit' }));
    return [list().map(x => h('div.edit-row', null,
      h('input', { type: 'color', value: x.color, 'aria-label': `Couleur de ${x.name}`, onchange: e => act(null, () => { x.color = e.target.value; }) }),
      h('input', { type: 'text', maxlength: 80, value: x.name, 'aria-label': 'Nom', onchange: e => { const v = e.target.value.trim(); if (v) act(null, () => { x.name = v; }); else e.target.value = x.name; } }),
      o.people && h('input', { type: 'email', value: x.email, placeholder: 'E-mail (facultatif)', 'aria-label': `E-mail de ${x.name}`, onchange: e => act(null, () => { x.email = e.target.value.trim(); }) }),
      iconBtn(`Supprimer ${x.name}`, 'trash', () => act(`« ${x.name} » supprimée. Les tâches sont gardées.`, () => o.remove(x))))), add1];
  }
  VIEWS.settings = {
    label: 'Réglages', icon: 'settings', small: true, wide: true, title: () => 'Réglages', subtitle: () => '',
    render(root) {
      const s = state.settings, set = k => v => { s[k] = v; save(); applyTheme(); };
      const perm = 'Notification' in window ? Notification.permission : 'none';
      const file = h('input', { type: 'file', accept: '.json,.csv', hidden: true, onchange: e => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; } });
      const sec = (t, ...k) => h('div.section', null, h('h2', null, t), k);
      add(root, [h('div.pad', null,
        h('div', null, h('h2.sr', null, 'Apparence'),
          radios('Affichage', 'mode', [['auto', 'Comme mon appareil'], ['light', 'Clair'], ['dark', 'Sombre']], s.mode, set('mode')),
          radios("Couleur de l'encre", 'ink', [['blue', 'Bleue', '#2b3a9b'], ['violet', 'Violette', '#6a2c91'], ['green', 'Verte', '#1b6b4a'], ['black', 'Noire', '#23262f']], s.ink, set('ink')),
          radios('Taille du texte', 'size', [['normal', 'Normale'], ['large', 'Grande']], s.size, set('size'))),
        sec('Catégories', entityEditor(() => state.categories, { key: 'cat', placeholder: 'Nouvelle catégorie', remove: x => { state.categories = state.categories.filter(c => c !== x); state.tasks.concat(state.archived).forEach(t => { if (t.categoryId === x.id) t.categoryId = null; }); } })),
        sec('Personnes', h('p.muted', { style: { 'margin-bottom': '.75rem' } }, 'Pour noter qui fait quoi. Ces personnes ne reçoivent rien.'), entityEditor(() => state.people, { key: 'ppl', people: true, placeholder: 'Nouvelle personne', remove: x => { state.people = state.people.filter(c => c !== x); state.tasks.concat(state.archived).forEach(t => { t.assignees = t.assignees.filter(a => a !== x.id); }); } })),
        sec('Sauvegarde', h('p.muted', null, "Tes tâches restent dans ce navigateur, sur cet appareil. Garde une copie de temps en temps, ou pour passer sur un autre appareil."), h('p.muted', { style: { margin: '.25rem 0 .75rem' } }, `Dernière copie : ${s.lastExport ? fmtStamp(s.lastExport) : 'jamais'}.`),
          h('div.row', null, btn('Télécharger une sauvegarde', exportJSON, 'primary', 'down'), btn('Importer un fichier', () => file.click(), '', 'up'), btn('Exporter pour Excel', exportCSV, '', 'down'), file)),
        sec('Rappels', perm === 'granted' ? h('p.muted', null, 'Les notifications sont activées.') : perm === 'default' ? h('div', null, btn('Activer les notifications', async () => { await Notification.requestPermission(); render(); }, '', 'bell')) : h('p.muted', null, perm === 'denied' ? 'Les notifications sont bloquées dans les réglages de ton navigateur. Les rappels s\'affichent quand même dans la page.' : "Ce navigateur n'affiche pas de notifications. Les rappels s'affichent dans la page."),
          h('p.muted', { style: { 'margin-top': '.5rem' } }, "Les rappels n'arrivent que si l'application est ouverte. Un rappel manqué s'affiche à ta prochaine visite.")),
        sec('Aide', btn('Astuces et raccourcis', helpDialog, '', 'help')))]);
    }
  };

  VIEWS.more = {
    label: 'Plus', icon: 'more', hidden: true, title: () => 'Plus', subtitle: () => '', wide: true,
    render(root) { add(root, [h('div.links', null, ['notes', 'report', 'archive', 'settings'].map(v => h('a', { href: '#' + v }, icon(VIEWS[v].icon), VIEWS[v].label)))]); }
  };

  /* ---------- Saisie rapide ---------- */
  // `q` garde ce que la personne a choisi à la main : ça l'emporte sur ce qui est deviné.
  let q = {};
  const defaultDate = () => ui.view === 'today' ? today() : ui.view === 'calendar' ? ui.day : null;
  const parseNow = () => C.parseQuick($('quickInput').value, new Date(), Object.keys(q));
  function refreshQuick() {
    const p = parseNow(), d = today(), date = 'date' in q ? q.date : p.date || defaultDate();
    $('quick').classList.toggle('filled', !!$('quickInput').value.trim());
    const opts = [['', 'Sans date'], [d, "Aujourd'hui"], [C.addDays(d, 1), 'Demain']];
    const push = (v, l) => { if (!opts.some(o => o[0] === v)) opts.push([v, l]); };
    const wd = C.fromDay(d).getDay();
    push(C.addDays(d, (6 - wd + 7) % 7 || 7), 'Samedi'); push(C.addDays(d, (1 - wd + 7) % 7 || 7), 'Lundi');
    if (date) push(date, cap(human(date)));
    const sd = $('quickDate');
    sd.replaceChildren(...opts.map(([v, l]) => h('option', { value: v }, l + (v && v === date && p.time ? ' à ' + fmtTime(p.time) : ''))), h('option', { value: 'pick' }, 'Choisir une date…'));
    sd.value = date || ''; sd.classList.toggle('found', !!p.date);

    const c = 'category' in q ? cat(q.category) : matchName(state.categories, p.category), fresh = p.category && !c;
    const sc = $('quickCat');
    sc.replaceChildren(h('option', { value: '' }, 'Sans catégorie'), ...state.categories.map(x => h('option', { value: x.id }, x.name)), ...(fresh ? [h('option', { value: 'new' }, `Nouvelle : ${cap(p.category)}`)] : []));
    sc.value = c ? c.id : fresh ? 'new' : ''; sc.classList.toggle('found', !!p.category);

    const sp = $('quickPrio');
    if (!sp.options.length) sp.append(...Object.entries(C.PRIORITIES).map(([v, l]) => h('option', { value: v }, 'Priorité ' + l.toLowerCase())));
    sp.value = q.priority || p.priority || 'medium'; sp.classList.toggle('found', !!p.priority);

    const bits = [p.recurrence && C.RECURRENCES[p.recurrence].toLowerCase(), p.person && `pour ${(matchName(state.people, p.person) || { name: cap(p.person) }).name}`].filter(Boolean);
    $('quickHint').textContent = $('quickInput').value.trim() && p.title !== $('quickInput').value.trim() ? `Noté : « ${p.title} »${bits.length ? ', ' + bits.join(', ') : ''}` : '';
  }
  function quickFields() {
    const p = parseNow(), f = { name: p.title, date: 'date' in q ? q.date : p.date || defaultDate(), time: p.time, priority: q.priority || p.priority || 'medium', recurrence: p.recurrence };
    f.categoryId = $('quickCat').value === 'new' ? { create: cap(p.category) } : $('quickCat').value || null;
    const who = matchName(state.people, p.person);
    f.assignees = p.person ? [who ? who.id : { create: cap(p.person) }] : [];
    return f;
  }
  // Crée au besoin la catégorie ou la personne citée avec # ou @.
  function settle(f) {
    const make = (list, extra) => v => { if (!v || typeof v !== 'object') return v; const x = { id: C.uid(), name: v.create, color: nextColor(list), ...extra }; list.push(x); return x.id; };
    return { ...f, categoryId: make(state.categories)(f.categoryId), assignees: f.assignees.map(make(state.people, { email: '' })) };
  }
  function resetQuick() { $('quickInput').value = ''; q = {}; $('quickPick').hidden = true; refreshQuick(); }
  function setupQuick() {
    const input = $('quickInput');
    input.addEventListener('input', refreshQuick);
    $('quickDate').addEventListener('change', e => {
      const pick = $('quickPick');
      if (e.target.value === 'pick') { pick.hidden = false; pick.value = defaultDate() || today(); q.date = pick.value; refreshQuick(); pick.focus(); try { pick.showPicker(); } catch (err) { /* certains navigateurs le refusent : le champ reste utilisable */ } return; }
      pick.hidden = true; q.date = e.target.value || null; refreshQuick();
    });
    $('quickPick').addEventListener('change', e => { if (C.isDay(e.target.value)) { q.date = e.target.value; refreshQuick(); } });
    $('quickCat').addEventListener('change', e => { if (e.target.value === 'new') delete q.category; else q.category = e.target.value || null; refreshQuick(); });
    $('quickPrio').addEventListener('change', e => { q.priority = e.target.value; refreshQuick(); });
    $('quickMore').addEventListener('click', () => taskDialog(null, quickFields()));
    $('quick').addEventListener('submit', e => {
      e.preventDefault();
      if (!input.value.trim()) return input.focus();
      const f = quickFields();
      act(null, () => { state.tasks.push(C.newTask(settle(f))); return f.date ? `Ajoutée pour ${human(f.date)}${f.time ? ' à ' + fmtTime(f.time) : ''}.` : 'Ajoutée, sans date.'; });
      resetQuick(); input.focus();
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    });
  }

  /* ---------- Fiche d'une tâche ---------- */
  function taskDialog(task, prefill, draft) {
    const isNew = !task, archived = !!task && state.archived.includes(task);
    // On travaille sur une copie : fermer sans enregistrer ne change rien.
    const t = isNew ? { description: '', status: 'todo', reminders: [], dependencies: [], attachments: [], comments: [], history: [], recurrence: '', time: null, ...prefill } : JSON.parse(JSON.stringify(draft || task));
    if (isNew && t.categoryId && typeof t.categoryId === 'object') { const n = t.categoryId; t.newCat = n; t.categoryId = 'new'; }
    // Un brouillon repris compte toujours comme modifié.
    const initial = draft ? '' : JSON.stringify(t);
    let saved = false, d;
    const field = (label, el, id) => { el.id = id; return h('div.field', null, h('label', { for: id }, label), el); };
    const opts = o => Object.entries(o).map(([v, l]) => h('option', { value: v }, l));
    const err = h('p.error', { role: 'alert' });

    const name = h('textarea.name-input', { rows: t.name && t.name.length > 60 ? 3 : 1, maxlength: 500, value: t.name || '', 'aria-required': 'true', oninput: e => { t.name = e.target.value; err.textContent = ''; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } } });
    const time = h('input', { type: 'time', value: t.time || '', onchange: e => { t.time = e.target.value || null; if (t.time && !t.date) { t.date = date.value = today(); } syncDate(); } });
    const date = h('input', { type: 'date', value: t.date || '', onchange: e => { t.date = e.target.value || null; if (!t.date) t.time = time.value = null; syncDate(); } });
    const quickDates = h('div.row', null, [["Aujourd'hui", 0], ['Demain', 1], ['Dans 1 semaine', 7]].map(([l, n]) => btn(l, () => { t.date = date.value = C.addDays(today(), n); syncDate(); })), btn('Sans date', () => { t.date = t.time = null; date.value = time.value = ''; syncDate(); }, 'link'));
    const remindNote = h('p.muted');
    const syncDate = () => { remindNote.textContent = !t.date ? 'Ajoute une date pour que les rappels fonctionnent.' : t.time ? '' : 'Sans heure, les rappels sont calculés à partir de 9 h.'; };

    const reminders = h('fieldset.seg', null, h('legend', null, 'Me le rappeler'), Object.entries(C.REMINDERS).map(([v, l]) => h('label', null, h('input', { type: 'checkbox', checked: t.reminders.includes(+v), onchange: e => {
      t.reminders = e.target.checked ? [...t.reminders, +v] : t.reminders.filter(x => x !== +v);
      // La permission ne peut être demandée qu'après un geste : c'est le bon moment.
      if (e.target.checked && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    } }), l)), remindNote);
    const who = h('fieldset.seg', null, h('legend', null, 'Pour qui'), state.people.map(p => h('label', null, h('input', { type: 'checkbox', checked: t.assignees.includes(p.id), onchange: e => { t.assignees = e.target.checked ? [...t.assignees, p.id] : t.assignees.filter(x => x !== p.id); } }), h('span.dot', { style: { background: p.color } }), p.name)), !state.people.length && h('p.muted', null, 'Ajoute des personnes dans les réglages, ou écris @prénom en notant une tâche.'));

    const depBox = h('div');
    const drawDeps = () => {
      const can = state.tasks.filter(x => x.status !== 'done' && x.id !== t.id && !t.dependencies.includes(x.id) && !(task && C.dependsOn(state, x, t.id))).sort(byUrgency);
      depBox.replaceChildren(...t.dependencies.map(id => { const x = findTask(id); return x && h('div.file', null, h('span', { style: { flex: 1 } }, x.name + (x.status === 'done' ? ' (faite)' : '')), iconBtn(`Retirer ${x.name}`, 'x', () => { t.dependencies = t.dependencies.filter(y => y !== id); drawDeps(); })); }).filter(Boolean),
        h('select', { id: 'd-dep', onchange: e => { if (e.target.value) { t.dependencies.push(e.target.value); drawDeps(); } } }, h('option', { value: '' }, can.length ? 'Choisir une tâche…' : 'Aucune autre tâche à faire'), can.map(x => h('option', { value: x.id }, x.name))));
    };
    drawDeps();

    const fileBox = h('div'), picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: async e => {
      for (const f of [...e.target.files]) {
        if (f.size > 25 * 1048576) { toast(`« ${f.name} » dépasse 25 Mo.`); continue; }
        const a = { id: C.uid(), name: f.name, type: f.type, size: f.size, uploadedAt: new Date().toISOString() };
        try { await Files.put(a.id, f); } catch (x) { console.error(x); toast(`Impossible d'enregistrer « ${f.name} » : pas assez de place.`); continue; }
        t.attachments.push(a);
      }
      e.target.value = ''; drawFiles();
    } });
    const drawFiles = () => fileBox.replaceChildren(...t.attachments.map(a => h('div.file', null, icon('file'), h('button.name', { type: 'button', onclick: () => preview(a) }, a.name), h('small.muted', null, fmtSize(a.size)), iconBtn(`Retirer ${a.name}`, 'x', () => { t.attachments = t.attachments.filter(x => x !== a); drawFiles(); }))), btn('Joindre un fichier', () => picker.click(), '', 'clip'), picker);
    drawFiles();

    const comBox = h('div'), com = h('textarea', { rows: 2, id: 'd-com', 'aria-label': 'Nouveau commentaire', placeholder: 'Ajouter un commentaire' });
    const addCom = () => { if (com.value.trim()) { t.comments.push({ id: C.uid(), text: com.value.trim(), date: new Date().toISOString() }); com.value = ''; drawCom(); } };
    const drawCom = () => comBox.replaceChildren(...t.comments.map(c => h('div.comment', null, h('small', null, fmtStamp(c.date)), c.text)));
    drawCom();

    const advanced = t.status !== 'todo' || t.recurrence || t.reminders.length || t.assignees.length || t.dependencies.length || t.attachments.length || t.comments.length;
    const body = [
      h('div', null, field('Tâche', name, 'd-name'), err),
      h('div', null, h('div.two', null, field('Date', date, 'd-date'), field('Heure (facultative)', time, 'd-time')), h('div', { style: { 'margin-top': '.5rem' } }, quickDates)),
      field('Catégorie', h('select', { value: t.categoryId || '', onchange: e => { t.categoryId = e.target.value || null; } }, h('option', { value: '' }, 'Sans catégorie'), state.categories.map(c => h('option', { value: c.id }, c.name)), t.newCat && h('option', { value: 'new' }, `Nouvelle : ${t.newCat.create}`)), 'd-cat'),
      radios('Priorité', 'd-prio', Object.entries(C.PRIORITIES), t.priority, v => { t.priority = v; }),
      field('Détails', h('textarea', { rows: 3, value: t.description, oninput: e => { t.description = e.target.value; } }), 'd-desc'),
      h('details.more', { open: !!advanced }, h('summary', null, icon('right'), 'Statut, répétition, rappels, fichiers…'), h('div', null,
        h('div.two', null, field('Statut', h('select', { value: t.status, onchange: e => { t.status = e.target.value; } }, opts(C.STATUSES)), 'd-st'),
          field('Répéter', h('select', { value: t.recurrence, onchange: e => { t.recurrence = e.target.value; if (t.recurrence && !t.date) { t.date = date.value = today(); syncDate(); } } }, h('option', { value: '' }, 'Jamais'), opts(C.RECURRENCES)), 'd-rec')),
        reminders, who,
        h('div.field', null, h('label', { for: 'd-dep' }, 'À faire après'), depBox),
        h('div.field', null, h('span', null, 'Fichiers'), fileBox),
        h('div.field', null, h('label', { for: 'd-com' }, 'Commentaires'), comBox, com, h('div', { style: { 'margin-top': '.5rem' } }, btn('Publier', addCom))),
        t.history.length > 0 && h('details.more', null, h('summary', null, icon('right'), 'Historique'), h('ul.hist', null, t.history.slice().reverse().map(x => h('li', null, x.action, h('small', null, fmtStamp(x.date))))))))
    ];
    syncDate();

    function submit() {
      addCom();
      t.name = (t.name || '').trim();
      if (!t.name) { err.textContent = 'Écris ce que tu as à faire.'; name.focus(); return; }
      // Un champ date à moitié rempli est vide pour le navigateur : on le signale au lieu de perdre la date.
      if (date.validity.badInput || time.validity.badInput) { err.textContent = "La date ou l'heure est incomplète."; (date.validity.badInput ? date : time).focus(); return; }
      saved = true; d.close();
      if (t.categoryId === 'new') t.categoryId = t.newCat;
      delete t.newCat;
      if (isNew) {
        act(t.date ? `Ajoutée pour ${human(t.date)}.` : 'Ajoutée, sans date.', () => {
          const f = settle(t), st = f.status, n = C.newTask({ ...f, status: 'todo' });
          state.tasks.push(n); if (st !== 'todo') C.setStatus(state, n, st, today());
        });
        resetQuick();
      } else if (JSON.stringify(t) !== initial) {
        act('Enregistré.', () => {
          const cur = findTask(t.id);
          if (!cur) { state.tasks.push(t); return; } // supprimée entre-temps dans un autre onglet
          const st = t.status, changes = [];
          if (cur.name !== t.name) changes.push(`Renommée (avant : « ${cur.name} »)`);
          if (cur.date !== t.date || cur.time !== t.time) { changes.push(`Date : ${t.date ? human(t.date) + (t.time ? ' à ' + fmtTime(t.time) : '') : 'aucune'}`); t.notified = []; t.anchorDay = null; }
          if (cur.priority !== t.priority) changes.push(`Priorité : ${C.PRIORITIES[t.priority].toLowerCase()}`);
          if (cur.recurrence !== t.recurrence) t.nextId = null;
          Object.assign(cur, t, { status: cur.status, completedAt: cur.completedAt });
          if (changes.length) C.log(cur, changes.join(', ')); else cur.updatedAt = new Date().toISOString();
          if (archived && st !== 'done') restore(cur);
          C.setStatus(state, cur, st, today());
        });
      }
    }
    const foot = [!isNew && btn('Supprimer', () => { saved = true; d.close(); removeTask(task); }, 'danger', 'trash'), btn('Annuler', () => d.close(), isNew ? '' : 'only-big'), btn(isNew ? 'Ajouter' : 'Enregistrer', submit, 'primary')];
    d = openDialog(isNew ? 'Nouvelle tâche' : 'Modifier la tâche', 'sheet', body, foot, () => {
      if (saved) return;
      if (com.value.trim()) addCom();
      if (JSON.stringify(t) !== initial) toast('Modifications abandonnées.', 'Les reprendre', () => reopen(task, t));
    });
    if (isNew) name.focus(); else d.querySelector('.dlg-head button').focus();
  }
  // Rouvre la fiche avec ce qui avait été saisi avant une fermeture par erreur.
  function reopen(task, t) {
    if (!task) { const f = { ...t }; if (f.categoryId === 'new') f.categoryId = f.newCat; delete f.newCat; return taskDialog(null, f, t); }
    const cur = findTask(task.id);
    if (cur) taskDialog(cur, null, t);
  }

  async function preview(a) {
    let blob;
    try { blob = await attachmentBlob(a); } catch (e) { return toast(`« ${a.name} » est introuvable sur cet appareil.`); }
    const type = a.type || blob.type, dl = () => download(blob, a.name);
    let body, url;
    // Seules les images et le texte brut s'affichent. Une page HTML jointe pourrait exécuter du code : on la télécharge.
    if (/^image\//.test(type)) { url = URL.createObjectURL(blob); body = h('img', { src: url, alt: a.name }); }
    else if ((/^text\/(plain|csv|markdown)/.test(type) || /\.(txt|md|csv|log)$/i.test(a.name)) && blob.size < 2e6) body = h('pre', null, await blob.text());
    else return dl();
    openDialog(a.name, 'box.big', h('div.preview', null, body), [btn('Télécharger', dl, 'primary', 'down')], () => url && URL.revokeObjectURL(url));
  }

  /* ---------- Export et import ---------- */
  function download(data, name, type) {
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
    const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  async function exportJSON() {
    const { removed, ...data } = JSON.parse(JSON.stringify(state));
    let lost = 0;
    for (const t of [...data.tasks, ...data.archived]) for (const a of t.attachments) if (!a.content) { try { a.content = await blobToData(await attachmentBlob(a)); } catch (e) { lost++; } }
    download(JSON.stringify(data), `taches_${today()}.json`, 'application/json');
    state.settings.lastExport = new Date().toISOString(); save(); render();
    toast(lost ? `Sauvegarde créée, sans ${plural(lost, 'fichier introuvable', 'fichiers introuvables')}.` : 'Sauvegarde téléchargée, fichiers joints compris.');
  }
  function exportCSV() { download(C.toCSV(state, [...state.tasks].sort(byUrgency)), `taches_${today()}.csv`, 'text/csv;charset=utf-8'); toast('Fichier téléchargé. Il s\'ouvre dans Excel.'); }
  async function importFile(file) {
    let inc;
    try {
      const text = await file.text();
      const raw = /\.csv$/i.test(file.name) ? C.fromCSV(text) : JSON.parse(text);
      if (!raw || typeof raw !== 'object' || !(Array.isArray(raw) || Array.isArray(raw.tasks))) throw new Error("Ce fichier ne contient pas de tâches.");
      inc = C.normalise(raw, today());
    } catch (e) { return toast(e instanceof SyntaxError ? "Ce fichier est illisible. Choisis une sauvegarde .json ou un fichier .csv." : e.message); }
    const n = inc.tasks.length + inc.archived.length, notes = Object.keys(inc.notes).length;
    const go = async (label, fn) => { d.close(); await hoistFiles(inc); act(label, fn); applyTheme(); };
    const isCSV = /\.csv$/i.test(file.name);
    const d = openDialog('Importer', 'box', [h('p', null, `« ${file.name} » contient ${plural(n, 'tâche')}${notes ? ` et ${plural(notes, 'note')}` : ''}.`), h('p.muted', null, 'Ajouter garde tes tâches actuelles. Remplacer les efface d\'abord.')],
      [!isCSV && btn('Tout remplacer', () => go('Données remplacées.', () => { state = inc; }), 'danger'), btn('Annuler', () => d.close()), btn('Ajouter', () => go(null, () => { const k = C.merge(state, inc); return k ? `${plural(k, 'tâche ajoutée', 'tâches ajoutées')}.` : 'Ces tâches étaient déjà là.'; }), 'primary')]);
  }

  /* ---------- Aide ---------- */
  function helpDialog() {
    const line = (a, b) => h('tr', null, h('td', null, a), h('td', null, b)), k = x => h('kbd', null, x);
    openDialog('Astuces et raccourcis', 'box', [
      h('p', null, 'Dans le champ du haut, écris comme tu parles :'),
      h('table', null, h('tbody', null, line('demain, lundi, le 5 janvier, dans 3 jours', 'la date'), line('à 14h, 9h30', "l'heure"), line('tous les mardis, chaque mois', 'la répétition'), line('#réunions', 'la catégorie'), line('@léa', 'la personne'), line('!urgent, !haute, !basse', 'la priorité'))),
      h('h3', null, 'Au clavier'),
      h('table', null, h('tbody', null, line(k('N'), 'Nouvelle tâche'), line(k('/'), 'Rechercher'), line([k('1'), ' à ', k('4')], "Aujourd'hui, Toutes, Tableau, Calendrier"), line(k('?'), 'Cette aide'), line(k('Échap'), 'Fermer')))
    ]);
  }

  /* ---------- Rappels ---------- */
  async function checkReminders() {
    const hits = C.dueReminders(state, new Date());
    if (!hits.length) return;
    save();
    for (const t of hits) {
      const body = cap(human(t.date)) + (t.time ? ' à ' + fmtTime(t.time) : '');
      if ('Notification' in window && Notification.permission === 'granted') {
        const o = { body, tag: t.id, icon: 'img/icon-192.png', lang: 'fr' };
        try {
          // Sur Android, seule la version « service worker » est autorisée.
          const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
          if (reg) await reg.showNotification(t.name, o); else new Notification(t.name, o);
        } catch (e) { console.warn(e); }
      }
    }
    const one = hits[0];
    toast(hits.length === 1 ? `Rappel : ${one.name}, ${human(one.date)}${one.time ? ' à ' + fmtTime(one.time) : ''}` : `${hits.length} rappels : ${hits.map(t => t.name).join(', ')}`, 'Voir', () => hits.length === 1 ? taskDialog(one) : go('today'));
  }

  /* ---------- Affichage général ---------- */
  const dark = matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const s = state.settings, r = document.documentElement, mode = s.mode === 'auto' ? (dark.matches ? 'dark' : 'light') : s.mode;
    r.dataset.mode = mode; r.dataset.ink = s.ink; r.dataset.size = s.size;
    document.querySelector('meta[name=theme-color]').content = mode === 'dark' ? '#141b1f' : '#e9ecf6';
  }
  function renderNav() {
    const late = state.tasks.filter(t => C.isLate(t, new Date())).length, now = state.tasks.filter(t => t.status !== 'done' && t.date && t.date <= today()).length;
    const link = v => { const x = VIEWS[v], on = ui.view === v || (v === 'more' && VIEWS[ui.view].small);
      return h('a' + (x.small ? '.only-big' : x.hidden ? '.only-small' : ''), { href: '#' + v, 'aria-current': on && 'page', 'data-fk': 'nav-' + v }, icon(x.icon), h('span', null, h('span', { class: x.short ? 'only-big' : '' }, x.label), x.short && h('span.only-small', null, x.short)),
        v === 'today' && now > 0 && h('span.n' + (late ? '.late' : ''), { title: late ? `dont ${late} en retard` : '' }, String(now))); };
    $('nav').replaceChildren(...['today', 'list', 'board', 'calendar'].map(link), h('div.nav-sep'), ...['notes', 'report', 'archive', 'settings', 'more'].map(link));
  }
  function render() {
    const v = VIEWS[ui.view], root = $('view'), focus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fk : null;
    const y = scrollY, board = root.querySelector('.board'), bx = board ? board.scrollLeft : 0;
    ui.shownDay = today();
    $('title').textContent = v.title(); $('subtitle').textContent = v.subtitle(); $('subtitle').hidden = !v.subtitle();
    $('actions').replaceChildren(...[].concat((v.actions && v.actions()) || []).filter(Boolean));
    $('quick').hidden = !v.quick; $('main').classList.toggle('wide', !!v.wide);
    document.title = `${v.label} · Mes tâches`;
    renderNav(); root.replaceChildren(); v.render(root);
    if (v.quick) refreshQuick();
    if (board && root.querySelector('.board')) root.querySelector('.board').scrollLeft = bx;
    scrollTo(0, y);
    // On rend le focus à l'élément équivalent, pour ne pas perdre qui navigue au clavier.
    if (focus) { const el = document.querySelector(`[data-fk="${CSS.escape(focus)}"]`); (el || $('main')).focus({ preventScroll: true }); }
  }
  function go(v) { if (location.hash.slice(1) === v) route(); else location.hash = v; }
  function route() {
    const v = location.hash.slice(1);
    flushNote();
    const next = VIEWS[v] ? v : 'today', changed = next !== ui.view;
    ui.view = next;
    if (changed) { q = {}; $('quickPick').hidden = true; }
    render();
    if (changed) scrollTo(0, 0);
  }

  function setupKeys() {
    document.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      const k = e.key.toLowerCase(), views = ['today', 'list', 'board', 'calendar'];
      if (k === 'n') { e.preventDefault(); if (!VIEWS[ui.view].quick) { ui.view = 'today'; go('today'); } $('quickInput').focus(); }
      else if (k === '/') { e.preventDefault(); history.pushState(null, '', '#list'); route(); $('search').focus(); }
      else if (k === '?') { e.preventDefault(); helpDialog(); }
      // e.code : sur un clavier français, les chiffres demandent Maj.
      else if (/^(Digit|Numpad)[1-4]$/.test(e.code)) go(views[+e.code.slice(-1) - 1]);
    });
  }

  async function start() {
    ui.month = ui.day = ui.note = today();
    await load();
    const filed = C.autoArchive(state, new Date()); if (filed) save();
    applyTheme(); dark.addEventListener('change', applyTheme);
    setupQuick(); setupKeys(); route();
    addEventListener('hashchange', route);
    addEventListener('pagehide', flushNote);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushNote(); });
    // Deux onglets ouverts : chacun reprend les changements de l'autre au lieu de les écraser.
    addEventListener('storage', e => { if (e.key === KEY && e.newValue) { try { state = C.normalise(JSON.parse(e.newValue), today()); applyTheme(); render(); } catch (x) { console.warn(x); } } });
    checkReminders();
    setInterval(() => { checkReminders(); if (ui.shownDay !== today()) { if (ui.note === ui.shownDay && ui.view !== 'notes') ui.note = today(); ui.day = today(); if (C.autoArchive(state, new Date())) save(); render(); } }, 30000);
    Files.clean(new Set([...state.tasks, ...state.archived].flatMap(t => t.attachments.map(a => a.id)))).catch(() => {});
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e));
  }
  start().catch(e => { console.error(e); banner("L'application n'a pas pu démarrer. Recharge la page."); });
})();
