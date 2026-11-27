'use strict';
/*
 * Schlagwort-Erkennung: wandelt Freitext in Kontaktdaten, Beziehungen, Gesprächsnotizen und Aufgaben um.
 * Läuft komplett im Browser nach festen Regeln und einer Schlagwortliste – kein Internet, keine Kosten,
 * keine Daten verlassen das Gerät. Mit API-Key wertet zusätzlich die KI aus (ai.js) und nutzt dieselbe Liste. Die Schlagwortliste ist unter Einstellungen bearbeitbar und wird
 * im Profil (also mit der Dropbox) gespeichert.
 */
const Erkennung = (() => {
  const FAMILIE = ['ledig', 'in Partnerschaft', 'verheiratet', 'eingetragene Partnerschaft', 'geschieden', 'verwitwet'];

  /* ---------------- Schlagwortlisten ----------------
   * Eine Zeile pro Eintrag: "Name: Schlagwort, Schlagwort, …". Ohne Doppelpunkt ist der Name selbst das Schlagwort.
   * Endungen wie -e/-en/-s werden mit erkannt, ein * am Ende erlaubt beliebige Fortsetzung ("Aktie*"). */
  const DEFAULTS = {
    interessen: `Tennis
Golf: Golfen
Handball
Basketball
Volleyball
Yoga
Laufen: Joggen, Marathon, Halbmarathon
Radfahren: Rennrad, Mountainbike, Fahrrad, Radtour*
Wandern: Bergsteigen, Klettern, Bouldern
Ski: Skifahren, Skiurlaub, Snowboard*
Schwimmen
Fitness: Fitnessstudio, Gym, Krafttraining, Crossfit
Reisen: Weltreise, Rundreise, Backpacking
Kochen: Backen
Musik: Gitarre, Klavier, Schlagzeug, Konzert*, Chor
Lesen: Bücher
Fotografie: Fotografieren
Angeln
Segeln: Surfen, Kitesurfen
Reiten: Pferd*
Motorrad: Motorradfahren
Autos: Oldtimer, Motorsport
Tanzen
Hund: Hunde`,
    themen: `Altersvorsorge: Rente, Rentenlücke, Ruhestand, Riester, Rürup, Basisrente, bAV, Betriebsrente
Immobilie: Wohnung kaufen, Haus kaufen, Hauskauf, Eigenheim, Eigentumswohnung, Baufinanzierung, Immobilie*, Bauen
Geldanlage: Depot, ETF*, Aktie*, Fonds, Sparplan, Investment, Geldanlage, Vermögensaufbau
Absicherung: Berufsunfähigkeit, BU, Risikoleben*, Unfallversicherung, Pflegeversicherung
Krankenversicherung: PKV, Krankenzusatz*, private Krankenversicherung
Nachwuchs: schwanger, Baby, Nachwuchs, Elternzeit
Hochzeit: heiratet, verlobt, Hochzeit
Jobwechsel: neuer Job, Jobwechsel, Stellenwechsel, Beförderung, befördert
Selbstständig: selbstständig, selbständig, Gründung, gegründet, Freiberufler*, Existenzgründ*
Erbschaft: Erbe, erben, geerbt, Erbschaft
Kredit: Darlehen, Umschuldung, Schulden, Kredit`,
  };

  const custom = () => (typeof Store !== 'undefined' && (Store.get('profile', 'me') || {}).schlagworte) || {};
  const rawList = kind => (custom()[kind] ?? '').trim() ? custom()[kind] : DEFAULTS[kind];
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // "Name: a, b" → { name, re }; Treffer nur an Wortgrenzen, mit üblichen deutschen Endungen
  function parse(raw) {
    return String(raw || '').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => {
      const i = l.indexOf(':');
      const name = (i >= 0 ? l.slice(0, i) : l).trim();
      const words = (i >= 0 ? l.slice(i + 1) : '').split(',').map(w => w.trim()).filter(Boolean);
      if (!words.some(w => w.replace('*', '').toLowerCase() === name.toLowerCase())) words.unshift(name);
      const alts = words.map(w => w.endsWith('*') ? escRe(w.slice(0, -1)) + '[\\wäöüß]*' : escRe(w).replace(/\s+/g, '\\s+') + '(?:e|en|n|s|es|er|ern)?');
      return name ? { name, re: new RegExp(`(?<![\\wäöüßÄÖÜ])(?:${alts.join('|')})(?![\\wäöüßÄÖÜ])`, 'i') } : null;
    }).filter(Boolean);
  }
  const lists = () => ({ interessen: parse(rawList('interessen')), themen: parse(rawList('themen')) });

  /* ---------------- Namensabgleich: Tippfehler, Kleinschreibung, Kurzformen ---------------- */
  const fold = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  // Editierdistanz mit Buchstabendrehern ("Juila" ↔ "Julia" = 1)
  function dist(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }

  // Kölner Phonetik: gleich klingende Namen bekommen denselben Code (Meier/Mayer/Maier, Schmidt/Schmitt)
  function koeln(s) {
    const w = String(s || '').toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 's').replace(/[^a-z]/g, '');
    let raw = '';
    for (let i = 0; i < w.length; i++) {
      const c = w[i], p = w[i - 1] || '', n = w[i + 1] || '';
      const nx = set => !!n && set.includes(n), px = set => !!p && set.includes(p);
      let d = '';
      if ('aeijouy'.includes(c)) d = '0';
      else if (c === 'h') d = '-';
      else if (c === 'b') d = '1';
      else if (c === 'p') d = n === 'h' ? '3' : '1';
      else if (c === 'd' || c === 't') d = nx('csz') ? '8' : '2';
      else if ('fvw'.includes(c)) d = '3';
      else if ('gkq'.includes(c)) d = '4';
      else if (c === 'c') d = i === 0 ? (nx('ahkloqrux') ? '4' : '8') : (px('sz') ? '8' : (nx('ahkoqux') ? '4' : '8'));
      else if (c === 'x') d = px('ckq') ? '8' : '48';
      else if (c === 'l') d = '5';
      else if (c === 'm' || c === 'n') d = '6';
      else if (c === 'r') d = '7';
      else if (c === 's' || c === 'z') d = '8';
      raw += d;
    }
    raw = raw.replace(/-/g, '');
    let r = '';
    for (const ch of raw) if (ch !== r[r.length - 1]) r += ch;
    return r ? r[0] + r.slice(1).replace(/0/g, '') : '';
  }

  // Ähnlichkeit zweier Namensteile (0 … 1)
  function partSim(a, b, vorname) {
    const x = fold(a), y = fold(b);
    if (!x || !y) return 0;
    if (x === y) return 1;
    const L = Math.max(x.length, y.length), d = dist(x, y);
    if (d === 1 && L >= 4) return 0.9;
    if (L >= 4 && koeln(a) === koeln(b)) return 0.88;
    if (d === 2 && L >= 7) return 0.82;
    // Kurzformen bei Vornamen: Alex/Alexander, Max/Maximilian, Chris/Christian
    if (vorname && Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x))) return 0.78;
    return 0;
  }
  function nameScore(vor, nach, c) {
    if (!c || !c.vorname || !c.nachname) return 0;
    const v = partSim(vor, c.vorname, true), n = partSim(nach, c.nachname, false);
    return v >= 0.75 && n >= 0.82 ? (v + n) / 2 : 0;
  }
  // Bester bestehender Kontakt zu einem geschriebenen Namen (auch "Nachname Vorname")
  function findContact(name, contacts = Store.all('contacts'), min = 0.8) {
    const parts = String(name || '').trim().split(/\s+/);
    if (parts.length < 2) return null;
    const vor = parts[0], nach = parts.slice(1).join(' ');
    let best = null;
    for (const c of contacts) {
      const s = Math.max(nameScore(vor, nach, c), nameScore(nach, vor, c) - 0.05);
      if (s >= min && (!best || s > best.score)) best = { c, score: s };
    }
    return best;
  }
  // Bekannte Kontakte im Text finden – auch klein geschrieben, mit Tippfehlern oder im Genitiv ("Julia Wagners")
  const WORD = /[A-Za-zÄÖÜäöüß]+(?:-[A-Za-zÄÖÜäöüß]+)?/g;
  function findMentions(text, contacts = Store.all('contacts')) {
    const idx = contacts.filter(c => c.vorname && c.nachname).map(c => ({ c, f: fold(c.nachname)[0], k: koeln(c.nachname) }));
    const ws = [...String(text || '').matchAll(WORD)].map(m => ({ w: m[0], i: m.index, e: m.index + m[0].length }));
    const out = [];
    for (let k = 0; k < ws.length - 1; k++) {
      const a = ws[k], b = ws[k + 1];
      if (/\S/.test(text.slice(a.e, b.i)) || a.w.length < 2 || b.w.length < 3) continue;
      const variants = [[b.w, false]];
      if (/s$/i.test(b.w)) variants.push([b.w.slice(0, -1), true]);
      let best = null;
      for (const [nach, gen] of variants) {
        const f = fold(nach)[0], kk = koeln(nach);
        for (const x of idx) {
          if (x.f !== f && x.k !== kk) continue;
          const s = nameScore(a.w, nach, x.c) - (gen ? 0.01 : 0);
          if (s >= 0.85 && (!best || s > best.score)) best = { c: x.c, score: s, gen };
        }
      }
      if (best) { out.push({ ...best, i: a.i, e: b.e, text: a.w + ' ' + b.w }); k++; }
    }
    return out;
  }

  /* ---------------- Regeln für Namen, Rollen, Daten ---------------- */
  const NAME = "[A-ZÄÖÜ][a-zäöüß]+(?:-[A-ZÄÖÜ][a-zäöüß]+)?";
  const STOP = new Set(['Ich', 'Er', 'Sie', 'Es', 'Wir', 'Ihr', 'Heute', 'Gestern', 'Morgen', 'Habe', 'Hat', 'Hatte', 'Die', 'Der', 'Das', 'Dem', 'Den', 'Des', 'Ein', 'Eine', 'Einen', 'Mit', 'Bei', 'Und', 'Oder', 'Aber', 'Auch', 'Seine', 'Ihre', 'Sein', 'Neuer', 'Neue', 'Kontakt', 'Termin', 'Anruf', 'Am', 'Im', 'Beim', 'Nach', 'Vor', 'Herr', 'Frau', 'Dr', 'Mein', 'Meine', 'Über', 'Von', 'Vom', 'Zum', 'Zur', 'Für', 'Bis', 'Wenn', 'Dass', 'Weil', 'Noch', 'Schon', 'Dann', 'Danach', 'Zudem', 'Außerdem', 'Laut',
    'Mann', 'Ehemann', 'Ehefrau', 'Partner', 'Partnerin', 'Sohn', 'Tochter', 'Kind', 'Kinder', 'Vater', 'Mutter', 'Bruder', 'Schwester', 'Eltern', 'Familie',
    'Kollege', 'Kollegen', 'Kollegin', 'Chef', 'Chefin', 'Freund', 'Freundin', 'Freunde', 'Nachbar', 'Nachbarin', 'Nachbarn', 'Onkel', 'Tante', 'Oma', 'Opa', 'Kumpel', 'Schwager', 'Schwägerin',
    'Empfehlung', 'Wohnung', 'Haus', 'Rente', 'Altersvorsorge', 'Depot', 'Versicherung', 'Kunde', 'Kundin', 'Interesse', 'Konzept', 'Angebot', 'Beratung', 'Gespräch', 'Treffen', 'Unterlagen',
    'Kennt', 'Spielt', 'Arbeitet', 'Wohnt', 'Lebt', 'Ist', 'War', 'Sind', 'Will', 'Möchte', 'Soll', 'Sucht', 'Plant', 'Treffe', 'Telefoniert', 'Getroffen', 'Macht', 'Geht', 'Kommt', 'Fragt', 'Hätte', 'Braucht',
    'Tel', 'Telefon', 'Handy', 'Mail', 'Geburtstag', 'Hobbys', 'Hobby', 'Beruf', 'Stadtwerke', 'Klinikum', 'Bank', 'Sparkasse', 'Volksbank', 'Gruppe', 'Firma', 'Verein',
    'Nächste', 'Nächsten', 'Woche', 'Monat', 'Jahr', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']);
  const POSS = '\\b(?:[Ss]ein|[Ss]eine|[Ss]einem|[Ss]einen|[Ss]einer|[Ii]hr|[Ii]hre|[Ii]hrem|[Ii]hren|[Ii]hrer|[Dd]essen|[Dd]eren|[Mm]it\\s+(?:ihrem|ihrer|seinem|seiner))\\s+';
  const ROLES = [
    ['Ehemann|Ehemannes|Mann|Ehefrau|Frau|Partner|Partnerin|Lebensgefährte|Lebensgefährtin|Verlobter|Verlobte|Verlobten', 'partner'],
    ['Sohn|Sohnes|Tochter|Kind', 'kind'],
    ['Vater|Mutter|Papa|Mama', 'elternteil'],
    ['Bruder|Schwester', 'geschwister'],
    ['Oma|Opa|Omi|Opi|Großvater|Großmutter|Großvaters|Großmutter', 'grosselternteil'],
    ['Enkel|Enkelin|Enkelkind|Enkels|Enkelsohn|Enkeltochter', 'enkel'],
    ['Onkel|Onkels|Tante', 'onkel'],
    ['Neffe|Neffen|Nichte', 'neffe'],
    ['Cousin|Cousins|Cousine|Kusine', 'cousin'],
    ['Schwiegermutter|Schwiegervater', 'schwiegerelternteil'],
    ['Schwiegersohn|Schwiegersohnes|Schwiegertochter', 'schwiegerkind'],
    ['Schwager|Schwagers|Schwägerin', 'schwager'],
    ['Kollege|Kollegen|Kollegin|Chef|Chefin|Mitarbeiter|Mitarbeiterin|Vorgesetzter|Vorgesetzte|Azubi', 'kollege'],
    ['Geschäftspartner|Geschäftspartnerin|Steuerberater|Steuerberaterin', 'geschaeft'],
    ['Freund|Freundin|Kumpel', 'freund'],
    ['Nachbar|Nachbarn|Nachbarin', 'nachbar'],
  ];
  const ROLE_ALT = ROLES.map(r => r[0]).join('|');
  const roleType = w => (ROLES.find(([alts]) => new RegExp(`^(?:${alts})$`).test(w)) || [, 'kennt'])[1];
  const FAMILY = ['partner', 'kind', 'geschwister', 'enkel'];
  const PAIR = { verheiratet: 'partner', verlobt: 'partner', 'ein paar': 'partner', zusammen: 'partner', geschwister: 'geschwister', kollegen: 'kollege', kolleginnen: 'kollege',
    befreundet: 'freund', freunde: 'freund', freundinnen: 'freund', nachbarn: 'nachbar', cousins: 'cousin', cousinen: 'cousin', verwandt: 'familie' };
  // Satz-Schlagwörter, die eine Verbindung zwischen zwei genannten Personen beschreiben
  const CONTEXT_REL = [
    [/\b(Kolleg\w*|arbeite[nt]\s+(?:mit|zusammen)|gleiche[nr]?\s+Firma|Arbeit)\b/i, 'kollege'],
    [/\b(Nachbar\w*|wohnt\s+neben|nebenan)\b/i, 'nachbar'],
    [/\b(befreundet|Freund\w*|Kumpel)\b/i, 'freund'],
    [/\b(Geschäftspartner\w*|Geschäft\w*)\b/i, 'geschaeft'],
    [/\b(Verein|Mannschaft|Team|Club|Klub|Training|Stammtisch)\b/i, 'verein'],
  ];
  const BERUF = /^[a-zäöüß]*(?:lehrer|arzt|ärztin|ingenieur|berater|kaufmann|kauffrau|techniker|erzieher|pfleger|meister|polizist|anwalt|anwältin|jurist|beamter|beamtin|student|informatiker|architekt|elektriker|mechaniker|verkäufer|manager|entwickler|designer|friseur|sachbearbeiter|geschäftsführer|unternehmer|therapeut|apotheker|richter|soldat|krankenschwester|hebamme|landwirt|rentner|azubi|controller|buchhalter|journalist|programmierer|makler|schreiner|bäcker|zahnarzt|tierarzt|physiotherapeut|psychologe|psychologin|chemiker|biologe|biologin|ökonom|steuerfachangestellte|bankkauffrau|bankkaufmann|beamte)(?:in|innen)?$/;
  const NO_BERUF_BEFORE = /\b(?:zum|zur|beim|vom|dem|den|des|einen|einem|einer|mit|ihrem|seinem|ihren|seinen|ihre|seine|ihr|sein|mein|meine|unser|unsere|kein|keinen)\s+$/i;
  const NUM = { ein: 1, eins: 1, eine: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6 };
  const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const iso = (d, m, y) => `${y.length === 2 ? '19' + y : y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const emptyPerson = ref => ({ ref, bestehendeId: '', anrede: '', vorname: '', nachname: '', firma: '', geburtsdatum: '', telefon: '', email: '', strasse: '', plz: '', ort: '', beruf: '', arbeitgeber: '', familienstand: '', kinder: '', status: '', interessen: [], tags: [], kennengelerntUeber: '', notiz: '' });
  const addUnique = (arr, v) => { if (v && !arr.some(x => x.toLowerCase() === v.toLowerCase())) arr.push(v); };

  function extract(text, ctx = {}) {
    if (!text || !text.trim()) throw new Error('Bitte zuerst etwas schreiben.');
    const contacts = Store.all('contacts');
    const kw = lists();
    const full = c => [c.vorname, c.nachname].filter(Boolean).join(' ');
    const out = { personen: [], beziehungen: [], gespraeche: [], aufgaben: [], hinweis: '', treffer: [] };
    let n = 0;

    /* --- Personen: bestehender Kontakt (auch bei Tippfehlern) > schon erkannte Person > neu --- */
    const newPerson = () => { const p = emptyPerson('p' + (++n)); out.personen.push(p); return p; };
    function personOfContact(c, written) {
      let p = out.personen.find(x => x.bestehendeId === c.id);
      if (!p) { p = newPerson(); p.bestehendeId = c.id; p.vorname = c.vorname || ''; p.nachname = c.nachname || ''; }
      if (written && fold(written) !== fold(full(c)) && !p.geschrieben) p.geschrieben = written;
      return p;
    }
    function personFor(name) {
      name = name.trim().replace(/\s+/g, ' ');
      const m = findContact(name, contacts);
      if (m) return personOfContact(m.c, name);
      const parts = name.split(' ');
      const same = out.personen.find(x => !x.bestehendeId && x.vorname && x.nachname && nameScore(parts[0], parts.slice(1).join(' '), x) >= 0.85);
      if (same) return same;
      const p = newPerson(); p.vorname = cap(parts[0]); p.nachname = parts.slice(1).map(cap).join(' ');
      return p;
    }
    // Nur Vorname: eindeutig unter den schon genannten Personen oder unter deinen Kontakten
    function personForFirst(first, create) {
      const inText = out.personen.filter(p => partSim(first, p.vorname, false) >= 0.9);
      if (inText.length === 1) return inText[0];
      const ks = contacts.filter(c => c.vorname && fold(c.vorname) === fold(first));
      if (ks.length === 1) return personOfContact(ks[0]);
      if (!create) return null;
      const p = newPerson(); p.vorname = cap(first); return p;
    }

    const rels = out.beziehungen;
    const relBetween = (a, b) => rels.find(r => (r.von === a.ref && r.zu === b.ref) || (r.von === b.ref && r.zu === a.ref));
    function addRel(a, b, typ, notiz = '') {
      if (!a || !b || a === b) return;
      const ex = relBetween(a, b);
      if (ex) { if (ex.typ === 'kennt' && typ !== 'kennt') Object.assign(ex, { von: a.ref, zu: b.ref, typ, notiz: notiz || ex.notiz }); return; }
      rels.push({ von: a.ref, zu: b.ref, typ, notiz });
    }

    /* --- Werte, die keine Namen sind (Firma, Straße, Ort) --- */
    const excl = [];
    for (const m of text.matchAll(/\b[Aa]rbeite[nt]?\s+(?:bei|für|im|in der|beim)\s+(?:der\s+|dem\s+|den\s+)?([A-ZÄÖÜ0-9][^,.;\n]*?)(?=\s+(?:als|und|seit|mit)\b|[,.;\n]|$)/g)) excl.push(m[1].trim());
    for (const m of text.matchAll(/\b\d{5}\s+([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/g)) excl.push(m[1]);
    for (const m of text.matchAll(/\b(?:wohnt|lebt|kommt|wohnen|leben)\s+(?:in|aus)\s+([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/g)) excl.push(m[1]);
    for (const m of text.matchAll(/([A-ZÄÖÜ][\wäöüß.-]*(?:straße|strasse|str\.|weg|platz|allee|gasse|ring|damm))/gi)) excl.push(m[1]);
    const isExcluded = name => excl.some(x => x && (x.includes(name) || name.includes(x)));

    /* --- Erwähnungen im Text sammeln --- */
    const mentions = []; // { p, i, e, gen, kind }
    const overlaps = (i, e) => mentions.some(m => i < m.e && e > m.i);
    const addMention = (p, i, e, kind, gen = false) => { if (p && !overlaps(i, e)) mentions.push({ p, i, e, kind, gen }); };
    // a) deine Kontakte – unscharf, auch klein geschrieben
    findMentions(text, contacts).forEach(m => addMention(personOfContact(m.c, m.gen ? m.text.replace(/s$/, '') : m.text), m.i, m.e, 'full', m.gen));
    // b) neue Namen: zwei großgeschriebene Wörter
    const nameRe = new RegExp(`(?<![\\wäöüßÄÖÜ])(?=(${NAME})\\s+(${NAME})(?![\\wäöüß]))`, 'g');
    for (const m of text.matchAll(nameRe)) {
      if (STOP.has(m[1]) || STOP.has(m[2])) continue;
      const name = `${m[1]} ${m[2]}`, i = m.index, e = i + name.length;
      if (overlaps(i, e) || isExcluded(name)) continue;
      addMention(personFor(name), i, e, 'full');
    }
    // c) Vornamen allein ("Julia hat mir … empfohlen", "Annas Mann") – nicht direkt nach "ihr Mann" usw.
    const roleBefore = new RegExp(`${POSS}(?:${ROLE_ALT})\\s+$`);
    for (const m of text.matchAll(new RegExp(`(?<![\\wäöüßÄÖÜ])(${NAME})(?![\\wäöüß])`, 'g'))) {
      const w = m[1], i = m.index, e = i + w.length;
      if (STOP.has(w) || overlaps(i, e) || roleBefore.test(text.slice(Math.max(0, i - 40), i)) || isExcluded(w)) continue;
      let p = personForFirst(w, false), gen = false;
      if (!p && /s$/.test(w) && w.length > 3) { p = personForFirst(w.slice(0, -1), false); gen = !!p; }
      if (p) addMention(p, i, e, 'first', gen);
    }

    /* --- Hauptperson --- */
    const byPos = () => mentions.slice().sort((x, y) => x.i - y.i);
    let main = null;
    if (ctx.focusId && Store.get('contacts', ctx.focusId)) main = personOfContact(Store.get('contacts', ctx.focusId));
    if (!main && mentions.length) {
      const ms = byPos();
      // "Max Müller hat mir Lena Fischer empfohlen" → Hauptperson ist Lena
      const rec = ms.length > 1 && /^\s+hat\s+(?:mir|uns)\s*$/.test(text.slice(ms[0].e, ms[1].i)) ? ms[1] : ms[0];
      main = rec.p;
    }
    if (!main) { out.hinweis = 'Ich konnte keinen Namen erkennen. Schreibe Vor- und Nachname, z. B. „Anna Schmidt, …“.'; return out; }

    /* --- Satz für Satz: Rollen, Beziehungen, Empfehlungen, Angaben --- */
    const sents = [...text.matchAll(/[^.!?\n]+[.!?]*/g)].map(m => ({ s: m[0], i: m.index, e: m.index + m[0].length }));
    const inSent = s => byPos().filter(m => m.i >= s.i && m.e <= s.e);
    const roleRe = new RegExp(`${POSS}(${ROLE_ALT})(?:\\s+(${NAME})(?:\\s+(${NAME}))?)?(?![\\wäöüß])`, 'g');
    const handled = new Set(); // Paare, die schon über Rolle/Empfehlung verbunden sind
    const pairKey = (a, b) => [a.ref, b.ref].sort().join('|');
    const hit = (list, s) => list.filter(k => k.re.test(s)).map(k => k.name);

    // Person hinter einer Rolle: "Paul" → Paul Fischer (Familie bekommt den Nachnamen), "Jan Weber", bekannter Vorname
    function roleTarget(owner, typ, n1, n2, ni) {
      if (!n1 || STOP.has(n1)) return null;
      const two = n2 && !STOP.has(n2);
      const nameTxt = two ? `${n1} ${n2}` : n1;
      let target = (mentions.find(m => m.i <= ni && m.e > ni) || {}).p;
      if (!target) {
        if (two) target = personFor(nameTxt);
        else if (FAMILY.includes(typ) && owner.nachname) target = personFor(`${n1} ${owner.nachname}`);
        else target = personForFirst(n1, true);
        addMention(target, ni, ni + nameTxt.length, 'role');
      }
      if (target !== owner) { addRel(owner, target, typ); handled.add(pairKey(owner, target)); }
      return target;
    }
    const roleAfter = new RegExp(`^\\s+(${ROLE_ALT})(?:\\s+(${NAME})(?:\\s+(${NAME}))?)?(?![\\wäöüß])`);
    const subjectLead = new RegExp(`^(?:(?:und|auch|zudem|außerdem|aber)\\s*)?(?:${POSS}(?:${ROLE_ALT}))?$`, 'i');

    for (const s of sents) {
      // 1) Rollen: "ihr Mann Paul", "mit seiner Tochter Lea" – gehört zur zuletzt genannten Person im Satz, sonst zur Hauptperson
      // "ihr/sein" bezieht sich auf die Person, um die es im Satz geht: Name am Satzanfang, sonst die Hauptperson
      const firstM = inSent(s).find(m => m.kind !== 'role');
      const recommend = /kennengelernt|empfohlen|empfiehlt|vermittelt|Empfehlung/i.test(s.s);
      const sentOwner = firstM && !recommend && /^(?:und|auch|zudem|außerdem|aber)?$/i.test(text.slice(s.i, firstM.i).trim()) ? firstM.p : main;
      for (const r of s.s.matchAll(roleRe)) {
        const ri = s.i + r.index;
        const owner = sentOwner;
        if (r[2]) roleTarget(owner, roleType(r[1]), r[2], r[3], ri + r[0].indexOf(r[2], r[0].indexOf(r[1]) + r[1].length));
      }
      // Genitiv: "Annas Mann Tom", "Julia Wagners Bruder Tim"
      inSent(s).filter(A => A.gen).forEach(A => {
        const m = text.slice(A.e, s.e).match(roleAfter);
        if (m && m[2]) roleTarget(A.p, roleType(m[1]), m[2], m[3], A.e + m[0].indexOf(m[2], m[0].indexOf(m[1]) + m[1].length));
      });

      const ms = inSent(s);
      // 2) Ausdrückliche Beziehungen zwischen zwei Namen
      for (let k = 0; k < ms.length - 1; k++) {
        const A = ms[k], B = ms[k + 1];
        const mid = text.slice(A.e, B.i), after = text.slice(B.e, s.e);
        let m;
        if ((m = mid.match(new RegExp(`^\\s*,?\\s*(?:ist|war)?\\s*(?:der|die|das|ein|eine)?\\s*(${ROLE_ALT})\\s+(?:von|vom)\\s*$`)))) { addRel(B.p, A.p, roleType(m[1])); handled.add(pairKey(A.p, B.p)); }
        else if (B.gen && /^\s*(?:ist|war)\s*$/.test(mid) && (m = after.match(new RegExp(`^\\s*(${ROLE_ALT})(?![\\wäöüß])`)))) { addRel(B.p, A.p, roleType(m[1])); handled.add(pairKey(A.p, B.p)); }
        else if (/^\s*und\s*$/i.test(mid) && (m = after.match(/^\s*sind\s+(?:\w+\s+)?(verheiratet|verlobt|ein Paar|zusammen|Geschwister|Kollegen|Kolleginnen|befreundet|Freunde|Freundinnen|Nachbarn|Cousins|Cousinen|verwandt)/i))) { addRel(A.p, B.p, PAIR[m[1].toLowerCase()]); handled.add(pairKey(A.p, B.p)); }
        else if (/^\s*(?:ist|war)\s+mit\s*$/i.test(mid) && (m = after.match(/^\s*(?:\w+\s+)?(verheiratet|verlobt|zusammen|befreundet|verwandt)/i))) { addRel(A.p, B.p, PAIR[m[1].toLowerCase()]); handled.add(pairKey(A.p, B.p)); }
      }

      // 3) Empfehlungen: "über Max kennengelernt", "Max hat (sie) mir Lena empfohlen", "Empfehlung von Max"
      let intro = null, target = null;
      if (/kennengelernt|empfohlen|empfiehlt|vermittelt|Empfehlung|Tipp\s+von/i.test(s.s)) {
        for (const m of ms) {
          const pre = text.slice(Math.max(s.i, m.i - 30), m.i), post = text.slice(m.e, s.e);
          if (/\b(?:über|durch|von|vom)\s+(?:(?:meinen|meine|meinem|meiner|den|die|dem)\s+(?:\w+\s+)?)?$/i.test(pre) || /^\s+hat\s+(?:(?:sie|ihn|ihm|ihr|die|den|das)\s+)?(?:mir|uns)\b/.test(post)) intro = intro || m;
          else if (/\b(?:mir|uns)\s+$/i.test(pre)) target = target || m;
        }
        if (intro) {
          const t = target ? target.p : (ms.find(m => m !== intro) || { p: main }).p;
          if (t !== intro.p && !t.kennengelerntUeber) { t.kennengelerntUeber = intro.p.ref; handled.add(pairKey(t, intro.p)); }
        }
      }

      // 4) Teilsätze: Wer ist jeweils Thema? Name am Anfang (auch "Ihr Mann Paul …", "Annas Mann Tom …"), sonst wie zuvor
      const subjectOf = (ci, cms) => {
        const f = cms[0];
        if (!f || intro) return null;
        const lead = text.slice(ci, f.i).trim();
        if (cms[1] && f.gen && cms[1].kind === 'role' && new RegExp(`^\\s+(?:${ROLE_ALT})\\s+$`).test(text.slice(f.e, cms[1].i))) return cms[1].p;
        return subjectLead.test(lead) ? f.p : null;
      };
      const clauses = [...s.s.matchAll(/[^,;–]+[,;–]?/g)].map(c => ({ s: c[0], i: s.i + c.index, e: s.i + c.index + c[0].length }));
      let sentSubj = null;
      clauses.forEach((c, ci) => {
        const cms = ms.filter(m => m.i >= c.i && m.e <= c.e);
        const subj = subjectOf(c.i, cms) || (ci > 0 ? sentSubj : null) || main;
        if (ci === 0) sentSubj = subj;
        const S = c.s, setIf = (k, v) => { if (v && !subj[k]) subj[k] = v; };

        // 5) Angaben zur Person
        const email = S.match(/[\w.+-]+@[\w-]+\.[\w.-]+/); if (email) setIf('email', email[0].replace(/[.-]+$/, ''));
        const tel = S.match(/(?:\+49|0049|\b0)[\d\s/()-]{7,}\d/); if (tel) setIf('telefon', tel[0].trim());
        const plzOrt = S.match(/\b(\d{5})\s+([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/); if (plzOrt) { setIf('plz', plzOrt[1]); setIf('ort', plzOrt[2]); }
        const str = S.match(/([A-ZÄÖÜ][\wäöüß.-]*(?:straße|strasse|str\.|weg|platz|allee|gasse|ring|damm))\s*(\d+\s?[a-z]?)/i); if (str) setIf('strasse', `${str[1]} ${str[2]}`);
        const ort = S.match(/\b(?:wohnt|lebt|kommt|wohnen|leben)\s+(?:jetzt\s+|seit\s+\w+\s+)?(?:in|aus)\s+([A-ZÄÖÜ][\wäöüß-]+)/); if (ort) setIf('ort', ort[1]);
        const aus = S.match(/(?:^\s*|,\s*|(?:in|er|ent|ant)\s+)aus\s+([A-ZÄÖÜ][a-zäöüß]+(?:-[A-ZÄÖÜ][a-zäöüß]+)?)(?![\wäöüß])/); if (aus && !STOP.has(aus[1])) setIf('ort', aus[1]);
        const geb = S.match(/(?:geb(?:oren|\.)?|Geburtstag)\D{0,15}(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{2,4})/i); if (geb) setIf('geburtsdatum', iso(geb[1], geb[2], geb[3]));
        const ag = S.match(/\b[Aa]rbeite[nt]?\s+(?:bei|für|im|in der|beim)\s+(?:der\s+|dem\s+|den\s+)?([A-ZÄÖÜ0-9][^,.;\n]*?)(?=\s+(?:als|und|seit|mit)\b|[,.;\n]|$)/); if (ag) setIf('arbeitgeber', ag[1].trim());
        const beruf = S.match(/\b(?:[Aa]rbeitet\s+als|ist\s+von\s+Beruf|Beruf:?)\s+([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/)
          || S.match(/\bals\s+([A-ZÄÖÜ][a-zäöüß]+(?:in|er|ent|ant|eur|arzt|ärztin|ist))\b/);
        if (beruf) setIf('beruf', beruf[1]);
        if (!subj.beruf) for (const w of S.matchAll(/[A-ZÄÖÜ][a-zäöüß]+/g)) {
          const wi = c.i + w.index;
          if (BERUF.test(w[0].toLowerCase()) && !overlaps(wi, wi + w[0].length) && !NO_BERUF_BEFORE.test(S.slice(0, w.index))) { subj.beruf = w[0]; break; }
        }
        for (const f of FAMILIE) if (new RegExp(`\\b${f}\\b`, 'i').test(S)) setIf('familienstand', f);
        const kinder = S.match(/\b(\d|ein|eine|zwei|drei|vier|fünf|sechs)\s+Kinder?\b/i); if (kinder) setIf('kinder', String(NUM[kinder[1].toLowerCase()] || kinder[1]));
        hit(kw.interessen, S).forEach(i => addUnique(subj.interessen, i));
        hit(kw.themen, S).forEach(t => addUnique(subj.tags, t));
        for (const m of S.matchAll(/\bHobbys?:\s*([^.;\n]+)/gi)) {
          m[1].split(/,|\bund\b/).map(x => x.trim()).filter(x => x && x.length < 25 && !/\bmit\b/.test(x))
            .forEach(x => { if (!hit(kw.themen, x).length) addUnique(subj.interessen, cap(x)); });
        }

        // 6) Weitere Personen im Teilsatz: Art der Verbindung aus Schlagwörtern ("spielt Tennis mit Julia", "arbeitet mit …")
        const hobby = hit(kw.interessen, S)[0];
        let ctxTyp = 'kennt';
        for (const [re, t] of CONTEXT_REL) if (re.test(S)) { ctxTyp = t; break; }
        cms.forEach(m => {
          if (m.p === subj || m.gen || handled.has(pairKey(subj, m.p)) || (intro && m === intro)) return;
          if (hobby && (ctxTyp === 'kennt' || ctxTyp === 'verein')) { addRel(subj, m.p, 'verein', hobby); addUnique(m.p.interessen, hobby); }
          else addRel(subj, m.p, ctxTyp);
        });
      });
    }

    // Erwähnte Personen ohne Verbindung hängen an der Hauptperson
    out.personen.forEach(p => {
      if (p === main || p.kennengelerntUeber || out.personen.some(o => o.kennengelerntUeber === p.ref) || rels.some(r => r.von === p.ref || r.zu === p.ref)) return;
      addRel(main, p, 'kennt');
    });
    // "Kennt sich" zwischen zwei Verwandten derselben Familie ist überflüssig – das CRM leitet die Verwandtschaft selbst ab
    const FAM_PICKS = new Set(['partner', 'kind', 'elternteil', 'geschwister', 'grosselternteil', 'enkel', 'onkel', 'neffe', 'cousin', 'schwiegerelternteil', 'schwiegerkind', 'schwager', 'familie']);
    const famOf = ref => new Set(rels.filter(r => FAM_PICKS.has(r.typ) && (r.von === ref || r.zu === ref)).map(r => (r.von === ref ? r.zu : r.von)));
    for (let i = rels.length - 1; i >= 0; i--) {
      const r = rels[i];
      if (r.typ !== 'kennt') continue;
      const fa = famOf(r.von), fb = famOf(r.zu);
      if ([...fa].some(x => fb.has(x))) rels.splice(i, 1);
    }

    /* --- Status, Gespräch & Wiedervorlage (Hauptperson) --- */
    if (/\b(Bestandskunde|Kunde|Kundin)\b/.test(text) && !/\bkein(e)? Kund/i.test(text)) main.status = 'kunde';
    else if (/\b(Interesse|interessiert|Termin|Beratung|Angebot)\b/i.test(text)) main.status = 'interessent';
    if (/\b(telefoniert|angerufen|Anruf|Telefonat)\b/i.test(text)) out.gespraeche.push({ person: main.ref, art: 'anruf', zusammenfassung: text.trim().slice(0, 600) });
    else if (/\b(WhatsApp|geschrieben|Nachricht)\b/i.test(text)) out.gespraeche.push({ person: main.ref, art: 'whatsapp', zusammenfassung: text.trim().slice(0, 600) });
    else if (/\b(getroffen|Termin|Treffen|Gespräch|gesprochen|Beratung)\b/i.test(text)) out.gespraeche.push({ person: main.ref, art: 'termin', zusammenfassung: text.trim().slice(0, 600) });
    const WHEN = /\b(in\s+(\d+|einer|einem|zwei|drei|vier|fünf|sechs)\s+(Tag|Tagen|Woche|Wochen|Monat|Monaten)|nächste[nr]?\s+(Woche|Monat)|morgen|übermorgen)\b/i;
    const fu = sents.map(x => x.s).find(x => /\b(melden|anrufen|nachfassen|Wiedervorlage|schicken|zusenden|treffen|Termin|vorbeibringen)\b/i.test(x) && WHEN.test(x));
    if (fu) {
      const d = new Date();
      const m = fu.match(/\bin\s+(\d+|einer|einem|zwei|drei|vier|fünf|sechs)\s+(Tag|Tagen|Woche|Wochen|Monat|Monaten)\b/i);
      if (m) {
        const w = m[1].toLowerCase(), k = NUM[w] || (w === 'einer' || w === 'einem' ? 1 : +w), unit = m[2].toLowerCase();
        if (unit.startsWith('tag')) d.setDate(d.getDate() + k); else if (unit.startsWith('woche')) d.setDate(d.getDate() + 7 * k); else d.setMonth(d.getMonth() + k);
      } else if (/nächste[nr]?\s+Monat/i.test(fu)) d.setMonth(d.getMonth() + 1);
      else if (/übermorgen/i.test(fu)) d.setDate(d.getDate() + 2);
      else if (/morgen/i.test(fu)) d.setDate(d.getDate() + 1);
      else d.setDate(d.getDate() + 7);
      const what = (fu.match(/\b(melden|anrufen|nachfassen|schicken|zusenden|treffen|vorbeibringen)\b/i) || [])[1];
      const who = full(main);
      out.aufgaben.push({ person: main.ref, titel: what ? `${who}: ${what.toLowerCase() === 'melden' ? 'wieder melden' : what.toLowerCase()}` : `Wiedervorlage: ${who}`, faellig: isoOf(d) });
    }

    // Hauptperson zuerst
    out.personen.sort((a, b) => (a === main ? -1 : b === main ? 1 : 0));
    out.treffer = [...new Set(out.personen.flatMap(p => [...p.interessen, ...p.tags]))];
    out.hinweis = 'Automatisch erkannt – bitte kurz prüfen und bei Bedarf korrigieren.';
    return out;
  }

  return { extract, lists, DEFAULTS, parse, findContact, findMentions, nameScore, koeln, fold };
})();
