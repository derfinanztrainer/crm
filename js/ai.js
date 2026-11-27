'use strict';
/*
 * KI-Erfassung: wertet Freitext mit Claude Haiku 5.5 (Anthropic) aus – ergänzend zur Schlagwort-Erkennung (erkennung.js).
 * Ohne API-Key, ohne Internet oder bei einem Fehler übernimmt automatisch die Schlagwort-Erkennung.
 * Der API-Key bleibt nur auf diesem Gerät (localStorage) und wird nie in die Dropbox geschrieben.
 */
const AI = (() => {
  const KEY = 'vbcrm.ai';
  const MODEL = 'claude-haiku-5-5';
  const MODEL_NAME = 'Claude Haiku 5.5';
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.8.0/+esm';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  let cfg = read();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* egal */ } };

  const PICK_KEYS = ['partner', 'kind', 'elternteil', 'geschwister', 'grosselternteil', 'enkel', 'onkel', 'neffe', 'cousin',
    'schwiegerelternteil', 'schwiegerkind', 'schwager', 'familie', 'freund', 'kollege', 'geschaeft', 'nachbar', 'verein', 'kennt'];
  const ACT_KEYS = ['anruf', 'termin', 'email', 'whatsapp', 'notiz'];
  const FAMILIE = ['ledig', 'in Partnerschaft', 'verheiratet', 'eingetragene Partnerschaft', 'geschieden', 'verwitwet'];

  /* ---------------- Antwortformat (Structured Outputs) ---------------- */
  const obj = props => ({ type: 'object', additionalProperties: false, required: Object.keys(props), properties: props });
  const str = description => ({ type: 'string', description });
  const strList = description => ({ type: 'array', items: { type: 'string' }, description });
  const SCHEMA = obj({
    personen: {
      type: 'array',
      items: obj({
        ref: str('Eindeutige Kurzkennung innerhalb dieser Antwort, z. B. "p1", "p2".'),
        bestehendeId: str('ID aus der Liste bestehender Kontakte, wenn es eindeutig dieselbe Person ist, sonst "".'),
        anrede: { type: 'string', enum: ['', 'Herr', 'Frau', 'Divers'] },
        vorname: str(''), nachname: str(''), firma: str('Eigene Firma, falls selbstständig/Unternehmer'),
        geburtsdatum: str('YYYY-MM-DD oder ""'),
        telefon: str(''), email: str(''), strasse: str('Straße und Hausnummer'), plz: str(''), ort: str(''),
        beruf: str(''), arbeitgeber: str(''),
        familienstand: { type: 'string', enum: ['', ...FAMILIE] },
        kinder: str('Anzahl Kinder als Ziffer oder ""'),
        status: { type: 'string', enum: ['', 'lead', 'interessent', 'kunde', 'inaktiv'], description: 'Nur setzen, wenn aus dem Text klar: Lead = möglicher Kunde ohne Gespräch, Interessent = im Beratungsprozess, Kunde = hat Verträge über mich.' },
        interessen: strList('Gruppen der Person: Hobbys, Vereine, Netzwerke, Clubs – kurz, z. B. ["Golf", "TSV Dachau"]. Alle mit derselben Gruppe werden im CRM verknüpft.'),
        tags: strList('Kurze Schlagworte zur Beratung, z. B. ["Hauskauf", "Selbstständig"]'),
        kennengelerntUeber: str('ref oder bestehendeId der Person, über die ich diese Person kennengelernt habe bzw. die sie empfohlen hat; "ich" wenn ich sie direkt kenne; "" wenn unbekannt.'),
        notiz: str('Wichtige Infos für die Beratung (Ziele, Wünsche, Lebenssituation, Finanzthemen, Besonderheiten) als knappe Stichpunkte mit "- ". Keine Wiederholung der Felder oben.'),
      }),
    },
    beziehungen: {
      type: 'array',
      items: obj({
        von: str('ref, bestehendeId oder "ich"'),
        zu: str('ref, bestehendeId oder "ich"'),
        typ: { type: 'string', enum: PICK_KEYS, description: '"zu" ist … von "von". Beispiel: von=Anna, zu=Tom, typ=partner → Tom ist Partner von Anna. typ=kind → "zu" ist Kind von "von". typ=grosselternteil → "zu" ist Oma/Opa von "von"; typ=onkel → "zu" ist Onkel/Tante von "von"; typ=schwiegerelternteil → "zu" ist Schwiegervater/-mutter von "von".' },
        notiz: str('kurzer Kontext, z. B. "kennen sich vom Tennis", sonst ""'),
      }),
    },
    gespraeche: {
      type: 'array',
      items: obj({
        person: str('ref oder bestehendeId'),
        art: { type: 'string', enum: ACT_KEYS },
        zusammenfassung: str('Gesprächsnotiz in 1–4 Sätzen'),
      }),
    },
    aufgaben: {
      type: 'array',
      items: obj({
        person: str('ref, bestehendeId oder ""'),
        titel: str('kurze Aufgabe, z. B. "Angebot BU schicken"'),
        faellig: str('YYYY-MM-DD oder ""'),
      }),
    },
    hinweis: str('Ein kurzer Satz an mich: was du erkannt hast oder was unklar ist.'),
  });

  const SYSTEM = `Du bist der Assistent eines selbstständigen Vermögensberaters in Deutschland und pflegst sein Kontakt-Netzwerk („Kontakt-Brain“).
Er schreibt dir formlos Notizen über Menschen. Du überträgst daraus die Fakten in strukturierte Daten.

Regeln:
- „Ich“, „mich“, „mir“ ist immer der Berater selbst. Lege ihn nie als Person an; in Beziehungen heißt er "ich".
- Übernimm nur, was im Text steht oder sich eindeutig daraus ergibt. Erfinde nichts. Unbekannte Felder bleiben "" bzw. [].
- Lege jede genannte Person als Eintrag in "personen" an – auch Partner, Kinder, Kollegen oder Empfehlungsgeber, wenn sie mit Namen oder eindeutiger Rolle („ihr Mann“) erwähnt werden. Ohne Namen: Vorname leer lassen und die Rolle in "notiz" beschreiben, nur wenn die Person für das Netz wichtig ist.
- Nachnamen nur übernehmen, wenn sie genannt werden – nicht raten.
- Gleiche Personen mit den bestehenden Kontakten ab (Liste folgt). Wenn eindeutig dieselbe Person: "bestehendeId" setzen und nur neue oder geänderte Angaben füllen.
  Notizen werden oft schnell getippt oder diktiert: Tippfehler, Kleinschreibung, Lautschrift („Mayer“ statt „Meier“, „Juila“ statt „Julia“), nur Vorname oder Genitiv („Annas Mann“) meinen trotzdem den bestehenden Kontakt, wenn es keinen anderen passenden gibt. Verwende dann die Schreibweise aus der Liste.
- Ordne jede Angabe der Person zu, über die der Satz spricht – z. B. gehört in „Ihr Mann Paul arbeitet bei BMW“ der Arbeitgeber zu Paul, nicht zur Hauptperson.
- Ist ein Kontakt „im Fokus“ angegeben, beziehen sich „er“, „sie“ oder fehlende Namen in der Regel auf ihn.
- Beziehungen: jede erkennbare Verbindung zwischen zwei Personen (Familie, Arbeit, Freundschaft, Verein, „kennt“) – auch zwischen Nebenpersonen und bestehenden Kontakten, nicht nur zur Hauptperson. Gemeinsames Hobby („spielt Tennis mit …“) → typ "verein" mit dem Hobby als notiz. Verwandtschaft so genau wie möglich (Oma/Opa, Enkel, Onkel/Tante, Neffe/Nichte, Cousin/e, Schwiegereltern, Schwiegerkind, Schwager/Schwägerin); "familie" nur, wenn die Art unklar ist. Weiter entfernte Verwandtschaft leitet das CRM selbst ab – erfasse nur die im Text genannten Verbindungen. Empfehlungen („hat mir X empfohlen“, „über X kennengelernt“) gehören in "kennengelerntUeber" der empfohlenen Person, nicht zusätzlich in "beziehungen".
- Datumsangaben relativ zum heutigen Datum auflösen („nächsten Dienstag“, „in zwei Wochen“). Geburtsdatum nur mit vollständigem Datum; nur Alter bekannt → in "notiz".
- Beschreibt der Text ein Gespräch, Treffen oder Telefonat, fasse es in "gespraeche" für die Hauptperson zusammen. Zusagen und nächste Schritte werden "aufgaben".
- Gruppen (Feld "interessen") und Tags: Verwende bevorzugt die Begriffe aus meiner Schlagwortliste (folgt), damit gleiche Hobbys und Themen gleich heißen. Andere Begriffe nur, wenn nichts passt.
- Schreibe auf Deutsch, knapp und sachlich.`;

  /* ---------------- Konfiguration ---------------- */
  const hasKey = () => !!cfg.apiKey;
  function setKey(k) { cfg.apiKey = (k || '').trim(); save(); }
  const status = () => ({ hasKey: hasKey(), model: MODEL_NAME, keyHint: cfg.apiKey ? '…' + cfg.apiKey.slice(-4) : '' });

  let sdk = null;
  async function client() {
    if (!sdk) {
      try { sdk = (await import(SDK_URL)).default; }
      catch { throw new Error('Die KI-Bibliothek konnte nicht geladen werden – besteht eine Internetverbindung?'); }
    }
    return new sdk({ apiKey: cfg.apiKey, dangerouslyAllowBrowser: true });
  }

  function explain(e) {
    const A = sdk || {};
    if (A.AuthenticationError && e instanceof A.AuthenticationError) return 'Der API-Key ist ungültig. Bitte unter Einstellungen prüfen.';
    if (A.PermissionDeniedError && e instanceof A.PermissionDeniedError) return 'Der API-Key hat keine Berechtigung für dieses Modell.';
    if (A.RateLimitError && e instanceof A.RateLimitError) return 'Zu viele Anfragen in kurzer Zeit – bitte gleich noch einmal versuchen.';
    if (A.APIConnectionError && e instanceof A.APIConnectionError) return 'Keine Verbindung zur KI – Internet prüfen.';
    if (A.APIError && e instanceof A.APIError) {
      if (e.status === 402 || e.type === 'billing_error') return 'Kein Guthaben im Anthropic-Konto – bitte in der Anthropic Console aufladen.';
      if (e.status >= 500 || e.type === 'overloaded_error') return 'Die KI ist gerade überlastet – bitte gleich noch einmal versuchen.';
      return 'KI-Fehler (' + (e.status || '?') + '): ' + (e.message || '').slice(0, 200);
    }
    return e.message || String(e);
  }

  async function test() {
    const c = await client();
    try { await c.models.retrieve(MODEL); return true; }
    catch (e) { throw new Error(explain(e)); }
  }


  /* ---------------- Extraktion mit Claude ---------------- */
  async function extractClaude(text, ctx) {
    const c = await client();
    const contacts = Store.all('contacts').map(k => [k.id, [k.vorname, k.nachname].filter(Boolean).join(' ') || k.firma, k.ort, k.arbeitgeber || k.firma, k.beruf].map(v => v || '').join(' | '));
    const today = new Date();
    const wd = today.toLocaleDateString('de-DE', { weekday: 'long' });
    const focus = ctx.focusId ? Store.get('contacts', ctx.focusId) : null;
    const kw = Erkennung.lists();
    const user = `Heute ist ${wd}, der ${today.toISOString().slice(0, 10)}.
${focus ? `Kontakt im Fokus: ${focus.id} | ${[focus.vorname, focus.nachname].filter(Boolean).join(' ')}\n` : ''}
Bestehende Kontakte (id | Name | Ort | Arbeitgeber | Beruf):
${contacts.length ? contacts.join('\n') : '(noch keine)'}

Meine Schlagwortliste – Gruppen (Hobbys, Vereine): ${kw.interessen.map(k => k.name).join(', ')}
Meine Schlagwortliste – Tags (Themen/Lebensereignisse): ${kw.themen.map(k => k.name).join(', ')}

Meine Notiz:
"""
${text}
"""`;
    let res;
    try {
      res = await c.messages.create({
        model: MODEL,
        max_tokens: 16000,
        system: SYSTEM,
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
        messages: [{ role: 'user', content: user }],
      });
    } catch (e) { throw new Error(explain(e)); }
    if (res.stop_reason === 'refusal') throw new Error('Die KI hat diese Notiz abgelehnt.');
    if (res.stop_reason === 'max_tokens') throw new Error('Die Notiz ist zu lang für eine KI-Auswertung – bitte aufteilen.');
    const block = res.content.find(b => b.type === 'text');
    let data;
    try { data = JSON.parse(block.text); } catch { throw new Error('Die Antwort der KI war unvollständig.'); }
    return data;
  }

  // Schlagwort-Treffer ergänzen, falls die KI sie nicht schon gesetzt hat
  function mergeKeywords(data, text, ctx) {
    const kwRes = Erkennung.extract(text, ctx);
    const kMain = kwRes.personen[0];
    const main = (ctx.focusId && data.personen.find(p => p.bestehendeId === ctx.focusId)) || data.personen[0];
    if (kMain && main) {
      const add = (arr, v) => { if (!arr.some(x => Net.norm(x) === Net.norm(v))) arr.push(v); };
      main.interessen = main.interessen || []; main.tags = main.tags || [];
      kMain.interessen.forEach(v => add(main.interessen, v));
      kMain.tags.forEach(v => add(main.tags, v));
    }
    data.treffer = kwRes.treffer;
    return data;
  }

  /* Auswertung: mit Key Claude + Schlagwörter, sonst (oder bei Fehler) nur Schlagwörter */
  async function extract(text, ctx = {}) {
    if (!text || !text.trim()) throw new Error('Bitte zuerst etwas schreiben.');
    if (!hasKey()) return { ...Erkennung.extract(text, ctx), engine: 'schlagwort' };
    try {
      const data = mergeKeywords(await extractClaude(text, ctx), text, ctx);
      data.engine = 'ki';
      if (!data.hinweis) data.hinweis = 'Von der KI erkannt – bitte kurz prüfen.';
      return data;
    } catch (e) {
      const res = Erkennung.extract(text, ctx);
      res.engine = 'schlagwort'; res.warn = true;
      res.hinweis = `KI nicht verfügbar (${e.message}) – stattdessen per Schlagwort-Erkennung ausgewertet. Bitte prüfen.`;
      return res;
    }
  }

  /* ---------------- Schlagwortliste mit KI erweitern ---------------- */
  // Es werden nur Schlagwörter übertragen – keine Namen oder Kontaktdaten.
  const LISTE = { type: 'string', enum: ['interessen', 'themen'] };
  const KW_SCHEMA = obj({
    ergaenzungen: { type: 'array', items: obj({ liste: LISTE, name: str('Name des bestehenden Eintrags, exakt wie in der Liste'), woerter: strList('Neue zusätzliche Wörter für diesen Eintrag') }) },
    neu: { type: 'array', items: obj({ liste: LISTE, name: str('Name des neuen Eintrags, kurz, Grundform, z. B. "Camping"'), woerter: strList('Weitere Wörter für diesen Eintrag') }) },
  });
  const KW_SYSTEM = `Du pflegst die Schlagwortliste eines Vermögensberaters in Deutschland. Er schreibt oder diktiert Notizen über Menschen; die Liste erkennt darin Hobbys („interessen“) und Finanzthemen/Lebensereignisse („themen“).
Format einer Zeile: "Name: Wort, Wort". Endungen wie -e, -en, -n, -s, -er werden automatisch erkannt. Ein * am Wortende steht für beliebige Fortsetzungen (z. B. "Aktie*").

Aufgabe:
1. Für jeden genannten, benutzten Eintrag: schlage zusätzliche Wörter vor, die in schnell getippten oder diktierten Notizen vorkommen und eindeutig dasselbe meinen – Synonyme, Umgangssprache, Abkürzungen, typische Zusammensetzungen und Fachbegriffe (z. B. Golf: Golfclub, Handicap, Abschlag, Golfplatz). Höchstens 6 pro Eintrag.
2. Für jeden unbekannten Begriff: Ist er gleichbedeutend mit einem bestehenden Eintrag → als Ergänzung zu diesem Eintrag. Ist er ein eigenständiges Hobby bzw. Finanzthema/Lebensereignis → als neuer Eintrag in der passenden Liste, mit bis zu 5 weiteren Wörtern. Namen, Orte, Firmen, Einzelfälle oder Unklares → weglassen.

Regeln:
- Keine Wörter, die schon irgendwo in den Listen stehen.
- Keine mehrdeutigen Wörter, die im Alltag oft etwas anderes meinen (z. B. „Bank“, „Ball“, „Platz“, „Club“ allein, „Spiel“).
- Grundform, deutsch, ohne Satzzeichen; Kommas und Doppelpunkte sind nicht erlaubt.
- Lieber weniger, aber treffsichere Wörter.`;

  async function expandKeywords({ listen, eintraege, unbekannt }) {
    const c = await client();
    const user = `Aktuelle Liste – interessen:
${listen.interessen}

Aktuelle Liste – themen:
${listen.themen}

Benutzte Einträge, die erweitert werden sollen (liste: Name – so oft benutzt):
${eintraege.length ? eintraege.map(e => `${e.liste}: ${e.name} – ${e.n}×`).join('\n') : '(keine)'}

Unbekannte Begriffe aus meinen Kontakten (Begriff – so oft – Feld):
${unbekannt.length ? unbekannt.map(u => `${u.term} – ${u.n}× – ${u.hint === 'interessen' ? 'Gruppen' : 'Tags'}`).join('\n') : '(keine)'}`;
    let res;
    try {
      res = await c.messages.create({
        model: MODEL,
        max_tokens: 4000,
        system: KW_SYSTEM,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: KW_SCHEMA } },
        messages: [{ role: 'user', content: user }],
      });
    } catch (e) { throw new Error(explain(e)); }
    if (res.stop_reason === 'refusal') throw new Error('Die KI hat die Anfrage abgelehnt.');
    if (res.stop_reason === 'max_tokens') throw new Error('Die Antwort der KI war zu lang.');
    const block = res.content.find(b => b.type === 'text');
    try { return JSON.parse(block.text); } catch { throw new Error('Die Antwort der KI war unvollständig.'); }
  }

  return { extract, expandKeywords, hasKey, setKey, status, test, MODEL, MODEL_NAME, PICK_KEYS };
})();
