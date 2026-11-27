'use strict';
/*
 * Kontakt-Brain
 * - Beziehungen zwischen Personen (inkl. "Ich" als Mittelpunkt)
 * - Smarte Verknüpfungs-Vorschläge aus den vorhandenen Daten
 * - Netz-Darstellung im Obsidian-Stil (Canvas + eigene Kräfte-Simulation, ohne externe Bibliotheken)
 */
const Net = (() => {
  const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ß]+/g, ' ').trim();
  const nameOf = c => [c.vorname, c.nachname].filter(Boolean).join(' ') || c.firma || '(ohne Name)';
  const list = s => (Array.isArray(s) ? s : String(s || '').split(',')).map(x => String(x).trim()).filter(Boolean);
  const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);

  /* ---------------- Beziehungstypen ---------------- */
  const REL = {
    partner: 'Partner/in', geschwister: 'Geschwister', familie: 'Familie', cousin: 'Cousin/e', schwager: 'Schwager/Schwägerin',
    freund: 'Freund/in', kollege: 'Kollege/Kollegin', geschaeft: 'Geschäftspartner/in', nachbar: 'Nachbar/in', verein: 'Verein / Hobby', kennt: 'Kennt sich',
  };
  // Auswahl im Formular: "Person ist … von X"
  const PICK = [['partner', 'Partner/in'], ['kind', 'Kind'], ['elternteil', 'Elternteil'], ['geschwister', 'Geschwister'],
    ['grosselternteil', 'Oma / Opa'], ['enkel', 'Enkel/in'], ['onkel', 'Onkel / Tante'], ['neffe', 'Neffe / Nichte'], ['cousin', 'Cousin/e'],
    ['schwiegerelternteil', 'Schwiegervater / -mutter'], ['schwiegerkind', 'Schwiegersohn / -tochter'], ['schwager', 'Schwager / Schwägerin'],
    ['familie', 'Familie (sonstige)'], ['freund', 'Freund/in'], ['kollege', 'Kollege/Kollegin'], ['geschaeft', 'Geschäftspartner/in'],
    ['nachbar', 'Nachbar/in'], ['verein', 'Verein / Hobby'], ['kennt', 'Kennt sich']];
  const FAM_TYPES = ['partner', 'eltern', 'geschwister', 'grosseltern', 'onkel', 'cousin', 'schwieger', 'schwager', 'familie'];
  const GROUP_OF = { kollege: 'work', geschaeft: 'work', freund: 'soc', nachbar: 'soc', verein: 'soc', kennt: 'soc' };
  FAM_TYPES.forEach(t => { GROUP_OF[t] = 'fam'; });
  // Gerichtete Typen: Auswahl → [gespeicherter Typ, 0 = "a ist x", 1 = "a ist y"]
  const DIR = { kind: ['eltern', 0], elternteil: ['eltern', 1], enkel: ['grosseltern', 0], grosselternteil: ['grosseltern', 1],
    neffe: ['onkel', 0], onkel: ['onkel', 1], schwiegerkind: ['schwieger', 0], schwiegerelternteil: ['schwieger', 1] };

  function makeRel(x, y, pick) {   // "y ist <pick> von x"
    const d = DIR[pick];
    if (d) return d[1] ? { type: d[0], a: y, b: x } : { type: d[0], a: x, b: y };
    return { type: pick, a: x, b: y };
  }
  const pickOf = (rel, viewer) => {
    const hit = Object.entries(DIR).find(([, d]) => d[0] === rel.type && d[1] === (rel.a === viewer ? 0 : 1));
    return hit ? hit[0] : rel.type;
  };
  const other = (rel, id) => (rel.a === id ? rel.b : rel.a);
  const activeRels = () => Store.all('relations').filter(r => r.type !== 'ignore');

  /* ---------------- Verwandtschaft ---------------- */
  // Schritte aus Sicht von a nach b (bzw. b nach a): U = zum Elternteil, D = zum Kind, P = zum Partner, S = Schwager, F = Familie unbestimmt
  const STEPS = { eltern: ['D', 'U'], grosseltern: ['DD', 'UU'], onkel: ['UDD', 'UUD'], schwieger: ['DP', 'PU'], partner: ['P', 'P'],
    geschwister: ['UD', 'UD'], cousin: ['UUDD', 'UUDD'], schwager: ['S', 'S'], familie: ['F', 'F'] };
  const stepOf = (rel, from) => (STEPS[rel.type] || [])[rel.a === from ? 0 : 1];
  // "Kind meines Elternteils, das nicht ich bin" usw. vereinfachen: D→U = anderer Elternteil meines Kindes ≈ Partner
  // Partner eines Partners (z. B. neue Freundin des Ex) ist keine Familie → Weg verwerfen ('')
  const simplify = s => { s = s.replace(/DU/g, 'P'); return /PP|SP|PS|SS/.test(s) ? '' : s; };
  const KIN = {
    U: ['Vater', 'Mutter', 'Elternteil'], D: ['Sohn', 'Tochter', 'Kind'], P: ['Partner', 'Partnerin', 'Partner/in'],
    UD: ['Bruder', 'Schwester', 'Geschwister'], UPD: ['Bruder', 'Schwester', 'Geschwister'],
    UU: ['Opa', 'Oma', 'Großelternteil'], UUP: ['Opa', 'Oma', 'Großelternteil'], UPU: ['Opa', 'Oma', 'Großelternteil'],
    DD: ['Enkel', 'Enkelin', 'Enkelkind'], DPD: ['Enkel', 'Enkelin', 'Enkelkind'], PDD: ['Enkel', 'Enkelin', 'Enkelkind'],
    UUU: ['Urgroßvater', 'Urgroßmutter', 'Urgroßelternteil'], DDD: ['Urenkel', 'Urenkelin', 'Urenkel/in'],
    UUD: ['Onkel', 'Tante', 'Onkel/Tante'], UUDP: ['Onkel', 'Tante', 'Onkel/Tante'], UUPD: ['Onkel', 'Tante', 'Onkel/Tante'],
    UDD: ['Neffe', 'Nichte', 'Neffe/Nichte'], PUDD: ['Neffe', 'Nichte', 'Neffe/Nichte'], UDPD: ['Neffe', 'Nichte', 'Neffe/Nichte'],
    UUDD: ['Cousin', 'Cousine', 'Cousin/e'], UUUD: ['Großonkel', 'Großtante', 'Großonkel/-tante'], UDDD: ['Großneffe', 'Großnichte', 'Großneffe/-nichte'],
    PU: ['Schwiegervater', 'Schwiegermutter', 'Schwiegerelternteil'], DP: ['Schwiegersohn', 'Schwiegertochter', 'Schwiegerkind'],
    PUD: ['Schwager', 'Schwägerin', 'Schwager/Schwägerin'], UDP: ['Schwager', 'Schwägerin', 'Schwager/Schwägerin'], S: ['Schwager', 'Schwägerin', 'Schwager/Schwägerin'],
    PD: ['Sohn / Stiefsohn', 'Tochter / Stieftochter', 'Kind / Stiefkind'], UP: ['Vater / Stiefvater', 'Mutter / Stiefmutter', 'Elternteil'],
    PUU: ['Opa (Partnerseite)', 'Oma (Partnerseite)', 'Großelternteil (Partnerseite)'], DDP: ['Partner des Enkels', 'Partnerin des Enkels', 'angeheiratet'],
  };
  const genderOf = c => (c && c.anrede === 'Herr' ? 0 : c && c.anrede === 'Frau' ? 1 : 2);
  // Bezeichnung von Person "c", wenn der Weg vom Betrachter zu ihr "path" ist
  function kinLabel(path, c) {
    const k = KIN[path];
    if (k) return k[genderOf(c)];
    if (path.includes('F')) return 'Familie';
    return path.includes('P') || path.includes('S') ? 'Familie (angeheiratet)' : 'Verwandt';
  }
  // Bezeichnung des Gegenübers aus Sicht von "viewer"
  function label(rel, viewer) {
    const st = stepOf(rel, viewer);
    if (!st) return REL[rel.type] || rel.type;
    const c = Store.get('contacts', other(rel, viewer));
    if (rel.type === 'partner' && rel.getrennt) return ['Ex-Partner', 'Ex-Partnerin', 'Ex-Partner/in'][genderOf(c)] + ' (getrennt)';
    const base = st === 'F' ? 'Familie' : kinLabel(st, c);
    return rel.nurDirekt ? base + ' · kennt Familie nicht' : base;
  }
  // Getrennte Partner kennen sich noch, sind aber keine Familie mehr
  const groupOf = r => (r.getrennt ? 'soc' : GROUP_OF[r.type] || 'soc');
  // Abgeleitete Verwandtschaft: Personen, die über gespeicherte Familien-Beziehungen verbunden sind, ohne selbst verknüpft zu sein.
  // Ergebnis: Map id → Map otherId → { path, via } – wer zur Familie gehört, kennt sich (Annahme).
  const MAX_KIN = 4;
  // Ausnahmen:
  //  - getrennt (Partner):  kein Paar mehr → leitet keine Familie ab, auch nicht über gemeinsame Kinder
  //  - nurDirekt:           Person kennt nur diesen einen Menschen, nicht dessen Familie (z. B. neue Partnerin)
  //  - ausgeblendet:        einzelnes abgeleitetes Paar per „×“ ausgeschlossen (gespeichert als type 'ignore')
  function kinship(rels = activeRels()) {
    const fam = rels.filter(r => STEPS[r.type] && !r.getrennt && !r.nurDirekt);
    const sep = new Set(rels.filter(r => r.type === 'partner' && r.getrennt).map(r => pairKey(r.a, r.b)));
    const hidden = new Set(Store.all('relations').filter(r => r.type === 'ignore').map(r => pairKey(r.a, r.b)));
    const adj = new Map();
    const push = (x, y, st) => { if (!adj.has(x)) adj.set(x, []); adj.get(x).push([y, st]); };
    fam.forEach(r => { push(r.a, r.b, STEPS[r.type][0]); push(r.b, r.a, STEPS[r.type][1]); });
    const direct = new Set(rels.map(r => pairKey(r.a, r.b)));
    const out = new Map();
    adj.forEach((_, start) => {
      const best = new Map();
      const walk = (node, raw, path, depth, prev, prevSt) => {
        if (depth >= 4) return;
        for (const [nx, st] of adj.get(node) || []) {
          if (nx === start || path.includes(nx)) continue;
          // Elternteil → gemeinsames Kind → anderer Elternteil: bei getrennten Eltern keine Verbindung über das Kind
          if (prevSt === 'D' && st === 'U' && sep.has(pairKey(prev, nx))) continue;
          const r = simplify(raw + st);
          const len = r.replace(/F/g, 'FF').length;
          if (!r || len > MAX_KIN) continue;
          const ex = best.get(nx);
          if (!ex || r.length < ex.path.length) best.set(nx, { path: r, raw: raw + st, via: node === start ? null : node });
          walk(nx, raw + st, [...path, nx], depth + 1, node, st);
        }
      };
      walk(start, '', [], 0, null, '');
      for (const id of [...best.keys()]) if (direct.has(pairKey(start, id)) || hidden.has(pairKey(start, id))) best.delete(id);
      if (best.size) out.set(start, best);
    });
    return out;
  }
  const kinText = (v, c) => (v.raw === 'DU' ? 'Elternteil des gemeinsamen Kindes' : kinLabel(v.path, c));
  const kinOf = (id, rels) => [...((kinship(rels).get(id)) || new Map())]
    .map(([oid, v]) => ({ id: oid, path: v.path, via: v.via, label: kinText(v, Store.get('contacts', oid)) }))
    .sort((a, b) => a.path.length - b.path.length);
  const relsOf = id => activeRels().filter(r => r.a === id || r.b === id);
  const viaOf = (c, byId) => (c.ueberId && c.ueberId !== c.id && byId.has(c.ueberId) ? c.ueberId : 'me');

  /* ---------------- Familie im Haushalt ≠ Empfehlung ---------------- */
  // Partner/in und Kinder unter 18 des Empfehlungsgebers zählen nicht als Empfehlung.
  // Ab 18 sind Kinder eigenständig – dann zählt die Verbindung wieder als Empfehlung.
  const VOLLJAEHRIG = 18;
  function ageOf(geb) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(geb || '');
    if (!m) return null;
    const n = new Date();
    let a = n.getFullYear() - +m[1];
    if (n.getMonth() + 1 < +m[2] || (n.getMonth() + 1 === +m[2] && n.getDate() < +m[3])) a--;
    return a;
  }
  const isMinor = c => { const a = ageOf(c && c.geburtsdatum); return a !== null && a < VOLLJAEHRIG; };
  // { kind: 'partner' | 'kind', label, age } oder null
  function household(c, viaId = c && c.ueberId, rels = activeRels()) {
    if (!c || !viaId || viaId === 'me') return null;
    for (const r of rels) {
      if (!((r.a === c.id && r.b === viaId) || (r.b === c.id && r.a === viaId))) continue;
      if (r.type === 'partner' && !r.getrennt) return { kind: 'partner', label: 'Partner/in' };
      if (r.type === 'eltern' && r.a === viaId) {
        const age = ageOf(c.geburtsdatum);
        if (age === null || age < VOLLJAEHRIG) return { kind: 'kind', label: age === null ? 'Kind' : `Kind (${age})`, age };
      }
    }
    return null;
  }
  const isReferral = (c, rels) => !!(c && c.ueberId && c.ueberId !== c.id && !household(c, c.ueberId, rels));
  // Kind unter 18 (Alter bekannt) oder als Kind verknüpft ohne Geburtsdatum
  const isChildInFamily = (c, rels = activeRels()) => isMinor(c) || (ageOf(c.geburtsdatum) === null && rels.some(r => r.type === 'eltern' && r.b === c.id));

  // Arbeitgeber einer Person; alle Schreibweisen der DVAG und das DVAG-Kennzeichen landen bei "DVAG"
  const DVAG_RE = /\b(dvag|deutsche\s+verm(ö|oe)gensberatung)\b/i;
  const employerOf = c => {
    const e = c.arbeitgeber || (c.firma && (c.vorname || c.nachname) ? c.firma : '');
    return c.keinInteresse === 'dvag' || DVAG_RE.test(e) ? 'DVAG' : e;
  };

  /* ---------------- Soziales Netz (für „gemeinsame Bekannte“) ---------------- */
  // Soziales Netz: wer kennt wen (ohne Familie und ohne mich)
  const SOCIAL_TYPES = new Set(['freund', 'kennt', 'verein', 'nachbar', 'kollege', 'geschaeft', 'partner']);
  function socialAdj(rels = activeRels()) {
    const adj = new Map();
    const put = (a, b) => { if (!adj.has(a)) adj.set(a, new Set()); adj.get(a).add(b); };
    rels.forEach(r => { if (SOCIAL_TYPES.has(r.type) && r.a !== 'me' && r.b !== 'me' && r.a !== r.b) { put(r.a, r.b); put(r.b, r.a); } });
    gruppenPaare(undefined, GRP_EDGE_MAX).forEach(k => { const [a, b] = k.split('|'); put(a, b); put(b, a); }); // gleiche Gruppe = Verbindung
    return adj;
  }

  /* ---------------- Gruppen (Feld „Gruppen“, gespeichert als interessen) ---------------- */
  // Wer dieselbe Gruppe eingetragen hat (z. B. „Tennis“, „TSV Dachau“, „BNI“), ist miteinander verknüpft.
  // Es zählt nur dieses Feld – nicht, was in Notizen steht.
  const gruppenOf = c => list(c && c.interessen);
  const GRP_EDGE_MAX = 40; // größere Gruppen nur über den Gruppen-Punkt verbinden (sonst zu viele Linien)
  function gruppenPaare(contacts = Store.all('contacts'), max = 150) {
    const by = new Map(), out = new Set();
    contacts.forEach(c => gruppenOf(c).forEach(g => { const k = norm(g); if (!k) return; if (!by.has(k)) by.set(k, []); by.get(k).push(c.id); }));
    by.forEach(ids => { if (ids.length > max) return; for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) out.add(pairKey(ids[i], ids[j])); });
    return out;
  }
  // Gruppen einer Person mit den anderen Mitgliedern
  function groupsOf(id) {
    const c = Store.get('contacts', id), all = Store.all('contacts');
    return gruppenOf(c).map(g => ({ name: g, members: all.filter(o => o.id !== id && gruppenOf(o).some(x => norm(x) === norm(g))).map(o => o.id) }));
  }

  /* ---------------- Smarte Vorschläge ---------------- */
  function suggestions() {
    const contacts = Store.all('contacts');
    const byId = new Map(contacts.map(c => [c.id, c]));
    const known = new Set(Store.all('relations').map(r => pairKey(r.a, r.b))); // inkl. ignorierter
    contacts.forEach(c => { if (c.ueberId && byId.has(c.ueberId)) known.add(pairKey(c.id, c.ueberId)); });
    kinship().forEach((m, a) => m.forEach((_, b) => known.add(pairKey(a, b)))); // Familie kennt sich
    gruppenPaare(contacts).forEach(k => known.add(k));                          // gleiche Gruppe = verknüpft
    const acc = new Map();
    const add = (a, b, score, reason, pick) => {
      if (a === b) return;
      const k = pairKey(a, b);
      if (known.has(k)) return;
      let s = acc.get(k);
      if (!s) acc.set(k, s = { a: a < b ? a : b, b: a < b ? b : a, p: 1, reasons: [], pick, best: 0 });
      if (s.reasons.includes(reason)) return;
      s.reasons.push(reason);
      s.p *= 1 - score;
      if (score > s.best) { s.best = score; s.pick = pick; }
    };
    const groupBy = keyFn => {
      const m = new Map();
      contacts.forEach(c => [].concat(keyFn(c)).filter(Boolean).forEach(k => { if (!m.has(k)) m.set(k, []); m.get(k).push(c); }));
      return m;
    };
    const pairs = (arr, fn) => { if (arr.length > 60) return; for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) fn(arr[i], arr[j]); };

    // 1) Gleiche Adresse
    groupBy(c => (c.strasse && (c.plz || c.ort) ? norm(c.strasse) + '|' + norm(c.plz || c.ort) : null)).forEach(arr => pairs(arr, (x, y) => {
      if (x.nachname && norm(x.nachname) === norm(y.nachname)) add(x.id, y.id, 0.9, 'Gleiche Adresse und gleicher Nachname – vermutlich ein Haushalt', 'partner');
      else add(x.id, y.id, 0.75, 'Wohnen an derselben Adresse', 'familie');
    }));
    // 2) Gleicher Nachname im selben Ort
    groupBy(c => (c.nachname && c.ort ? norm(c.nachname) + '|' + norm(c.ort) : null)).forEach(arr => pairs(arr, (x, y) =>
      add(x.id, y.id, 0.45, `Gleicher Nachname in ${x.ort} – verwandt?`, 'familie')));
    // 3) Gleicher Arbeitgeber / gleiche Firma
    //    DVAG-Mitarbeiter (Kennzeichen „Kein Interesse – Mitarbeiter/in der DVAG“ oder Arbeitgeber DVAG) sind Kollegen
    groupBy(c => (employerOf(c) ? norm(employerOf(c)) : null)).forEach(arr => pairs(arr, (x, y) =>
      add(x.id, y.id, 0.7, employerOf(x) === 'DVAG' ? 'Beide Mitarbeiter/in der DVAG – Kollegen' : `Arbeiten beide bei ${employerOf(x)}`, 'kollege')));
    // 4) Erwähnung in Notizen und Gesprächen – auch mit Tippfehlern oder klein geschrieben (Namensabgleich aus erkennung.js)
    const texts = new Map(contacts.map(c => [c.id, String(c.notizen || '')]));
    Store.all('activities').forEach(a => { if (texts.has(a.contactId)) texts.set(a.contactId, texts.get(a.contactId) + '\n' + (a.text || '')); });
    const fuzzy = typeof Erkennung !== 'undefined' && Erkennung.findMentions;
    const names = contacts.filter(c => c.vorname && c.nachname).map(c => [c, ' ' + norm(c.vorname + ' ' + c.nachname) + ' ']);
    contacts.forEach(c => {
      const raw = texts.get(c.id);
      if (raw.trim().length < 3) return;
      const found = new Set();
      if (fuzzy) fuzzy(raw, contacts).forEach(m => found.add(m.c));
      else { const t = ' ' + norm(raw) + ' '; names.forEach(([o, n]) => { if (t.includes(n)) found.add(o); }); }
      found.forEach(o => { if (o.id !== c.id) add(c.id, o.id, 0.8, `${nameOf(o)} wird in den Notizen zu ${nameOf(c)} erwähnt`, 'kennt'); });
    });
    // 4b) Ehe-/Partner kennen oft auch die Bekannten ihres Partners (Freunde, Nachbarn, Verein, Empfehlungen …)
    const rels = activeRels();
    const SOC = { freund: [0.55, 'ist befreundet mit'], nachbar: [0.5, 'ist Nachbar/in von'], kennt: [0.45, 'kennt'],
      verein: [0.45, 'teilt ein Hobby mit'], kollege: [0.3, 'arbeitet mit'], geschaeft: [0.25, 'macht Geschäfte mit'] };
    rels.filter(p => p.type === 'partner' && !p.getrennt).forEach(p => [[p.a, p.b], [p.b, p.a]].forEach(([x, partner]) => {
      const px = byId.get(partner);
      if (!byId.has(x) || !px) return;
      const f = p.nurDirekt ? 0.6 : 1; // neue/r Partner/in, die/der die Familie nicht kennt: Bekannte eher vorsichtig vorschlagen
      const pName = `${nameOf(px)} (${['Partner', 'Partnerin', 'Partner/in'][px.anrede === 'Herr' ? 0 : px.anrede === 'Frau' ? 1 : 2]} von ${nameOf(byId.get(x))})`;
      rels.forEach(r => {
        const s = SOC[r.type];
        if (!s || (r.a !== partner && r.b !== partner)) return;
        const o = other(r, partner);
        if (o === x || !byId.has(o)) return;
        add(x, o, s[0] * f, `${nameOf(byId.get(o))} ${s[1]} ${pName}${r.type === 'verein' && r.note ? ` – ${r.note}` : ''}`,
          r.type === 'kollege' || r.type === 'geschaeft' ? 'kennt' : r.type);
      });
      // Wen der Partner empfohlen hat bzw. über wen er kam
      contacts.forEach(c => { if (c.ueberId === partner && c.id !== x) add(x, c.id, 0.45 * f, `${nameOf(c)} kam über ${pName}`, 'kennt'); });
      if (px.ueberId && px.ueberId !== x && byId.has(px.ueberId)) add(x, px.ueberId, 0.45 * f, `${pName} kam über ${nameOf(byId.get(px.ueberId))}`, 'kennt');
    }));
    // 4c) Gemeinsame Bekannte: wer zwei oder mehr Bekannte teilt, kennt sich vermutlich auch
    const sAdj = socialAdj(rels), common = new Map();
    sAdj.forEach((nb, mid) => {
      const arr = [...nb];
      for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
        if (sAdj.get(arr[i])?.has(arr[j])) continue;
        const k = pairKey(arr[i], arr[j]);
        if (!common.has(k)) common.set(k, []);
        common.get(k).push(mid);
      }
    });
    common.forEach((mids, k) => {
      if (mids.length < 2) return;
      const [a, b] = k.split('|');
      if (!byId.has(a) || !byId.has(b)) return;
      const names = mids.slice(0, 3).map(m => nameOf(byId.get(m) || {})).join(', ') + (mids.length > 3 ? ' …' : '');
      add(a, b, 1 - Math.pow(0.7, mids.length), `${mids.length} gemeinsame Bekannte: ${names}`, 'kennt');
    });
    // 5) Gleiche Tags (ohne "Beispiel")
    groupBy(c => list(c.tags).map(norm).filter(t => t && t !== 'beispiel')).forEach((arr, k) => pairs(arr, (x, y) =>
      add(x.id, y.id, 0.2, `Gleicher Tag: ${list(x.tags).find(t => norm(t) === k)}`, 'kennt')));

    // Standard beim Übernehmen ist immer „Kennt sich“ – die genaue Art wählst du bei Bedarf im Formular
    return [...acc.values()].map(s => ({ a: s.a, b: s.b, score: 1 - s.p, reasons: s.reasons, pick: 'kennt' }))
      .sort((x, y) => y.score - x.score);
  }

  /* ---------------- Graph aufbauen ---------------- */
  const STATUS_COLOR = { kunde: '#4ade80', interessent: '#60a5fa', lead: '#fbbf24', inaktiv: '#6b7280', kein: '#a8a29e' };
  const EDGE_COLOR = { direkt: '#565b73', ueber: '#d9a632', fam: '#f472b6', work: '#60a5fa', soc: '#2dd4bf', suggest: '#a882ff', group: '#3d4152' };
  const rank = { suggest: 0, group: 0, direkt: 1, grp: 1.5, ueber: 2, kin: 2.5, rel: 3 };

  function buildGraph(opt = {}) {
    const contacts = Store.all('contacts');
    const byId = new Map(contacts.map(c => [c.id, c]));
    const me = Store.get('profile', 'me') || {};
    const nodes = new Map([['me', { id: 'me', kind: 'me', label: me.name || 'Ich' }]]);
    contacts.forEach(c => nodes.set(c.id, { id: c.id, kind: 'person', label: nameOf(c), status: c.keinInteresse ? 'kein' : c.status, c }));
    const edges = new Map();
    const addEdge = (s, t, kind, extra = {}) => {
      if (!nodes.has(s) || !nodes.has(t) || s === t) return;
      const k = pairKey(s, t), ex = edges.get(k);
      if (ex) { if (rank[kind] > rank[ex.kind]) Object.assign(ex, { kind, ...extra }); return; }
      edges.set(k, { s, t, kind, ...extra });
    };
    contacts.forEach(c => { const v = viaOf(c, byId); addEdge(v, c.id, v === 'me' ? 'direkt' : 'ueber'); });
    activeRels().forEach(r => addEdge(r.a, r.b, 'rel', { type: r.type, group: groupOf(r) }));
    // Abgeleitete Verwandtschaft (Oma ↔ Enkel, Onkel ↔ Nichte …): kennen sich – dünn gestrichelt
    kinship().forEach((m, a) => m.forEach((v, b) => { if (a < b) addEdge(a, b, 'kin', { path: v.path }); }));
    // Gleiche Gruppe: alle Mitglieder sind direkt miteinander verbunden (intern, nicht gespeichert) – türkis gepunktet
    gruppenPaare(contacts, GRP_EDGE_MAX).forEach(k => { const [a, b] = k.split('|'); addEdge(a, b, 'grp'); });

    // Personen ohne Weg zu mir (z. B. gegenseitige Verweise) direkt an mich hängen
    const adj = new Map();
    edges.forEach(e => { (adj.get(e.s) || adj.set(e.s, []).get(e.s)).push(e.t); (adj.get(e.t) || adj.set(e.t, []).get(e.t)).push(e.s); });
    const seen = new Set(['me']), queue = ['me'];
    while (queue.length) for (const n of adj.get(queue.shift()) || []) if (!seen.has(n)) { seen.add(n); queue.push(n); }
    contacts.forEach(c => { if (!seen.has(c.id)) addEdge('me', c.id, 'direkt'); });

    if (opt.suggest) suggestions().filter(s => s.score >= 0.4).forEach(s => addEdge(s.a, s.b, 'suggest', { score: s.score, reasons: s.reasons }));

    // Gruppen-Knoten (wie Tags in Obsidian)
    const groupNodes = (prefix, gtype, keyFn) => {
      const m = new Map();
      contacts.forEach(c => keyFn(c).forEach(v => { const k = norm(v); if (!k) return; if (!m.has(k)) m.set(k, { label: v, ids: new Set() }); m.get(k).ids.add(c.id); }));
      m.forEach((g, k) => {
        if (g.ids.size < 2) return;
        const id = `g:${prefix}:${k}`;
        nodes.set(id, { id, kind: 'group', gtype, label: g.label, members: [...g.ids], fg: gtype === 'Gruppe' });
        g.ids.forEach(pid => edges.set(pairKey(pid, id), { s: pid, t: id, kind: 'group' }));
      });
    };
    if (opt.firma) groupNodes('f', 'Arbeitgeber / Firma', c => [employerOf(c)].filter(Boolean));
    if (opt.gruppen) groupNodes('i', 'Gruppe', gruppenOf);
    if (opt.ort) groupNodes('o', 'Ort', c => [c.ort].filter(Boolean));

    return { nodes: [...nodes.values()], edges: [...edges.values()] };
  }

  // Teilgraph: nur Knoten bis zu "depth" Schritten vom Fokus entfernt
  function limitDepth(g, focus, depth) {
    if (!depth) return g;
    const adj = new Map();
    g.edges.filter(e => e.kind !== 'suggest').forEach(e => {
      (adj.get(e.s) || adj.set(e.s, []).get(e.s)).push(e.t);
      (adj.get(e.t) || adj.set(e.t, []).get(e.t)).push(e.s);
    });
    const dist = new Map([[focus, 0]]), queue = [focus];
    while (queue.length) {
      const n = queue.shift();
      if (dist.get(n) >= depth) continue;
      for (const m of adj.get(n) || []) if (!dist.has(m)) { dist.set(m, dist.get(n) + 1); queue.push(m); }
    }
    dist.set('me', dist.get('me') ?? 99);
    return { nodes: g.nodes.filter(n => dist.has(n.id)), edges: g.edges.filter(e => dist.has(e.s) && dist.has(e.t)) };
  }

  /* ---------------- Darstellung ---------------- */
  const LEN = { direkt: 110, ueber: 80, rel: 70, kin: 95, grp: 90, group: 55, suggest: 150 };
  const BG = '#15161b';

  class View {
    constructor(canvas, handlers) {
      this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.h = handlers || {};
      this.pos = View.pos || (View.pos = new Map());     // Positionen bleiben beim Seitenwechsel erhalten
      this.nodes = []; this.edges = []; this.byId = new Map(); this.adj = new Map();
      this.alpha = 1; this.alphaTarget = 0; this.hover = null; this.selected = null;
      this.pointers = new Map(); this.down = null; this.drag = null; this.pinch = null; this.lastClick = null;
      this.t = View.t ? { ...View.t } : null;
      this.frame = this.frame.bind(this);
      this.resize();
      this.ro = new ResizeObserver(() => { this.resize(); this.redraw(); });
      this.ro.observe(canvas.parentElement);
      this.bind();
    }

    destroy() {
      cancelAnimationFrame(this.raf); this.raf = 0; this.dead = true;
      this.ro.disconnect();
      if (this.t) View.t = { ...this.t };
    }

    resize() {
      const r = this.canvas.parentElement.getBoundingClientRect();
      this.dpr = window.devicePixelRatio || 1;
      const oldW = this.w || r.width, oldH = this.hh || r.height;
      this.w = Math.max(1, r.width); this.hh = Math.max(1, r.height);
      this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.hh * this.dpr);
      this.canvas.style.width = this.w + 'px'; this.canvas.style.height = this.hh + 'px';
      if (!this.t) this.t = { x: this.w / 2, y: this.hh / 2, k: 1 };
      else { this.t.x += (this.w - oldW) / 2; this.t.y += (this.hh - oldH) / 2; }
    }

    setData(g, { fitIfNew = true } = {}) {
      const firstTime = !this.pos.size;
      this.byId = new Map(g.nodes.map(n => [n.id, n]));
      this.adj = new Map(g.nodes.map(n => [n.id, new Set()]));
      g.edges.forEach(e => { this.adj.get(e.s)?.add(e.t); this.adj.get(e.t)?.add(e.s); });
      // Breitensuche ab "Ich" → Eltern werden vor Kindern platziert (ringförmiges Start-Layout)
      const order = [], depth = new Map([['me', 0]]), queue = this.byId.has('me') ? ['me'] : [];
      while (queue.length) {
        const n = queue.shift(); order.push(n);
        for (const m of this.adj.get(n) || []) if (!depth.has(m)) { depth.set(m, depth.get(n) + 1); queue.push(m); }
      }
      g.nodes.forEach(n => { if (!depth.has(n.id)) { depth.set(n.id, 3); order.push(n.id); } });
      let added = 0;
      for (const id of order) {
        const n = this.byId.get(id);
        let p = this.pos.get(id);
        if (!p) {
          const parent = [...(this.adj.get(id) || [])].map(m => this.pos.get(m)).find(Boolean);
          const ang = Math.random() * Math.PI * 2;
          const r = parent ? 45 : 90 + depth.get(id) * 100;
          p = parent ? { x: parent.x + Math.cos(ang) * r, y: parent.y + Math.sin(ang) * r } : { x: Math.cos(ang) * r, y: Math.sin(ang) * r };
          p.vx = 0; p.vy = 0;
          this.pos.set(id, p); added++;
        }
        n.p = p;
      }
      const me = this.byId.get('me');
      if (me) { me.p.x = 0; me.p.y = 0; me.fixed = true; }
      this.nodes = g.nodes;
      this.edges = g.edges.filter(e => this.byId.has(e.s) && this.byId.has(e.t)).map(e => ({ ...e, sn: this.byId.get(e.s), tn: this.byId.get(e.t) }));
      const deg = new Map();
      this.edges.forEach(e => { deg.set(e.s, (deg.get(e.s) || 0) + 1); deg.set(e.t, (deg.get(e.t) || 0) + 1); });
      const solid = new Map();
      this.edges.filter(e => e.kind !== 'suggest' && e.kind !== 'group').forEach(e => { solid.set(e.s, (solid.get(e.s) || 0) + 1); solid.set(e.t, (solid.get(e.t) || 0) + 1); });
      this.nodes.forEach(n => {
        n.deg = deg.get(n.id) || 1;
        n.r = n.kind === 'me' ? 15 : n.kind === 'group' ? 4.5 + Math.sqrt(n.members.length) * 1.5 : 5 + Math.sqrt(solid.get(n.id) || 1) * 2.4;
      });
      if (this.selected && !this.byId.has(this.selected.id)) this.selected = null; else if (this.selected) this.selected = this.byId.get(this.selected.id);
      if (this.hover && !this.byId.has(this.hover.id)) this.hover = null;
      this.alpha = Math.max(this.alpha, added > 2 || firstTime ? 1 : added ? 0.5 : 0.12);
      if ((firstTime || added >= Math.max(3, this.nodes.length / 2)) && this.nodes.length > 1) {
        // Layout vorab einschwingen lassen, damit das Netz ruhig erscheint
        for (let i = 0; i < 160; i++) this.tick();
        if (fitIfNew) this.fit(false);
      }
      this.redraw();
    }

    /* --- Simulation (angelehnt an d3-force) --- */
    tick() {
      const a = this.alpha, N = this.nodes;
      for (const e of this.edges) {
        const s = e.sn.p, t = e.tn.p;
        let dx = t.x + t.vx - s.x - s.vx, dy = t.y + t.vy - s.y - s.vy;
        let l = Math.hypot(dx, dy) || 0.01;
        const str = (e.kind === 'suggest' ? 0.12 : e.kind === 'kin' || e.kind === 'grp' ? 0.35 : e.kind === 'group' ? 0.5 : 1) / Math.min(e.sn.deg, e.tn.deg);
        l = ((l - LEN[e.kind]) / l) * a * str;
        dx *= l; dy *= l;
        const b = e.sn.deg / (e.sn.deg + e.tn.deg);
        t.vx -= dx * b; t.vy -= dy * b; s.vx += dx * (1 - b); s.vy += dy * (1 - b);
      }
      for (let i = 0; i < N.length; i++) {
        const pi = N[i].p, ci = N[i].kind === 'group' ? 0.5 : N[i].kind === 'me' ? 2 : 1;
        for (let j = i + 1; j < N.length; j++) {
          const pj = N[j].p;
          let dx = pj.x - pi.x, dy = pj.y - pi.y, d2 = dx * dx + dy * dy;
          if (d2 > 360000) continue;
          if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
          const cj = N[j].kind === 'group' ? 0.5 : N[j].kind === 'me' ? 2 : 1;
          const f = (-260 * a) / Math.max(d2, 100);
          pi.vx += dx * f * cj; pi.vy += dy * f * cj;
          pj.vx -= dx * f * ci; pj.vy -= dy * f * ci;
        }
      }
      for (const n of N) {
        const p = n.p;
        if (n.fixed) { p.vx = 0; p.vy = 0; continue; }
        p.vx -= p.x * 0.012 * a; p.vy -= p.y * 0.012 * a;
        p.vx *= 0.6; p.vy *= 0.6;
        p.x += p.vx; p.y += p.vy;
      }
      this.alpha += (this.alphaTarget - this.alpha) * 0.0228;
    }

    frame() {
      this.raf = 0;
      if (this.dead) return;
      const running = this.alpha > 0.004 || this.drag;
      if (running) { this.tick(); if (this.alpha > 0.3) this.tick(); }
      if (this.anim) {
        const f = Math.min(1, (performance.now() - this.anim.t0) / this.anim.dur), e = 1 - Math.pow(1 - f, 3);
        this.t = { x: this.anim.from.x + (this.anim.to.x - this.anim.from.x) * e, y: this.anim.from.y + (this.anim.to.y - this.anim.from.y) * e, k: this.anim.from.k + (this.anim.to.k - this.anim.from.k) * e };
        if (f >= 1) this.anim = null;
      }
      this.draw();
      View.t = { ...this.t };
      if (running || this.anim) this.raf = requestAnimationFrame(this.frame);
    }
    redraw() { if (!this.raf && !this.dead) this.raf = requestAnimationFrame(this.frame); }

    edgeColor(e) { return e.kind === 'rel' ? EDGE_COLOR[e.group] : e.kind === 'kin' ? EDGE_COLOR.fam : e.kind === 'grp' ? EDGE_COLOR.soc : EDGE_COLOR[e.kind]; }
    nodeColor(n) { return n.kind === 'me' ? '#a882ff' : n.kind === 'group' ? (n.fg ? '#2dd4bf' : '#8b90a5') : STATUS_COLOR[n.status] || '#9ca3af'; }

    draw() {
      const { ctx, dpr, t } = this;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = BG; ctx.fillRect(0, 0, this.w, this.hh);
      // dezentes Punktraster
      const step = 28 * t.k;
      if (step > 9) {
        ctx.fillStyle = 'rgba(255,255,255,0.035)';
        for (let x = ((t.x % step) + step) % step; x < this.w; x += step)
          for (let y = ((t.y % step) + step) % step; y < this.hh; y += step) ctx.fillRect(x, y, 1.2, 1.2);
      }
      ctx.setTransform(dpr * t.k, 0, 0, dpr * t.k, dpr * t.x, dpr * t.y);
      const focus = this.hover || this.selected;
      const nb = focus ? this.adj.get(focus.id) || new Set() : null;
      const isNb = id => !focus || id === focus.id || nb.has(id);

      for (const e of this.edges) {
        const hl = focus && (e.s === focus.id || e.t === focus.id);
        ctx.globalAlpha = focus ? (hl ? 0.95 : 0.06) : e.kind === 'suggest' ? 0.55 : e.kind === 'group' || e.kind === 'kin' || e.kind === 'grp' ? 0.45 : 0.7;
        ctx.strokeStyle = this.edgeColor(e);
        ctx.lineWidth = ((e.kind === 'rel' ? 1.7 : e.kind === 'ueber' ? 1.5 : 1) * (hl ? 1.6 : 1)) / Math.sqrt(t.k);
        ctx.setLineDash(e.kind === 'suggest' ? [5 / t.k, 5 / t.k] : e.kind === 'kin' ? [2 / t.k, 3 / t.k] : e.kind === 'grp' ? [1 / t.k, 3 / t.k] : []);
        ctx.beginPath(); ctx.moveTo(e.sn.p.x, e.sn.p.y); ctx.lineTo(e.tn.p.x, e.tn.p.y); ctx.stroke();
      }
      ctx.setLineDash([]);

      for (const n of this.nodes) {
        const on = isNb(n.id);
        ctx.globalAlpha = on ? (n.status === 'inaktiv' ? 0.55 : 1) : 0.12;
        const col = this.nodeColor(n);
        if (n.kind === 'me' || n === focus) { ctx.shadowColor = col; ctx.shadowBlur = (n.kind === 'me' ? 26 : 16) * dpr; }
        ctx.beginPath(); ctx.arc(n.p.x, n.p.y, n.r, 0, Math.PI * 2);
        if (n.kind === 'group') { ctx.fillStyle = BG; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = col; ctx.stroke(); }
        else { ctx.fillStyle = col; ctx.fill(); }
        ctx.shadowBlur = 0;
        if (n === this.selected) { ctx.lineWidth = 2 / t.k; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(n.p.x, n.p.y, n.r + 3 / t.k, 0, Math.PI * 2); ctx.stroke(); }
      }
      ctx.globalAlpha = 1;

      // Beschriftungen in Bildschirm-Koordinaten (immer scharf)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const zoomAlpha = Math.max(0, Math.min(1, (t.k - 0.45) / 0.35));
      for (const n of this.nodes) {
        const related = focus && isNb(n.id);
        let a = n.kind === 'me' ? 1 : related ? 1 : focus ? 0.08 * zoomAlpha : n.deg >= 4 ? Math.max(zoomAlpha, 0.75) : zoomAlpha;
        if (a <= 0.02) continue;
        const sx = n.p.x * t.k + t.x, sy = n.p.y * t.k + t.y + n.r * t.k + 4;
        if (sx < -80 || sx > this.w + 80 || sy < -20 || sy > this.hh + 20) continue;
        ctx.globalAlpha = a;
        ctx.font = `${n.kind === 'me' || n === focus ? '600 ' : ''}${n.kind === 'me' ? 14 : n.kind === 'group' ? 11 : 12}px system-ui, -apple-system, "Segoe UI", sans-serif`;
        ctx.fillStyle = n.kind === 'group' ? '#8b90a5' : n === focus || n.kind === 'me' ? '#ffffff' : '#c8cad6';
        ctx.fillText(n.kind === 'group' && !n.fg ? '#' + n.label : n.label, sx, sy);
      }
      ctx.globalAlpha = 1;
    }

    /* --- Interaktion --- */
    local(e) { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    toWorld(p) { return { x: (p.x - this.t.x) / this.t.k, y: (p.y - this.t.y) / this.t.k }; }
    hit(p) {
      const w = this.toWorld(p);
      let best = null, bd = Infinity;
      for (const n of this.nodes) {
        const d = Math.hypot(n.p.x - w.x, n.p.y - w.y);
        if (d < n.r + 8 / this.t.k && d < bd) { best = n; bd = d; }
      }
      return best;
    }
    zoomAt(p, k) {
      k = Math.max(0.12, Math.min(4, k));
      const w = this.toWorld(p);
      this.t = { k, x: p.x - w.x * k, y: p.y - w.y * k };
      this.anim = null; this.pendingFit = false; this.redraw();
    }
    bind() {
      const c = this.canvas;
      c.addEventListener('pointerdown', e => {
        c.setPointerCapture(e.pointerId);
        const p = this.local(e);
        this.pointers.set(e.pointerId, p);
        this.anim = null; this.pendingFit = false;
        if (this.pointers.size === 2) {
          const [a, b] = [...this.pointers.values()];
          this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: this.t.k };
          this.releaseDrag(); this.down = null; return;
        }
        const n = this.hit(p);
        this.down = { p, last: p, n, moved: false };
        if (n && n.kind !== 'me') { this.drag = n; n.fixed = true; this.alphaTarget = 0.25; this.alpha = Math.max(this.alpha, 0.25); }
      });
      c.addEventListener('pointermove', e => {
        const p = this.local(e);
        if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
        if (this.pinch && this.pointers.size === 2) {
          const [a, b] = [...this.pointers.values()];
          this.zoomAt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, this.pinch.k * Math.hypot(a.x - b.x, a.y - b.y) / this.pinch.d);
          return;
        }
        if (this.down) {
          if (Math.hypot(p.x - this.down.p.x, p.y - this.down.p.y) > 4) this.down.moved = true;
          if (this.drag) { const w = this.toWorld(p); this.drag.p.x = w.x; this.drag.p.y = w.y; this.redraw(); }
          else if (this.down.moved) { this.t.x += p.x - this.down.last.x; this.t.y += p.y - this.down.last.y; this.redraw(); }
          this.down.last = p;
          return;
        }
        const h = this.hit(p);
        if (h !== this.hover) { this.hover = h; c.style.cursor = h ? 'pointer' : 'grab'; this.redraw(); }
      });
      const up = e => {
        this.pointers.delete(e.pointerId);
        if (this.pointers.size < 2) this.pinch = null;
        const d = this.down;
        this.releaseDrag();
        this.down = null;
        if (!d || d.moved || e.type === 'pointercancel') return;
        const now = Date.now();
        if (d.n && this.lastClick && this.lastClick.id === d.n.id && now - this.lastClick.t < 400) { this.h.onOpen?.(d.n); this.lastClick = null; return; }
        this.lastClick = d.n ? { id: d.n.id, t: now } : null;
        this.select(d.n);
      };
      c.addEventListener('pointerup', up);
      c.addEventListener('pointercancel', up);
      c.addEventListener('pointerleave', () => { if (!this.down && this.hover) { this.hover = null; this.redraw(); } });
      c.addEventListener('wheel', e => { e.preventDefault(); this.zoomAt(this.local(e), this.t.k * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
    }
    releaseDrag() { if (this.drag) { if (this.drag.kind !== 'me') this.drag.fixed = false; this.drag = null; this.alphaTarget = 0; } }

    select(n, silent) {
      this.selected = n || null;
      if (!silent) this.h.onSelect?.(n ? n.id : null);
      this.redraw();
    }
    selectId(id, silent) { this.select(this.byId.get(id), silent); }
    animateTo(to, dur = 450) { this.anim = { from: { ...this.t }, to, t0: performance.now(), dur }; this.redraw(); }
    focusOn(id, k) {
      const n = this.byId.get(id);
      if (!n) return;
      k = k || Math.max(this.t.k, 1.1);
      const off = this.h.panelOffset?.() || { x: 0, y: 0 }; // Platz für das Seiten-/Bodenpanel
      this.animateTo({ k, x: this.w / 2 - off.x - n.p.x * k, y: this.hh / 2 - off.y - n.p.y * k });
    }
    fit(animate) {
      this.pendingFit = false;
      if (!this.nodes.length) return;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      this.nodes.forEach(n => { x0 = Math.min(x0, n.p.x); y0 = Math.min(y0, n.p.y); x1 = Math.max(x1, n.p.x); y1 = Math.max(y1, n.p.y); });
      const pad = 60, top = 56, bottom = 40; // Platz für Werkzeugleiste und Legende
      const H = this.hh - top - bottom;
      const k = Math.max(0.15, Math.min(1.6, Math.min(this.w / (x1 - x0 + pad * 2), H / (y1 - y0 + pad * 2))));
      const to = { k, x: this.w / 2 - ((x0 + x1) / 2) * k, y: top + H / 2 - ((y0 + y1) / 2) * k };
      if (animate) this.animateTo(to, 600); else { this.t = to; this.redraw(); }
    }
    reheat() { this.alpha = Math.max(this.alpha, 0.8); this.redraw(); }
  }

  return { REL, PICK, GROUP_OF, groupOf, FAM_TYPES, groupsOf, employerOf, STATUS_COLOR, EDGE_COLOR, VOLLJAEHRIG, kinship, kinOf, kinLabel, ageOf, household, isReferral, isChildInFamily, activeRels, makeRel, pickOf, label, other, relsOf, pairKey, nameOf, list, norm, suggestions, buildGraph, limitDepth, View };
})();
