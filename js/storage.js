'use strict';
/*
 * Datenspeicher des CRM.
 * - Alle Daten liegen sofort im lokalen Speicher des Browsers (funktioniert auch offline).
 * - Ist Dropbox verbunden, wird jede Änderung automatisch in eine JSON-Datei in der
 *   Dropbox geschrieben und Änderungen anderer Geräte werden zusammengeführt.
 */
const Store = (() => {
  const K = { data: 'vbcrm.data', meta: 'vbcrm.meta', cfg: 'vbcrm.dropbox', pkce: 'vbcrm.pkce' };
  // profile: eigenes Profil ("Ich", id "me") · relations: Beziehungen zwischen Personen
  // Verträge gibt es im CRM nicht mehr (nur noch der Status „Kunde“): alte Vertragsdaten werden beim Laden verworfen.
  const COLS = ['contacts', 'activities', 'tasks', 'relations', 'profile'];
  const isVertragsrest = t => !!(t && (t.kind === 'wertupdate' || t.contractId));
  const hatVertragsreste = d => !!(d && typeof d === 'object' && ((Array.isArray(d.contracts) && d.contracts.length) || (Array.isArray(d.tasks) && d.tasks.some(isVertragsrest))));
  const DEFAULT_PATH = '/Kundengewinnung/CRM/Daten/crm-daten.json';

  const empty = () => ({ version: 3, contacts: [], activities: [], tasks: [], relations: [], profile: [], deleted: {} });
  const read = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  function normalize(d) {
    const o = empty();
    if (d && typeof d === 'object') {
      for (const c of COLS) if (Array.isArray(d[c])) o[c] = d[c].filter(x => x && x.id && !(c === 'tasks' && isVertragsrest(x)));
      if (d.deleted && typeof d.deleted === 'object') o.deleted = { ...d.deleted };
    }
    return o;
  }

  const rawLocal = read(K.data, null);
  let data = normalize(rawLocal);
  let meta = Object.assign({ rev: null, dirty: false, gen: 0, lastSync: null, lastBackup: null }, read(K.meta, {}));
  // Reste der früheren Vertragsfunktion auf diesem Gerät entfernen und die Dropbox-Datei ohne sie neu schreiben
  try {
    if (localStorage.getItem('vbcrm.dataV') !== null) meta.rev = null;      // Gerät hatte die Vertragsdatei → Dropbox-Stand neu prüfen
    ['vbcrm.dataV', 'vbcrm.ohneVertraege'].forEach(k => localStorage.removeItem(k));
  } catch { /* egal */ }
  if (hatVertragsreste(rawLocal)) { meta.dirty = true; meta.gen++; }
  let cfg = Object.assign({ appKey: '', path: DEFAULT_PATH, refreshToken: null, accessToken: null, expiresAt: 0 }, read(K.cfg, {}));
  let status = { state: 'local', msg: '' };
  const changeFns = [], statusFns = [];
  let timer = null, running = false, again = false, batching = 0, batchChanged = false, pendingSince = 0;

  const hasData = () => COLS.some(c => data[c].length);
  const connected = () => !!(cfg.appKey && cfg.refreshToken);
  const saveCfg = () => write(K.cfg, cfg);
  const emit = () => changeFns.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  function setStatus(state, msg = '') { status = { state, msg }; statusFns.forEach(f => f(status)); }
  function persist() {
    try { write(K.data, data); write(K.meta, meta); }
    catch (e) { console.error(e); setStatus('error', 'Lokaler Speicher voll oder nicht verfügbar.'); }
  }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  /* Zusammenführen zweier Datenstände: pro Eintrag gewinnt die neueste Änderung,
     Löschungen werden über "deleted" (Grabsteine) übertragen. */
  function merge(a, b) {
    const out = empty();
    out.deleted = { ...a.deleted };
    for (const [id, t] of Object.entries(b.deleted || {})) out.deleted[id] = Math.max(out.deleted[id] || 0, t);
    for (const c of COLS) {
      const map = new Map();
      for (const it of [...(a[c] || []), ...(b[c] || [])]) {
        const ex = map.get(it.id);
        if (!ex || (it.updatedAt || 0) > (ex.updatedAt || 0)) map.set(it.id, it);
      }
      out[c] = [...map.values()].filter(it => !(out.deleted[it.id] >= (it.updatedAt || 0)));
    }
    return out;
  }

  function markDirty() {
    meta.dirty = true; meta.gen++;
    if (batching) { batchChanged = true; return; }
    persist(); emit();
    if (connected()) {
      setStatus('pending');
      // kurz sammeln, aber spätestens nach 5 Sekunden wirklich hochladen
      if (!pendingSince) pendingSince = Date.now();
      schedule(Date.now() - pendingSince > 5000 ? 0 : 800);
    }
  }

  function schedule(ms) { clearTimeout(timer); timer = setTimeout(sync, ms); }

  /* ---------------- Dropbox-API ---------------- */
  class DbxError extends Error { constructor(msg, kind) { super(msg); this.kind = kind; } }
  const argHeader = o => JSON.stringify(o).replace(/[\u007f-￿]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));

  async function token() {
    if (cfg.accessToken && Date.now() < cfg.expiresAt - 60000) return cfg.accessToken;
    let r;
    try {
      r = await fetch('https://api.dropboxapi.com/oauth2/token', {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: cfg.refreshToken, client_id: cfg.appKey }),
      });
    } catch { throw new DbxError('Keine Internetverbindung.', 'offline'); }
    if (!r.ok) {
      if (r.status === 400 || r.status === 401) throw new DbxError('Die Dropbox-Anmeldung ist abgelaufen – bitte unter Einstellungen neu verbinden.', 'auth');
      throw new DbxError('Dropbox-Anmeldung fehlgeschlagen (' + r.status + ').', r.status >= 500 ? 'offline' : 'error');
    }
    const j = await r.json();
    cfg.accessToken = j.access_token;
    cfg.expiresAt = Date.now() + (j.expires_in || 14400) * 1000;
    saveCfg();
    return cfg.accessToken;
  }

  async function call(url, opts, retried) {
    const t = await token();
    let r;
    try { r = await fetch(url, { method: 'POST', ...opts, headers: { Authorization: 'Bearer ' + t, ...(opts.headers || {}) } }); }
    catch { throw new DbxError('Keine Internetverbindung.', 'offline'); }
    if (r.status === 401 && !retried) { cfg.accessToken = null; return call(url, opts, true); }
    if (r.status === 401) {
      const txt = await r.text().catch(() => '');
      throw new DbxError(txt.includes('missing_scope')
        ? 'Der Dropbox-App fehlen Berechtigungen (files.content.read/write). Bitte in der Dropbox-App ergänzen und neu verbinden.'
        : 'Die Dropbox-Anmeldung ist ungültig – bitte neu verbinden.', 'auth');
    }
    if (r.status === 409) {
      let j = {}; try { j = await r.json(); } catch { /* leer */ }
      const s = j.error_summary || '';
      throw new DbxError(s, s.includes('not_found') ? 'notfound' : s.includes('conflict') ? 'conflict' : 'error');
    }
    if (r.status === 429 || r.status >= 500) throw new DbxError('Dropbox ist gerade nicht erreichbar (' + r.status + ').', 'offline');
    if (!r.ok) throw new DbxError('Dropbox-Fehler ' + r.status + ': ' + (await r.text()).slice(0, 200), 'error');
    return r;
  }

  async function remoteRev() {
    try {
      const r = await call('https://api.dropboxapi.com/2/files/get_metadata', {
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: cfg.path }),
      });
      return (await r.json()).rev || null;
    } catch (e) { if (e.kind === 'notfound') return null; throw e; }
  }

  async function download() {
    const r = await call('https://content.dropboxapi.com/2/files/download', { headers: { 'Dropbox-API-Arg': argHeader({ path: cfg.path }) } });
    const text = await r.text();
    let rev = null;
    try { rev = JSON.parse(r.headers.get('Dropbox-API-Result')).rev; } catch { /* Header nicht lesbar */ }
    let parsed;
    try { parsed = JSON.parse(text); }
    catch { throw new DbxError('Die Datendatei in der Dropbox ist beschädigt (kein gültiges JSON). Bitte ein Backup einspielen.', 'error'); }
    return { data: normalize(parsed), rev, alt: hatVertragsreste(parsed) };
  }

  async function upload(path, content, mode) {
    const r = await call('https://content.dropboxapi.com/2/files/upload', {
      headers: { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': argHeader({ path, mode, autorename: false, mute: true }) },
      body: new Blob([content], { type: 'application/octet-stream' }),
    });
    return (await r.json()).rev;
  }

  async function backup() {
    const day = new Date().toISOString().slice(0, 10);
    if (meta.lastBackup === day || !data.contacts.length) return;
    const dir = cfg.path.replace(/\/[^/]*$/, '');
    try {
      await upload(`${dir}/Backups/crm-backup-${day}.json`, JSON.stringify(data), { '.tag': 'overwrite' });
      meta.lastBackup = day; persist();
    } catch (e) { console.warn('Backup fehlgeschlagen', e); }
  }

  async function sync() {
    if (!connected()) { setStatus('local'); return; }
    if (running) { again = true; return; }
    running = true; clearTimeout(timer); pendingSince = 0;
    setStatus('syncing');
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const rr = await remoteRev();
        if (rr && rr !== meta.rev) {
          const remote = await download();
          data = meta.dirty ? merge(data, remote.data) : remote.data;
          meta.rev = remote.rev || rr;
          if (remote.alt) { meta.dirty = true; meta.gen++; }   // Datei enthielt noch Vertragsdaten → ohne sie neu speichern
          persist(); emit();
        }
        if (!meta.dirty) break;
        const gen = meta.gen;
        const mode = rr ? { '.tag': 'update', update: meta.rev } : { '.tag': 'add' };
        try {
          meta.rev = await upload(cfg.path, JSON.stringify(data), mode);
          if (meta.gen === gen) meta.dirty = false;
          persist();
          break;
        } catch (e) {
          if (e.kind === 'conflict') continue; // anderes Gerät war schneller → neu laden & zusammenführen
          throw e;
        }
      }
      meta.lastSync = Date.now(); persist();
      await backup();
      setStatus(meta.dirty ? 'pending' : 'ok');
    } catch (e) {
      console.warn('Sync', e);
      setStatus(e.kind === 'offline' ? 'offline' : e.kind === 'auth' ? 'auth' : 'error', e.message);
      if (e.kind === 'offline') schedule(30000);
    } finally {
      running = false;
      if (again) { again = false; schedule(300); }
    }
  }

  /* ---------------- Anmeldung (OAuth 2 mit PKCE, ohne Server) ---------------- */
  const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  function setConfig(appKey, path) {
    const newPath = (path || '').trim() || DEFAULT_PATH;
    const p = newPath.startsWith('/') ? newPath : '/' + newPath;
    if (p !== cfg.path) { meta.rev = null; if (hasData()) { meta.dirty = true; meta.gen++; } persist(); }
    cfg.appKey = (appKey || '').trim();
    cfg.path = p;
    saveCfg();
  }

  async function startAuth(appKey, path) {
    setConfig(appKey, path);
    if (!cfg.appKey) throw new Error('Bitte zuerst den App-Key eintragen.');
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    localStorage.setItem(K.pkce, verifier);
    return 'https://www.dropbox.com/oauth2/authorize?' + new URLSearchParams({
      client_id: cfg.appKey, response_type: 'code', code_challenge: challenge,
      code_challenge_method: 'S256', token_access_type: 'offline',
    });
  }

  // Anmeldeadresse VORAB erzeugen (für einen echten Link – Handy-Browser blockieren nachträglich geöffnete Fenster).
  // Bleibt 30 Minuten gültig und übersteht ein Neuladen der Seite, damit der kopierte Code danach noch passt.
  const PKCE_INFO = 'vbcrm.pkceInfo';
  async function prepareAuth(appKey, path) {
    const key = (appKey || '').trim();
    if (!key) return null;
    const info = read(PKCE_INFO, null);
    if (info && info.key === key && Date.now() - info.ts < 30 * 60000 && localStorage.getItem(K.pkce)) {
      setConfig(key, path);
      return info.url;
    }
    const url = await startAuth(key, path);
    write(PKCE_INFO, { key, url, ts: Date.now() });
    return url;
  }

  async function finishAuth(code) {
    const verifier = localStorage.getItem(K.pkce);
    if (!verifier) throw new Error('Bitte zuerst „Bei Dropbox anmelden" klicken.');
    if (!code || !code.trim()) throw new Error('Bitte den Code aus dem Dropbox-Fenster einfügen.');
    let r;
    try {
      r = await fetch('https://api.dropboxapi.com/oauth2/token', {
        method: 'POST',
        body: new URLSearchParams({ code: code.trim(), grant_type: 'authorization_code', code_verifier: verifier, client_id: cfg.appKey }),
      });
    } catch { throw new Error('Keine Internetverbindung.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.refresh_token) throw new Error('Anmeldung fehlgeschlagen: ' + (j.error_description || j.error || r.status) + '. Code evtl. abgelaufen – bitte erneut anmelden.');
    cfg.refreshToken = j.refresh_token;
    cfg.accessToken = j.access_token;
    cfg.expiresAt = Date.now() + (j.expires_in || 14400) * 1000;
    saveCfg();
    localStorage.removeItem(K.pkce); localStorage.removeItem(PKCE_INFO);
    meta.rev = null;
    if (hasData()) { meta.dirty = true; meta.gen++; } // vorhandene lokale Daten mit Dropbox zusammenführen
    persist();
    await sync();
  }

  async function disconnect() {
    try { if (cfg.accessToken) await fetch('https://api.dropboxapi.com/2/auth/token/revoke', { method: 'POST', headers: { Authorization: 'Bearer ' + cfg.accessToken } }); }
    catch { /* egal */ }
    cfg.refreshToken = null; cfg.accessToken = null; cfg.expiresAt = 0; saveCfg();
    meta.rev = null; persist();
    setStatus('local');
  }

  function start() {
    if (connected()) { setStatus(meta.dirty ? 'pending' : 'ok'); sync(); } else setStatus('local');
    setInterval(() => { if (connected() && !document.hidden) sync(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && connected()) sync(); });
    window.addEventListener('online', () => { if (connected()) sync(); });
    // Änderungen aus einem anderen Tab auf demselben Gerät übernehmen
    window.addEventListener('storage', e => {
      if (e.key === K.data) { data = normalize(read(K.data, null)); meta = Object.assign(meta, read(K.meta, {})); emit(); }
    });
  }

  return {
    COLS, DEFAULT_PATH,
    all: col => data[col].slice(),
    get: (col, id) => data[col].find(x => x.id === id) || null,
    upsert(col, obj) {
      const now = Date.now();
      const i = obj.id ? data[col].findIndex(x => x.id === obj.id) : -1;
      const item = { ...(i >= 0 ? data[col][i] : {}), ...obj, id: obj.id || uid(), updatedAt: now };
      if (!item.createdAt) item.createdAt = now;
      if (i >= 0) data[col][i] = item; else data[col].push(item);
      markDirty();
      return item;
    },
    remove(col, id) {
      data[col] = data[col].filter(x => x.id !== id);
      data.deleted[id] = Date.now();
      markDirty();
    },
    wasDeleted: id => !!data.deleted[id],
    batch(fn) {
      batching++;
      try { fn(); } finally {
        batching--;
        // Nur speichern/melden, wenn im Block wirklich etwas geändert wurde (sonst endlose Speicher-Schleife)
        if (!batching && batchChanged) { batchChanged = false; markDirty(); }
      }
    },
    importData(obj) { data = merge(data, normalize(obj)); markDirty(); },
    exportData: () => JSON.parse(JSON.stringify(data)),
    onChange: f => changeFns.push(f),
    onStatus: f => { statusFns.push(f); f(status); },
    status: () => status,
    config: () => ({ appKey: cfg.appKey, path: cfg.path, connected: connected(), lastSync: meta.lastSync, dirty: meta.dirty }),
    syncNow: () => sync(),
    start,
    dropbox: { startAuth, prepareAuth, finishAuth, disconnect, setConfig },
  };
})();
