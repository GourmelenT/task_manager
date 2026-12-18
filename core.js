/* ==========================================================================
   core.js — la logique de l'application, sans aucun affichage.
   Séparée de script.js pour pouvoir être testée seule (node tests.js).
   ========================================================================== */
(function (root) {
  'use strict';

  const STATUSES = { todo: 'À faire', inprogress: 'En cours', review: 'À revoir', done: 'Terminé' };
  const PRIORITIES = { low: 'Basse', medium: 'Normale', high: 'Haute', urgent: 'Urgente' };
  const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
  const RECURRENCES = {
    daily: 'Tous les jours', weekdays: 'Du lundi au vendredi', weekly: 'Toutes les semaines',
    monthly: 'Tous les mois', yearly: 'Tous les ans'
  };
  const REMINDERS = {
    0: "À l'heure prévue", 60: '1 h avant', 120: '2 h avant', 180: '3 h avant',
    1440: '1 jour avant', 2880: '2 jours avant', 4320: '3 jours avant'
  };
  // Sans heure précisée, les rappels se calculent par rapport à 9 h du matin.
  const DEFAULT_HOUR = '09:00';
  const ARCHIVE_DAYS = 30;

  const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const pad = n => String(n).padStart(2, '0');

  /* ---------- Dates ----------
     Les jours sont des textes « AAAA-MM-JJ » en heure locale. On évite
     toISOString() : en France, il donne la veille entre minuit et 1 h ou 2 h. */
  const toDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fromDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = fromDay(s); d.setDate(d.getDate() + n); return toDay(d); };
  const diffDays = (a, b) => Math.round((fromDay(a) - fromDay(b)) / 86400000);
  const isDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toDay(fromDay(s)) === s;
  const isTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const makeDay = (y, m, d) => { const s = `${y}-${pad(m)}-${pad(d)}`; return isDay(s) ? s : null; };

  // Ajoute n mois en restant dans le mois visé (31 janvier + 1 mois = 28 février).
  function addMonths(day, n, anchor) {
    const d = fromDay(day);
    const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(anchor || d.getDate(), last));
    return toDay(target);
  }

  function step(day, rec, anchor) {
    if (rec === 'daily') return addDays(day, 1);
    if (rec === 'weekdays') { let d = addDays(day, 1); while ([0, 6].includes(fromDay(d).getDay())) d = addDays(d, 1); return d; }
    if (rec === 'weekly') return addDays(day, 7);
    if (rec === 'monthly') return addMonths(day, 1, anchor);
    return addMonths(day, 12, anchor);
  }
  // Prochaine échéance, jamais dans le passé : on ne rattrape pas les jours manqués un par un.
  function nextDate(day, rec, anchor, today) {
    let d = step(day || today, rec, anchor);
    while (d < today) d = step(d, rec, anchor);
    return d;
  }

  const dueAt = t => { if (!t.date) return null; const [h, m] = (t.time || DEFAULT_HOUR).split(':').map(Number); const d = fromDay(t.date); d.setHours(h, m, 0, 0); return d; };
  function isLate(t, now) {
    if (!t.date || t.status === 'done') return false;
    const today = toDay(now);
    return t.date < today || (t.date === today && !!t.time && dueAt(t) < now);
  }

  /* ---------- Texte ---------- */
  // Retire accents et majuscules en gardant la même longueur, pour que les positions restent valables.
  const fold = s => String(s).replace(/[\u00c0-\u017f]/g, c => c.normalize('NFD')[0]).replace(/[A-Z]/g, c => c.toLowerCase()).replace(/’/g, "'");

  /* ---------- Saisie rapide ----------
     « Appeler le dentiste demain à 14h #perso » → titre, date, heure, catégorie.
     `skip` liste les champs que la personne a réglés à la main : on ne les cherche pas. */
  function parseQuick(raw, now, skip) {
    skip = skip || [];
    const today = toDay(now);
    const text = String(raw);
    let f = fold(text);
    const out = { title: '', date: null, time: null, recurrence: '', priority: null, category: null, person: null };
    const cuts = [];
    const B = '(?<=^|[\\s,(])', E = '(?=$|[\\s,.;:)!?])';

    function take(src, fn) {
      const m = new RegExp(B + '(?:' + src + ')' + E).exec(f);
      if (!m) return false;
      if (fn(m) === false) return false;
      cuts.push([m.index, m.index + m[0].length]);
      // On masque ce qui est compris pour ne pas le relire deux fois.
      f = f.slice(0, m.index) + ' '.repeat(m[0].length) + f.slice(m.index + m[0].length);
      return true;
    }
    const nextWeekday = i => addDays(today, ((i - now.getDay() + 7) % 7) || 7);
    const day = DAYS.join('|'), lead = "(?:(?:pour|avant|d'ici) )?";
    const setDate = d => d ? (out.date = d, true) : false;

    if (!skip.includes('category')) take('#([\\p{L}\\d_-]+)'.replace('\\p{L}', 'a-z\\u00c0-\\u017f'), m => { out.category = text.slice(m.index + 1, m.index + m[0].length); });
    if (!skip.includes('person')) take('@([a-z\\u00c0-\\u017f\\d_-]+)', m => { out.person = text.slice(m.index + 1, m.index + m[0].length); });
    if (!skip.includes('priority')) take('!(urgente?|haute|normale|moyenne|basse)', m => {
      out.priority = { u: 'urgent', h: 'high', n: 'medium', m: 'medium', b: 'low' }[m[1][0]];
    });

    if (!skip.includes('recurrence') && !skip.includes('date')) {
      const rec = v => () => { out.recurrence = v; };
      take('tous les jours de la semaine|du lundi au vendredi|chaque jour ouvre|tous les jours ouvres', rec('weekdays')) ||
      take('tous les jours|chaque jour', rec('daily')) ||
      take(`(?:tous les (${day})s|chaque (${day}))`, m => { out.recurrence = 'weekly'; const i = DAYS.indexOf(m[1] || m[2]); out.date = i === now.getDay() ? today : nextWeekday(i); }) ||
      take('toutes les semaines|chaque semaine', rec('weekly')) ||
      take('tous les mois|chaque mois', rec('monthly')) ||
      take('tous les ans|chaque annee', rec('yearly'));
    }

    if (!skip.includes('date')) {
      const mon = MONTHS.join('|');
      const future = (y, m, d) => { if (y) return makeDay(y, m, d); let s = makeDay(now.getFullYear(), m, d); if (!s || s < today) s = makeDay(now.getFullYear() + 1, m, d) || s; return s; };
      const N = '(\\d{1,3}|une?|deux|trois|quatre|cinq|six|sept|huit|dix|quinze)';
      const num = s => ({ un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, dix: 10, quinze: 15 })[s] || Number(s);
      if (!out.date) {
        take(lead + '(?:apres[- ]demain)', () => setDate(addDays(today, 2))) ||
        take(lead + '(?:demain)(?: matin| soir| apres-midi)?', () => setDate(addDays(today, 1))) ||
        take(lead + "(?:aujourd'hui|ce soir|ce matin|cet apres-midi|ce midi)", () => setDate(today)) ||
        take(lead + '(?:ce )week-?end', () => setDate(now.getDay() === 6 || now.getDay() === 0 ? today : nextWeekday(6))) ||
        take(`dans ${N} (jours?|semaines?|mois|ans?)`, m => { const n = num(m[1]); return setDate(m[2][0] === 'j' ? addDays(today, n) : m[2][0] === 's' ? addDays(today, n * 7) : addMonths(today, m[2][0] === 'm' ? n : n * 12)); }) ||
        take('la semaine prochaine', () => setDate(nextWeekday(1))) ||
        take(`${lead}(?:le )?(?:(?:${day}) )?(\\d{1,2})(?:er)? (${mon})(?: (\\d{4}))?`, m => setDate(future(+m[3], MONTHS.indexOf(m[2]) + 1, +m[1]))) ||
        take(`${lead}(?:le )?(?:(?:${day}) )?(\\d{1,2})\\/(\\d{2})(?:\\/(\\d{4}|\\d{2}))?`, m => setDate(future(m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : 0, +m[2], +m[1]))) ||
        take(`${lead}(?<!\\b(?:du|des) )(?:(?:le|ce) )?(${day})(?: prochain)?`, m => setDate(nextWeekday(DAYS.indexOf(m[1])))) ||
        take(`${lead}le (\\d{1,2})(?:er)?(?=$|\\s+(?:a\\s+\\d|#|@)|[,.])`, m => {
          let s = makeDay(now.getFullYear(), now.getMonth() + 1, +m[1]);
          if (!s || s < today) { const n = new Date(now.getFullYear(), now.getMonth() + 1, 1); s = makeDay(n.getFullYear(), n.getMonth() + 1, +m[1]); }
          return setDate(s);
        });
      }
    }

    if (!skip.includes('time') && !skip.includes('date')) {
      const setTime = (h, m) => { const s = `${pad(h)}:${pad(m || 0)}`; return isTime(s) ? (out.time = s, true) : false; };
      take('(?:a|vers|des) (\\d{1,2}) ?(?:h|heures?|:) ?(\\d{2})?', m => setTime(+m[1], +m[2])) ||
      take('(\\d{1,2})(?:h|:)(\\d{2})', m => setTime(+m[1], +m[2])) ||
      // « 2h de sport » est une durée, pas une heure : sans « à », on n'accepte qu'à partir de 7 h.
      take('(\\d{1,2})h(?! de\\b)', m => +m[1] >= 7 ? setTime(+m[1], 0) : false) ||
      take('a midi', () => setTime(12, 0));
      if (out.time && !out.date) {
        const [h, m] = out.time.split(':').map(Number);
        out.date = h * 60 + m > now.getHours() * 60 + now.getMinutes() ? today : addDays(today, 1);
      }
    }
    if (out.recurrence && !out.date) out.date = out.recurrence === 'weekdays' && [0, 6].includes(now.getDay()) ? nextWeekday(1) : today;

    let title = text;
    cuts.sort((a, b) => b[0] - a[0]).forEach(([a, b]) => { title = title.slice(0, a) + ' ' + title.slice(b); });
    title = title.replace(/\s+/g, ' ').replace(/\s+([,.])/g, '$1').replace(/^[\s,.:;-]+|[\s,:;-]+$/g, '').trim();
    out.title = title || text.trim();
    return out;
  }

  /* ---------- Nettoyage des données ----------
     Passage obligé de tout ce qui vient du stockage ou d'un fichier importé :
     on ne garde que des champs connus, au bon format. */
  const str = (v, max) => typeof v === 'string' ? v.slice(0, max || 20000) : '';
  const color = (v, dflt) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : dflt;
  const iso = v => { const d = new Date(v); return v && !isNaN(d) ? d.toISOString() : null; };
  const arr = v => Array.isArray(v) ? v : [];
  const idOf = v => (typeof v === 'string' || typeof v === 'number') && String(v) ? String(v).slice(0, 80) : uid();
  const uniq = a => [...new Set(a)];

  function cleanTask(t) {
    const created = iso(t.createdAt) || new Date().toISOString();
    const updated = iso(t.updatedAt) || created;
    // Dans l'ancienne version, « completed » et « status » pouvaient se contredire :
    // la colonne affichée fait foi.
    const status = STATUSES[t.status] ? t.status : (t.completed ? 'done' : 'todo');
    const history = arr(t.history).filter(x => x && x.action).map(x => ({ action: str(x.action, 500), date: iso(x.date) || created }));
    const doneLog = history.filter(x => /termin/i.test(x.action)).pop();
    const date = isDay(t.date) ? t.date : null;
    return {
      id: idOf(t.id),
      name: str(t.name, 500).trim() || 'Sans titre',
      description: str(t.description),
      date,
      time: date && isTime(t.time) ? t.time : null,
      categoryId: t.categoryId ? String(t.categoryId) : null,
      status,
      priority: PRIORITIES[t.priority] ? t.priority : 'medium',
      assignees: uniq(arr(t.assignees).map(String)),
      recurrence: RECURRENCES[t.recurrence] ? t.recurrence : '',
      anchorDay: t.anchorDay >= 1 && t.anchorDay <= 31 ? Math.floor(t.anchorDay) : null,
      nextId: t.nextId ? String(t.nextId) : null,
      reminders: uniq(arr(t.reminders).map(Number).filter(n => n in REMINDERS)),
      notified: arr(t.notified).map(String).slice(-20),
      dependencies: uniq(arr(t.dependencies).map(String)),
      attachments: arr(t.attachments).filter(a => a && a.name).map(a => ({
        id: idOf(a.id), name: str(a.name, 255), type: str(a.type, 100), size: Number(a.size) || 0,
        uploadedAt: iso(a.uploadedAt) || created,
        ...(typeof a.content === 'string' && a.content.startsWith('data:') ? { content: a.content } : {})
      })),
      comments: arr(t.comments).filter(c => c && c.text).map(c => ({ id: idOf(c.id), text: str(c.text), date: iso(c.date) || created })),
      history,
      createdAt: created,
      updatedAt: updated,
      completedAt: status === 'done' ? (iso(t.completedAt) || (doneLog && doneLog.date) || updated) : null,
      ...(t.archivedAt || t.archivedDate ? { archivedAt: iso(t.archivedAt || t.archivedDate) || updated } : {})
    };
  }

  function normalise(data, today) {
    const d = Array.isArray(data) ? { tasks: data } : (data || {});
    const entity = c => ({ id: idOf(c.id), name: str(c.name, 80).trim() || 'Sans nom', color: color(c.color, '#6b7280') });
    const s = {
      v: 3,
      tasks: arr(d.tasks).filter(t => t && typeof t === 'object').map(cleanTask),
      archived: arr(d.archived || d.archivedTasks).filter(t => t && typeof t === 'object').map(cleanTask),
      categories: arr(d.categories).filter(Boolean).map(entity),
      people: arr(d.people || d.contacts).filter(Boolean).map(c => ({ ...entity(c), email: str(c.email, 200) })),
      notes: {},
      settings: {}
    };
    Object.entries(d.notes || d.dailyNotes || {}).forEach(([k, v]) => { if (isDay(k) && typeof v === 'string' && v.trim()) s.notes[k] = str(v, 100000); });
    const set = d.settings || {};
    // Anciens thèmes : clair, sombre, bleu, vert, violet.
    const old = { dark: { mode: 'dark' }, light: { mode: 'light' }, blue: { mode: 'light', ink: 'blue' }, green: { mode: 'light', ink: 'green' }, purple: { mode: 'light', ink: 'violet' } }[d.theme] || {};
    s.settings = {
      mode: ['auto', 'light', 'dark'].includes(set.mode) ? set.mode : old.mode || 'auto',
      ink: ['blue', 'violet', 'green', 'black'].includes(set.ink) ? set.ink : old.ink || 'blue',
      size: set.size === 'large' ? 'large' : 'normal',
      lastExport: iso(set.lastExport)
    };
    // Deux tâches ne doivent jamais partager un identifiant.
    const seen = new Set();
    [...s.tasks, ...s.archived].forEach(t => { if (seen.has(t.id)) t.id = uid(); seen.add(t.id); });
    s.removed = d.v === 3 ? 0 : fixOldRecurrence(s, today);
    return s;
  }

  /* L'ancienne version recréait une tâche répétée à CHAQUE ouverture de la page.
     On retire les copies strictement identiques et jamais modifiées, puis on
     rattache chaque tâche terminée à sa suivante. */
  function fixOldRecurrence(s, today) {
    const seen = new Set();
    const before = s.tasks.length;
    s.tasks = s.tasks.filter(t => {
      const auto = t.recurrence && t.status === 'todo' && t.history.length === 1 && /automatiquement/.test(t.history[0].action)
        && Math.abs(new Date(t.updatedAt) - new Date(t.createdAt)) < 2000;
      if (!auto) return true;
      const key = [t.name, t.date, t.recurrence].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const groups = {};
    s.tasks.forEach(t => { if (t.recurrence) (groups[t.name + '|' + t.recurrence] = groups[t.name + '|' + t.recurrence] || []).push(t); });
    Object.values(groups).forEach(list => {
      const open = list.find(t => t.status !== 'done');
      const done = list.filter(t => t.status === 'done').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      done.forEach((t, i) => { if (!t.nextId) t.nextId = open ? open.id : i ? done[0].id : null; });
      if (done.length && !open && !done[0].nextId) spawnNext(s, done[0], today);
    });
    return before - s.tasks.length;
  }

  /* ---------- Opérations sur les tâches ---------- */
  const log = (t, action) => { t.history.push({ action, date: new Date().toISOString() }); t.updatedAt = new Date().toISOString(); };

  function newTask(fields) {
    const now = new Date().toISOString();
    return cleanTask({ status: 'todo', priority: 'medium', ...fields, id: uid(), createdAt: now, updatedAt: now, history: [{ action: 'Tâche créée', date: now }] });
  }

  function spawnNext(s, t, today) {
    const now = new Date().toISOString();
    const anchor = t.anchorDay || (t.date ? fromDay(t.date).getDate() : null);
    const n = cleanTask({
      ...t, id: uid(), status: 'todo', nextId: null, notified: [], comments: [], completedAt: null, anchorDay: anchor,
      date: nextDate(t.date, t.recurrence, anchor, today), createdAt: now, updatedAt: now,
      history: [{ action: 'Créée automatiquement (tâche répétée)', date: now }]
    });
    t.nextId = n.id;
    s.tasks.push(n);
    return n;
  }

  function setStatus(s, t, status, today) {
    if (t.status === status) return null;
    const wasDone = t.status === 'done';
    log(t, `${STATUSES[t.status]} → ${STATUSES[status]}`);
    t.status = status;
    t.completedAt = status === 'done' ? new Date().toISOString() : null;
    if (status === 'done' && t.recurrence && !t.nextId) return spawnNext(s, t, today);
    if (wasDone && t.nextId) {
      // Décochée par erreur : on retire la suivante si personne n'y a touché.
      const n = s.tasks.find(x => x.id === t.nextId);
      if (n && n.status === 'todo' && n.updatedAt === n.createdAt) { s.tasks = s.tasks.filter(x => x !== n); t.nextId = null; }
    }
    return null;
  }

  const blockers = (s, t) => t.status === 'done' ? [] : t.dependencies.map(id => s.tasks.find(x => x.id === id)).filter(x => x && x.status !== 'done');
  // Vrai si `t` attend déjà (directement ou non) la tâche `id` : sert à interdire les boucles.
  function dependsOn(s, t, id, seen) {
    seen = seen || new Set();
    if (seen.has(t.id)) return false;
    seen.add(t.id);
    return t.dependencies.some(d => d === id || (x => x && dependsOn(s, x, id, seen))(s.tasks.find(x => x.id === d)));
  }

  function autoArchive(s, now) {
    const limit = now.getTime() - ARCHIVE_DAYS * 86400000;
    const old = s.tasks.filter(t => t.status === 'done' && new Date(t.completedAt) < limit);
    if (!old.length) return 0;
    old.forEach(t => { t.archivedAt = now.toISOString(); });
    s.archived.push(...old);
    s.tasks = s.tasks.filter(t => !old.includes(t));
    return old.length;
  }

  // Un rappel manqué (appli fermée) est montré à la réouverture, tant que l'échéance n'est pas passée de 12 h.
  function dueReminders(s, now) {
    const hits = [];
    s.tasks.forEach(t => {
      if (t.status === 'done' || !t.date || !t.reminders.length) return;
      const due = dueAt(t);
      if (now - due > 12 * 3600000) return;
      const keys = t.reminders.filter(r => now >= due - r * 60000).map(r => `${t.date}T${t.time || ''}-${r}`).filter(k => !t.notified.includes(k));
      if (keys.length) { t.notified.push(...keys); hits.push(t); }
    });
    return hits;
  }

  // Ajoute un jeu de données à un autre, sans doublon d'identifiant ni de catégorie.
  function merge(s, inc) {
    const map = (list, into) => { const m = {}; list.forEach(c => { const same = into.find(x => fold(x.name) === fold(c.name)); if (same) m[c.id] = same.id; else { if (into.some(x => x.id === c.id)) { const id = uid(); m[c.id] = id; c.id = id; } else m[c.id] = c.id; into.push(c); } }); return m; };
    const cats = map(inc.categories, s.categories), ppl = map(inc.people, s.people);
    const have = new Set([...s.tasks, ...s.archived].map(t => t.id));
    let added = 0;
    const put = (from, to) => from.forEach(t => {
      if (have.has(t.id)) return;
      t.categoryId = cats[t.categoryId] || null;
      t.assignees = t.assignees.map(a => ppl[a]).filter(Boolean);
      to.push(t); added++;
    });
    put(inc.tasks, s.tasks); put(inc.archived, s.archived);
    Object.entries(inc.notes).forEach(([k, v]) => { if (!s.notes[k]) s.notes[k] = v; else if (!s.notes[k].includes(v)) s.notes[k] += '\n\n' + v; });
    return added;
  }

  /* ---------- CSV ---------- */
  const CSV_HEAD = ['Nom', 'Description', 'Date', 'Heure', 'Catégorie', 'Statut', 'Priorité', 'Terminé', 'Personnes'];
  function toCSV(s, tasks) {
    const cell = v => {
      v = String(v == null ? '' : v);
      // Une cellule commençant par = + - @ serait exécutée comme formule par Excel.
      if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
      return '"' + v.replace(/"/g, '""') + '"';
    };
    const name = (l, id) => (l.find(x => x.id === id) || {}).name || '';
    const rows = tasks.map(t => [t.name, t.description, t.date, t.time, name(s.categories, t.categoryId), STATUSES[t.status], PRIORITIES[t.priority], t.status === 'done' ? 'Oui' : 'Non', t.assignees.map(a => name(s.people, a)).filter(Boolean).join(', ')]);
    // BOM + point-virgule : Excel en français ouvre le fichier correctement d'un double-clic.
    return '\ufeff' + [CSV_HEAD, ...rows].map(r => r.map(cell).join(';')).join('\r\n');
  }
  function parseCSV(text) {
    text = text.replace(/^\ufeff/, '');
    const first = text.split(/\r?\n/)[0];
    const sep = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length && first.includes(';') ? ';' : first.includes('\t') ? '\t' : ',';
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"' && cur === '') q = true;
      else if (c === sep) { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim()));
  }
  function fromCSV(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) throw new Error('Ce fichier ne contient aucune tâche.');
    const head = rows.shift().map(h => fold(h.trim()));
    const col = names => head.findIndex(h => names.includes(h));
    const c = { name: col(['nom', 'name', 'titre', 'tache']), desc: col(['description']), date: col(['date']), time: col(['heure']), cat: col(['categorie', 'category']), st: col(['statut', 'status']), pr: col(['priorite', 'priority']), done: col(['termine', 'done']), ppl: col(['personnes']) };
    if (c.name < 0) throw new Error('Il manque une colonne « Nom » dans ce fichier.');
    const cats = [], people = [];
    const find = (list, n) => { if (!n) return null; let x = list.find(y => fold(y.name) === fold(n)); if (!x) list.push(x = { id: uid(), name: n, color: '#6b7280' }); return x.id; };
    const key = (labels, v, d) => { const k = Object.keys(labels).find(k => k === fold(v) || fold(labels[k]) === fold(v)); return k || (fold(v) === 'moyenne' ? 'medium' : d); };
    const tasks = rows.map(r => {
      const g = i => i < 0 ? '' : (r[i] || '').trim().replace(/^'(?=[=+\-@])/, '');
      const fr = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(g(c.date));
      const done = /^(o|y|1|true|vrai)/i.test(g(c.done));
      const status = key(STATUSES, g(c.st), done ? 'done' : 'todo');
      return { id: uid(), name: g(c.name), description: g(c.desc), date: fr ? `${fr[3]}-${pad(fr[2])}-${pad(fr[1])}` : g(c.date), time: g(c.time), categoryId: find(cats, g(c.cat)), status, priority: key(PRIORITIES, g(c.pr), 'medium'), assignees: g(c.ppl).split(',').map(x => find(people, x.trim())).filter(Boolean) };
    });
    return { v: 3, tasks, categories: cats, people };
  }

  const Core = { STATUSES, PRIORITIES, PRIORITY_RANK, RECURRENCES, REMINDERS, DAYS, MONTHS, ARCHIVE_DAYS, uid, pad, toDay, fromDay, addDays, addMonths, diffDays, isDay, isTime, nextDate, dueAt, isLate, fold, parseQuick, normalise, newTask, log, setStatus, blockers, dependsOn, autoArchive, dueReminders, merge, toCSV, parseCSV, fromCSV };
  if (typeof module !== 'undefined') module.exports = Core; else root.Core = Core;
})(this);
