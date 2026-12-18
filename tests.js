// Tests de la logique : « node tests.js »
const C = require('./core.js'), assert = require('assert');
const now = new Date(2026, 11, 18, 15, 0); // vendredi 18 décembre 2026, 15 h
const p = (t, skip) => C.parseQuick(t, now, skip);
const is = (t, title, exp) => { const r = p(t); assert.strictEqual(r.title, title, t + ' → ' + r.title); for (const k in exp) assert.strictEqual(r[k], exp[k], `${t} : ${k} = ${r[k]}`); };

// Saisie rapide
is('Appeler le dentiste demain à 14h #perso', 'Appeler le dentiste', { date: '2026-12-19', time: '14:00', category: 'perso' });
is('Rendre le rapport avant vendredi !urgent', 'Rendre le rapport', { date: '2026-12-25', priority: 'urgent' });
is('Payer le loyer le 5 janvier', 'Payer le loyer', { date: '2027-01-05' });
is('Anniversaire Léa le 03/02/2027', 'Anniversaire Léa', { date: '2027-02-03' });
is('Réunion après-demain 9h30 @Léa', 'Réunion', { date: '2026-12-20', time: '09:30', person: 'Léa' });
is('Sortir les poubelles tous les mardis', 'Sortir les poubelles', { recurrence: 'weekly', date: '2026-12-22' });
is('Arroser les plantes tous les jours', 'Arroser les plantes', { recurrence: 'daily', date: '2026-12-18' });
is('Courses dans 3 jours', 'Courses', { date: '2026-12-21' });
is('Courses dans une semaine', 'Courses', { date: '2026-12-25' });
is('Rendez-vous le 15', 'Rendez-vous', { date: '2027-01-15' });
is('Appeler maman à 9h', 'Appeler maman', { date: '2026-12-19', time: '09:00' });
is("Pain aujourd’hui", 'Pain', { date: '2026-12-18' });
is('Ménage ce week-end', 'Ménage', { date: '2026-12-19' });
// Ce qui ne doit PAS être interprété
is('Appeler maman !', 'Appeler maman !', { date: null, priority: null });
is('Faire 2h de sport', 'Faire 2h de sport', { time: null, date: null });
is('Compte rendu du lundi', 'Compte rendu du lundi', { date: null });
is('Acheter 1/2 baguette', 'Acheter 1/2 baguette', { date: null });
is('Écrire à tom@mail.fr', 'Écrire à tom@mail.fr', { person: null });
is('Tâche le 31 février', 'Tâche le 31 février', { date: null });
is('demain', 'demain', { date: '2026-12-19' });
assert.strictEqual(p('Film demain', ['date']).title, 'Film demain');

// Dates
assert.strictEqual(C.addMonths('2027-01-31', 1), '2027-02-28');
assert.strictEqual(C.nextDate('2027-02-28', 'monthly', 31, '2027-02-01'), '2027-03-31');
assert.strictEqual(C.nextDate('2026-12-01', 'daily', null, '2026-12-18'), '2026-12-18');
assert.strictEqual(C.nextDate('2026-12-18', 'weekdays', null, '2026-12-18'), '2026-12-21');

// Répétition : une seule suivante, annulable
let s = C.normalise({ v: 3 }, '2026-12-18');
const t = C.newTask({ name: 'Plantes', date: '2026-12-18', recurrence: 'daily', anchorDay: 18 }); s.tasks.push(t);
C.setStatus(s, t, 'done', '2026-12-18'); assert.strictEqual(s.tasks.length, 2); assert.strictEqual(s.tasks[1].date, '2026-12-19');
C.setStatus(s, t, 'todo', '2026-12-18'); assert.strictEqual(s.tasks.length, 1);
C.setStatus(s, t, 'done', '2026-12-18'); s = C.normalise(JSON.parse(JSON.stringify(s)), '2026-12-18'); assert.strictEqual(s.tasks.length, 2);

// Reprise des anciennes données : doublons, statut incohérent, valeurs hostiles
const auto = i => ({ id: 'c' + i, name: 'Sport', date: '2026-12-02', status: 'todo', completed: false, recurrence: 'daily', createdAt: '2026-12-03T10:00:00Z', updatedAt: '2026-12-03T10:00:00Z', history: [{ action: 'Tâche récurrente créée automatiquement (Quotidien)', date: '2026-12-03T10:00:00Z' }] });
const o = C.normalise({ tasks: [{ id: 'a', name: 'Sport', date: '2026-12-01', status: 'done', completed: true, recurrence: 'daily' }, auto(1), auto(2), auto(3), { id: 'b', name: 'Glissée', date: '2026-12-01', status: 'done', completed: false }, { id: 'b', name: '', status: 'x', date: 'n/a' }], categories: [{ id: 'k', name: '<img src=x>', color: 'red;background:url(x)' }], theme: 'purple', dailyNotes: { '2026-12-01': 'ok', __x: 'no' } }, '2026-12-18');
assert.strictEqual(o.removed, 2); assert.strictEqual(o.tasks.length, 4);
assert(o.tasks.find(x => x.name === 'Glissée').completedAt);
assert.strictEqual(o.tasks.find(x => x.id === 'a').nextId, 'c1');
assert.strictEqual(o.categories[0].color, '#6b7280'); assert.strictEqual(o.settings.ink, 'violet');
assert.deepStrictEqual(Object.keys(o.notes), ['2026-12-01']);
assert.strictEqual(new Set(o.tasks.map(x => x.id)).size, 4);

// Dépendances, rappels, archivage
const A = C.newTask({ name: 'A' }), B = C.newTask({ name: 'B', dependencies: [A.id] }); s = C.normalise({ v: 3, tasks: [A, B] }, '2026-12-18');
assert(C.dependsOn(s, s.tasks[1], A.id)); assert.strictEqual(C.blockers(s, s.tasks[1]).length, 1);
s.tasks[0].date = '2026-12-18'; s.tasks[0].time = '15:30'; s.tasks[0].reminders = [60];
assert.strictEqual(C.dueReminders(s, now).length, 1); assert.strictEqual(C.dueReminders(s, now).length, 0);
s.tasks[1].status = 'done'; s.tasks[1].completedAt = '2026-11-01T00:00:00Z'; assert.strictEqual(C.autoArchive(s, now), 1);

// CSV aller-retour avec guillemets, retours à la ligne et formule
const q = C.newTask({ name: 'Dire "oui"; ok', description: 'a\nb', date: '2026-12-20', priority: 'high' }), e = C.newTask({ name: '=1+1' });
const back = C.normalise(C.fromCSV(C.toCSV(s, [q, e])), '2026-12-18');
assert.strictEqual(back.tasks[0].name, q.name); assert.strictEqual(back.tasks[0].description, 'a\nb'); assert.strictEqual(back.tasks[0].priority, 'high'); assert.strictEqual(back.tasks[1].name, '=1+1');
assert(C.toCSV(s, [e]).includes(`"'=1+1"`));
assert.strictEqual(C.fromCSV('Nom,Description,Date,Catégorie,Statut,Priorité,Terminé\n"X","","2026-12-01","Travail","Terminé","Moyenne","Oui"').tasks[0].status, 'done');
// Fusion sans doublon
const m = C.normalise({ v: 3, tasks: [q] }, '2026-12-18'); assert.strictEqual(C.merge(m, C.normalise({ v: 3, tasks: [q, e] }, '2026-12-18')), 1);
console.log('Tous les tests passent.');
