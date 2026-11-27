'use strict';
(() => {
  /* ================= Helfer ================= */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayISO = () => isoOf(new Date());
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return isoOf(d); };
  const nowLocal = () => { const d = new Date(); return `${isoOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fmtDate = iso => { if (!iso) return ''; const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}.${m}.${y}`; };
  const fmtDT = iso => iso ? fmtDate(iso) + (iso.length > 10 ? ', ' + iso.slice(11, 16) + ' Uhr' : '') : '';
  const fmtTs = ms => new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  const daysBetween = (a, b) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000);
  const money = n => (Number(n) || 0).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  const sum = (arr, f) => arr.reduce((s, x) => s + (Number(f(x)) || 0), 0);
  const num = v => (v === '' || v == null) ? '' : Number(String(v).replace(',', '.'));

  function ago(iso) {
    if (!iso) return '';
    const d = daysBetween(iso, todayISO());
    if (d <= 0) return d < 0 ? fmtDate(iso) : 'heute';
    if (d === 1) return 'gestern';
    if (d < 31) return `vor ${d} Tagen`;
    if (d < 365) return `vor ${Math.round(d / 30)} Monat${Math.round(d / 30) > 1 ? 'en' : ''}`;
    const y = Math.floor(d / 365);
    return `vor ${y} Jahr${y > 1 ? 'en' : ''}`;
  }

  function nextBirthday(geb) {
    if (!geb || !/^\d{4}-\d{2}-\d{2}/.test(geb)) return null;
    const [y, m, d] = geb.split('-').map(Number);
    const today = new Date(todayISO() + 'T12:00');
    let next = new Date(today.getFullYear(), m - 1, d, 12);
    if (next < today && isoOf(next) !== todayISO()) next = new Date(today.getFullYear() + 1, m - 1, d, 12);
    return { days: Math.round((next - today) / 86400000), age: next.getFullYear() - y, date: isoOf(next) };
  }
  const ageOf = geb => { const nb = nextBirthday(geb); return nb ? (nb.days === 0 ? nb.age : nb.age - 1) : null; };

  const fullName = c => [c.vorname, c.nachname].filter(Boolean).join(' ') || c.firma || '(ohne Name)';
  const sortName = c => (c.nachname || c.firma || c.vorname || '').toLowerCase();
  const initials = c => {
    const s = ((c.vorname || '')[0] || '') + ((c.nachname || '')[0] || '');
    return esc((s || (c.firma || '?').slice(0, 2)).toUpperCase());
  };
  const hue = id => [...String(id)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  const avatar = (c, cls = '') => `<div class="avatar ${cls}" style="--h:${hue(c.id)}">${initials(c)}</div>`;
  const telHref = t => String(t || '').replace(/[^\d+]/g, '');
  function waNumber(t) {
    let d = telHref(t);
    if (d.startsWith('+')) d = d.slice(1);
    else if (d.startsWith('00')) d = d.slice(2);
    else if (d.startsWith('0')) d = '49' + d.slice(1);
    return d;
  }

  /* ================= Stammdaten / Auswahllisten ================= */
  const STATUS = {
    lead: { label: 'Lead', cls: 'b-lead' },
    interessent: { label: 'Interessent', cls: 'b-int' },
    kunde: { label: 'Kunde', cls: 'b-kunde' },
    inaktiv: { label: 'Inaktiv', cls: 'b-inaktiv' },
  };
  const STAGES = [
    { id: 'neu', label: 'Neu' },
    { id: 'kontakt', label: 'Erstkontakt' },
    { id: 'termin', label: 'Termin vereinbart' },
    { id: 'analyse', label: 'Analyse / Beratung' },
    { id: 'angebot', label: 'Angebot / Konzept' },
    { id: 'abschluss', label: 'Abschluss', closed: true },
    { id: 'verloren', label: 'Verloren', closed: true },
  ];
  const STAGE = Object.fromEntries(STAGES.map(s => [s.id, s]));
  const ACT = {
    anruf: { label: 'Anruf', icon: 'phone' },
    termin: { label: 'Termin', icon: 'calendar' },
    email: { label: 'E-Mail', icon: 'mail' },
    whatsapp: { label: 'WhatsApp / Nachricht', icon: 'message' },
    notiz: { label: 'Notiz', icon: 'note' },
  };
  const QUELLEN = ['Empfehlung', 'Bestandskunde', 'Familie / Freunde', 'Social Media', 'Website', 'Veranstaltung', 'Kaltakquise', 'Netzwerk', 'Sonstiges'];
  const FAMILIE = ['ledig', 'in Partnerschaft', 'verheiratet', 'eingetragene Partnerschaft', 'geschieden', 'verwitwet'];

  const inOpenPipeline = c => c.stage && STAGE[c.stage] && !STAGE[c.stage].closed && c.status !== 'inaktiv' && !c.keinInteresse;
  function lastContactDate(cid) {
    let last = '';
    const now = nowLocal(); // geplante Termine zählen erst, wenn sie stattgefunden haben
    for (const a of Store.all('activities')) if (a.contactId === cid && a.type !== 'notiz' && (a.date || '') > last && (a.date || '') <= now) last = a.date;
    return last || null;
  }

  /* ================= Icons ================= */
  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    users: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"/><path d="M16 3.5a4 4 0 0 1 0 9"/><path d="M22 21v-1a6 6 0 0 0-4-5.6"/>',
    columns: '<rect x="3" y="3" width="5" height="18" rx="1"/><rect x="10" y="3" width="5" height="12" rx="1"/><rect x="17" y="3" width="4" height="8" rx="1"/>',
    check: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 3 3 5-6"/>',
    checkmark: '<path d="m5 12 5 5 9-10"/>',
    settings: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    phone: '<path d="M5 3h3l2 5-2.5 1.5a11 11 0 0 0 5 5L14 12l5 2v3a2 2 0 0 1-2 2A15 15 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    message: '<path d="M21 12a8 8 0 0 1-11.8 7L4 20l1.2-4.4A8 8 0 1 1 21 12z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
    note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    cloud: '<path d="M7 18a5 5 0 0 1-.6-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z"/>',
    back: '<path d="M15 18l-6-6 6-6"/>',
    gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8S10 3 7.5 4.5 9 8 12 8zm0 0s2-5 4.5-3.5S15 8 12 8z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    file: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
    brain: '<circle cx="12" cy="12" r="2.6"/><circle cx="4.5" cy="5.5" r="2"/><circle cx="19.5" cy="6" r="2"/><circle cx="5.5" cy="19" r="2"/><circle cx="18.5" cy="18.5" r="2"/><path d="m10 10.3-4-3.5M14.1 10.6l3.8-3.2M10.2 14l-3.4 3.6M14 14l3 3"/>',
    list: '<path d="M9 6h12M9 12h12M9 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01" stroke-width="3"/>',
    link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
    expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16"/><path d="M20 21v-5h-5"/>',
  };
  const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

  /* ================= Bausteine ================= */
  const empty = msg => `<div class="empty">${esc(msg)}</div>`;
  // Kein Kunden- und kein Mitarbeitsinteresse an dieser Person (gilt nur für sie selbst, nicht für ihre Verbindungen/Empfehlungen)
  const KEIN = { fremdkunde: 'Kunde bei anderem Berater', dvag: 'Mitarbeiter/in der DVAG', sonstiges: 'anderer Grund' };
  const keinText = c => c.keinInteresse ? 'Kein Interesse' + (c.keinInteresse !== 'sonstiges' && KEIN[c.keinInteresse] ? ' · ' + KEIN[c.keinInteresse] : '') : '';
  const keinBadge = c => c.keinInteresse ? `<span class="badge b-kein" title="Weder Kunden- noch Mitarbeitsinteresse – Verbindungen über diese Person bleiben interessant">${esc(keinText(c))}</span>` : '';
  const statusBadge = c => (STATUS[c.status] ? `<span class="badge ${STATUS[c.status].cls}">${STATUS[c.status].label}</span>` : '') + keinBadge(c);
  const stageBadge = c => c.stage && STAGE[c.stage] ? `<span class="badge b-stage">${STAGE[c.stage].label}</span>` : '';

  function dueBadge(t) {
    if (t.done) return `<span class="due">erledigt${t.doneAt ? ' ' + fmtDate(isoOf(new Date(t.doneAt))) : ''}</span>`;
    if (!t.due) return '<span class="due">ohne Datum</span>';
    const today = todayISO();
    if (t.due < today) return `<span class="due due-over">${icon('clock')} überfällig · ${fmtDate(t.due)}</span>`;
    if (t.due === today) return `<span class="due due-today">${icon('clock')} heute</span>`;
    if (t.due === addDays(today, 1)) return '<span class="due">morgen</span>';
    return `<span class="due">${fmtDate(t.due)}</span>`;
  }

  function taskRow(t, showContact) {
    const c = t.contactId && Store.get('contacts', t.contactId);
    return `<div class="item task ${t.done ? 'done' : ''}" data-action="edit-task" data-id="${t.id}">
      <button type="button" class="check ${t.done ? 'on' : ''}" data-action="toggle-task" data-id="${t.id}" aria-label="${t.done ? 'Wieder öffnen' : 'Erledigt'}">${t.done ? icon('checkmark') : ''}</button>
      <div class="item-main">
        <div class="item-title">${t.prio === 'hoch' ? '<span class="prio" title="Hohe Priorität">!</span>' : ''}${esc(t.title)}</div>
        <div class="item-sub">${dueBadge(t)}${showContact && c ? ` · <a href="#/kontakt/${c.id}">${esc(fullName(c))}</a>` : ''}</div>
      </div>
      ${t.kind === 'geburtstag' && !t.done && c && c.telefon ? `<div class="item-end row-end"><a class="icon-btn" href="https://wa.me/${esc(waNumber(c.telefon))}" target="_blank" rel="noopener" aria-label="WhatsApp">${icon('message')}</a><a class="icon-btn" href="tel:${esc(telHref(c.telefon))}" aria-label="Anrufen">${icon('phone')}</a></div>` : ''}
    </div>`;
  }

  function activityRow(a, showContact) {
    const c = showContact && Store.get('contacts', a.contactId);
    const t = ACT[a.type] || ACT.notiz;
    return `<div class="item act" data-action="edit-activity" data-id="${a.id}">
      <div class="act-ic act-${esc(a.type)}">${icon(t.icon)}</div>
      <div class="item-main">
        <div class="item-title">${esc(t.label)}${c ? ` · <a href="#/kontakt/${c.id}">${esc(fullName(c))}</a>` : ''}<span class="item-date">${esc(fmtDT(a.date))}</span></div>
        ${a.text ? `<div class="item-text ${showContact ? 'clamp' : ''}">${esc(a.text)}</div>` : ''}
      </div>
    </div>`;
  }

  function contactRow(c) {
    return `<div class="item" data-action="open-contact" data-id="${c.id}">
      ${avatar(c)}
      <div class="item-main">
        <div class="item-title">${esc(fullName(c))}</div>
        <div class="item-sub">${esc([c.firma && (c.vorname || c.nachname) ? c.firma : '', c.ort, c.telefon].filter(Boolean).join(' · ')) || '&nbsp;'}</div>
      </div>
      <div class="item-end row-end">
        ${stageBadge(c)}${statusBadge(c)}
        ${c.telefon ? `<a class="icon-btn" href="tel:${esc(telHref(c.telefon))}" aria-label="Anrufen">${icon('phone')}</a>` : ''}
      </div>
    </div>`;
  }

  /* ---------- Formularfelder ---------- */
  function field(label, name, value = '', o = {}) {
    return `<label class="field ${o.full ? 'full' : ''}"><span>${esc(label)}${o.required ? ' *' : ''}</span>
      <input type="${o.type || 'text'}" name="${name}" value="${esc(value)}" ${o.required ? 'required' : ''} ${o.attrs || ''}></label>`;
  }
  function selectField(label, name, options, value = '', o = {}) {
    return `<label class="field ${o.full ? 'full' : ''}"><span>${esc(label)}${o.required ? ' *' : ''}</span>
      <select name="${name}" ${o.required ? 'required' : ''} ${o.attrs || ''}>${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  }
  function areaField(label, name, value = '', o = {}) {
    return `<label class="field ${o.full ? 'full' : ''}"><span>${esc(label)}</span>
      <textarea name="${name}" rows="${o.rows || 4}" ${o.attrs || ''}>${esc(value)}</textarea></label>`;
  }
  const opts = (arr, emptyLabel) => [...(emptyLabel !== undefined ? [['', emptyLabel]] : []), ...arr.map(x => [x, x])];
  const stageOptions = () => [['', '– nicht in der Pipeline –'], ...STAGES.map(s => [s.id, s.label])];
  const contactOptions = () => [['', '– Kontakt wählen –'], ...Store.all('contacts').sort((a, b) => sortName(a).localeCompare(sortName(b), 'de')).map(c => [c.id, fullName(c) + (c.ort ? ` (${c.ort})` : '')])];

  /* ================= Modal & Toast ================= */
  const modalRoot = () => $('#modalRoot');
  function openModal({ title, body, submitLabel = 'Speichern', onSubmit, extra = '', wide = false, closeLabel = 'Abbrechen' }) {
    modalRoot().innerHTML = `<div class="modal-backdrop"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <form class="modal-form">
        <div class="modal-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Schließen">✕</button></div>
        <div class="modal-body">${body}</div>
        ${onSubmit || extra ? `<div class="modal-foot">${extra}<span class="spacer"></span><button type="button" class="btn" data-close>${esc(closeLabel)}</button>${onSubmit ? `<button type="submit" class="btn btn-primary">${esc(submitLabel)}</button>` : ''}</div>` : ''}
      </form></div></div>`;
    document.body.classList.add('modal-open');
    const form = $('form', modalRoot());
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!onSubmit) return;
      const d = {};
      for (const [k, v] of new FormData(form)) d[k] = typeof v === 'string' ? v.trim() : v;
      if (onSubmit(d, form) !== false) closeModal();
    });
    $$('[data-close]', modalRoot()).forEach(b => b.addEventListener('click', closeModal));
    const first = $('input:not([type=hidden]), select, textarea', form);
    if (first && window.matchMedia('(min-width: 861px)').matches) first.focus();
  }
  function closeModal() { modalRoot().innerHTML = ''; document.body.classList.remove('modal-open'); if (renderPending) { renderPending = false; render(); } }
  const modalOpen = () => !!modalRoot().firstChild;

  let toastT;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2800);
  }

  /* ================= Formulare ================= */
  function contactForm(c = {}) {
    const isNew = !c.id;
    const v = { status: 'lead', stage: isNew ? 'neu' : '', ...c };
    openModal({
      title: isNew ? 'Neuer Kontakt' : 'Kontakt bearbeiten', wide: true,
      body: `<div class="form-grid">
        <h3 class="full">Person</h3>
        ${selectField('Anrede', 'anrede', opts(['Herr', 'Frau', 'Divers'], '–'), v.anrede)}
        ${field('Geburtsdatum', 'geburtsdatum', v.geburtsdatum, { type: 'date' })}
        ${field('Vorname', 'vorname', v.vorname, { attrs: 'autocomplete="off"' })}
        ${field('Nachname', 'nachname', v.nachname, { attrs: 'autocomplete="off"' })}
        ${field('Firma', 'firma', v.firma, { full: true })}
        <h3 class="full">Kontaktdaten</h3>
        ${field('Telefon / Mobil', 'telefon', v.telefon, { type: 'tel' })}
        ${field('E-Mail', 'email', v.email, { type: 'email' })}
        ${field('Straße & Nr.', 'strasse', v.strasse, { full: true })}
        ${field('PLZ', 'plz', v.plz, { attrs: 'inputmode="numeric"' })}
        ${field('Ort', 'ort', v.ort)}
        <h3 class="full">Beratung</h3>
        ${selectField('Status', 'status', Object.entries(STATUS).map(([k, s]) => [k, s.label]), v.status)}
        ${selectField('Pipeline-Phase', 'stage', stageOptions(), v.stage)}
        ${selectField('Interesse an der Person', 'keinInteresse', [['', 'Offen – Kunde oder Mitarbeit möglich'], ['fremdkunde', 'Kein Interesse – Kunde bei anderem Berater'], ['dvag', 'Kein Interesse – Mitarbeiter/in der DVAG'], ['sonstiges', 'Kein Interesse – anderer Grund']], v.keinInteresse || '', { full: true })}
        <p class="full muted small form-note">„Kein Interesse“ gilt nur für diese Person: Sie verschwindet aus Pipeline und „Fehlende Daten“. Empfehlungen und Verbindungen über sie bleiben interessant.</p>
        ${selectField('Kennengelernt über', 'ueberId', [['', `Direkt (${meName()})`], ...contactOptions().slice(1).filter(o => o[0] !== c.id)], v.ueberId ?? legacyVia(v))}
        ${famRelOf(c.id, v.ueberId) ? `<div class="field"><label>Verhältnis</label><div class="hint-inline">${esc(famRelLabel(c))} <span class="muted">(änderbar unter Beziehungen)</span></div></div>`
          : selectField('Verhältnis', 'ueberArt', [['', 'Empfehlung'], ['partner', 'Partner/in (gemeinsamer Haushalt)'], ['kind', 'Kind (bis 18 keine Empfehlung)']], '')}
        ${selectField('Quelle', 'quelle', opts(QUELLEN, '–'), v.quelle)}
        ${field('Potenzial (€)', 'potenzial', v.potenzial, { type: 'number', attrs: 'step="any" min="0" inputmode="decimal"' })}
        ${field('Tags (mit Komma trennen)', 'tags', (v.tags || []).join(', '), { attrs: 'placeholder="z. B. Selbstständig, Hauskauf"' })}
        <h3 class="full">Persönliches</h3>
        ${field('Beruf', 'beruf', v.beruf)}
        ${field('Arbeitgeber', 'arbeitgeber', v.arbeitgeber)}
        ${selectField('Familienstand', 'familienstand', opts(FAMILIE, '–'), v.familienstand)}
        ${field('Kinder', 'kinder', v.kinder, { type: 'number', attrs: 'min="0" inputmode="numeric"' })}
        ${field('Gruppen (mit Komma trennen) – alle mit derselben Gruppe sind verknüpft', 'interessen', Net.list(v.interessen).join(', '), { full: true, attrs: 'placeholder="z. B. Tennis, TSV Dachau, BNI, Golf"' })}
        ${areaField('Notizen', 'notizen', v.notizen, { full: true, rows: 4, attrs: 'placeholder="Ziele, Wünsche, Hobbys, Besonderheiten …"' })}
      </div>`,
      extra: isNew ? '' : `<button type="button" class="btn btn-danger-ghost" data-action="delete-contact" data-id="${c.id}">${icon('trash')} Löschen</button>`,
      onSubmit: d => {
        if (!d.vorname && !d.nachname && !d.firma) { alert('Bitte mindestens Vorname, Nachname oder Firma angeben.'); return false; }
        const obj = { ...d, tags: Net.list(d.tags), interessen: Net.list(d.interessen), potenzial: num(d.potenzial), kinder: num(d.kinder) };
        const art = obj.ueberId ? obj.ueberArt : '';
        delete obj.ueberArt;
        if (art && (!obj.quelle || obj.quelle === 'Empfehlung')) obj.quelle = 'Familie / Freunde';
        if (obj.ueberId && !obj.quelle) obj.quelle = 'Empfehlung';
        if (obj.keinInteresse === 'dvag' && !obj.arbeitgeber) obj.arbeitgeber = 'DVAG'; // Kollegen werden darüber verknüpft
        if (!isNew) obj.id = c.id;
        if (isNew || obj.stage !== c.stage) obj.stageChangedAt = Date.now();
        const saved = Store.upsert('contacts', obj);
        // Familie im Haushalt: Beziehung gleich mit anlegen (Partner/in bzw. Elternteil → Kind)
        if (art && !famRelOf(saved.id, obj.ueberId)) Store.upsert('relations', Net.makeRel(obj.ueberId, saved.id, art));
        toast(isNew ? 'Kontakt angelegt' : 'Gespeichert');
        if (isNew && current.view === 'brain') { brainSel = saved.id; setTimeout(() => brainFocus(saved.id), 500); }
        else if (isNew && !(current.view === 'pipeline' && current.id === 'empfehlungen')) location.hash = '#/kontakt/' + saved.id;
      },
    });
  }

  function activityForm(a = {}) {
    const isNew = !a.id;
    const c = a.contactId && Store.get('contacts', a.contactId);
    const showStage = isNew && c && (c.stage || c.status === 'lead' || c.status === 'interessent');
    openModal({
      title: isNew ? 'Neuer Eintrag' : 'Eintrag bearbeiten',
      body: `<div class="form-grid">
        ${c ? `<input type="hidden" name="contactId" value="${esc(c.id)}"><div class="full muted">Kontakt: <strong>${esc(fullName(c))}</strong></div>`
          : selectField('Kontakt', 'contactId', contactOptions(), a.contactId, { full: true, required: true })}
        ${selectField('Art', 'type', Object.entries(ACT).map(([k, t]) => [k, t.label]), a.type || 'anruf')}
        ${field('Datum & Uhrzeit', 'date', a.date || nowLocal(), { type: 'datetime-local', required: true })}
        ${areaField('Inhalt / Gesprächsnotiz', 'text', a.text, { full: true, rows: 6, attrs: 'placeholder="Was wurde besprochen? Ziele, Wünsche, Einwände, nächste Schritte …"' })}
        ${isNew ? `<h3 class="full">Nächster Schritt (optional)</h3>
          ${field('Wiedervorlage am', 'wvDate', '', { type: 'date' })}
          ${field('Aufgabe dazu', 'wvTitle', '', { attrs: 'placeholder="z. B. Angebot nachfassen"' })}
          ${showStage ? selectField('Pipeline-Phase', 'stage', stageOptions(), c.stage || 'neu', { full: true }) : ''}` : ''}
      </div>`,
      extra: isNew ? '' : `<button type="button" class="btn btn-danger-ghost" data-action="delete-activity" data-id="${a.id}">${icon('trash')} Löschen</button>`,
      onSubmit: d => {
        if (!d.contactId) { alert('Bitte einen Kontakt wählen.'); return false; }
        const person = Store.get('contacts', d.contactId);
        Store.batch(() => {
          Store.upsert('activities', { ...(isNew ? {} : { id: a.id }), contactId: d.contactId, type: d.type, date: d.date, text: d.text });
          if (d.wvDate) Store.upsert('tasks', { title: d.wvTitle || `Wiedervorlage: ${fullName(person)}`, due: d.wvDate, contactId: d.contactId, prio: 'normal', done: false });
          if (d.stage !== undefined) setStage(d.contactId, d.stage);
        });
        toast(d.wvDate ? 'Eintrag & Wiedervorlage gespeichert' : 'Eintrag gespeichert');
      },
    });
  }

  /* ---------- Termine (Aktivität vom Typ "termin" mit Uhrzeit, Ende, Thema, Ort) ---------- */
  const THEMEN = ['Erstgespräch', 'Analysegespräch', 'Beratung / Konzept', 'Abschlusstermin', 'Jahresgespräch', 'Service-Termin', 'Netzwerk-Treffen'];
  const ORTE = ['Büro', 'Online (Video)', 'Telefon', 'Beim Kunden'];
  const isTermin = a => a.type === 'termin';
  const tDay = a => (a.date || '').slice(0, 10);
  const tTime = a => ((a.date || '').length > 10 ? a.date.slice(11, 16) : '');
  const tRange = a => tTime(a) ? tTime(a) + (a.ende ? '–' + a.ende : '') : 'ganztägig';
  const tTitle = a => a.titel || 'Termin';
  const isPast = a => (a.date || '') < nowLocal();
  const upcomingTermine = cid => Store.all('activities').filter(a => isTermin(a) && tDay(a) >= todayISO() && (!cid || a.contactId === cid))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const plusHour = t => { if (!/^\d\d:\d\d$/.test(t || '')) return ''; const [h, m] = t.split(':').map(Number); return `${pad(Math.min(23, h + 1))}:${pad(m)}`; };
  const fmtDayLong = iso => new Date(iso + 'T12:00').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

  function terminRow(a, showContact = true) {
    const c = a.contactId && Store.get('contacts', a.contactId);
    const past = isPast(a) && tDay(a) < todayISO();
    return `<div class="item termin ${past ? 'past' : ''}" data-action="edit-termin" data-id="${a.id}">
      <div class="t-time"><strong>${esc(tTime(a) || '—')}</strong>${a.ende ? `<small>${esc(a.ende)}</small>` : ''}</div>
      <div class="item-main">
        <div class="item-title">${esc(tTitle(a))}${showContact && c ? ` · <a href="#/kontakt/${c.id}">${esc(fullName(c))}</a>` : ''}</div>
        <div class="item-sub">${[a.ort ? esc(a.ort) : '', a.text ? esc(a.text.slice(0, 80)) : ''].filter(Boolean).join(' · ') || '&nbsp;'}</div>
      </div>
      ${c && c.telefon ? `<div class="item-end row-end"><a class="icon-btn" href="tel:${esc(telHref(c.telefon))}" aria-label="Anrufen">${icon('phone')}</a></div>` : ''}
    </div>`;
  }
  // Termine nach Tagen gruppiert
  function terminList(list, showContact = true) {
    const days = [...new Set(list.map(tDay))];
    return days.map(d => `<div class="t-day"><div class="t-day-head">${d === todayISO() ? 'Heute' : d === addDays(todayISO(), 1) ? 'Morgen' : ''} <span>${esc(fmtDayLong(d))}</span></div>
      <div class="list">${list.filter(a => tDay(a) === d).map(a => terminRow(a, showContact)).join('')}</div></div>`).join('');
  }

  function terminForm(a = {}) {
    const isNew = !a.id;
    const day = tDay(a) || todayISO(), start = tTime(a) || (isNew ? '10:00' : '');
    openModal({
      title: isNew ? 'Neuer Termin' : 'Termin bearbeiten',
      body: `<div class="form-grid">
        ${selectField('Kontakt', 'contactId', [['', '– ohne Kontakt –'], ...contactOptions().slice(1)], a.contactId || '', { full: true })}
        ${field('Thema', 'titel', a.titel, { full: true, attrs: 'list="dlThemen" placeholder="z. B. Analysegespräch"' })}
        ${field('Datum', 'tag', day, { type: 'date', required: true })}
        <div class="field t-times"><label>Uhrzeit</label><div class="t-times-row"><input type="time" name="beginn" value="${esc(start)}"><span>bis</span><input type="time" name="ende" value="${esc(a.ende || (isNew ? plusHour(start) : ''))}"></div></div>
        ${field('Ort', 'ort', a.ort, { full: true, attrs: 'list="dlOrte" placeholder="Büro, Online, Telefon, Adresse …"' })}
        ${areaField('Notiz / Vorbereitung', 'text', a.text, { full: true, rows: 4, attrs: 'placeholder="Was soll besprochen werden? Unterlagen mitbringen …"' })}
        ${isNew ? `<label class="ai-check full"><input type="checkbox" name="stageTermin" checked> <span>Kontakt in der Pipeline auf „Termin vereinbart“ setzen (wenn er noch davor steht)</span></label>` : ''}
        <datalist id="dlThemen">${THEMEN.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
        <datalist id="dlOrte">${ORTE.map(t => `<option value="${esc(t)}">`).join('')}</datalist>
      </div>`,
      extra: isNew ? '' : `<button type="button" class="btn btn-danger-ghost" data-action="delete-activity" data-id="${a.id}">${icon('trash')} Löschen</button>`,
      onSubmit: d => {
        if (!d.tag) { alert('Bitte ein Datum wählen.'); return false; }
        if (d.beginn && d.ende && d.ende < d.beginn) { alert('Das Ende liegt vor dem Beginn.'); return false; }
        const obj = { ...(isNew ? {} : { id: a.id }), type: 'termin', contactId: d.contactId || '', titel: d.titel, ort: d.ort, text: d.text,
          date: d.beginn ? `${d.tag}T${d.beginn}` : d.tag, ende: d.beginn ? d.ende : '' };
        Store.batch(() => {
          Store.upsert('activities', obj);
          const c = d.contactId && Store.get('contacts', d.contactId);
          if (isNew && d.stageTermin && c && c.status !== 'kunde' && c.status !== 'inaktiv' && ['', 'neu', 'kontakt'].includes(c.stage || '') && d.tag >= todayISO()) setStage(c.id, 'termin');
        });
        cal.day = d.tag; cal.month = d.tag.slice(0, 7);
        toast(`Termin gespeichert · ${fmtDate(d.tag)}${d.beginn ? ', ' + d.beginn + ' Uhr' : ''}`);
      },
    });
  }

  function taskForm(t = {}) {
    const isNew = !t.id;
    openModal({
      title: isNew ? 'Neue Aufgabe' : 'Aufgabe bearbeiten',
      body: `<div class="form-grid">
        ${field('Aufgabe', 'title', t.title, { full: true, required: true, attrs: 'placeholder="z. B. Unterlagen anfordern"' })}
        ${field('Fällig am', 'due', t.due ?? (isNew ? todayISO() : ''), { type: 'date' })}
        ${selectField('Priorität', 'prio', [['normal', 'Normal'], ['hoch', 'Hoch']], t.prio || 'normal')}
        ${selectField('Kontakt (optional)', 'contactId', [['', '– kein Kontakt –'], ...contactOptions().slice(1)], t.contactId, { full: true })}
        ${areaField('Notiz', 'notiz', t.notiz, { full: true, rows: 3 })}
      </div>`,
      extra: isNew ? '' : `<button type="button" class="btn btn-danger-ghost" data-action="delete-task" data-id="${t.id}">${icon('trash')} Löschen</button>`,
      onSubmit: d => {
        Store.upsert('tasks', { ...(isNew ? { done: false } : { id: t.id }), ...d });
        toast('Aufgabe gespeichert');
      },
    });
  }

  /* ---------- Allgemeine Helfer ---------- */
  const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
  const addMonths = (iso, m) => { const d = new Date(iso + 'T12:00'), day = d.getDate(); d.setMonth(d.getMonth() + m); if (d.getDate() < day) d.setDate(0); return isoOf(d); };

  /* ================= Automatische Aufgaben ================= */
  // Geburtstagswünsche (am Geburtstag) und jährlicher Folgetermin (11 Monate nach dem letzten Termin, an einem Dienstag).
  // Feste IDs verhindern Doppelte zwischen Geräten; gelöschte Aufgaben werden nicht neu angelegt.
  const AUTO_DEFAULT = { geburtstag: true, folge: true, folgeTag: 2, folgeMonate: 11 };
  const autoCfg = () => ({ ...AUTO_DEFAULT, ...((Store.get('profile', 'me') || {}).autoTermine || {}) });
  const AUTO_VORLAUF = 30; // Tage im Voraus anlegen
  const nextWeekday = (iso, wd) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + ((Number(wd) - d.getDay() + 7) % 7)); return isoOf(d); };
  const isAutoTask = t => t.kind === 'geburtstag' || t.kind === 'folgetermin' || t.kind === 'volljaehrig';
  // Ausgangspunkt für den Folgetermin: letzter Termin bzw. erledigter Folgetermin;
  // sonst ein schon geplanter offener Folgetermin (bleibt, wie er ist), sonst das Anlagedatum des Kunden
  function folgeBase(cid, tasks) {
    let base = '';
    for (const a of Store.all('activities')) if (a.contactId === cid && a.type === 'termin' && (a.date || '').slice(0, 10) > base) base = a.date.slice(0, 10);
    for (const t of tasks) if (t.contactId === cid && t.kind === 'folgetermin' && t.done && t.doneAt) { const d = isoOf(new Date(t.doneAt)); if (d > base) base = d; }
    if (base) return base;
    const open = tasks.find(t => t.contactId === cid && t.kind === 'folgetermin' && !t.done && /^fu-.+-\d{4}-\d{2}-\d{2}$/.test(t.id));
    if (open) return open.id.slice(-10);
    const c = Store.get('contacts', cid);
    return c && c.createdAt ? isoOf(new Date(c.createdAt)) : '';
  }
  function syncAutoTasks() {
    const cfg = autoCfg(), today = todayISO(), horizon = addDays(today, AUTO_VORLAUF);
    const tasks = Store.all('tasks'), byId = new Map(tasks.map(t => [t.id, t])), keep = new Set();
    const rels = Net.activeRels();
    let changed = 0;
    const ensure = (id, obj, onCreate = {}) => {
      keep.add(id);
      const ex = byId.get(id);
      if (!ex) { if (!Store.wasDeleted(id)) { Store.upsert('tasks', { id, ...obj, ...onCreate, prio: 'normal', done: false }); changed++; } return; }
      if (!ex.done && Object.keys(obj).some(k => ex[k] !== obj[k])) { Store.upsert('tasks', { id, ...obj }); changed++; }
    };
    Store.batch(() => {
      for (const c of Store.all('contacts')) {
        if (cfg.geburtstag) {
          const nb = nextBirthday(c.geburtsdatum);
          if (nb && nb.date <= horizon) ensure(`gb-${c.id}-${nb.date.slice(0, 4)}`, { kind: 'geburtstag', contactId: c.id, due: nb.date, title: `🎂 Geburtstagswünsche: ${fullName(c)} (wird ${nb.age})` });
          // Kind aus einer Kundenfamilie wird 18 → ab jetzt eigenständig interessant
          if (nb && nb.age === Net.VOLLJAEHRIG && nb.date <= horizon && rels.some(r => r.type === 'eltern' && r.b === c.id))
            ensure(`u18-${c.id}`, { kind: 'volljaehrig', contactId: c.id, due: nb.date, title: `${fullName(c)} wird 18 – jetzt eigenständig: eigene Beratung anbieten` });
        }
        if (cfg.folge && c.status === 'kunde') {
          const base = folgeBase(c.id, tasks);
          if (base && base <= today) {
            const target = addMonths(base, Number(cfg.folgeMonate) || 11);
            if (target <= horizon) ensure(`fu-${c.id}-${base}`, { kind: 'folgetermin', contactId: c.id, title: `Folgetermin vereinbaren: ${fullName(c)} (Jahresgespräch)` },
              { due: nextWeekday(target > today ? target : today, cfg.folgeTag) });
          }
        }
      }
      // Überholte offene Auto-Aufgaben entfernen (Geburtsdatum geändert, neuer Termin, Funktion ausgeschaltet, Geburtstag länger vorbei)
      for (const t of tasks) {
        if (t.done || !isAutoTask(t) || keep.has(t.id)) continue;
        if (t.kind === 'geburtstag' && cfg.geburtstag && t.due < today && t.due >= addDays(today, -7)) continue; // verpasste Wünsche noch eine Woche zeigen
        if (t.kind === 'volljaehrig' && cfg.geburtstag && t.due < today) continue; // bleibt, bis du sie abhakst
        Store.remove('tasks', t.id); changed++;
      }
    });
    return changed;
  }
  let autoTimer = null, autoDay = '';
  const scheduleAuto = () => { clearTimeout(autoTimer); autoTimer = setTimeout(() => { autoDay = todayISO(); runMigrations(); syncAutoTasks(); }, 80); };

  /* ---------- Einmalige Bereinigungen (laufen pro Datenbestand genau einmal, Kennzeichen wird mit synchronisiert) ---------- */
  // 2026-11-27: Gruppen „Fußball“ und „Garten“ entfernen – aus der Schlagwortliste und bei allen Kontakten.
  // Die entfernten Einträge werden in profile.me.migrBackup gesichert.
  const MIGR_RM = { id: 'rm-fussball-garten-1', namen: ['Fußball', 'Garten'], woerter: ['Fußball', 'Fussball', 'Fußballverein', 'Garten', 'Gartenarbeit'] };
  function runMigrations() {
    const me = Store.get('profile', 'me');
    const st = Store.status().state, cfg = Store.config();
    if (!me || (cfg.connected && st !== 'ok')) return;            // erst mit geladenen Daten, nie während einer Synchronisierung
    if ((me.migrationen || []).includes(MIGR_RM.id)) return;
    const del = new Set(MIGR_RM.namen.map(Net.norm));
    const sw = { ...(me.schlagworte || {}) };
    const words = new Set(MIGR_RM.woerter.map(Net.norm));
    const raw = (sw.interessen || '').trim();
    if (raw) {
      const lines = raw.split('\n');
      lines.filter(l => del.has(Net.norm(kwLineName(l)))).forEach(l => kwLineWords(l).forEach(w => words.add(kwN(w))));
      sw.interessen = lines.filter(l => !del.has(Net.norm(kwLineName(l)))).join('\n');
    }
    const backup = {};
    Store.batch(() => {
      for (const c of Store.all('contacts')) {
        const list = Net.list(c.interessen), keep = list.filter(g => !words.has(Net.norm(g)));
        if (keep.length !== list.length) { backup[c.id] = list.filter(g => words.has(Net.norm(g))); Store.upsert('contacts', { id: c.id, interessen: keep }); }
      }
      const ki = kwKI();
      Store.upsert('profile', { ...me, schlagworte: sw, migrationen: [...(me.migrationen || []), MIGR_RM.id],
        migrBackup: { ...(me.migrBackup || {}), [MIGR_RM.id]: backup },
        kwGesperrt: [...new Set([...(me.kwGesperrt || []), ...words])],          // KI legt sie nicht wieder an
        kwKI: { ...ki, skip: [...new Set([...ki.skip, ...words])] } });
    });
    const n = Object.keys(backup).length;
    if (n || raw) toast(`„Fußball“ und „Garten“ entfernt${n ? ` · bei ${n} Kontakt${n > 1 ? 'en' : ''}` : ''}`);
  }

  /* ================= Beziehungen / Brain-Bausteine ================= */
  const meName = () => (Store.get('profile', 'me') || {}).name || 'Ich';
  const nameById = id => id === 'me' ? meName() : (Store.get('contacts', id) ? fullName(Store.get('contacts', id)) : '(gelöscht)');
  // Alte Freitext-Angabe "Empfohlen von" einem vorhandenen Kontakt zuordnen
  function legacyVia(c) {
    if (!c.empfohlenVon) return '';
    const n = Net.norm(c.empfohlenVon);
    const hit = Store.all('contacts').find(o => o.id !== c.id && Net.norm(fullName(o)) === n);
    return hit ? hit.id : '';
  }
  const personOptions = exclude => [['', '– Person wählen –'], ...(exclude !== 'me' ? [['me', `${meName()} (ich)`]] : []),
    ...contactOptions().slice(1).filter(o => o[0] !== exclude)];
  const relColor = r => Net.EDGE_COLOR[Net.groupOf(r)];
  // Familien-Beziehung zwischen Kontakt und seinem "Kennengelernt über" (unabhängig vom Alter): 'partner' | 'kind' | ''
  function famRelOf(cid, via) {
    if (!cid || !via) return '';
    const r = Net.activeRels().find(r => (r.type === 'partner' && !r.getrennt && ((r.a === cid && r.b === via) || (r.b === cid && r.a === via))) || (r.type === 'eltern' && r.a === via && r.b === cid));
    return r ? (r.type === 'partner' ? 'partner' : 'kind') : '';
  }
  // Wie wird die Verbindung zum Empfehlungsgeber angezeigt?
  function famRelLabel(c) {
    const f = famRelOf(c.id, c.ueberId);
    if (f === 'partner') return 'Partner/in – Familie, keine Empfehlung';
    if (f === 'kind') {
      const age = Net.ageOf(c.geburtsdatum);
      if (age === null) return 'Kind – Familie, keine Empfehlung (Geburtsdatum fehlt)';
      return age < Net.VOLLJAEHRIG ? `Kind (${age}) – bis 18 keine Empfehlung` : `Kind (${age}) – volljährig, zählt als Empfehlung`;
    }
    return 'Empfehlung';
  }
  const dotFor = id => { if (id === 'me') return '#a882ff'; const c = Store.get('contacts', id) || {}; return Net.STATUS_COLOR[c.keinInteresse ? 'kein' : c.status] || '#9ca3af'; };

  function suggestionsFor(id) { return Net.suggestions().filter(s => s.a === id || s.b === id); }

  // Verbindungen einer Person – genutzt in Kontakt-Detail (mode "detail") und Brain-Panel (mode "brain")
  function relationsBlock(id, mode) {
    const go = mode === 'brain' ? 'brain-focus' : 'open-contact';
    const c = id === 'me' ? null : Store.get('contacts', id);
    const via = c && c.ueberId && Store.get('contacts', c.ueberId);
    const rels = Net.relsOf(id);
    const rl = Net.activeRels();
    const kids = Store.all('contacts').filter(o => (id === 'me' ? false : o.ueberId === id && Net.isReferral(o, rl)));
    const sugg = id === 'me' ? [] : suggestionsFor(id).slice(0, 5);
    const person = (pid, sub, extra = '') => `<div class="rel" data-action="${pid === 'me' && go === 'open-contact' ? 'edit-me' : go}" data-id="${esc(pid)}">
        <span class="rel-dot" style="background:${dotFor(pid)}"></span><span class="rel-name">${esc(nameById(pid))}</span><small>${esc(sub)}</small>${extra}</div>`;
    let h = '';
    if (c) h += `<div class="rel-sec"><h4>Kennengelernt über</h4>${via ? person(via.id, Net.isReferral(c, rl) ? 'Empfehlung' : 'Familie · ' + Net.household(c, c.ueberId, rl).label) : person('me', 'direkt')}</div>`;
    h += `<div class="rel-sec"><h4>Beziehungen${rels.length ? ` <span>${rels.length}</span>` : ''}</h4>
      ${rels.length ? rels.map(r => {
        const o = Net.other(r, id);
        return `<div class="rel" data-action="${go}" data-id="${esc(o)}"><span class="rel-dot" style="background:${dotFor(o)}"></span><span class="rel-name">${esc(nameById(o))}</span>
          <small style="color:${relColor(r)}">${esc(Net.label(r, id))}</small>
          <button type="button" class="icon-btn mini" data-action="edit-relation" data-id="${r.id}|${esc(id)}" aria-label="Beziehung bearbeiten">${icon('edit')}</button></div>`;
      }).join('') : '<div class="rel-empty">Noch keine Beziehungen erfasst.</div>'}
      <button type="button" class="btn btn-sm rel-add" data-action="new-relation" data-id="${esc(id)}">${icon('link')} Verbindung hinzufügen</button></div>`;
    const kin = id === 'me' ? [] : Net.kinOf(id, rl);
    const hiddenKin = id === 'me' ? 0 : Store.all('relations').filter(r => r.type === 'ignore' && r.kin && (r.a === id || r.b === id)).length;
    if (kin.length || hiddenKin) h += `<div class="rel-sec"><h4>Weitere Familie <span>${kin.length}</span></h4>
      ${kin.map(k => `<div class="rel" data-action="${go}" data-id="${esc(k.id)}"><span class="rel-dot" style="background:${dotFor(k.id)}"></span><span class="rel-name">${esc(nameById(k.id))}</span>
        <small style="color:${Net.EDGE_COLOR.fam}" title="${k.via ? 'über ' + esc(nameById(k.via)) : ''}">${esc(k.label)}</small>
        <button type="button" class="icon-btn mini" data-action="kin-hide" data-id="${esc(id)}|${esc(k.id)}" aria-label="Keine Familienverbindung" title="Keine Familienverbindung – ausblenden">${icon('x')}</button></div>`).join('')}
      <div class="rel-empty">Abgeleitet aus den Familien-Beziehungen – das CRM nimmt an, dass ihr euch kennt. Passt etwas nicht: × blendet die Person aus; bei Trennung die Partner-Verbindung auf „Getrennt“ stellen.
        ${hiddenKin ? `<br>${hiddenKin} ausgeblendet · <button type="button" class="link-btn" data-action="kin-show" data-id="${esc(id)}">wieder einblenden</button>` : ''}</div></div>`;
    // Gruppen (Feld „Gruppen“): alle mit derselben Gruppe sind miteinander verknüpft
    const myGroups = id === 'me' ? [] : Net.groupsOf(id);
    if (myGroups.length) h += `<div class="rel-sec"><h4>${icon('users')} Gruppen <span>${myGroups.length}</span></h4>
      ${myGroups.map(g => `<div class="fg-box"><div class="fg-name" ${g.members.length ? `data-action="gr-open" data-id="${esc(Net.norm(g.name))}"` : ''}>${esc(g.name)} <small>${g.members.length ? `${g.members.length + 1} Personen` : 'noch niemand sonst'}</small></div>
        ${g.members.length ? `<div class="fg-members">${g.members.map(m => `<span class="fg-chip" data-action="${go}" data-id="${esc(m)}"><i style="background:${dotFor(m)}"></i>${esc(nameById(m))}</span>`).join('')}</div>` : ''}</div>`).join('')}</div>`;
    if (kids.length) h += `<div class="rel-sec"><h4>Hat empfohlen <span>${kids.length}</span></h4>${kids.map(k => person(k.id, STATUS[k.status]?.label || '')).join('')}</div>`;
    if (sugg.length) h += `<div class="rel-sec"><h4>${icon('spark')} Mögliche Verbindungen</h4>${sugg.map(s => suggestionHtml(s, id)).join('')}</div>`;
    return h;
  }

  function suggestionHtml(s, viewer) {
    const names = viewer ? esc(nameById(viewer === s.a ? s.b : s.a)) : `${esc(nameById(s.a))} <span class="muted">↔</span> ${esc(nameById(s.b))}`;
    return `<div class="sugg">
      <div class="sugg-main"><div class="sugg-title">${names}<span class="sugg-score">${Math.round(s.score * 100)} %</span></div>
        <div class="sugg-why">${s.reasons.map(esc).join(' · ')}</div></div>
      <div class="sugg-act"><button type="button" class="btn btn-sm btn-primary" data-action="accept-suggest" data-id="${s.a}|${s.b}|${s.pick}">Verknüpfen</button>
        <button type="button" class="btn btn-sm btn-ghost" data-action="ignore-suggest" data-id="${s.a}|${s.b}" title="Vorschlag ausblenden">${icon('x')}</button></div>
    </div>`;
  }

  function relationForm({ x, y = '', pick = 'kennt', rel = null }) {
    if (rel) { y = Net.other(rel, x); pick = Net.pickOf(rel, x); }
    const xName = nameById(x);
    openModal({
      title: rel ? 'Verbindung bearbeiten' : 'Neue Verbindung',
      body: `<div class="form-grid">
        <div class="full muted">Verbindung von <strong>${esc(xName)}</strong></div>
        ${selectField('Person', 'y', personOptions(x), y, { full: true, required: true })}
        ${selectField(`Diese Person ist … von ${xName}`, 'pick', Net.PICK, pick, { full: true })}
        <div class="full rel-opts" id="relOpts">
          <label class="ai-check" data-only="partner"><input type="checkbox" name="getrennt" ${rel?.getrennt ? 'checked' : ''}> <span><strong>Getrennt</strong> – kennen sich, aber kein Paar / keine Familie mehr</span></label>
          <label class="ai-check" data-only="fam"><input type="checkbox" name="nurDirekt" ${rel?.nurDirekt ? 'checked' : ''}> <span><strong>Kennt die übrige Familie nicht</strong> – nur diese eine Verbindung, keine Verwandtschaft weiter ableiten (z. B. neue Partnerin)</span></label>
        </div>
        ${areaField('Notiz zur Verbindung', 'note', rel?.note, { full: true, rows: 2, attrs: 'placeholder="z. B. kennen sich aus dem Tennisclub"' })}
      </div>`,
      extra: rel ? `<button type="button" class="btn btn-danger-ghost" data-action="delete-relation" data-id="${rel.id}">${icon('trash')} Entfernen</button>` : '',
      onSubmit: d => {
        if (!d.y) { alert('Bitte eine Person wählen.'); return false; }
        const r = Net.makeRel(x, d.y, d.pick);
        const fam = Net.FAM_TYPES.includes(r.type);
        const key = Net.pairKey(x, d.y);
        const existing = Store.all('relations').find(q => Net.pairKey(q.a, q.b) === key);
        Store.batch(() => {
          if (rel && Net.pairKey(rel.a, rel.b) !== key) Store.remove('relations', rel.id);
          Store.upsert('relations', { ...(existing ? { id: existing.id } : {}), ...r, note: d.note,
            getrennt: r.type === 'partner' && !!d.getrennt, nurDirekt: fam && !!d.nurDirekt });
        });
        toast('Verbindung gespeichert');
      },
    });
    // Optionen nur dort zeigen, wo sie wirken
    const sel = $('.modal [name=pick]');
    const upd = () => {
      const t = Net.makeRel('a', 'b', sel.value).type;
      $$('#relOpts [data-only]').forEach(l => { l.hidden = l.dataset.only === 'partner' ? t !== 'partner' : !Net.FAM_TYPES.includes(t); });
    };
    sel.addEventListener('change', upd); upd();
  }

  function meForm() {
    const me = Store.get('profile', 'me') || {};
    openModal({
      title: 'Mein Profil',
      body: `<div class="form-grid">
        <p class="full muted small">Du bist der Mittelpunkt deines Kontakt-Brains.</p>
        ${field('Name', 'name', me.name || '', { full: true, attrs: 'placeholder="Dein Name"' })}
        ${field('Rolle / Titel', 'rolle', me.rolle || '', { attrs: 'placeholder="z. B. Vermögensberater"' })}
        ${field('Firma', 'firma', me.firma || '')}
      </div>`,
      onSubmit: d => { Store.upsert('profile', { id: 'me', ...d }); toast('Profil gespeichert'); },
    });
  }

  /* ================= Freitext-Erfassung (Schlagwort-Erkennung) ================= */
  let aiDraft = '', aiFocus = '';
  const AI_FIELDS = [['anrede', 'Anrede'], ['vorname', 'Vorname'], ['nachname', 'Nachname'], ['firma', 'Firma'], ['geburtsdatum', 'Geburtsdatum'],
    ['telefon', 'Telefon'], ['email', 'E-Mail'], ['strasse', 'Straße'], ['plz', 'PLZ'], ['ort', 'Ort'], ['beruf', 'Beruf'], ['arbeitgeber', 'Arbeitgeber'],
    ['familienstand', 'Familienstand'], ['kinder', 'Kinder'], ['status', 'Status']];
  const pickLabel = k => (Net.PICK.find(p => p[0] === k) || [k, k])[1];

  /* ---------- Fehlende Daten ---------- */
  const DATA_FIELDS = [['anrede', 'Anrede', 'sel'], ['geburtsdatum', 'Geburtsdatum', 'date'], ['telefon', 'Telefon / Mobil', 'tel'], ['email', 'E-Mail', 'email'],
    ['strasse', 'Straße & Nr.'], ['plz', 'PLZ'], ['ort', 'Ort'], ['beruf', 'Beruf'], ['arbeitgeber', 'Arbeitgeber'],
    ['familienstand', 'Familienstand', 'sel'], ['kinder', 'Kinder', 'number'], ['interessen', 'Gruppen']];
  const isMissing = (c, k) => k === 'interessen' ? !Net.list(c?.interessen).length : (c?.[k] === '' || c?.[k] == null);
  const missingOf = c => DATA_FIELDS.filter(([k]) => isMissing(c, k));
  function dataInput(name, k, type) {
    if (k === 'anrede') return `<select name="${name}"><option value="">–</option>${['Herr', 'Frau', 'Divers'].map(v => `<option>${v}</option>`).join('')}</select>`;
    if (k === 'familienstand') return `<select name="${name}"><option value="">–</option>${FAMILIE.map(v => `<option>${esc(v)}</option>`).join('')}</select>`;
    const attrs = { date: 'type="date"', tel: 'type="tel"', email: 'type="email"', number: 'type="number" min="0" inputmode="numeric"' }[type] || (k === 'plz' ? 'inputmode="numeric"' : '');
    return `<input name="${name}" ${attrs} ${k === 'interessen' ? 'placeholder="z. B. Golf, Reisen"' : ''} autocomplete="off">`;
  }
  // Kontakte mit den meisten Lücken zuerst
  const incompleteContacts = () => Store.all('contacts').filter(c => !c.keinInteresse).map(c => ({ c, miss: missingOf(c).length })).filter(x => x.miss).sort((a, b) => b.miss - a.miss || sortName(a.c).localeCompare(sortName(b.c), 'de'));
  let fillQueue = null; // Reihenfolge beim "Nacheinander ergänzen"

  function missingForm(id) {
    const c = Store.get('contacts', id);
    if (!c) return;
    const miss = missingOf(c), total = DATA_FIELDS.length;
    const pos = fillQueue ? fillQueue.indexOf(id) : -1;
    const hasNext = pos >= 0 && pos < fillQueue.length - 1;
    openModal({
      title: `Daten ergänzen · ${fullName(c)}`, wide: true, submitLabel: hasNext ? 'Speichern & weiter' : 'Speichern',
      body: `<div class="fill-head"><div class="fill-bar"><span style="width:${Math.round((total - miss.length) / total * 100)}%"></span></div>
          <span class="muted small">${total - miss.length} von ${total} Angaben vorhanden${pos >= 0 ? ` · Kontakt ${pos + 1} von ${fillQueue.length}` : ''}</span></div>
        ${miss.length ? `<p class="muted small">Nur die fehlenden Angaben – leer lassen, was du nicht weißt.</p>
          <div class="form-grid">${miss.map(([k, l, t]) => `<label class="field ${k === 'interessen' || k === 'strasse' ? 'full' : ''}"><span>${esc(l)}</span>${dataInput(k, k, t)}</label>`).join('')}</div>`
        : '<p>Alle Angaben sind vollständig. 👍</p>'}`,
      extra: `${hasNext ? `<button type="button" class="btn" data-action="fill-skip" data-id="${c.id}">Überspringen</button>` : ''}
        <button type="button" class="btn" data-action="edit-contact" data-id="${c.id}">${icon('edit')} Alle Felder</button>`,
      onSubmit: d => {
        const patch = { id: c.id };
        miss.forEach(([k]) => { if (d[k]) patch[k] = k === 'interessen' ? Net.list(d[k]) : k === 'kinder' ? num(d[k]) : d[k]; });
        const n = Object.keys(patch).length - 1;
        if (n) { Store.upsert('contacts', patch); toast(`${n} Angabe${n > 1 ? 'n' : ''} ergänzt`); }
        if (hasNext) { const next = fillQueue[pos + 1]; setTimeout(() => missingForm(next), 0); return; }
        fillQueue = null;
      },
    });
    const first = $('#modalRoot .form-grid input, #modalRoot .form-grid select');
    if (first) first.focus();
  }
  const missingBtn = (c, sm) => { const n = c.keinInteresse ? 0 : missingOf(c).length; return n ? `<button type="button" class="btn ${sm ? 'btn-sm' : ''}" data-action="fill-missing" data-id="${c.id}">${icon('plus')} Fehlende Daten <span class="count-pill">${n}</span></button>` : ''; };

  function aiCaptureForm(focusId) {
    aiFocus = focusId && focusId !== 'me' && Store.get('contacts', focusId) ? focusId : '';
    const focus = aiFocus ? Store.get('contacts', aiFocus) : null;
    openModal({
      title: 'Aus Notiz erfassen', wide: true, submitLabel: 'Auswerten',
      body: `<div class="ai-intro">${icon('spark')}<div>Schreib einfach drauflos: wer, woher, Familie, Beruf, Hobbys, Themen, was besprochen wurde, nächste Schritte.
          ${AI.hasKey() ? `Ausgewertet von der <strong>KI (${esc(AI.MODEL_NAME)})</strong> zusammen mit deinen <a href="#/einstellungen">Schlagwörtern</a>.` : `Namen, Kontaktdaten, Beziehungen und deine <a href="#/einstellungen">Schlagwörter</a> werden erkannt.`}
          Du prüfst alles, bevor etwas gespeichert wird.</div></div>
        ${focus ? `<input type="hidden" name="focusId" value="${esc(focus.id)}"><p class="muted small">Bezieht sich auf: <strong>${esc(fullName(focus))}</strong></p>` : ''}
        <textarea name="text" class="ai-text" rows="9" required placeholder="z. B. Heute mit Anna Schmidt telefoniert – Ärztin am Klinikum Augsburg, verheiratet mit ihrem Mann Tom, zwei Kinder. Kennt Julia Wagner vom Yoga. Möchte in 3 Jahren eine Wohnung kaufen, spart 500 € im Monat. Nächste Woche Konzept schicken.">${esc(aiDraft)}</textarea>
        <div class="ai-status" id="aiStatus" hidden></div>`,
      onSubmit: (d, form) => { runExtraction(d, form); return false; },
    });
    $('.ai-text').addEventListener('input', e => { aiDraft = e.target.value; });
  }

  async function runExtraction(d, form) {
    const btn = $('button[type=submit]', form), st = $('#aiStatus');
    aiDraft = d.text;
    if (AI.hasKey()) {
      btn.disabled = true; btn.textContent = 'Werte aus …';
      st.hidden = false; st.className = 'ai-status';
      st.innerHTML = '<span class="spinner"></span> Die KI liest deine Notiz und gleicht sie mit deinem Netz ab …';
    }
    try {
      const res = await AI.extract(d.text, { focusId: d.focusId });
      if (!modalOpen()) return;
      aiReview(res, d.text);
    } catch (e) {
      st.hidden = false; st.className = 'ai-status err'; st.textContent = e.message;
      btn.disabled = false; btn.textContent = 'Auswerten';
    }
  }

  function aiReview(res, text) {
    const persons = (res.personen || []).map(p => ({ ...p, bestehendeId: p.bestehendeId && Store.get('contacts', p.bestehendeId) ? p.bestehendeId : '' }))
      .filter(p => p.vorname || p.nachname || p.firma || p.bestehendeId);
    // Abweichende Schreibweise ("Julia Wager") einem bestehenden Kontakt zuordnen
    persons.forEach(p => {
      if (p.bestehendeId || !p.vorname || !p.nachname) return;
      const m = Erkennung.findContact(`${p.vorname} ${p.nachname}`);
      if (m && !persons.some(o => o.bestehendeId === m.c.id)) {
        p.geschrieben = `${p.vorname} ${p.nachname}`; p.bestehendeId = m.c.id; p.vorname = m.c.vorname; p.nachname = m.c.nachname;
      }
    });
    const label = ref => {
      if (ref === 'ich') return meName();
      const p = persons.find(x => x.ref === ref);
      if (p) return [p.vorname, p.nachname].filter(Boolean).join(' ') || p.firma || nameById(p.bestehendeId);
      return Store.get('contacts', ref) ? nameById(ref) : null;
    };
    const known = new Set(Store.all('relations').map(r => Net.pairKey(r.a, r.b)));
    const rels = (res.beziehungen || []).filter(r => r.von !== r.zu && label(r.von) && label(r.zu) && Net.PICK.some(p => p[0] === r.typ))
      .filter(r => !(Store.get('contacts', r.von) && Store.get('contacts', r.zu) && known.has(Net.pairKey(r.von, r.zu))));
    const gesp = (res.gespraeche || []).filter(g => label(g.person) && g.person !== 'ich');
    const tasks = res.aufgaben || [];
    const opt = (v, l, sel) => `<option value="${esc(v)}" ${sel ? 'selected' : ''}>${esc(l)}</option>`;

    const cards = persons.map((p, i) => {
      const ex = p.bestehendeId ? Store.get('contacts', p.bestehendeId) : null;
      const rows = AI_FIELDS.filter(([k]) => p[k] && String(p[k]) !== String(ex?.[k] ?? '')).map(([k, l]) => {
        const hint = ex && ex[k] ? `<small>bisher: ${esc(k === 'status' ? STATUS[ex[k]]?.label : k === 'geburtsdatum' ? fmtDate(ex[k]) : ex[k])}</small>` : '';
        const input = k === 'status'
          ? `<select name="p${i}_${k}">${opt('', '– nicht ändern –')}${Object.entries(STATUS).map(([v, s]) => opt(v, s.label, v === p[k])).join('')}</select>`
          : `<input name="p${i}_${k}" value="${esc(p[k])}" ${k === 'geburtsdatum' ? 'type="date"' : ''}>`;
        return `<label class="ai-field"><span>${l}</span>${input}${hint}</label>`;
      });
      const newI = Net.list(p.interessen).filter(x => !Net.list(ex?.interessen).some(y => Net.norm(y) === Net.norm(x)));
      const newT = Net.list(p.tags).filter(x => !(ex?.tags || []).some(y => Net.norm(y) === Net.norm(x)));
      if (newI.length) rows.push(`<label class="ai-field"><span>Gruppen</span><input name="p${i}_interessen" value="${esc(newI.join(', '))}"></label>`);
      if (newT.length) rows.push(`<label class="ai-field"><span>Tags</span><input name="p${i}_tags" value="${esc(newT.join(', '))}"></label>`);
      const via = p.kennengelerntUeber && p.kennengelerntUeber !== 'ich' && label(p.kennengelerntUeber) && !(ex && ex.ueberId);
      // Bestehende Person ohne Neuigkeiten: nur für Verbindungen gebraucht, keine eigene Karte
      if (ex && !rows.length && !via && !p.notiz && !p.geschrieben) return `<input type="hidden" name="p${i}_match" value="${esc(ex.id)}">`;
      const matchOpts = (ex ? opt(ex.id, `Bestehenden Kontakt ergänzen: ${fullName(ex)}`, true) : '') + opt('new', 'Als neue Person anlegen', !ex) + opt('skip', 'Nicht übernehmen')
        + `<optgroup label="Zu bestehendem Kontakt">${Store.all('contacts').filter(c => !ex || c.id !== ex.id).sort((a, b) => sortName(a).localeCompare(sortName(b), 'de')).map(c => opt(c.id, fullName(c))).join('')}</optgroup>`;
      return `<section class="ai-card">
        <div class="ai-card-head"><span class="badge ${ex ? 'b-int' : 'b-kunde'}">${ex ? 'Ergänzen' : 'Neu'}</span><strong>${esc(label(p.ref))}</strong>
          <select name="p${i}_match" class="select-sm" aria-label="Zuordnung">${matchOpts}</select></div>
        ${p.geschrieben ? `<p class="ai-fuzzy">${icon('link')} Geschrieben „${esc(p.geschrieben)}“ – erkannt als dein Kontakt <strong>${esc(fullName(ex))}</strong>. Falls falsch, oben die Zuordnung ändern.</p>` : ''}
        ${rows.length ? `<div class="ai-grid">${rows.join('')}</div>` : '<p class="muted small">Keine neuen Stammdaten.</p>'}
        ${(() => {
          const shown = new Set(AI_FIELDS.filter(([k]) => p[k] && String(p[k]) !== String(ex?.[k] ?? '')).map(([k]) => k));
          if (newI.length) shown.add('interessen');
          const more = DATA_FIELDS.filter(([k]) => !shown.has(k) && isMissing(ex || {}, k));
          return more.length ? `<details class="ai-more"><summary>${icon('plus')} Fehlende Daten nachtragen (${more.length})</summary>
            <div class="ai-grid">${more.map(([k, l, t]) => `<label class="ai-field"><span>${esc(l)}</span>${dataInput(`p${i}_${k}`, k, t)}</label>`).join('')}</div></details>` : '';
        })()}
        ${via ? `<label class="ai-check"><input type="checkbox" name="p${i}_via" checked> Kennengelernt über <strong>${esc(label(p.kennengelerntUeber))}</strong></label>` : ''}
        ${p.notiz ? `<label class="ai-field full"><span>${ex ? 'Ergänzung für die Notizen' : 'Notizen'}</span><textarea name="p${i}_notiz" rows="3">${esc(p.notiz)}</textarea></label>` : ''}
      </section>`;
    }).join('');

    const relText = r => {
      const a = `<strong>${esc(label(r.von))}</strong>`, b = `<strong>${esc(label(r.zu))}</strong>`;
      if (r.typ === 'kennt') return `${a} und ${b} <span class="rel-type">kennen sich</span>`;
      if (r.typ === 'verein') return `${a} und ${b} <span class="rel-type">· Verein / Hobby</span>`;
      if (r.typ === 'familie') return `${b} gehört zur <span class="rel-type">Familie</span> von ${a}`;
      return `${b} ist <span class="rel-type">${esc(pickLabel(r.typ))}</span> von ${a}`;
    };
    const relHtml = rels.map((r, i) => `<label class="ai-check"><input type="checkbox" name="r${i}" checked>
        <span>${relText(r)}${r.notiz ? ` <small class="muted">· ${esc(r.notiz)}</small>` : ''}</span></label>`).join('');
    const gHtml = gesp.map((g, i) => `<div class="ai-act"><label class="ai-check"><input type="checkbox" name="g${i}" checked> ${esc(ACT[g.art]?.label || 'Notiz')} bei <strong>${esc(label(g.person))}</strong></label>
        <textarea name="g${i}_text" rows="3">${esc(g.zusammenfassung)}</textarea></div>`).join('');
    const tHtml = tasks.map((t, i) => `<div class="ai-task"><input type="checkbox" name="t${i}" checked aria-label="Aufgabe übernehmen">
        <input name="t${i}_title" value="${esc(t.titel)}" aria-label="Aufgabe"><input type="date" name="t${i}_due" value="${esc(t.faellig)}" aria-label="Fällig am">
        ${label(t.person) && t.person !== 'ich' ? `<small>${esc(label(t.person))}</small>` : ''}</div>`).join('');

    openModal({
      title: 'Prüfen & übernehmen', wide: true, submitLabel: 'Übernehmen',
      body: `${res.hinweis ? `<div class="ai-hint ${res.warn ? 'local' : ''}">${icon('spark')}<span>${esc(res.hinweis)}${(res.treffer || []).length ? `<br><span class="kw-hits">Schlagwörter: ${res.treffer.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</span>` : ''}</span></div>` : ''}
        ${persons.length ? `<h3>Personen</h3>${cards}` : '<p class="muted">Keine Personen erkannt.</p>'}
        ${rels.length ? `<h3>Verbindungen</h3><div class="ai-list">${relHtml}</div>` : ''}
        ${gesp.length ? `<h3>Gesprächsnotizen</h3>${gHtml}` : ''}
        ${tasks.length ? `<h3>Aufgaben</h3><div class="ai-list">${tHtml}</div>` : ''}
        <label class="ai-check orig"><input type="checkbox" name="orig" ${gesp.length ? '' : 'checked'}> Originaltext zusätzlich als Notiz speichern</label>`,
      extra: `<button type="button" class="btn" data-action="ai-back">${icon('back')} Text ändern</button>`,
      onSubmit: d => applyAI(d, { persons, rels, gesp, tasks, text }),
    });
  }

  function applyAI(d, { persons, rels, gesp, tasks, text }) {
    const idOf = {};
    let firstId = null, created = 0, updated = 0, linked = 0;
    Store.batch(() => {
      persons.forEach((p, i) => {
        const match = d[`p${i}_match`];
        if (!match || match === 'skip') return;
        const fields = {};
        AI_FIELDS.forEach(([k]) => { if (d[`p${i}_${k}`]) fields[k] = d[`p${i}_${k}`]; });
        if (fields.kinder) fields.kinder = num(fields.kinder);
        const newI = Net.list(d[`p${i}_interessen`]), newT = Net.list(d[`p${i}_tags`]), note = d[`p${i}_notiz`];
        if (match === 'new') {
          if (!fields.vorname && !fields.nachname && !fields.firma) return;
          const status = fields.status || 'lead';
          const prospect = !!fields.status && (status === 'lead' || status === 'interessent');
          const c = Store.upsert('contacts', { ...fields, status, stage: prospect ? (status === 'interessent' ? 'kontakt' : 'neu') : '', stageChangedAt: Date.now(), interessen: newI, tags: newT, notizen: note || '' });
          idOf[p.ref] = c.id; created++;
        } else {
          const ex = Store.get('contacts', match);
          if (!ex) return;
          const patch = { id: ex.id, ...fields };
          if (newI.length) patch.interessen = [...new Set([...Net.list(ex.interessen), ...newI])];
          if (newT.length) patch.tags = [...new Set([...(ex.tags || []), ...newT])];
          if (note) patch.notizen = (ex.notizen ? ex.notizen + '\n\n' : '') + `${fmtDate(todayISO())}:\n${note}`;
          if (Object.keys(patch).length > 1) { Store.upsert('contacts', patch); updated++; }
          idOf[p.ref] = ex.id;
        }
        if (!firstId) firstId = idOf[p.ref];
      });
      const ref = r => (r === 'ich' ? 'me' : idOf[r] || (Store.get('contacts', r) ? r : null));
      persons.forEach((p, i) => {
        const id = idOf[p.ref], v = ref(p.kennengelerntUeber);
        if (!d[`p${i}_via`] || !id || !v || v === 'me' || v === id) return;
        const c = Store.get('contacts', id);
        if (!c.ueberId) { Store.upsert('contacts', { id, ueberId: v, quelle: c.quelle || 'Empfehlung' }); linked++; }
      });
      rels.forEach((r, i) => {
        const a = ref(r.von), b = ref(r.zu);
        if (!d[`r${i}`] || !a || !b || a === b) return;
        const key = Net.pairKey(a, b);
        const ex = Store.all('relations').find(q => Net.pairKey(q.a, q.b) === key);
        Store.upsert('relations', { ...(ex ? { id: ex.id } : {}), ...Net.makeRel(a, b, r.typ), note: r.notiz || '' });
        linked++;
      });
      gesp.forEach((g, i) => {
        const cid = ref(g.person);
        if (d[`g${i}`] && cid && cid !== 'me') Store.upsert('activities', { contactId: cid, type: ACT[g.art] ? g.art : 'notiz', date: nowLocal(), text: d[`g${i}_text`] || g.zusammenfassung });
      });
      tasks.forEach((t, i) => {
        if (!d[`t${i}`] || !d[`t${i}_title`]) return;
        const cid = ref(t.person);
        Store.upsert('tasks', { title: d[`t${i}_title`], due: d[`t${i}_due`] || '', contactId: cid && cid !== 'me' ? cid : '', prio: 'normal', done: false });
      });
      const main = (aiFocus && Store.get('contacts', aiFocus)) ? aiFocus : firstId;
      if (d.orig && main) Store.upsert('activities', { contactId: main, type: 'notiz', date: nowLocal(), text });
    });
    aiDraft = '';
    toast([created && `${created} neu`, updated && `${updated} ergänzt`, linked && `${linked} Verbindung${linked > 1 ? 'en' : ''}`].filter(Boolean).join(' · ') || 'Gespeichert');
    const focus = (aiFocus && Store.get('contacts', aiFocus)) ? aiFocus : firstId;
    if (focus) setTimeout(() => { if (current.view === 'brain') brainFocus(focus); else location.hash = '#/brain/' + focus; }, 150);
  }

  function setStage(id, stage) {
    const c = Store.get('contacts', id);
    if (!c || (c.stage || '') === stage) return;
    const patch = { id, stage, stageChangedAt: Date.now() };
    if (stage === 'abschluss' && c.status !== 'kunde') { patch.status = 'kunde'; toast(`${fullName(c)} ist jetzt Kunde 🎉`); }
    if (stage && c.status === 'lead' && ['termin', 'analyse', 'angebot'].includes(stage)) patch.status = 'interessent';
    Store.upsert('contacts', patch);
  }

  /* ================= Ansichten ================= */
  function kpi(label, value, sub, href) {
    return `<a class="kpi card" href="${href}"><div class="kpi-label">${esc(label)}</div><div class="kpi-value">${value}</div><div class="kpi-sub">${sub}</div></a>`;
  }

  function viewDashboard() {
    const contacts = Store.all('contacts');
    if (!contacts.length) {
      return `<section class="card welcome">
        <h2>Willkommen in deinem Berater-CRM</h2>
        <p>Lege deinen ersten Kontakt an – oder lade Beispieldaten, um dich in Ruhe umzusehen (die kannst du später mit einem Klick wieder entfernen).</p>
        <div class="btn-row"><button class="btn btn-primary" data-action="new-contact">${icon('plus')} Ersten Kontakt anlegen</button>
        <button class="btn" data-action="load-sample">Beispieldaten laden</button></div>
        ${!Store.config().connected ? `<p class="hint">${icon('cloud')} Verbinde unter <a href="#/einstellungen">Einstellungen</a> deine Dropbox, damit alle Eingaben dort gespeichert werden und auf jedem Gerät verfügbar sind.</p>` : ''}
      </section>`;
    }
    const today = todayISO();
    const open = Store.all('tasks').filter(t => !t.done);
    const overdue = open.filter(t => t.due && t.due < today);
    const dueSoon = open.filter(t => t.due && t.due <= addDays(today, 7)).sort((a, b) => a.due.localeCompare(b.due));
    const kunden = contacts.filter(c => c.status === 'kunde');
    const pipe = contacts.filter(inOpenPipeline);
    const potential = sum(pipe, c => c.potenzial);
    const bdays = contacts.map(c => ({ c, nb: nextBirthday(c.geburtsdatum) })).filter(x => x.nb && x.nb.days <= 30).sort((a, b) => a.nb.days - b.nb.days);
    const review = kunden.map(c => ({ c, last: lastContactDate(c.id) }))
      .filter(x => !x.last || daysBetween(x.last, today) > 365)
      .sort((a, b) => (a.last || '').localeCompare(b.last || '')).slice(0, 8);
    const acts = Store.all('activities').filter(a => !(isTermin(a) && !isPast(a))).sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 6);
    const nextT = upcomingTermine().filter(a => tDay(a) <= addDays(today, 14));
    const sugg = Net.suggestions().filter(s => s.score >= 0.4).slice(0, 5);
    const incomplete = incompleteContacts();

    return `<div class="kpis">
        ${kpi('Kontakte', contacts.length, `${kunden.length} Kunden`, '#/kontakte')}
        ${kpi('Offene Chancen', pipe.length, potential ? money(potential) + ' Potenzial' : 'in der Pipeline', '#/pipeline')}
        ${kpi('Offene Aufgaben', open.length, overdue.length ? `<span class="txt-danger">${overdue.length} überfällig</span>` : 'nichts überfällig', '#/aufgaben')}
        ${kpi('Termine', upcomingTermine().filter(a => tDay(a) <= addDays(today, 7)).length, 'nächste 7 Tage', '#/kalender')}
      </div>
      <div class="grid-2">
        <section class="card"><div class="card-head"><h2>${icon('calendar')} Nächste Termine</h2><a href="#/kalender">Kalender</a></div>
          ${nextT.length ? terminList(nextT.slice(0, 8)) : `${empty('Keine Termine in den nächsten 14 Tagen.')}<p class="center"><button class="btn btn-sm" data-action="new-termin">${icon('plus')} Termin eintragen</button></p>`}</section>
        <section class="card"><div class="card-head"><h2>Fällig in den nächsten 7 Tagen</h2><a href="#/aufgaben">Alle Aufgaben</a></div>
          ${dueSoon.length ? `<div class="list">${dueSoon.slice(0, 10).map(t => taskRow(t, true)).join('')}</div>` : empty('Keine fälligen Aufgaben. 👍')}</section>
        <section class="card"><div class="card-head"><h2>Letzte Aktivitäten</h2><button class="btn btn-sm" data-action="new-activity">${icon('plus')} Eintrag</button></div>
          ${acts.length ? `<div class="list">${acts.map(a => activityRow(a, true)).join('')}</div>` : empty('Noch keine Gespräche erfasst.')}</section>
        <section class="card"><div class="card-head"><h2>${icon('gift')} Geburtstage (30 Tage)</h2></div>
          ${bdays.length ? `<div class="list">${bdays.map(({ c, nb }) => `<div class="item" data-action="open-contact" data-id="${c.id}">${avatar(c)}
            <div class="item-main"><div class="item-title">${esc(fullName(c))}</div><div class="item-sub">${fmtDate(nb.date)} · wird ${nb.age}</div></div>
            <div class="item-end"><span class="badge ${nb.days === 0 ? 'b-kunde' : 'b-stage'}">${nb.days === 0 ? 'heute 🎂' : nb.days === 1 ? 'morgen' : 'in ' + nb.days + ' Tagen'}</span></div></div>`).join('')}</div>`
            : empty('Keine Geburtstage in den nächsten 30 Tagen.')}</section>
        <section class="card"><div class="card-head"><h2>Jahresgespräch fällig</h2><span class="muted small">Kunden ohne Kontakt seit über 12 Monaten</span></div>
          ${review.length ? `<div class="list">${review.map(({ c, last }) => `<div class="item" data-action="open-contact" data-id="${c.id}">${avatar(c)}
            <div class="item-main"><div class="item-title">${esc(fullName(c))}</div><div class="item-sub">${last ? 'Letzter Kontakt ' + ago(last) : 'Noch kein Kontakt erfasst'}</div></div>
            ${c.telefon ? `<div class="item-end"><a class="icon-btn" href="tel:${esc(telHref(c.telefon))}" aria-label="Anrufen">${icon('phone')}</a></div>` : ''}</div>`).join('')}</div>`
            : empty('Alle Kunden wurden im letzten Jahr kontaktiert.')}</section>
        <section class="card"><div class="card-head"><h2>Fehlende Daten</h2>${incomplete.length ? `<button class="btn btn-sm btn-primary" data-action="fill-queue">${icon('edit')} Nacheinander ergänzen</button>` : ''}</div>
          ${incomplete.length ? `<div class="list">${incomplete.slice(0, 6).map(({ c, miss }) => `<div class="item" data-action="fill-missing" data-id="${c.id}">${avatar(c)}
            <div class="item-main"><div class="item-title">${esc(fullName(c))}</div><div class="item-sub">${esc(missingOf(c).slice(0, 4).map(f => f[1]).join(', '))}${miss > 4 ? ' …' : ''}</div></div>
            <div class="item-end"><span class="badge b-stage">${miss} fehlen</span></div></div>`).join('')}</div>
            ${incomplete.length > 6 ? `<p class="muted small">… und ${incomplete.length - 6} weitere Kontakte</p>` : ''}` : empty('Alle Kontakte sind vollständig. 👍')}</section>
        <section class="card"><div class="card-head"><h2>${icon('spark')} Mögliche Verbindungen in deinem Netz</h2><a href="#/brain">Zum Brain</a></div>
          ${sugg.length ? `<div class="sugg-list">${sugg.map(s => suggestionHtml(s)).join('')}</div>` : empty('Keine neuen Vorschläge – je mehr du über deine Kontakte erfasst (Adresse, Arbeitgeber, Gruppen, Notizen), desto mehr Verbindungen erkennt das Brain.')}</section>
      </div>`;
  }

  /* ---------- Kontakte ---------- */
  const cf = { q: '', status: 'alle', sort: 'name' };
  function filteredContacts() {
    const q = cf.q.trim().toLowerCase();
    let list = Store.all('contacts');
    if (cf.status === 'kein') list = list.filter(c => c.keinInteresse);
    else if (cf.status !== 'alle') list = list.filter(c => c.status === cf.status);
    if (q) list = list.filter(c => [c.vorname, c.nachname, c.firma, c.email, c.telefon, c.ort, c.plz, c.beruf, c.quelle, c.empfohlenVon, (c.tags || []).join(' '), c.notizen]
      .join(' ').toLowerCase().includes(q));
    if (cf.sort === 'name') list.sort((a, b) => sortName(a).localeCompare(sortName(b), 'de'));
    if (cf.sort === 'neu') list.sort((a, b) => b.createdAt - a.createdAt);
    if (cf.sort === 'geaendert') list.sort((a, b) => b.updatedAt - a.updatedAt);
    return list;
  }
  function contactListHtml() {
    const list = filteredContacts();
    if (!list.length) return `<section class="card">${empty(cf.q || cf.status !== 'alle' ? 'Keine Treffer.' : 'Noch keine Kontakte angelegt.')}</section>`;
    return `<section class="card flush"><div class="list">${list.map(contactRow).join('')}</div></section>
      <p class="muted small center">${list.length} Kontakt${list.length === 1 ? '' : 'e'}</p>`;
  }
  function viewContacts() {
    const all = Store.all('contacts');
    const count = s => s === 'alle' ? all.length : s === 'kein' ? all.filter(c => c.keinInteresse).length : all.filter(c => c.status === s).length;
    return `<div class="toolbar">
        <div class="search">${icon('search')}<input id="q" type="search" placeholder="Suchen: Name, Ort, Telefon, Tag …" value="${esc(cf.q)}" autocomplete="off"></div>
        <select id="sort" class="select-sm" aria-label="Sortierung">
          ${[['name', 'Name A–Z'], ['neu', 'Neueste zuerst'], ['geaendert', 'Zuletzt geändert']].map(([v, l]) => `<option value="${v}" ${cf.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
        <button class="btn btn-primary" data-action="new-contact">${icon('plus')} Kontakt</button>
      </div>
      <div class="chips">${['alle', ...Object.keys(STATUS), ...(count('kein') ? ['kein'] : [])].map(s => `<button class="chip ${s === cf.status ? 'active' : ''}" data-action="filter-status" data-id="${s}">${s === 'alle' ? 'Alle' : s === 'kein' ? 'Kein Interesse' : STATUS[s].label}<span>${count(s)}</span></button>`).join('')}</div>
      <div id="contactList">${contactListHtml()}</div>`;
  }
  function afterContacts() {
    const q = $('#q');
    q.addEventListener('input', () => { cf.q = q.value; $('#contactList').innerHTML = contactListHtml(); });
    $('#sort').addEventListener('change', e => { cf.sort = e.target.value; $('#contactList').innerHTML = contactListHtml(); });
  }

  /* ---------- Kontakt-Detail ---------- */
  function viewContact(id) {
    const c = Store.get('contacts', id);
    if (!c) return `<section class="card">${empty('Dieser Kontakt existiert nicht (mehr).')}<p class="center"><a href="#/kontakte">Zur Kontaktliste</a></p></section>`;
    const planned = upcomingTermine(id);
    const plannedIds = new Set(planned.map(a => a.id));
    const acts = Store.all('activities').filter(a => a.contactId === id && !plannedIds.has(a.id)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const tasks = Store.all('tasks').filter(t => t.contactId === id).sort((a, b) => (a.done - b.done) || (a.due || '9').localeCompare(b.due || '9'));
    const age = ageOf(c.geburtsdatum);
    const rows = [
      ['Anrede', c.anrede],
      ['Geburtsdatum', c.geburtsdatum ? `${fmtDate(c.geburtsdatum)}${age != null ? ` (${age} J.)` : ''}` : ''],
      ['Telefon', c.telefon ? `<a href="tel:${esc(telHref(c.telefon))}">${esc(c.telefon)}</a>` : '', true],
      ['E-Mail', c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '', true],
      ['Adresse', [c.strasse, [c.plz, c.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')],
      ['Beruf', c.beruf], ['Arbeitgeber', c.arbeitgeber], ['Familienstand', c.familienstand],
      ['Kinder', c.kinder !== '' && c.kinder != null ? String(c.kinder) : ''],
      ['Interesse', c.keinInteresse ? keinText(c) + ' (nur diese Person)' : ''],
      ['Quelle', c.quelle === 'Empfehlung' && c.ueberId && !Net.isReferral(c) ? 'Familie' : c.quelle], ['Empfohlen von', !c.ueberId ? c.empfohlenVon : ''],
      ['Verhältnis', famRelOf(c.id, c.ueberId) ? `${famRelLabel(c)} (${nameById(c.ueberId)})` : ''],
      ['Gruppen', Net.list(c.interessen).join(', ')],
      ['Potenzial', c.potenzial ? money(c.potenzial) : ''],
      ['Angelegt', c.createdAt ? fmtTs(c.createdAt) : ''],
    ].filter(r => r[1]);
    return `<a href="#/kontakte" class="back">${icon('back')} Kontakte</a>
      <section class="card contact-head">
        ${avatar(c, 'lg')}
        <div class="ch-main">
          <h2>${esc(fullName(c))}</h2>
          <div class="muted">${esc([c.beruf, c.firma && (c.vorname || c.nachname) ? c.firma : '', c.ort].filter(Boolean).join(' · '))}</div>
          <div class="badges">${statusBadge(c)}${stageBadge(c)}${(c.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
        </div>
        <div class="ch-actions">
          ${c.telefon ? `<a class="btn" href="tel:${esc(telHref(c.telefon))}">${icon('phone')} Anrufen</a>
          <a class="btn" href="https://wa.me/${esc(waNumber(c.telefon))}" target="_blank" rel="noopener">${icon('message')} WhatsApp</a>` : ''}
          ${c.email ? `<a class="btn" href="mailto:${esc(c.email)}">${icon('mail')} E-Mail</a>` : ''}
          <button class="btn" data-action="new-termin" data-id="c:${c.id}">${icon('calendar')} Termin</button>
          <button class="btn" data-action="ai-capture" data-id="${c.id}">${icon('spark')} Notiz erfassen</button>
          <a class="btn" href="#/brain/${c.id}">${icon('brain')} Im Brain</a>
          ${missingBtn(c)}
          <button class="btn" data-action="edit-contact" data-id="${c.id}">${icon('edit')} Bearbeiten</button>
        </div>
      </section>
      <div class="detail-grid">
        <div class="col-main">
          ${planned.length ? `<section class="card"><div class="card-head"><h2>${icon('calendar')} Geplante Termine</h2><button class="btn btn-sm" data-action="new-termin" data-id="c:${c.id}">${icon('plus')} Termin</button></div>${terminList(planned, false)}</section>` : ''}
          <section class="card"><div class="card-head"><h2>Gespräche & Notizen</h2><button class="btn btn-sm btn-primary" data-action="new-activity" data-id="${c.id}">${icon('plus')} Eintrag</button></div>
            ${acts.length ? `<div class="list timeline">${acts.map(a => activityRow(a, false)).join('')}</div>` : empty('Noch keine Gespräche oder Notizen erfasst.')}</section>
          <section class="card"><div class="card-head"><h2>Aufgaben</h2><button class="btn btn-sm" data-action="new-task" data-id="${c.id}">${icon('plus')} Aufgabe</button></div>
            ${tasks.length ? `<div class="list">${tasks.map(t => taskRow(t, false)).join('')}</div>` : empty('Keine Aufgaben.')}</section>
        </div>
        <aside class="col-side">
          <section class="card"><div class="card-head"><h2>${icon('brain')} Verbindungen</h2><a href="#/brain/${c.id}" class="small">Im Netz zeigen</a></div>
            <div class="rels">${relationsBlock(c.id, 'detail')}</div></section>
          <section class="card"><div class="card-head"><h2>Stammdaten</h2><button class="icon-btn" data-action="edit-contact" data-id="${c.id}" aria-label="Bearbeiten">${icon('edit')}</button></div>
            ${rows.length ? `<dl class="dl">${rows.map(([k, val, html]) => `<dt>${k}</dt><dd>${html ? val : esc(val)}</dd>`).join('')}</dl>` : empty('Keine weiteren Angaben.')}</section>
          ${c.notizen ? `<section class="card"><div class="card-head"><h2>Notizen</h2></div><p class="pre">${esc(c.notizen)}</p></section>` : ''}
        </aside>
      </div>`;
  }

  /* ---------- Pipeline ---------- */
  function kcard(c) {
    const today = todayISO();
    const next = Store.all('tasks').filter(t => t.contactId === c.id && !t.done && t.due).sort((a, b) => a.due.localeCompare(b.due))[0];
    const last = lastContactDate(c.id);
    const nt = upcomingTermine(c.id)[0];
    return `<div class="kcard" draggable="true" data-action="open-contact" data-id="${c.id}">
      <div class="kcard-top">${avatar(c, 'sm')}<strong>${esc(fullName(c))}</strong></div>
      ${c.potenzial ? `<div class="kcard-pot">${money(c.potenzial)}</div>` : ''}
      <div class="kcard-meta">
        ${nt ? `<span class="kc-termin">${icon('calendar')} ${tDay(nt) === today ? 'heute' : fmtDate(tDay(nt))}${tTime(nt) ? ', ' + tTime(nt) : ''} · ${esc(tTitle(nt))}</span>` : ''}
        ${next ?`<span class="${next.due < today ? 'txt-danger' : ''}">${icon('clock')} ${esc(next.title)} · ${next.due === today ? 'heute' : fmtDate(next.due)}</span>` : ''}
        ${last ? `<span>Letzter Kontakt ${ago(last)}</span>` : ''}
      </div>
      <select class="kcard-select" data-stage-select data-id="${c.id}" aria-label="Phase ändern">${STAGES.map(s => `<option value="${s.id}" ${s.id === c.stage ? 'selected' : ''}>${s.label}</option>`).join('')}<option value="">– aus Pipeline entfernen –</option></select>
    </div>`;
  }
  // Verlorene (Phase „Verloren", egal wie lange her) und inaktive Kontakte
  const reactivatable = () => Store.all('contacts').filter(c => !c.keinInteresse && (c.status === 'inaktiv' || c.stage === 'verloren'))
    .sort((a, b) => (b.stageChangedAt || b.updatedAt || 0) - (a.stageChangedAt || a.updatedAt || 0));
  function reactivateForm() {
    const list = reactivatable();
    if (!list.length) { toast('Keine verlorenen oder inaktiven Kontakte'); return; }
    openModal({
      title: 'Verlorene & inaktive Kontakte reaktivieren',
      body: `<p class="muted small">Die ausgewählten Kontakte kommen zurück in die Pipeline-Phase „Neu“. Inaktive werden wieder zum Lead, Kunden bleiben Kunden.</p>
        <div class="re-tools"><button type="button" class="btn btn-sm" data-action="re-all" data-id="1">Alle auswählen</button><button type="button" class="btn btn-sm" data-action="re-all" data-id="">Keine</button></div>
        <div class="list re-list">${list.map(c => {
          const why = [c.status === 'inaktiv' && 'inaktiv', c.stage === 'verloren' && 'verloren'].filter(Boolean).join(' · ');
          const since = c.stageChangedAt || c.updatedAt;
          return `<label class="item re-item"><input type="checkbox" name="re_${c.id}" checked>${avatar(c, 'sm')}
            <div class="item-main"><div class="item-title">${esc(fullName(c))}</div><div class="item-sub">${esc(why)}${since ? ' · seit ' + esc(ago(new Date(since).toISOString().slice(0, 10))) : ''}${c.notizen ? ' · ' + esc(c.notizen.slice(0, 60)) : ''}</div></div></label>`;
        }).join('')}</div>`,
      submitLabel: 'Ausgewählte nach „Neu“',
      onSubmit: () => {
        const ids = list.filter(c => $(`[name="re_${c.id}"]`)?.checked).map(c => c.id);
        if (!ids.length) { alert('Bitte mindestens einen Kontakt auswählen.'); return false; }
        const now = Date.now();
        Store.batch(() => ids.forEach(id => {
          const c = Store.get('contacts', id);
          Store.upsert('contacts', { id, stage: 'neu', stageChangedAt: now, reaktiviertAt: now, ...(c.status === 'inaktiv' ? { status: 'lead' } : {}) });
        }));
        toast(`${ids.length} Kontakt${ids.length > 1 ? 'e' : ''} zurück auf „Neu“`);
      },
    });
  }

  /* ---------- Empfehlungen fragen ---------- */
  // Reihenfolge: nie gefragt zuerst, dann am längsten nicht gefragt – wer gefragt wurde, rutscht ans Ende
  let empfUndo = null;
  const empfKids = id => { const rl = Net.activeRels(); return Store.all('contacts').filter(x => x.ueberId === id && Net.isReferral(x, rl)).length; };
  // Kinder unter 18 werden nicht nach Empfehlungen gefragt
  const empfKunden = () => { const rl = Net.activeRels(); return Store.all('contacts').filter(c => c.status === 'kunde' && !Net.isChildInFamily(c, rl)); };
  const empfQueue = () => empfKunden()
    .sort((a, b) => (a.empfFrageAt || 0) - (b.empfFrageAt || 0) || (a.createdAt || 0) - (b.createdAt || 0) || sortName(a).localeCompare(sortName(b), 'de'));
  function empfAsk(id, r) {
    const c = Store.get('contacts', id);
    if (!c) return;
    empfUndo = { id, name: fullName(c), r, prev: { empfFrageAt: c.empfFrageAt || 0, empfFragen: c.empfFragen || [] } };
    Store.upsert('contacts', { id, empfFrageAt: Date.now(), empfFragen: [...(c.empfFragen || []), { d: todayISO(), r }].slice(-20) });
  }
  function empfRow(c, i) {
    const asks = c.empfFragen || [], last = asks[asks.length - 1], kids = empfKids(c.id);
    const sub = [last ? `Zuletzt gefragt ${ago(last.d)} · ${last.r === 'ja' ? 'Ja' : 'Nein'}` : 'Noch nie gefragt',
      kids ? `${kids} Empfehlung${kids > 1 ? 'en' : ''} bisher` : '', asks.length > 1 ? `${asks.length}× gefragt` : ''].filter(Boolean).join(' · ');
    return `<div class="item empf-item${i === 0 ? ' empf-first' : ''}">
      <span class="empf-rank">${i + 1}</span>${avatar(c)}
      <div class="item-main"><div class="item-title"><a href="#/kontakt/${c.id}">${esc(fullName(c))}</a></div><div class="item-sub">${esc(sub)}</div></div>
      <div class="item-end empf-end">
        ${c.telefon ? `<a class="icon-btn" href="https://wa.me/${esc(waNumber(c.telefon))}" target="_blank" rel="noopener" aria-label="WhatsApp">${icon('message')}</a><a class="icon-btn" href="tel:${esc(telHref(c.telefon))}" aria-label="Anrufen">${icon('phone')}</a>` : ''}
        <button class="btn btn-sm" data-action="empf-nein" data-id="${c.id}" title="Ans Ende der Liste">Nein</button>
        <button class="btn btn-sm btn-primary" data-action="empf-ja" data-id="${c.id}" title="Empfehlung als neuen Kontakt anlegen">${icon('plus')} Ja</button>
      </div></div>`;
  }
  function viewEmpfehlungen() {
    const list = empfQueue();
    const undo = empfUndo && Store.get('contacts', empfUndo.id)
      ? `<div class="empf-undo">${esc(empfUndo.name)} ${empfUndo.r === 'ja' ? 'hat eine Empfehlung gegeben und' : ''} steht jetzt am Ende der Liste. <button class="link-btn" data-action="empf-undo">Rückgängig</button></div>` : '';
    return `${undo}<section class="card">${list.length ? `<p class="muted small">Alle Kunden – oben die, die du am längsten nicht nach einer Empfehlung gefragt hast. <b>Nein</b> stellt den Kunden ans Ende, <b>Ja</b> legt die Empfehlung direkt als neuen Lead an.</p>
      <div class="list">${list.map(empfRow).join('')}</div>` : empty('Noch keine Kunden – sobald Kontakte den Status „Kunde“ haben, erscheinen sie hier.')}</section>`;
  }

  function viewPipeline(sub) {
    const tabs = `<div class="chips grow"><a class="chip ${sub !== 'empfehlungen' ? 'active' : ''}" href="#/pipeline">Pipeline</a>
      <a class="chip ${sub === 'empfehlungen' ? 'active' : ''}" href="#/pipeline/empfehlungen">Empfehlungen fragen<span>${empfKunden().length}</span></a></div>`;
    if (sub === 'empfehlungen') return `<div class="toolbar">${tabs}</div>${viewEmpfehlungen()}`;
    empfUndo = null;
    const cutoff = Date.now() - 90 * 86400000;
    const items = Store.all('contacts').filter(c => c.stage && STAGE[c.stage] && c.status !== 'inaktiv' && !c.keinInteresse);
    const cols = STAGES.map(s => {
      let list = items.filter(c => c.stage === s.id);
      if (s.closed) list = list.filter(c => (c.stageChangedAt || c.updatedAt) >= cutoff);
      return { s, list: list.sort((a, b) => (b.potenzial || 0) - (a.potenzial || 0)) };
    });
    const nRe = reactivatable().length;
    return `<div class="toolbar">${tabs}
        ${nRe ? `<button class="btn" data-action="reactivate">${icon('refresh')} Verlorene & Inaktive reaktivieren<span class="count-pill">${nRe}</span></button>` : ''}
        <button class="btn btn-primary" data-action="new-lead">${icon('plus')} Lead</button></div>
      <p class="muted small">Karten per Drag & Drop verschieben – am Handy die Phase direkt in der Karte wählen. „Abschluss" und „Verloren" zeigen die letzten 90 Tage.</p>
      <div class="kanban">${cols.map(({ s, list }) => {
        const pot = sum(list, c => c.potenzial);
        return `<div class="kcol ${s.closed ? 'closed' : ''} kcol-${s.id}" data-stage="${s.id}">
          <div class="kcol-head"><strong>${s.label}</strong><span class="count">${list.length}</span>${pot ? `<div class="muted small">${money(pot)}</div>` : ''}</div>
          <div class="kcol-body">${list.map(kcard).join('') || '<div class="kempty">–</div>'}</div></div>`;
      }).join('')}</div>`;
  }
  function afterPipeline() {
    $$('.kcard').forEach(el => {
      el.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', el.dataset.id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('dragging'); });
      el.addEventListener('dragend', () => el.classList.remove('dragging'));
    });
    $$('.kcol').forEach(col => {
      col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('over'); });
      col.addEventListener('dragleave', e => { if (!col.contains(e.relatedTarget)) col.classList.remove('over'); });
      col.addEventListener('drop', e => { e.preventDefault(); col.classList.remove('over'); setStage(e.dataTransfer.getData('text/plain'), col.dataset.stage); });
    });
  }

  /* ---------- Kalender ---------- */
  const CAL_KEY = 'crm-kalender';
  const cal = { month: todayISO().slice(0, 7), day: todayISO(), aufgaben: true, geburtstage: true, ...(() => { try { return JSON.parse(localStorage.getItem(CAL_KEY)) || {}; } catch { return {}; } })() };
  cal.month = todayISO().slice(0, 7); cal.day = todayISO();
  const saveCal = () => { try { localStorage.setItem(CAL_KEY, JSON.stringify({ aufgaben: cal.aufgaben, geburtstage: cal.geburtstage })); } catch { /* egal */ } };
  const WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

  // Alle Einträge im Zeitraum [from, to]: Termine, offene Aufgaben, Geburtstage
  function calEvents(from, to) {
    const ev = [];
    for (const a of Store.all('activities')) {
      if (!isTermin(a) || tDay(a) < from || tDay(a) > to) continue;
      const c = a.contactId && Store.get('contacts', a.contactId);
      ev.push({ day: tDay(a), time: tTime(a), kind: 'termin', id: a.id, action: 'edit-termin', label: (tTime(a) ? tTime(a) + ' ' : '') + (c ? fullName(c) : tTitle(a)), title: `${tRange(a)} · ${tTitle(a)}${c ? ' · ' + fullName(c) : ''}${a.ort ? ' · ' + a.ort : ''}` });
    }
    if (cal.aufgaben) for (const t of Store.all('tasks')) {
      if (t.done || !t.due || t.due < from || t.due > to || (cal.geburtstage && t.kind === 'geburtstag')) continue;
      ev.push({ day: t.due, time: '', kind: 'task', id: t.id, action: 'edit-task', label: t.title, title: 'Aufgabe: ' + t.title });
    }
    if (cal.geburtstage) for (const c of Store.all('contacts')) {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(c.geburtsdatum || '');
      if (!m) continue;
      for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) {
        const d = `${y}-${m[2]}-${m[3]}`;
        if (d >= from && d <= to) ev.push({ day: d, time: '', kind: 'gb', id: c.id, action: 'open-contact', label: '🎂 ' + fullName(c), title: `Geburtstag: ${fullName(c)} (wird ${y - m[1]})` });
      }
    }
    const order = { gb: 0, task: 2, termin: 1 };
    return ev.sort((a, b) => a.day.localeCompare(b.day) || order[a.kind] - order[b.kind] || (a.time || '').localeCompare(b.time || ''));
  }

  function calDayPanel(day) {
    const ev = calEvents(day, day);
    const termine = Store.all('activities').filter(a => isTermin(a) && tDay(a) === day).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const other = ev.filter(e => e.kind !== 'termin');
    return `<section class="card cal-daycard"><div class="card-head"><h2>${day === todayISO() ? 'Heute · ' : ''}${esc(fmtDayLong(day))}</h2>
        <button class="btn btn-sm btn-primary" data-action="new-termin" data-id="d:${day}">${icon('plus')} Termin</button></div>
      ${termine.length ? `<div class="list">${termine.map(a => terminRow(a)).join('')}</div>` : (other.length ? '' : empty('Keine Termine an diesem Tag.'))}
      ${other.length ? `<div class="list cal-other">${other.map(e => `<div class="item" data-action="${e.action}" data-id="${e.id}"><span class="cal-dot k-${e.kind}"></span><div class="item-main"><div class="item-title">${esc(e.label)}</div><div class="item-sub">${e.kind === 'task' ? 'Aufgabe' : 'Geburtstag'}</div></div></div>`).join('')}</div>` : ''}
    </section>`;
  }

  function viewCalendar() {
    const [y, m] = cal.month.split('-').map(Number);
    const first = new Date(y, m - 1, 1, 12);
    const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const last = new Date(y, m, 0, 12);
    const end = new Date(last); end.setDate(last.getDate() + (6 - ((last.getDay() + 6) % 7)));
    const from = isoOf(start), to = isoOf(end), today = todayISO();
    const ev = calEvents(from, to);
    const byDay = new Map();
    ev.forEach(e => { if (!byDay.has(e.day)) byDay.set(e.day, []); byDay.get(e.day).push(e); });
    let cells = '';
    for (let d = new Date(start); isoOf(d) <= to; d.setDate(d.getDate() + 1)) {
      const iso = isoOf(d), list = byDay.get(iso) || [];
      const cls = [iso.slice(0, 7) !== cal.month ? 'out' : '', iso === today ? 'today' : '', iso === cal.day ? 'sel' : '', iso < today ? 'past' : '', d.getDay() % 6 === 0 ? 'we' : ''].filter(Boolean).join(' ');
      cells += `<div class="cal-cell ${cls}" data-action="cal-day" data-id="${iso}">
        <div class="cal-num">${d.getDate()}</div>
        <div class="cal-evs">${list.slice(0, 3).map(e => `<div class="cal-ev k-${e.kind}" data-action="${e.action}" data-id="${e.id}" title="${esc(e.title)}">${esc(e.label)}</div>`).join('')}${list.length > 3 ? `<div class="cal-more">+${list.length - 3} weitere</div>` : ''}</div>
        <div class="cal-dots">${list.slice(0, 4).map(e => `<span class="cal-dot k-${e.kind}"></span>`).join('')}</div>
      </div>`;
    }
    const upcoming = upcomingTermine().filter(a => tDay(a) !== cal.day).slice(0, 25); // der gewählte Tag steht schon oben
    const title = first.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    return `<div class="toolbar cal-bar">
        <div class="cal-nav"><button class="icon-btn" data-action="cal-move" data-id="-1" aria-label="Voriger Monat">${icon('back')}</button>
          <h2 class="cal-title">${esc(title)}</h2>
          <button class="icon-btn cal-fwd" data-action="cal-move" data-id="1" aria-label="Nächster Monat">${icon('back')}</button>
          <button class="btn btn-sm" data-action="cal-today">Heute</button></div>
        <div class="chips grow"><button class="chip ${cal.aufgaben ? 'active' : ''}" data-action="cal-toggle" data-id="aufgaben">Aufgaben</button>
          <button class="chip ${cal.geburtstage ? 'active' : ''}" data-action="cal-toggle" data-id="geburtstage">Geburtstage</button></div>
        <button class="btn btn-primary" data-action="new-termin" data-id="d:${cal.day >= today ? cal.day : today}">${icon('plus')} Termin</button></div>
      <div class="cal-layout">
        <section class="card cal-month">
          <div class="cal-grid cal-head">${WT.map(w => `<div>${w}</div>`).join('')}</div>
          <div class="cal-grid">${cells}</div>
          <div class="cal-legend"><span><i class="cal-dot k-termin"></i>Termin</span>${cal.aufgaben ? '<span><i class="cal-dot k-task"></i>Aufgabe</span>' : ''}${cal.geburtstage ? '<span><i class="cal-dot k-gb"></i>Geburtstag</span>' : ''}</div>
        </section>
        <div class="cal-side">
          ${calDayPanel(cal.day)}
          <section class="card"><div class="card-head"><h2>Kommende Termine</h2><span class="muted small">${upcomingTermine().length} geplant</span></div>
            ${upcoming.length ? terminList(upcoming) : empty('Keine weiteren Termine geplant.')}</section>
        </div>
      </div>`;
  }

  /* ---------- Aufgaben ---------- */
  let taskTab = 'offen';
  function viewTasks() {
    const all = Store.all('tasks');
    const open = all.filter(t => !t.done), done = all.filter(t => t.done);
    const today = todayISO(), week = addDays(today, 7);
    let body;
    if (taskTab === 'offen') {
      const groups = [
        ['Überfällig', t => t.due && t.due < today],
        ['Heute', t => t.due === today],
        ['Nächste 7 Tage', t => t.due > today && t.due <= week],
        ['Später', t => t.due > week],
        ['Ohne Datum', t => !t.due],
      ].map(([l, f]) => [l, open.filter(f).sort((a, b) => (a.due || '').localeCompare(b.due || '') || (a.prio === 'hoch' ? -1 : 1))]).filter(g => g[1].length);
      body = groups.length ? groups.map(([l, list]) => `<section class="card"><div class="card-head"><h2>${l} <span class="muted small">${list.length}</span></h2></div><div class="list">${list.map(t => taskRow(t, true)).join('')}</div></section>`).join('')
        : `<section class="card">${empty('Keine offenen Aufgaben. 🎉')}</section>`;
    } else {
      const list = done.sort((a, b) => (b.doneAt || b.updatedAt) - (a.doneAt || a.updatedAt)).slice(0, 100);
      body = `<section class="card">${list.length ? `<div class="list">${list.map(t => taskRow(t, true)).join('')}</div>` : empty('Noch nichts erledigt.')}</section>`;
    }
    return `<div class="toolbar"><div class="chips grow">
        <button class="chip ${taskTab === 'offen' ? 'active' : ''}" data-action="task-tab" data-id="offen">Offen<span>${open.length}</span></button>
        <button class="chip ${taskTab === 'erledigt' ? 'active' : ''}" data-action="task-tab" data-id="erledigt">Erledigt<span>${done.length}</span></button></div>
        <button class="btn btn-primary" data-action="new-task">${icon('plus')} Aufgabe</button></div>${body}`;
  }

  /* ---------- Schlagwörter: Nutzung zählen & mit KI erweitern ---------- */
  // Benutzt = kommt bei Kontakten als Interesse/Tag vor. Die KI ergänzt benutzte Einträge um weitere Wörter
  // und ordnet unbekannte Begriffe zu. Läuft automatisch höchstens 1× täglich, nur mit API-Key und nur bei Neuem.
  const KW_KINDS = ['interessen', 'themen'];
  const KW_SEEN_DAYS = 90, KW_MAX = 15;
  const kwRaw = kind => { const s = (Store.get('profile', 'me') || {}).schlagworte || {}; return (s[kind] || '').trim() ? s[kind] : Erkennung.DEFAULTS[kind]; };
  const kwKI = () => ({ auto: true, last: 0, seen: {}, skip: [], log: [], ...((Store.get('profile', 'me') || {}).kwKI || {}) });
  const saveKwKI = patch => Store.upsert('profile', { id: 'me', ...(Store.get('profile', 'me') || {}), kwKI: { ...kwKI(), ...patch } });
  const kwLineName = l => (l.includes(':') ? l.slice(0, l.indexOf(':')) : l).trim();
  const kwLineWords = l => [kwLineName(l), ...(l.includes(':') ? l.slice(l.indexOf(':') + 1).split(',') : [])].map(w => w.trim()).filter(Boolean);
  const kwN = w => Net.norm(String(w).replace(/\*$/, ''));
  // Zu mehrdeutig für die automatische Erkennung – nimmt die KI nie auf
  const KW_STOP = new Set(['bank', 'ball', 'platz', 'club', 'klub', 'spiel', 'spielen', 'verein', 'team', 'haus', 'geld', 'auto', 'sport', 'freizeit', 'hobby', 'arbeit', 'job', 'familie', 'kind', 'kinder', 'zeit', 'leben', 'reise'].map(w => Net.norm(w)));

  function kwUsage() {
    const L = Erkennung.lists();
    const used = new Map(), unknown = new Map();
    for (const c of Store.all('contacts')) {
      const vals = [...Net.list(c.interessen).map(v => [v, 'interessen']), ...Net.list(c.tags).filter(t => Net.norm(t) !== 'beispiel').map(v => [v, 'themen'])];
      for (const [v, hint] of vals) {
        let hit = null;
        for (const k of KW_KINDS) { const e = L[k].find(e => Net.norm(e.name) === Net.norm(v) || e.re.test(v)); if (e) { hit = { liste: k, name: e.name }; break; } }
        if (hit) { const key = hit.liste + ':' + hit.name; used.set(key, { ...hit, n: (used.get(key)?.n || 0) + 1 }); }
        else { const key = Net.norm(v); if (key) unknown.set(key, { term: v, hint, n: (unknown.get(key)?.n || 0) + 1 }); }
      }
    }
    return { used: [...used.values()].sort((a, b) => b.n - a.n), unknown: [...unknown.values()].sort((a, b) => b.n - a.n) };
  }
  // Was soll die KI dieses Mal ansehen? Nur Einträge, die länger nicht dran waren, und noch nicht beurteilte Begriffe.
  function kwJob() {
    const st = kwKI(), u = kwUsage(), old = Date.now() - KW_SEEN_DAYS * 86400000;
    const eintraege = u.used.filter(e => !(st.seen[e.liste + ':' + e.name] > old)).slice(0, KW_MAX);
    const unbekannt = u.unknown.filter(x => !st.skip.includes(Net.norm(x.term))).slice(0, KW_MAX);
    return { eintraege, unbekannt, total: eintraege.length + unbekannt.length };
  }
  // KI-Antwort prüfen und in die Listen einbauen – nur ergänzen, nie löschen
  function kwApply(res, job) {
    const lines = Object.fromEntries(KW_KINDS.map(k => [k, kwRaw(k).split('\n').map(l => l.trim()).filter(Boolean)]));
    const all = new Set(KW_KINDS.flatMap(k => lines[k].flatMap(kwLineWords).map(kwN)));
    const clean = w => { const t = String(w || '').trim(); return /[,:;#\n\r"()]/.test(t) ? '' : t.replace(/\*(?!$)/g, '').replace(/\s+/g, ' '); };
    const gesperrt = new Set(((Store.get('profile', 'me') || {}).kwGesperrt || []).map(kwN)); // bewusst entfernte Gruppen
    const okWord = w => w.length >= 2 && w.length <= 40 && /[a-zäöüß]/i.test(w) && !KW_STOP.has(kwN(w)) && !gesperrt.has(kwN(w)) && !all.has(kwN(w));
    const take = (words, max) => { const out = []; for (const w of (words || []).map(clean)) if (okWord(w) && out.length < max) { out.push(w); all.add(kwN(w)); } return out; };
    const changes = [];
    const addTo = (k, name, words, max, neu) => {
      const i = lines[k].findIndex(l => kwN(kwLineName(l)) === kwN(name));
      if (i >= 0) {
        const add = take(words, max);
        if (!add.length) return;
        lines[k][i] = lines[k][i].includes(':') ? `${lines[k][i]}, ${add.join(', ')}` : `${lines[k][i]}: ${add.join(', ')}`;
        changes.push({ liste: k, name: kwLineName(lines[k][i]), added: add });
      } else if (neu) {
        const nm = clean(name);
        if (!okWord(nm) || KW_KINDS.some(kk => lines[kk].some(l => kwN(kwLineName(l)) === kwN(nm)))) return;
        all.add(kwN(nm));
        const add = take(words, max);
        lines[k].push(add.length ? `${nm}: ${add.join(', ')}` : nm);
        changes.push({ liste: k, name: nm, added: add, neu: true });
      }
    };
    for (const e of res.ergaenzungen || []) if (KW_KINDS.includes(e.liste)) addTo(e.liste, e.name, e.woerter, 8, false);
    for (const e of res.neu || []) if (KW_KINDS.includes(e.liste)) addTo(e.liste, e.name, e.woerter, 6, true);
    const st = kwKI(), now = Date.now();
    const seen = { ...st.seen }; [...job.eintraege, ...changes].forEach(e => { seen[e.liste + ':' + e.name] = now; });
    const skip = [...new Set([...st.skip, ...job.unbekannt.map(x => Net.norm(x.term))])].slice(-500); // beurteilt – nicht erneut fragen
    const me = Store.get('profile', 'me') || {};
    Store.upsert('profile', { id: 'me', ...me,
      schlagworte: changes.length ? { interessen: lines.interessen.join('\n'), themen: lines.themen.join('\n') } : me.schlagworte,
      kwKI: { ...st, last: now, seen, skip, log: changes.length ? [{ ts: now, changes }, ...st.log].slice(0, 15) : st.log } });
    return changes;
  }
  // Einen Lauf rückgängig machen: genau die damals ergänzten Wörter (und neuen Einträge) wieder entfernen
  function kwUndo(ts) {
    const st = kwKI(), entry = st.log.find(x => x.ts === ts);
    if (!entry) return;
    const lines = Object.fromEntries(KW_KINDS.map(k => [k, kwRaw(k).split('\n').map(l => l.trim()).filter(Boolean)]));
    for (const ch of entry.changes) {
      const i = lines[ch.liste].findIndex(l => kwN(kwLineName(l)) === kwN(ch.name));
      if (i < 0) continue;
      const drop = new Set(ch.added.map(kwN));
      const rest = kwLineWords(lines[ch.liste][i]).slice(1).filter(w => !drop.has(kwN(w)));
      if (ch.neu && !rest.length) lines[ch.liste].splice(i, 1);
      else lines[ch.liste][i] = rest.length ? `${kwLineName(lines[ch.liste][i])}: ${rest.join(', ')}` : kwLineName(lines[ch.liste][i]);
    }
    Store.upsert('profile', { id: 'me', ...(Store.get('profile', 'me') || {}), schlagworte: { interessen: lines.interessen.join('\n'), themen: lines.themen.join('\n') },
      kwKI: { ...st, log: st.log.filter(x => x.ts !== ts) } });
  }
  let kwBusy = false, kwFailAt = 0;
  async function kwRun(manual) {
    if (kwBusy) return;
    const job = kwJob();
    if (!job.total) { if (manual) toast('Nichts Neues – alle benutzten Schlagwörter sind schon erweitert'); return; }
    kwBusy = true;
    try {
      const res = await AI.expandKeywords({ listen: { interessen: kwRaw('interessen'), themen: kwRaw('themen') }, eintraege: job.eintraege, unbekannt: job.unbekannt });
      const ch = kwApply(res, job);
      const n = ch.reduce((s, c) => s + c.added.length + (c.neu ? 1 : 0), 0);
      if (n || manual) toast(n ? `Schlagwörter von der KI erweitert: +${n}` : 'Die KI hat nichts Passendes gefunden');
      if (current.view === 'einstellungen') render();
    } catch (e) {
      kwFailAt = Date.now();
      if (manual) alert('Erweitern hat nicht geklappt: ' + e.message);
    } finally { kwBusy = false; }
  }
  // Automatisch: mit Key, eingeschaltet, höchstens 1× am Tag (nach Fehler 1 Std. Pause)
  function kwMaybeAuto() {
    const st = kwKI();
    if (!AI.hasKey() || !st.auto || kwBusy || !navigator.onLine) return;
    if (Date.now() - st.last < 86400000 || Date.now() - kwFailAt < 3600000) return;
    if (kwJob().total) kwRun(false);
  }

  /* ---------- Einstellungen ---------- */
  const SYNC_UI = {
    local: ['Nur auf diesem Gerät', 's-gray'], syncing: ['Synchronisiere …', 's-blue'], pending: ['Speichere …', 's-blue'],
    ok: ['In Dropbox gespeichert', 's-green'], offline: ['Offline – wird nachgeholt', 's-amber'],
    error: ['Sync-Fehler', 's-red'], auth: ['Dropbox neu verbinden', 's-red'],
  };
  function viewSettings() {
    const cfg = Store.config(), st = Store.status();
    const ui = SYNC_UI[st.state] || SYNC_UI.local;
    const counts = { contacts: 'Kontakte', relations: 'Verbindungen', activities: 'Einträge', tasks: 'Aufgaben' };
    const sample = Store.all('contacts').filter(c => (c.tags || []).includes('Beispiel')).length;
    const me = Store.get('profile', 'me') || {};
    const ai = AI.status();
    const kw = me.schlagworte || {};
    const kwCustom = !!((kw.interessen || '').trim() || (kw.themen || '').trim());
    return `<section class="card"><div class="card-head"><h2>Mein Profil</h2><button class="btn btn-sm" data-action="edit-me">${icon('edit')} Bearbeiten</button></div>
        <p><strong>${esc(me.name || 'Noch kein Name hinterlegt')}</strong>${me.rolle || me.firma ? `<br><span class="muted small">${esc([me.rolle, me.firma].filter(Boolean).join(' · '))}</span>` : ''}</p>
        <p class="muted small">Du bist der Mittelpunkt im Kontakt-Brain.</p>
      </section>
      <section class="card"><div class="card-head"><h2>${icon('calendar')} Automatische Aufgaben</h2></div>
        ${(() => { const a = autoCfg(); return `
        <label class="ai-check"><input type="checkbox" id="autoGb" ${a.geburtstag ? 'checked' : ''}> <span><strong>Geburtstagswünsche</strong> – am Geburtstag jedes Kontakts erscheint die Aufgabe „Geburtstagswünsche“ (mit WhatsApp-/Anruf-Knopf).</span></label>
        <label class="ai-check"><input type="checkbox" id="autoFu" ${a.folge ? 'checked' : ''}> <span><strong>Jährlicher Folgetermin</strong> für Kunden – Aufgabe „Folgetermin vereinbaren“ nach dem letzten Termin; gibt es noch keinen, zählt das Anlagedatum des Kunden. Liegt das Datum schon zurück, kommt sie auf den nächsten passenden Tag.</span></label>
        <div class="inline-form">
          <label class="field"><span>Folgetermin nach</span><select id="autoFuMon">${[6, 9, 10, 11, 12].map(m => `<option value="${m}" ${m === Number(a.folgeMonate) ? 'selected' : ''}>${m} Monaten</option>`).join('')}</select></label>
          <label class="field"><span>an einem</span><select id="autoFuTag">${[1, 2, 3, 4, 5, 6, 0].map(i => `<option value="${i}" ${i === Number(a.folgeTag) ? 'selected' : ''}>${WOCHENTAGE[i]}</option>`).join('')}</select></label>
          <button class="btn btn-primary" data-action="auto-save">Speichern</button>
        </div>
        <p class="muted small">Die Aufgaben werden ${AUTO_VORLAUF} Tage im Voraus angelegt. ${Store.all('tasks').filter(t => isAutoTask(t) && !t.done).length} automatische Aufgaben offen.</p>`; })()}
      </section>
      <section class="card"><div class="card-head"><h2>${icon('spark')} KI-Auswertung (optional)</h2>
          <span class="sync-pill ${ai.hasKey ? 's-green' : 's-gray'}">${ai.hasKey ? 'aktiv' : 'aus – nur Schlagwörter'}</span></div>
        <p class="muted small">Mit API-Key liest zusätzlich die KI <strong>${esc(ai.model)}</strong> deine Notizen und versteht auch frei formulierte Sätze (wer gehört zu wem, „übernächsten Dienstag“ …). Deine Schlagwörter werden immer mit berücksichtigt.
          Kosten: meist unter 0,2 Cent pro Notiz, abgerechnet über dein Anthropic-Konto. Ohne Internet oder bei einem Fehler wertet automatisch die Schlagwort-Erkennung aus.</p>
        ${ai.hasKey ? `<p>API-Key hinterlegt (${esc(ai.keyHint)}) – nur auf diesem Gerät gespeichert, nicht in der Dropbox.</p>
          <div class="btn-row"><button class="btn" data-action="ai-test">Verbindung testen</button><button class="btn btn-danger-ghost" data-action="ai-remove-key">${icon('trash')} Key entfernen</button></div>`
        : `<div class="inline-form"><input id="aiKey" type="password" placeholder="API-Key (sk-ant-…)" autocomplete="off" spellcheck="false" autocapitalize="off">
            <button class="btn btn-primary" data-action="ai-save-key">Speichern</button></div>
          <p class="muted small">Den Key erstellst du in der Anthropic Console (console.anthropic.com) unter „API Keys“, dort lädst du auch Guthaben auf. Er wird nur in diesem Browser gespeichert – auf jedem Gerät einmal eintragen.</p>`}
        <p class="muted small">Datenschutz: Mit KI werden die Notiz sowie Namen, Orte und Arbeitgeber deiner Kontakte an Anthropic übertragen. Prüfe für Kundendaten den Auftragsverarbeitungsvertrag (DPA) mit Anthropic.</p>
      </section>
      <section class="card"><div class="card-head"><h2>${icon('spark')} Schlagwörter</h2>
          <span class="sync-pill ${kwCustom ? 's-green' : 's-gray'}">${kwCustom ? 'eigene Liste' : 'Standardliste'}</span></div>
        <p class="muted small">Steht eines dieser Wörter in einer Notiz, wird es beim Erfassen automatisch übernommen – Hobbys und Vereine als <strong>Gruppen</strong> (alle mit derselben Gruppe sind verknüpft), Finanzthemen und Lebensereignisse als <strong>Tags</strong>.
          Eine Zeile pro Eintrag: <code>Name: Schlagwort, Schlagwort</code>. Endungen (-e, -en, -s …) werden mit erkannt, <code>*</code> am Ende erlaubt jede Fortsetzung (<code>Aktie*</code>).</p>
        <div class="kw-grid">
          <label class="ai-field"><span>Gruppen (Hobbys, Vereine …)</span><textarea id="kwInteressen" rows="10" spellcheck="false">${esc(kw.interessen || Erkennung.DEFAULTS.interessen)}</textarea></label>
          <label class="ai-field"><span>Themen &amp; Lebensereignisse (Tags)</span><textarea id="kwThemen" rows="10" spellcheck="false">${esc(kw.themen || Erkennung.DEFAULTS.themen)}</textarea></label>
        </div>
        <div class="btn-row"><button class="btn btn-primary" data-action="kw-save">Speichern</button>${kwCustom ? `<button class="btn" data-action="kw-reset">Standardliste wiederherstellen</button>` : ''}</div>
        <p class="muted small">Die Schlagwort-Erkennung läuft komplett auf deinem Gerät. Die Liste wird mit der Dropbox auf alle Geräte übertragen.</p>
        ${(() => {
          const st = kwKI(), job = kwJob(), u = kwUsage();
          const logHtml = st.log.length ? `<div class="kw-log">${st.log.slice(0, 6).map(e => `<div class="kw-log-item"><div><strong>${esc(fmtTs(e.ts))}</strong> · ${e.changes.map(ch => `${esc(ch.name)}${ch.neu ? ' <span class="badge b-stage">neu</span>' : ''}${ch.added.length ? ' + ' + esc(ch.added.join(', ')) : ''}`).join(' · ')}</div>
            <button type="button" class="link-btn" data-action="kw-undo" data-id="${e.ts}">Rückgängig</button></div>`).join('')}</div>` : '';
          return `<div class="kw-ki">
            <h3>${icon('spark')} Mit KI regelmäßig erweitern</h3>
            <label class="ai-check"><input type="checkbox" id="kwAuto" ${st.auto ? 'checked' : ''}> <span>Automatisch – höchstens einmal am Tag, sobald du neue Schlagwörter benutzt</span></label>
            <p class="muted small">Die KI ergänzt Einträge, die du bei Kontakten benutzt (${u.used.length} benutzt), um Synonyme, Umgangssprache und Fachbegriffe (z. B. Golf → Golfclub, Handicap) und ordnet unbekannte Begriffe aus deinen Kontakten (${u.unknown.length}) zu oder legt sie neu an. Es werden nur Schlagwörter übertragen, keine Namen oder Kontaktdaten. Es wird nur ergänzt, nie gelöscht.
              ${!AI.hasKey() ? '<br><strong>Braucht einen API-Key</strong> (siehe „KI-Auswertung“ oben) – bis dahin bleibt die Liste, wie sie ist.' : ''}</p>
            <div class="btn-row"><button class="btn" data-action="kw-expand" ${AI.hasKey() ? '' : 'disabled'}>${icon('spark')} Jetzt erweitern${job.total ? ` <span class="count-pill">${job.total}</span>` : ''}</button>
              ${st.last ? `<span class="muted small">Zuletzt: ${esc(fmtTs(st.last))}</span>` : ''}</div>
            ${logHtml}
          </div>`;
        })()}
      </section>
      <section class="card"><div class="card-head"><h2>${icon('cloud')} Dropbox-Speicherung</h2><span class="sync-pill ${ui[1]}">${ui[0]}</span></div>
      ${cfg.connected ? `
        <p>Verbunden. Jede Eingabe wird automatisch in deiner Dropbox gespeichert – Änderungen von anderen Geräten werden zusammengeführt.</p>
        <p>Datei: <code>${esc(cfg.path)}</code><br><span class="muted small">Zusätzlich wird täglich eine Sicherung im Unterordner <code>Backups</code> abgelegt.</span></p>
        <p class="muted small">Letzte Synchronisierung: ${cfg.lastSync ? fmtTs(cfg.lastSync) : '–'}</p>
        ${st.msg && ['error', 'auth', 'offline'].includes(st.state) ? `<p class="alert">${esc(st.msg)}</p>` : ''}
        <div class="btn-row"><button class="btn btn-primary" data-action="sync-now">Jetzt synchronisieren</button>
        <button class="btn" data-action="dbx-disconnect">Verbindung trennen</button></div>`
      : `
        <p>Noch nicht verbunden – die Daten liegen im Moment nur in diesem Browser. Einmal pro Gerät einrichten (Schritt-für-Schritt siehe <code>ANLEITUNG.md</code>):</p>
        ${st.msg ? `<p class="alert">${esc(st.msg)}</p>` : ''}
        <ol class="steps">
          <li><div class="form-grid">
            ${field('App-Key deiner Dropbox-App', 'appKey', cfg.appKey, { attrs: 'id="dbxKey" autocomplete="off" spellcheck="false" autocapitalize="off"' })}
            ${field('Speicherort in der Dropbox', 'path', cfg.path, { attrs: 'id="dbxPath" spellcheck="false" autocapitalize="off"' })}
          </div></li>
          <li><a class="btn btn-primary dbx-auth-link" id="dbxAuthLink" href="#" target="_blank" rel="noopener">Bei Dropbox anmelden</a>
            <span class="muted small">Öffnet Dropbox in einem neuen Fenster: dort „Zulassen" klicken und den angezeigten Code kopieren (am Handy: Code lange antippen → Kopieren, dann mit „Fertig“/„Schließen“ zurück).</span>
            <div class="dbx-link" id="dbxLinkBox"></div></li>
          <li><div class="inline-form"><input id="dbxCode" type="text" placeholder="Code hier einfügen" autocomplete="off" spellcheck="false" autocapitalize="off">
            <button class="btn btn-primary" data-action="dbx-finish">Verbinden</button></div></li>
        </ol>`}
      </section>
      <section class="card"><div class="card-head"><h2>Datensicherung & Export</h2></div>
        <p class="muted small">Zusätzliche manuelle Sicherung oder Weitergabe an Excel.</p>
        <div class="btn-row">
          <button class="btn" data-action="export-json">${icon('download')} Komplett-Sicherung (JSON)</button>
          <button class="btn" data-action="export-csv">${icon('download')} Kontakte als CSV (Excel)</button>
          <button class="btn" data-action="import-json">${icon('upload')} Sicherung einspielen</button>
          <input type="file" id="importFile" accept=".json,application/json" hidden>
        </div>
      </section>
      <section class="card"><div class="card-head"><h2>Beispieldaten</h2></div>
        ${sample ? `<p>Es sind ${sample} Beispiel-Kontakte vorhanden.</p><button class="btn btn-danger-ghost" data-action="remove-sample">${icon('trash')} Beispieldaten entfernen</button>`
          : `<p class="muted small">Lädt einige fiktive Kontakte mit Aufgaben und Terminen zum Ausprobieren.</p><button class="btn" data-action="load-sample">Beispieldaten laden</button>`}
      </section>
      <section class="card"><div class="card-head"><h2>Datenbestand</h2></div>
        <div class="stats">${Object.entries(counts).map(([k, l]) => `<div><strong>${Store.all(k).filter(x => x.type !== 'ignore').length}</strong><span>${l}</span></div>`).join('')}</div>
        <p class="muted small">Berater-CRM · Version 0.1</p>
      </section>`;
  }
  function afterSettings() {
    const k = $('#dbxKey'), p = $('#dbxPath');
    if (k) { const save = () => Store.dropbox.setConfig(k.value, p.value); k.addEventListener('change', save); p.addEventListener('change', save); }
    // „Bei Dropbox anmelden“ ist ein echter Link: Adresse wird vorbereitet, sobald ein App-Key da ist
    const link = $('#dbxAuthLink');
    if (link && k) {
      let t = null;
      const prep = async () => {
        link.classList.add('wait'); link.setAttribute('href', '#');
        try {
          const url = await Store.dropbox.prepareAuth(k.value, p.value);
          if (url) { link.setAttribute('href', url); link.classList.remove('wait'); }
        } catch (e) { console.warn(e); }
      };
      k.addEventListener('input', () => { clearTimeout(t); t = setTimeout(prep, 500); });
      link.addEventListener('click', e => {
        if (link.getAttribute('href') === '#') {
          e.preventDefault();
          alert(k.value.trim() ? 'Einen Moment – die Anmeldung wird vorbereitet. Bitte gleich noch einmal tippen.' : 'Bitte zuerst den App-Key deiner Dropbox-App eintragen.');
          if (!k.value.trim()) k.focus(); else prep();
          return;
        }
        toast('Bei Dropbox „Zulassen“, Code kopieren und hier einfügen');
        setTimeout(() => $('#dbxCode')?.focus(), 600);
      });
      if (k.value.trim()) prep();
    }
    const f = $('#importFile');
    f.addEventListener('change', async () => {
      const file = f.files[0]; if (!file) return;
      try {
        const obj = JSON.parse(await file.text());
        const n = (obj.contacts || []).length;
        if (confirm(`Sicherung mit ${n} Kontakten einspielen? Die Daten werden mit dem aktuellen Bestand zusammengeführt (nichts wird überschrieben, was neuer ist).`)) {
          Store.importData(obj); toast('Sicherung eingespielt');
        }
      } catch { alert('Die Datei ist keine gültige CRM-Sicherung.'); }
      f.value = '';
    });
  }

  /* ---------- Kontakt-Brain ---------- */
  const BRAIN_KEY = 'vbcrm.brainOpts';
  const bs = Object.assign({ suggest: true, gruppen: true, firma: false, ort: false, depth: 0 },
    (() => { try { return JSON.parse(localStorage.getItem(BRAIN_KEY)) || {}; } catch { return {}; } })());
  const saveBs = () => { try { localStorage.setItem(BRAIN_KEY, JSON.stringify(bs)); } catch { /* egal */ } };
  let brainView = null, brainSel = null;

  function viewBrain() {
    const contacts = Store.all('contacts');
    const chip = (k, l) => `<button type="button" class="bchip ${bs[k] ? 'on' : ''}" data-action="brain-opt" data-id="${k}" aria-pressed="${!!bs[k]}">${l}</button>`;
    return `<div class="brain">
      <canvas id="brainCanvas" aria-label="Beziehungsnetz deiner Kontakte"></canvas>
      <div class="brain-tools">
        <div class="brain-search">${icon('search')}<input id="brainSearch" type="search" placeholder="Person suchen …" list="brainNames" autocomplete="off">
          <datalist id="brainNames">${contacts.map(c => `<option value="${esc(fullName(c))}">`).join('')}</datalist></div>
        <div class="brain-chips">
          ${chip('suggest', `${icon('spark')} Vorschläge`)}${chip('gruppen', '# Gruppen')}${chip('firma', '# Firmen')}${chip('ort', '# Orte')}
          <select id="brainDepth" class="bselect" aria-label="Tiefe">${[[0, 'Alle Ebenen'], [1, '1 Ebene'], [2, '2 Ebenen'], [3, '3 Ebenen']]
            .map(([v, l]) => `<option value="${v}" ${+bs.depth === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <button type="button" class="bchip" data-action="brain-fit" title="Alles zeigen" aria-label="Alles zeigen">${icon('expand')}</button>
        </div>
      </div>
      <div class="brain-legend">
        <span><i style="background:#a882ff"></i>Ich</span><span><i style="background:${Net.STATUS_COLOR.kunde}"></i>Kunde</span>
        <span><i style="background:${Net.STATUS_COLOR.interessent}"></i>Interessent</span><span><i style="background:${Net.STATUS_COLOR.lead}"></i>Lead</span><span><i style="background:${Net.STATUS_COLOR.kein}"></i>Kein Interesse</span>
        <span class="lg-edges"><b style="background:${Net.EDGE_COLOR.ueber}"></b>Empfehlung</span><span class="lg-edges"><b style="background:${Net.EDGE_COLOR.fam}"></b>Familie</span><span class="lg-edges"><b style="background:repeating-linear-gradient(90deg, ${Net.EDGE_COLOR.fam} 0 2px, transparent 2px 5px)"></b>Familie (abgeleitet)</span>
        <span class="lg-edges"><b style="background:${Net.EDGE_COLOR.work}"></b>Beruf</span><span class="lg-edges"><b style="background:${Net.EDGE_COLOR.soc}"></b>Privat</span><span class="lg-edges"><b style="background:repeating-linear-gradient(90deg, ${Net.EDGE_COLOR.soc} 0 1px, transparent 1px 4px)"></b>Gleiche Gruppe</span>
        <span class="lg-edges"><b class="dash"></b>Vorschlag</span>
      </div>
      <aside class="brain-panel" id="brainPanel" hidden></aside>
      ${!contacts.length ? `<div class="brain-empty"><h2>Dein Kontakt-Brain</h2>
        <p>Du bist der Mittelpunkt. Jede Person, die du anlegst, hängt an dir – oder an der Person, über die du sie kennengelernt hast. So wächst dein Netz.</p>
        <div class="btn-row"><button class="btn btn-primary" data-action="new-contact">${icon('plus')} Erste Person anlegen</button><button class="btn" data-action="load-sample">Beispieldaten laden</button></div></div>` : ''}
      <div class="brain-hint">Klick = Details · Doppelklick = Profil · Ziehen = Verschieben · Scrollen/Pinch = Zoom</div>
    </div>`;
  }

  const brainGraph = () => Net.limitDepth(Net.buildGraph(bs), brainSel && !brainSel.startsWith('g:') ? brainSel : 'me', +bs.depth);

  function afterBrain(id) {
    if (id) brainSel = id;
    brainView = new Net.View($('#brainCanvas'), {
      onSelect: nid => { brainSel = nid; if (+bs.depth) updateBrain(); else renderBrainPanel(); },
      onOpen: n => openNode(n.id),
      panelOffset: () => {
        const p = $('#brainPanel');
        if (!p || p.hidden) return { x: 0, y: 0 };
        return window.innerWidth > 860 ? { x: p.offsetWidth / 2, y: 0 } : { x: 0, y: p.offsetHeight / 2 };
      },
    });
    brainView.setData(brainGraph(), { fitIfNew: !id });
    if (brainSel) {
      brainView.selectId(brainSel, true);
      if (id) setTimeout(() => brainView && brainView.focusOn(brainSel, 1.3), 650);
    }
    renderBrainPanel();
    const s = $('#brainSearch');
    const find = exact => {
      const q = Net.norm(s.value); if (!q) return;
      const all = Store.all('contacts');
      const hit = all.find(c => Net.norm(fullName(c)) === q) || (!exact && all.find(c => Net.norm(fullName(c)).includes(q)));
      if (hit) { brainFocus(hit.id); s.blur(); }
    };
    s.addEventListener('input', () => find(true));
    s.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); find(false); } });
    $('#brainDepth').addEventListener('change', e => { bs.depth = +e.target.value; saveBs(); updateBrain(); brainView.reheat(); });
  }

  function updateBrain() {
    if (!brainView) return;
    if (Store.all('contacts').length) $('.brain-empty')?.remove();
    brainView.setData(brainGraph());
    if (brainSel) brainView.selectId(brainSel, true);
    const dl = $('#brainNames');
    if (dl) dl.innerHTML = Store.all('contacts').map(c => `<option value="${esc(fullName(c))}">`).join('');
    renderBrainPanel();
  }

  function brainFocus(id) {
    brainSel = id;
    if (+bs.depth) updateBrain();
    if (!brainView) return;
    brainView.selectId(id, true);
    brainView.focusOn(id);
    renderBrainPanel();
  }

  function openNode(id) {
    if (id === 'me') meForm();
    else if (!id.startsWith('g:')) location.hash = '#/kontakt/' + id;
  }

  function renderBrainPanel() {
    const p = $('#brainPanel');
    if (!p) return;
    const id = brainSel;
    const node = id && brainView ? brainView.byId.get(id) : null;
    const valid = id && (id === 'me' || (id.startsWith('g:') ? node : Store.get('contacts', id)));
    if (!valid) { p.hidden = true; p.innerHTML = ''; return; }
    p.hidden = false;
    const close = `<button type="button" class="icon-btn" data-action="brain-close" aria-label="Schließen">${icon('x')}</button>`;
    let h;
    if (id === 'me') {
      const contacts = Store.all('contacts');
      const rl = Net.activeRels();
      const viaOk = c => c.ueberId && Store.get('contacts', c.ueberId);
      const ref = contacts.filter(c => viaOk(c) && Net.isReferral(c, rl));
      const fam = contacts.filter(c => viaOk(c) && !Net.isReferral(c, rl)).length;
      const direct = contacts.length - ref.length - fam;
      const multi = contacts.map(c => ({ c, n: ref.filter(o => o.ueberId === c.id).length })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 5);
      const me = Store.get('profile', 'me') || {};
      const ini = esc(meName().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase());
      const top = Net.suggestions().filter(s => s.score >= 0.4).slice(0, 4);
      h = `<div class="bp-head"><div class="avatar lg me-av">${ini}</div><div class="bp-title"><strong>${esc(meName())}</strong>
          <div class="bp-sub">${esc([me.rolle, me.firma].filter(Boolean).join(' · ') || 'Mittelpunkt deines Netzwerks')}</div></div>${close}</div>
        <div class="bp-stats"><div><strong>${contacts.length}</strong><span>Personen</span></div><div><strong>${direct}</strong><span>direkt</span></div><div><strong>${ref.length}</strong><span>über Empfehlung</span></div>${fam ? `<div><strong>${fam}</strong><span>Familie</span></div>` : ''}</div>
        <div class="bp-actions"><button type="button" class="btn btn-sm btn-primary" data-action="new-contact-via" data-id="">${icon('plus')} Person</button>
          <button type="button" class="btn btn-sm" data-action="edit-me">${icon('edit')} Mein Profil</button></div>
        <div class="rel-sec"><h4>Top-Empfehlungsgeber</h4>${multi.length ? multi.map(x => `<div class="rel" data-action="brain-focus" data-id="${x.c.id}"><span class="rel-dot" style="background:${dotFor(x.c.id)}"></span><span class="rel-name">${esc(fullName(x.c))}</span><small>${x.n} Empfehlung${x.n > 1 ? 'en' : ''}</small></div>`).join('') : '<div class="rel-empty">Noch keine Empfehlungen erfasst.</div>'}</div>
        ${(() => {
          const m = new Map();
          contacts.forEach(c => Net.list(c.interessen).forEach(g => { const k = Net.norm(g); if (k) m.set(k, { name: m.get(k)?.name || g, n: (m.get(k)?.n || 0) + 1 }); }));
          const gs = [...m.entries()].filter(([, g]) => g.n >= 2).sort((a, b) => b[1].n - a[1].n);
          return gs.length ? `<div class="rel-sec"><h4>${icon('users')} Gruppen <span>${gs.length}</span></h4>${gs.slice(0, 10).map(([k, g]) => `<div class="rel" data-action="gr-open" data-id="${esc(k)}"><span class="rel-dot" style="background:#2dd4bf"></span><span class="rel-name">${esc(g.name)}</span><small>${g.n} Personen</small></div>`).join('')}</div>` : '';
        })()}
        ${relationsBlock('me', 'brain')}
        ${top.length ? `<div class="rel-sec"><h4>${icon('spark')} Mögliche Verbindungen</h4>${top.map(s => suggestionHtml(s)).join('')}</div>` : ''}`;
    } else if (id.startsWith('g:')) {
      h = `<div class="bp-head"><div class="avatar lg grp-av ${node.fg ? 'fg-av' : ''}">${node.fg ? icon('users') : '#'}</div><div class="bp-title"><strong>${esc(node.label)}</strong><div class="bp-sub">${esc(node.gtype)} · ${node.members.length} Personen</div></div>${close}</div>
        ${node.fg ? `<p class="bp-note">Alle, bei denen „${esc(node.label)}“ unter Gruppen eingetragen ist – sie sind miteinander verknüpft.</p>
          <div class="bp-actions"><button type="button" class="btn btn-sm" data-action="gr-rename" data-id="${esc(node.label)}">${icon('edit')} Umbenennen</button></div>` : ''}
        <div class="rel-sec"><h4>Personen</h4>${node.members.map(m => `<div class="rel" data-action="brain-focus" data-id="${m}"><span class="rel-dot" style="background:${dotFor(m)}"></span><span class="rel-name">${esc(nameById(m))}</span><small>${esc(STATUS[(Store.get('contacts', m) || {}).status]?.label || '')}</small></div>`).join('')}</div>`;
    } else {
      const c = Store.get('contacts', id);
      const last = lastContactDate(id);
      const openTasks = Store.all('tasks').filter(t => t.contactId === id && !t.done).length;
      h = `<div class="bp-head">${avatar(c, 'lg')}<div class="bp-title"><strong>${esc(fullName(c))}</strong>
          <div class="bp-sub">${esc([c.beruf, c.arbeitgeber, c.ort].filter(Boolean).join(' · '))}</div><div class="badges">${statusBadge(c)}${stageBadge(c)}</div></div>${close}</div>
        <div class="bp-actions"><button type="button" class="btn btn-sm btn-primary" data-action="open-contact" data-id="${c.id}">Profil öffnen</button>
          <button type="button" class="btn btn-sm" data-action="ai-capture" data-id="${c.id}">${icon('spark')} Notiz erfassen</button>
          ${missingBtn(c, true)}
          <button type="button" class="btn btn-sm" data-action="new-contact-via" data-id="${c.id}">${icon('plus')} Person über ${esc(c.vorname || fullName(c))}</button>
          ${c.telefon ? `<a class="btn btn-sm" href="tel:${esc(telHref(c.telefon))}" aria-label="Anrufen">${icon('phone')}</a>` : ''}</div>
        <div class="bp-stats"><div><strong>${last ? ago(last) : '–'}</strong><span>letzter Kontakt</span></div><div><strong>${openTasks}</strong><span>offene Aufgaben</span></div><div><strong>${c.status === 'kunde' ? 'Kunde' : (STATUS[c.status]?.label || '–')}</strong><span>Status</span></div></div>
        ${Net.list(c.interessen).length ? `<div class="bp-tags">${Net.list(c.interessen).map(i => `<span class="tag">${esc(i)}</span>`).join('')}</div>` : ''}
        ${relationsBlock(id, 'brain')}`;
    }
    p.innerHTML = h;
  }

  /* ---------- Export / Beispieldaten ---------- */
  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function exportCsv() {
    const cols = [['Anrede', 'anrede'], ['Vorname', 'vorname'], ['Nachname', 'nachname'], ['Firma', 'firma'], ['Geburtsdatum', c => fmtDate(c.geburtsdatum)],
      ['Telefon', 'telefon'], ['E-Mail', 'email'], ['Straße', 'strasse'], ['PLZ', 'plz'], ['Ort', 'ort'], ['Beruf', 'beruf'], ['Arbeitgeber', 'arbeitgeber'],
      ['Familienstand', 'familienstand'], ['Kinder', 'kinder'], ['Status', c => STATUS[c.status]?.label || ''], ['Phase', c => STAGE[c.stage]?.label || ''],
      ['Quelle', 'quelle'], ['Kennengelernt über', c => c.ueberId ? nameById(c.ueberId) : (c.empfohlenVon || 'direkt')],
      ['Gruppen', c => Net.list(c.interessen).join(', ')], ['Potenzial', c => c.potenzial ? String(c.potenzial).replace('.', ',') : ''],
      ['Tags', c => (c.tags || []).join(', ')], ['Notizen', 'notizen']];
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [cols.map(c => q(c[0])).join(';'), ...Store.all('contacts').sort((a, b) => sortName(a).localeCompare(sortName(b), 'de'))
      .map(c => cols.map(([, k]) => q(typeof k === 'function' ? k(c) : c[k])).join(';'))];
    download(`kontakte-${todayISO()}.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  }

  function loadSample() {
    const d = n => addDays(todayISO(), n);
    const bday = (year, inDays) => `${year}-${d(inDays).slice(5)}`;
    const at = (n, time = '10:00') => `${d(n)}T${time}`;
    Store.batch(() => {
      const mk = c => Store.upsert('contacts', { ...c, tags: [...(c.tags || []), 'Beispiel'], stageChangedAt: Date.now() });
      const max = mk({ anrede: 'Herr', vorname: 'Max', nachname: 'Mustermann', geburtsdatum: bday(1986, 12), telefon: '0171 1234567', email: 'max.mustermann@example.com', strasse: 'Musterstraße 1', plz: '80331', ort: 'München', beruf: 'Ingenieur', arbeitgeber: 'Muster GmbH', familienstand: 'verheiratet', kinder: 2, status: 'kunde', stage: '', quelle: 'Netzwerk', interessen: ['Golf', 'Tennis'], notizen: 'Möchte mit 60 in Rente. Interessiert an nachhaltigen Fonds.' });
      const julia = mk({ anrede: 'Frau', vorname: 'Julia', nachname: 'Wagner', geburtsdatum: '1991-07-02', telefon: '0176 4443322', email: 'julia.wagner@example.com', ort: 'München', beruf: 'Lehrerin', status: 'interessent', stage: 'termin', quelle: 'Empfehlung', ueberId: max.id, potenzial: 2000, interessen: ['Yoga'] });
      const anna = mk({ anrede: 'Frau', vorname: 'Anna', nachname: 'Schmidt', geburtsdatum: '1994-03-14', telefon: '0160 9876543', email: 'anna.schmidt@example.com', ort: 'Augsburg', beruf: 'Ärztin', arbeitgeber: 'Klinikum Augsburg', familienstand: 'ledig', status: 'interessent', stage: 'analyse', quelle: 'Empfehlung', ueberId: julia.id, potenzial: 3500, interessen: ['Yoga', 'Reisen'], tags: ['Akademikerin'] });
      const thomas = mk({ anrede: 'Herr', vorname: 'Thomas', nachname: 'Becker', telefon: '0152 5551234', ort: 'Freising', beruf: 'Selbstständig', status: 'lead', stage: 'neu', quelle: 'Social Media', interessen: ['Fußball'], tags: ['Selbstständig'], notizen: 'Spielt Fußball mit Lukas Klein. Sucht Absicherung als Selbstständiger.' });
      mk({ anrede: 'Herr', vorname: 'Peter', nachname: 'Neumann', ort: 'Erding', status: 'interessent', stage: 'verloren', quelle: 'Empfehlung', ueberId: thomas.id, notizen: 'Hat bereits einen Berater, kein Bedarf.' });
      const sabine = mk({ anrede: 'Frau', vorname: 'Sabine', nachname: 'Hoffmann', geburtsdatum: bday(1979, 25), telefon: '089 1234567', email: 'hoffmann@example.com', strasse: 'Lindenweg 7', plz: '85540', ort: 'Haar', beruf: 'Bankkauffrau', familienstand: 'verheiratet', kinder: 1, status: 'kunde', stage: '', quelle: 'Bestandskunde', interessen: ['Tennis', 'Yoga'], tags: ['Hauskauf'] });
      mk({ anrede: 'Herr', vorname: 'Michael', nachname: 'Hoffmann', telefon: '0172 7778899', strasse: 'Lindenweg 7', plz: '85540', ort: 'Haar', beruf: 'Elektriker', arbeitgeber: 'Stadtwerke München', status: 'lead', stage: 'kontakt', quelle: 'Bestandskunde', interessen: ['Fußball'] });
      const lukas = mk({ anrede: 'Herr', vorname: 'Lukas', nachname: 'Klein', telefon: '0151 2223344', ort: 'Dachau', beruf: 'IT-Berater', arbeitgeber: 'Stadtwerke München', status: 'interessent', stage: 'angebot', quelle: 'Netzwerk', potenzial: 5000, interessen: ['Golf', 'Fußball'] });
      const rel = (x, y, pick) => Store.upsert('relations', Net.makeRel(x.id, y.id, pick));
      rel(max, sabine, 'freund');
      rel(julia, anna, 'freund');
      const act = (c, type, date, text) => Store.upsert('activities', { contactId: c.id, type, date, text });
      act(max, 'termin', at(-400, '18:00'), 'Jahresgespräch: Altersvorsorge geprüft, BU-Beitrag angepasst.');
      act(anna, 'anruf', at(-6, '12:30'), 'Erstgespräch: sucht Vermögensaufbau, ca. 500 €/Monat Sparrate möglich.');
      act(anna, 'termin', at(-2, '17:00'), 'Analysegespräch: Ziele Eigentumswohnung in 8 Jahren + Altersvorsorge. Unterlagen bekommen.');
      act(julia, 'whatsapp', at(-3, '20:15'), 'Kontakt über Max – Termin für Dienstag vereinbart.');
      act(sabine, 'termin', at(-30, '15:00'), 'Anschlussfinanzierung besprochen, Bausparvertrag läuft gut.');
      Store.upsert('activities', { contactId: julia.id, type: 'termin', date: at(2, '17:30'), ende: '18:30', titel: 'Erstgespräch', ort: 'Büro', text: 'Ziele und Ausgangslage klären.' });
      Store.upsert('activities', { contactId: lukas.id, type: 'termin', date: at(6, '11:00'), ende: '12:00', titel: 'Beratung / Konzept', ort: 'Online (Video)', text: 'Angebot vorstellen.' });
      act(lukas, 'email', at(-1, '09:10'), 'Konzept „Depot + bAV" geschickt.');
      const task = (c, title, due, prio = 'normal') => Store.upsert('tasks', { contactId: c ? c.id : '', title, due, prio, done: false });
      task(thomas, 'Erstanruf', d(-1), 'hoch');
      task(julia, 'Termin bestätigen', d(0));
      task(anna, 'Konzept vorbereiten', d(2), 'hoch');
      task(lukas, 'Angebot nachfassen', d(4));
      task(null, 'Monatsplanung & Empfehlungsliste durchgehen', d(9));
    });
    toast('Beispieldaten geladen');
  }
  function removeSample() {
    const ids = Store.all('contacts').filter(c => (c.tags || []).includes('Beispiel')).map(c => c.id);
    if (!ids.length || !confirm(`${ids.length} Beispiel-Kontakte inkl. Aufgaben und Einträgen entfernen?`)) return;
    Store.batch(() => ids.forEach(deleteContactCascade));
    toast('Beispieldaten entfernt');
  }
  function deleteContactCascade(id) {
    for (const col of ['activities', 'tasks']) Store.all(col).filter(x => x.contactId === id).forEach(x => Store.remove(col, x.id));
    Store.all('relations').filter(r => r.a === id || r.b === id).forEach(r => Store.remove('relations', r.id));
    Store.remove('contacts', id);
  }

  /* ================= Aktionen ================= */
  const confirmDelete = (col, id, what) => { if (confirm(`${what} wirklich löschen?`)) { Store.remove(col, id); closeModal(); toast('Gelöscht'); } };
  const ACTIONS = {
    'new-menu': () => openModal({
      title: 'Neu anlegen',
      body: `<div class="choice">
        <button type="button" class="choice-btn choice-ai" data-action="ai-capture" data-id="${current.view === 'kontakt' ? esc(current.id) : ''}">${icon('spark')}<span>Aus Notiz erfassen</span></button>
        <button type="button" class="choice-btn" data-action="new-contact">${icon('users')}<span>Kontakt</span></button>
        <button type="button" class="choice-btn" data-action="new-termin" data-id="${current.view === 'kontakt' ? 'c:' + esc(current.id) : ''}">${icon('calendar')}<span>Termin</span></button>
        <button type="button" class="choice-btn" data-action="new-activity" data-id="${current.view === 'kontakt' ? esc(current.id) : ''}">${icon('note')}<span>Gesprächsnotiz</span></button>
        <button type="button" class="choice-btn" data-action="new-task" data-id="${current.view === 'kontakt' ? esc(current.id) : ''}">${icon('check')}<span>Aufgabe</span></button>
      </div>`,
    }),
    'new-contact': () => contactForm(),
    'new-lead': () => contactForm({ status: 'lead', stage: 'neu' }),
    'edit-contact': id => contactForm(Store.get('contacts', id)),
    'delete-contact': id => {
      const c = Store.get('contacts', id);
      if (!c || !confirm(`${fullName(c)} inkl. aller Einträge und Aufgaben löschen?`)) return;
      Store.batch(() => deleteContactCascade(id));
      closeModal(); location.hash = '#/kontakte'; toast('Kontakt gelöscht');
    },
    'open-contact': id => { location.hash = '#/kontakt/' + id; },
    'new-activity': id => activityForm({ contactId: id || '' }),
    'edit-activity': id => { const a = Store.get('activities', id); if (a && isTermin(a)) terminForm(a); else activityForm(a); },
    // Kalender & Termine
    'edit-termin': id => terminForm(Store.get('activities', id)),
    'new-termin': id => {
      const [k, v] = String(id || '').split(':');
      terminForm(k === 'd' ? { date: v } : k === 'c' ? { contactId: v, date: todayISO() } : { date: todayISO() });
    },
    'cal-move': id => { const [y, m] = cal.month.split('-').map(Number); const d = new Date(y, m - 1 + Number(id), 1, 12); cal.month = isoOf(d).slice(0, 7); render(); },
    'cal-today': () => { cal.month = todayISO().slice(0, 7); cal.day = todayISO(); render(); },
    'cal-day': id => { cal.day = id; if (id.slice(0, 7) !== cal.month) cal.month = id.slice(0, 7); render(); if (innerWidth < 900) setTimeout(() => $('.cal-daycard')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); },
    'cal-toggle': id => { cal[id] = !cal[id]; saveCal(); render(); },
    'delete-activity': id => confirmDelete('activities', id, 'Diesen Eintrag'),
    'new-task': id => taskForm({ contactId: id || '' }),
    'edit-task': id => taskForm(Store.get('tasks', id)),
    'delete-task': id => confirmDelete('tasks', id, 'Diese Aufgabe'),
    'toggle-task': id => {
      const t = Store.get('tasks', id);
      if (!t) return;
      Store.upsert('tasks', { id, done: !t.done, doneAt: !t.done ? Date.now() : null });
    },
    'auto-save': () => {
      const val = { geburtstag: $('#autoGb').checked, folge: $('#autoFu').checked, folgeTag: Number($('#autoFuTag').value), folgeMonate: Math.max(1, Number($('#autoFuMon').value) || 11) };
      Store.upsert('profile', { id: 'me', ...(Store.get('profile', 'me') || {}), autoTermine: val });
      const n = syncAutoTasks();
      toast(n ? `Gespeichert · ${n} Aufgabe${n > 1 ? 'n' : ''} angepasst` : 'Gespeichert');
      render();
    },
    // Pipeline: Reaktivieren & Empfehlungen fragen
    'reactivate': () => reactivateForm(),
    're-all': id => $$('.re-list input[type=checkbox]').forEach(x => { x.checked = !!id; }),
    'empf-nein': id => empfAsk(id, 'nein'),
    'empf-ja': id => { empfAsk(id, 'ja'); contactForm({ ueberId: id, status: 'lead', stage: 'neu', quelle: 'Empfehlung' }); },
    'empf-undo': () => {
      if (!empfUndo) return;
      const u = empfUndo; empfUndo = null;
      Store.upsert('contacts', { id: u.id, ...u.prev });
    },
    'filter-status': id => { cf.status = id; render(); },
    'task-tab': id => { taskTab = id; render(); },
    'sync-now': () => Store.syncNow(),
    'dbx-auth': async () => {
      // Fenster SOFORT beim Antippen öffnen – Handy-Browser blockieren Fenster, die erst nach einer Wartezeit aufgehen
      let w = null;
      try { w = window.open('', '_blank'); } catch { w = null; }
      try {
        const url = await Store.dropbox.startAuth($('#dbxKey').value, $('#dbxPath').value);
        // Rückfallebene: Link zum Antippen, falls sich kein Fenster geöffnet hat
        const box = $('#dbxLinkBox');
        if (box) box.innerHTML = `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">${icon('link')} Dropbox-Anmeldung öffnen</a><span class="muted small">falls sich nichts geöffnet hat</span>`;
        if (w && !w.closed) {
          try { w.opener = null; } catch { /* egal */ }
          w.location.href = url;
          toast('Dropbox geöffnet – „Zulassen“, Code kopieren und hier einfügen');
        } else toast('Bitte „Dropbox-Anmeldung öffnen“ antippen');
      } catch (e) { if (w) w.close(); alert(e.message); }
    },
    'dbx-finish': async (id, el) => {
      el.disabled = true; el.textContent = 'Verbinde …';
      try { await Store.dropbox.finishAuth($('#dbxCode').value); toast('Dropbox verbunden ✓'); render(); }
      catch (e) { alert(e.message); el.disabled = false; el.textContent = 'Verbinden'; }
    },
    'dbx-disconnect': async () => {
      if (!confirm('Verbindung zur Dropbox auf diesem Gerät trennen? Die Daten in der Dropbox bleiben erhalten.')) return;
      await Store.dropbox.disconnect(); render();
    },
    'export-json': () => download(`crm-sicherung-${todayISO()}.json`, JSON.stringify(Store.exportData(), null, 1), 'application/json'),
    'export-csv': exportCsv,
    'import-json': () => $('#importFile').click(),
    'load-sample': loadSample,
    'remove-sample': removeSample,
    // Brain & Verbindungen
    'new-relation': id => relationForm({ x: id }),
    'edit-relation': data => { const [rid, viewer] = data.split('|'); const r = Store.get('relations', rid); if (r) relationForm({ x: viewer, rel: r }); },
    'delete-relation': id => confirmDelete('relations', id, 'Diese Verbindung'),
    'accept-suggest': data => { const [a, b, pick] = data.split('|'); relationForm({ x: a, y: b, pick }); },
    'ignore-suggest': data => { const [a, b] = data.split('|'); Store.upsert('relations', { a, b, type: 'ignore' }); toast('Vorschlag ausgeblendet'); },
    // Handy: „5 für einen Termin“
    'm-next5': () => { mPicks = null; render(); window.scrollTo(0, 0); },
    'm-pause': id => {
      const c = Store.get('contacts', id);
      if (!c) return;
      Store.upsert('contacts', { id, terminPause: addDays(todayISO(), TERMIN_PAUSE_TAGE) });
      mPicks = (mPicks || []).filter(x => x !== id);
      const next = terminKandidaten().find(x => !mShown.has(x.c.id));  // Lücke mit der/dem Nächsten auffüllen
      if (next) { mPicks.push(next.c.id); mShown.add(next.c.id); }
      toast(`${fullName(c)} ${TERMIN_PAUSE_TAGE} Tage pausiert`);
      render();
    },
    'kin-hide': data => {
      const [a, b] = data.split('|');
      Store.upsert('relations', { a, b, type: 'ignore', kin: true });
      toast(`${nameById(b)} ausgeblendet – keine Familienverbindung`);
    },
    'kin-show': id => {
      Store.batch(() => Store.all('relations').filter(r => r.type === 'ignore' && r.kin && (r.a === id || r.b === id)).forEach(r => Store.remove('relations', r.id)));
      toast('Wieder eingeblendet');
    },
    'edit-me': () => meForm(),
    'new-contact-via': id => contactForm({ ueberId: id || '', status: 'lead', stage: 'neu' }),
    'brain-focus': id => { if (current.view === 'brain') brainFocus(id); else location.hash = '#/brain/' + id; },
    'gr-open': key => {
      const gid = 'g:i:' + key;
      if (!bs.gruppen) { bs.gruppen = true; saveBs(); }
      if (current.view === 'brain') { updateBrain(); brainView?.reheat(); setTimeout(() => brainFocus(gid), 60); }
      else location.hash = '#/brain/' + gid;
    },
    // Gruppe bei allen Mitgliedern umbenennen (z. B. „Tennis“ → „TC Dachau“)
    'gr-rename': old => {
      const name = (prompt(`Neuer Name für die Gruppe „${old}“ (gilt für alle Mitglieder):`, old) || '').trim().replace(/,/g, ' ');
      if (!name || name === old) return;
      const k = Net.norm(old);
      const cs = Store.all('contacts').filter(c => Net.list(c.interessen).some(g => Net.norm(g) === k));
      Store.batch(() => cs.forEach(c => {
        const list = Net.list(c.interessen).map(g => (Net.norm(g) === k ? name : g));
        Store.upsert('contacts', { id: c.id, interessen: list.filter((g, i) => list.findIndex(x => Net.norm(x) === Net.norm(g)) === i) });
      }));
      toast(`Gruppe umbenannt · ${cs.length} Personen`);
      if (current.view === 'brain') { updateBrain(); setTimeout(() => brainFocus('g:i:' + Net.norm(name)), 60); }
    },
    'brain-close': () => { brainSel = null; brainView?.select(null, true); if (+bs.depth) updateBrain(); else renderBrainPanel(); },
    'brain-opt': (k, el) => { bs[k] = !bs[k]; saveBs(); el.classList.toggle('on', bs[k]); el.setAttribute('aria-pressed', bs[k]); updateBrain(); brainView?.reheat(); },
    'brain-fit': () => brainView?.fit(true),
    // Freitext-Erfassung & Schlagwörter
    'ai-capture': id => aiCaptureForm(id || (current.view === 'kontakt' ? current.id : '')),
    'ai-back': () => aiCaptureForm(aiFocus),
    // Fehlende Daten
    'fill-missing': id => { fillQueue = null; missingForm(id); },
    'fill-queue': () => { fillQueue = incompleteContacts().map(x => x.c.id); if (fillQueue.length) missingForm(fillQueue[0]); },
    'fill-skip': id => { const i = fillQueue ? fillQueue.indexOf(id) : -1; if (i >= 0 && fillQueue[i + 1]) missingForm(fillQueue[i + 1]); },
    'ai-save-key': async (id, el) => {
      const k = $('#aiKey').value.trim();
      if (!k) { alert('Bitte den API-Key einfügen.'); return; }
      AI.setKey(k);
      el.disabled = true; el.textContent = 'Prüfe …';
      try { await AI.test(); toast('KI-Auswertung aktiv ✓'); }
      catch (e) { alert('Der Key wurde gespeichert, aber der Test schlug fehl:\n' + e.message); }
      render();
    },
    'ai-test': async (id, el) => {
      el.disabled = true; el.textContent = 'Prüfe …';
      try { await AI.test(); toast('Verbindung zur KI funktioniert ✓'); }
      catch (e) { alert(e.message); }
      el.disabled = false; el.textContent = 'Verbindung testen';
    },
    'ai-remove-key': () => { if (confirm('API-Key von diesem Gerät entfernen?')) { AI.setKey(''); render(); } },
    'kw-save': () => {
      const norm = v => v.split('\n').map(l => l.trim()).filter(Boolean).join('\n');
      const val = { interessen: norm($('#kwInteressen').value), themen: norm($('#kwThemen').value) };
      Object.keys(val).forEach(k => { if (val[k] === norm(Erkennung.DEFAULTS[k])) val[k] = ''; });
      Store.upsert('profile', { id: 'me', ...(Store.get('profile', 'me') || {}), schlagworte: val });
      toast('Schlagwörter gespeichert'); render();
    },
    'kw-expand': async (id, el) => {
      el.disabled = true; el.innerHTML = `${icon('spark')} KI arbeitet …`;
      await kwRun(true);
      if (current.view === 'einstellungen') render();
    },
    'kw-undo': id => {
      if (!confirm('Diese KI-Ergänzung wieder entfernen?')) return;
      kwUndo(Number(id)); toast('Ergänzung entfernt'); render();
    },
    'kw-reset': () => {
      if (!confirm('Eigene Schlagwörter verwerfen und die Standardliste verwenden?')) return;
      Store.upsert('profile', { id: 'me', ...(Store.get('profile', 'me') || {}), schlagworte: { interessen: '', themen: '' } });
      toast('Standardliste wiederhergestellt'); render();
    },
  };

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const inner = e.target.closest('a[href], input, select, textarea, label');
    if (inner && inner !== el && el.contains(inner)) return; // Links/Felder innerhalb einer Zeile normal behandeln
    const fn = ACTIONS[el.dataset.action];
    if (!fn) return;
    e.preventDefault();
    fn(el.dataset.id, el, e);
  });
  document.addEventListener('change', e => {
    if (e.target.matches('[data-stage-select]')) setStage(e.target.dataset.id, e.target.value);
    if (e.target.id === 'kwAuto') { saveKwKI({ auto: e.target.checked }); toast(e.target.checked ? 'KI-Erweiterung eingeschaltet' : 'KI-Erweiterung ausgeschaltet'); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && modalOpen()) closeModal(); });

  /* ================= Handy-Ansicht (mobil.html) – ohne Brain, nur das Nötigste ================= */
  const MOBIL = document.body.classList.contains('mobil');
  const M_VIEWS = new Set(['mobil', 'kontakt', 'einstellungen']);           // mehr gibt es am Handy nicht
  let mDraft = { name: '', telefon: '', ueber: '', gruppen: [], neueGruppen: '', notiz: '' };
  let mLast = null;                                                          // zuletzt angelegte Person
  let mShown = new Set(), mPicks = null;                                     // „5 für einen Termin“

  const allGroups = () => {
    const m = new Map();
    Store.all('contacts').forEach(c => Net.list(c.interessen).forEach(g => { const k = Net.norm(g); if (k) m.set(k, { name: m.get(k)?.name || g, n: (m.get(k)?.n || 0) + 1 }); }));
    return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'de'));
  };
  const viaMatch = txt => {
    const t = (txt || '').trim();
    if (!t) return null;
    const exact = Store.all('contacts').find(c => Net.norm(fullName(c)) === Net.norm(t));
    if (exact) return exact;
    const f = Erkennung.findContact(t, Store.all('contacts'), 0.85);
    return f ? f.c || f : null;
  };

  function viewMobil(sub) {
    if (sub === 'neu') return mobilNeu();
    if (sub === 'termin5') return mobilTermin5();
    return mobilHeute();
  }

  function mobilHeute() {
    const today = todayISO();
    const termine = upcomingTermine().filter(a => tDay(a) <= addDays(today, 7));
    const due = Store.all('tasks').filter(t => !t.done && t.due && t.due <= today).sort((a, b) => a.due.localeCompare(b.due));
    const cfg = Store.config();
    return `${!cfg.connected ? `<div class="m-hint">${icon('cloud')}<span>Noch nicht mit der Dropbox verbunden – <a href="#/einstellungen">jetzt verbinden</a>, damit du hier dieselben Daten wie am PC hast.</span></div>` : ''}
      <a class="m-big" href="#/mobil/termin5">${icon('spark')}<span><strong>5 Personen für einen Termin</strong><small>Wo es gerade am realistischsten ist – noch keine Kunden</small></span></a>
      <section class="card"><div class="card-head"><h2>${icon('calendar')} Termine</h2><span class="muted small">nächste 7 Tage</span></div>
        ${termine.length ? terminList(termine) : empty('Keine Termine in den nächsten 7 Tagen.')}</section>
      ${due.length ? `<section class="card"><div class="card-head"><h2>${icon('check')} Heute zu erledigen</h2><span class="muted small">${due.length}</span></div>
        <div class="list">${due.slice(0, 12).map(t => taskRow(t, true)).join('')}</div>${due.length > 12 ? `<p class="muted small">… und ${due.length - 12} weitere</p>` : ''}</section>` : ''}
      <a class="btn m-add" href="#/mobil/neu">${icon('plus')} Person hinzufügen</a>`;
  }

  function mobilNeu() {
    const groups = allGroups().slice(0, 16);
    const via = viaMatch(mDraft.ueber);
    const names = Store.all('contacts').map(fullName).sort((a, b) => a.localeCompare(b, 'de'));
    return `${mLast && Store.get('contacts', mLast) ? `<div class="m-ok">${icon('checkmark')} <span><strong>${esc(fullName(Store.get('contacts', mLast)))}</strong> gespeichert</span> <a href="#/kontakt/${mLast}">Öffnen</a></div>` : ''}
      <form class="card m-form" id="mForm" autocomplete="off">
        <label class="field"><span>Name *</span><input name="name" value="${esc(mDraft.name)}" placeholder="Vor- und Nachname" autocapitalize="words" required></label>
        <label class="field"><span>Telefon</span><input name="telefon" type="tel" inputmode="tel" value="${esc(mDraft.telefon)}" placeholder="0171 …"></label>
        <label class="field"><span>Über wen?</span><input name="ueber" list="mNames" value="${esc(mDraft.ueber)}" placeholder="Name – leer = direkt (ich)">
          <small class="m-via ${via ? 'ok' : ''}" id="mVia">${mDraft.ueber ? (via ? `→ ${esc(fullName(via))} (Empfehlung)` : 'Unbekannt – wird nur als Notiz übernommen') : 'Direkt kennengelernt'}</small></label>
        <datalist id="mNames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <div class="field"><span>Gruppen</span>
          ${groups.length ? `<div class="m-chips">${groups.map(g => `<label class="chip-check"><input type="checkbox" name="g" value="${esc(g.name)}" ${mDraft.gruppen.some(x => Net.norm(x) === Net.norm(g.name)) ? 'checked' : ''}><span>${esc(g.name)}</span></label>`).join('')}</div>` : ''}
          <input name="neueGruppen" value="${esc(mDraft.neueGruppen)}" placeholder="Neue Gruppe(n), mit Komma trennen"></div>
        <label class="field"><span>Notizen</span><textarea name="notiz" rows="4" placeholder="Was weißt du über die Person? (Mikrofon der Tastatur zum Diktieren)">${esc(mDraft.notiz)}</textarea></label>
        <button class="btn btn-primary m-save" type="submit">${icon('plus')} Speichern</button>
      </form>`;
  }
  function afterMobil(sub) {
    if (sub !== 'neu') return;
    const f = $('#mForm');
    if (!f) return;
    const read = () => {
      mDraft = { name: f.name.value, telefon: f.telefon.value, ueber: f.ueber.value,
        gruppen: $$('input[name=g]:checked', f).map(x => x.value), neueGruppen: f.neueGruppen.value, notiz: f.notiz.value };
    };
    f.addEventListener('input', () => {
      read();
      const via = viaMatch(mDraft.ueber), el = $('#mVia');
      el.className = 'm-via' + (via ? ' ok' : '');
      el.textContent = mDraft.ueber ? (via ? `→ ${fullName(via)} (Empfehlung)` : 'Unbekannt – wird nur als Notiz übernommen') : 'Direkt kennengelernt';
    });
    f.addEventListener('change', read);
    f.addEventListener('submit', e => {
      e.preventDefault(); read();
      const name = mDraft.name.trim().replace(/\s+/g, ' ');
      if (!name) { f.name.focus(); return; }
      const parts = name.split(' '), nachname = parts.length > 1 ? parts.pop() : '', vorname = parts.join(' ');
      const dup = Store.all('contacts').find(c => Net.norm(fullName(c)) === Net.norm(name)) || (Erkennung.findContact(name, Store.all('contacts'), 0.92) || {}).c;
      if (dup && !confirm(`„${fullName(dup)}“ gibt es schon. Trotzdem neu anlegen?`)) { location.hash = '#/kontakt/' + dup.id; return; }
      const via = viaMatch(mDraft.ueber);
      const gruppen = [...mDraft.gruppen, ...Net.list(mDraft.neueGruppen)].filter((g, i, a) => a.findIndex(x => Net.norm(x) === Net.norm(g)) === i);
      const notiz = [mDraft.notiz.trim(), mDraft.ueber.trim() && !via ? `Kennengelernt über: ${mDraft.ueber.trim()}` : ''].filter(Boolean).join('\n');
      const c = Store.upsert('contacts', { vorname, nachname, telefon: mDraft.telefon.trim(), ueberId: via ? via.id : '', quelle: via ? 'Empfehlung' : '',
        interessen: gruppen, notizen: notiz, status: 'lead', stage: 'neu', stageChangedAt: Date.now() });
      mLast = c.id;
      mDraft = { name: '', telefon: '', ueber: '', gruppen: [], neueGruppen: '', notiz: '' };
      toast(`${fullName(c)} gespeichert`);
      render(); window.scrollTo(0, 0);
    });
  }

  /* ----- „5 Personen für einen Termin“: wer ist am wahrscheinlichsten für einen Termin zu haben? ----- */
  const TERMIN_PAUSE_TAGE = 30;
  const THEMA_ANLASS = /immobil|haus|wohnung|bau|nachwuchs|baby|schwanger|hochzeit|heirat|job|beförder|selbst|gründ|erb|kredit|darlehen|rente|vorsorge/i;
  function terminKandidaten() {
    const today = todayISO(), rl = Net.activeRels(), all = Store.all('contacts');
    const kunden = new Set(all.filter(c => c.status === 'kunde').map(c => c.id));
    const planned = new Set(upcomingTermine().map(a => a.contactId));
    const openTasks = Store.all('tasks').filter(t => !t.done && t.contactId);
    const kin = Net.kinship(rl);
    // Nur wer höchstens bis „Erstkontakt“ gekommen ist (oder noch nicht in der Pipeline steht) – weiter fortgeschrittene laufen schon
    const MAX_STUFE = new Set(['', 'neu', 'kontakt']);
    const STAGE_P = { kontakt: [2, 'Erstkontakt hat stattgefunden'], neu: [1.2, 'Neu in der Pipeline'] };
    const out = [];
    for (const c of all) {
      if (kunden.has(c.id) || c.status === 'inaktiv' || c.keinInteresse || planned.has(c.id) || Net.isChildInFamily(c, rl)) continue;
      if (c.terminPause && c.terminPause > today) continue;
      if (!MAX_STUFE.has(c.stage || '')) continue;
      let s = 0; const why = [];
      const st = STAGE_P[c.stage] || [1, ''];
      s += st[0]; if (st[1]) why.push(st[1]);
      if (c.status === 'interessent') { s += 0.8; if (!st[1]) why.push('Interessent'); }
      const via = c.ueberId && Store.get('contacts', c.ueberId);
      if (via && Net.isReferral(c, rl)) { const k = kunden.has(via.id); s += k ? 1.5 : 0.8; why.push(`Empfehlung von ${fullName(via)}${k ? ' (Kunde)' : ''}`); }
      // kennt Kunden (Beziehung, Familie oder gleiche Gruppe)
      const known = new Set([...rl.filter(r => r.a === c.id || r.b === c.id).map(r => Net.other(r, c.id)), ...(kin.get(c.id)?.keys() || []),
        ...Net.groupsOf(c.id).flatMap(g => g.members)]);
      const kk = [...known].filter(id => kunden.has(id));
      if (kk.length) { s += 0.5 * Math.min(kk.length, 3); why.push(kk.length === 1 ? `Kennt ${nameById(kk[0])} (Kunde)` : `Kennt ${kk.length} deiner Kunden`); }
      const last = lastContactDate(c.id), d = last ? daysBetween(last, today) : null;
      if (d === null) { s += 0.2; }
      else if (d < 3) { s -= 1; }
      else if (d <= 60) { s += 1; why.push(`Letzter Kontakt ${ago(last)}`); }
      else if (d <= 180) { s += 0.5; why.push(`Letzter Kontakt ${ago(last)}`); }
      const thema = [...Net.list(c.tags), c.notizen || ''].find(t => THEMA_ANLASS.test(t));
      if (thema) { s += 0.6; why.push(Net.list(c.tags).includes(thema) ? `Thema: ${thema}` : 'Anlass in den Notizen'); }
      const nb = nextBirthday(c.geburtsdatum);
      if (nb && nb.days <= 14) { s += 0.4; why.push(nb.days === 0 ? 'Hat heute Geburtstag' : `Geburtstag ${nb.days === 1 ? 'morgen' : 'in ' + nb.days + ' Tagen'}`); }
      if (Number(c.potenzial) > 0) { s += 0.3; why.push(`Potenzial ${money(c.potenzial)}`); }
      const task = openTasks.find(t => t.contactId === c.id);
      if (task) { s += 0.3; why.push(`Offen: ${task.title}`); }
      if (!c.telefon) { s -= 1; why.push('Keine Telefonnummer'); }
      out.push({ c, s, why });
    }
    return out.sort((a, b) => b.s - a.s || sortName(a.c).localeCompare(sortName(b.c), 'de'));
  }
  function mobilTermin5() {
    if (!mPicks) {
      const list = terminKandidaten();
      let pool = list.filter(x => !mShown.has(x.c.id));
      if (!pool.length && list.length) { mShown = new Set(); pool = list; }  // alle durch → von vorn
      mPicks = pool.slice(0, 5).map(x => x.c.id);
      mPicks.forEach(id => mShown.add(id));
    }
    const all = terminKandidaten(), byId = new Map(all.map(x => [x.c.id, x]));
    const picks = mPicks.map(id => byId.get(id)).filter(Boolean);
    return `<p class="muted small m-intro">Noch keine Kunden, höchstens auf Stufe „Erstkontakt“, ohne geplanten Termin – sortiert nach Phase, Empfehlung, Nähe zu deinen Kunden, letztem Kontakt und Anlässen.</p>
      ${picks.length ? picks.map((x, i) => `<section class="card m-pick">
        <div class="m-pick-head"><span class="m-rank">${i + 1}</span>${avatar(x.c)}<div class="item-main"><div class="item-title"><a href="#/kontakt/${x.c.id}">${esc(fullName(x.c))}</a></div>
          <div class="item-sub">${statusBadge(x.c)}${stageBadge(x.c)}</div></div></div>
        ${x.why.length ? `<ul class="m-why">${x.why.slice(0, 4).map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
        <div class="m-actions">
          ${x.c.telefon ? `<a class="btn btn-primary" href="tel:${esc(telHref(x.c.telefon))}">${icon('phone')} Anrufen</a><a class="btn" href="https://wa.me/${esc(waNumber(x.c.telefon))}" target="_blank" rel="noopener">${icon('message')} WhatsApp</a>` : ''}
          <button class="btn" data-action="new-termin" data-id="c:${x.c.id}">${icon('calendar')} Termin</button>
          <button class="btn btn-ghost" data-action="m-pause" data-id="${x.c.id}" title="${TERMIN_PAUSE_TAGE} Tage nicht mehr vorschlagen">Nicht jetzt</button>
        </div></section>`).join('')
      : `<section class="card">${empty('Gerade niemand passend – alle Nicht-Kunden bis Stufe „Erstkontakt“ haben schon einen Termin, sind pausiert oder als „kein Interesse“ markiert.')}</section>`}
      <div class="m-row"><button class="btn" data-action="m-next5">Andere 5</button><a class="btn btn-ghost" href="#/mobil">Zurück</a></div>`;
  }

  /* ================= Router & Rendering ================= */
  const NAV = [
    { id: 'brain', label: 'Kontakt-Brain', short: 'Brain', icon: 'brain' },
    { id: 'dashboard', label: 'Übersicht', short: 'Start', icon: 'home' },
    { id: 'kontakte', label: 'Kontakte', short: 'Kontakte', icon: 'users' },
    { id: 'pipeline', label: 'Pipeline', short: 'Pipeline', icon: 'columns' },
    { id: 'kalender', label: 'Kalender', short: 'Kalender', icon: 'calendar' },
    { id: 'aufgaben', label: 'Aufgaben', short: 'Aufgaben', icon: 'check' },
    { id: 'einstellungen', label: 'Einstellungen', short: 'Mehr', icon: 'settings' },
  ];
  const VIEWS = {
    brain: { title: () => 'Kontakt-Brain', render: viewBrain, after: afterBrain, update: updateBrain, full: true },
    dashboard: { title: () => 'Übersicht', render: viewDashboard },
    kontakte: { title: () => 'Kontakte', render: viewContacts, after: afterContacts },
    kontakt: { title: id => { const c = Store.get('contacts', id); return c ? fullName(c) : 'Kontakt'; }, render: viewContact, nav: 'kontakte' },
    pipeline: { title: id => id === 'empfehlungen' ? 'Empfehlungen fragen' : 'Pipeline', render: viewPipeline, after: afterPipeline },
    kalender: { title: () => 'Kalender', render: viewCalendar },
    aufgaben: { title: () => 'Aufgaben', render: viewTasks },
    einstellungen: { title: () => 'Einstellungen', render: viewSettings, after: afterSettings },
    mobil: { title: id => id === 'neu' ? 'Person hinzufügen' : id === 'termin5' ? '5 für einen Termin' : 'Heute', render: viewMobil, after: afterMobil },
  };
  let current = { view: null, id: null };
  let renderPending = false;
  let lastStd = '#/dashboard';

  function render() {
    const [v, id] = location.hash.replace(/^#\/?/, '').split('/');
    let view = VIEWS[v] ? v : (MOBIL ? 'mobil' : 'brain');
    if (MOBIL && !M_VIEWS.has(view)) view = 'mobil';                     // am Handy kein Brain & keine großen Listen
    if (view === 'mobil' && (id || '') !== 'termin5') mPicks = null;      // beim nächsten Öffnen neu berechnen
    const changed = view !== current.view || (id || null) !== current.id;
    current = { view, id: id ? decodeURIComponent(id) : null };
    const V = VIEWS[view];
    const main = $('#main');
    if (brainView) { brainView.destroy(); brainView = null; }
    if (view !== 'brain') lastStd = location.hash || '#/dashboard';
    $('#pageTitle').textContent = V.title(current.id);
    document.title = V.title(current.id) + ' · Berater-CRM';
    main.classList.toggle('full', !!V.full);
    document.body.classList.toggle('brain-mode', view === 'brain');
    main.innerHTML = V.render(current.id);
    V.after?.(current.id);
    const navId = MOBIL ? (view === 'mobil' ? 'mobil' + (current.id ? '/' + current.id : '') : view) : (V.nav || view);
    $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === navId));
    $$('[data-switch]').forEach(a => a.classList.toggle('active', (a.dataset.switch === 'brain') === (view === 'brain')));
    $('[data-switch="std"]')?.setAttribute('href', lastStd);
    if (changed) window.scrollTo(0, 0);
  }
  // Nicht neu zeichnen, während in ein Feld getippt wird – sonst geht die Eingabe verloren
  function safeRender() {
    const V = VIEWS[current.view];
    if (V && V.update) { V.update(current.id); return; }
    const ae = document.activeElement;
    if (ae && $('#main').contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) { renderPending = true; return; }
    render();
  }

  function updateSyncBadge(st) {
    const ui = SYNC_UI[st.state] || SYNC_UI.local;
    const b = $('#syncBadge');
    b.className = 'sync-badge ' + ui[1];
    b.innerHTML = `<span class="dot"></span><span class="sync-label">${ui[0]}</span>`;
    b.title = st.msg || ui[0];
    if (current.view === 'einstellungen' && !['syncing', 'pending'].includes(st.state)) safeRender();
  }

  function init() {
    const navHtml = mobile => NAV.map(n => `<a href="#/${n.id}" data-nav="${n.id}">${icon(n.icon)}<span>${mobile ? n.short : n.label}</span></a>`).join('');
    if (MOBIL) {
      // Handy: nur Heute · Person · 5 für Termin · Mehr – kein Brain
      const M_NAV = [['mobil', 'Heute', 'home'], ['mobil/neu', 'Person', 'plus'], ['mobil/termin5', '5 für Termin', 'spark'], ['einstellungen', 'Mehr', 'settings']];
      $('#bottomnav').innerHTML = M_NAV.map(([id, l, ic]) => `<a href="#/${id}" data-nav="${id}">${icon(ic)}<span>${l}</span></a>`).join('');
      $('#viewSwitch').innerHTML = `<a href="index.html" title="Volle Ansicht (mit Brain)">${icon('expand')}<span>Voll</span></a>`;
      $('#btnNew').addEventListener('click', () => { location.hash = '#/mobil/neu'; });
    } else {
      $('#nav').innerHTML = navHtml(false);
      $('#bottomnav').innerHTML = navHtml(true);
      $('#viewSwitch').innerHTML = `<a href="#/brain" data-switch="brain" title="Kontakt-Brain">${icon('brain')}<span>Brain</span></a>
        <a href="#/dashboard" data-switch="std" title="Standardansicht">${icon('list')}<span>Standard</span></a>`;
      $('#btnNew').addEventListener('click', () => ACTIONS['new-menu']());
    }
    $('#btnAI').innerHTML = `${icon('spark')}<span>Erfassen</span>`;
    $('#btnAI').addEventListener('click', () => ACTIONS['ai-capture']());
    $('#syncBadge').addEventListener('click', () => { location.hash = '#/einstellungen'; });
    $('#main').addEventListener('focusout', () => setTimeout(() => { if (renderPending && !modalOpen()) { renderPending = false; safeRender(); } }, 150));
    window.addEventListener('hashchange', () => { if (modalOpen()) closeModal(); render(); });
    window.addEventListener('beforeunload', e => { if (['pending', 'syncing'].includes(Store.status().state)) { e.preventDefault(); e.returnValue = ''; } });
    Store.onChange(() => { scheduleAuto(); safeRender(); });
    setInterval(() => { if (todayISO() !== autoDay) scheduleAuto(); kwMaybeAuto(); }, 10 * 60 * 1000);
    setTimeout(kwMaybeAuto, 20000); // nach dem Start (Dropbox-Daten sind dann geladen)
    document.addEventListener('visibilitychange', () => { if (!document.hidden && todayISO() !== autoDay) scheduleAuto(); });
    Store.onStatus(updateSyncBadge);
    // Einmalige Bereinigungen brauchen den frisch geladenen Dropbox-Stand: sobald eine Synchronisierung fertig ist, (erneut) prüfen
    Store.onStatus(st => { if (st.state === 'ok' || st.state === 'local') setTimeout(runMigrations, 50); });
    render();
    Store.start();
    scheduleAuto();
    // Offline-Start auf dem Handy (nur bei https, nicht beim Öffnen als lokale Datei)
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
      // Neue Version installiert → einmal neu laden (nicht während gespeichert wird oder ein Formular offen ist)
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloaded) return;
        const go = () => { if (!modalOpen() && !['pending', 'syncing'].includes(Store.status().state)) { reloaded = true; location.reload(); } else setTimeout(go, 3000); };
        go();
      });
    }
  }
  init();
})();
