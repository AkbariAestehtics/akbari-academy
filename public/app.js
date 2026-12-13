/* akbari Academy – Web-App (Handy und Desktop) */
{
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = s => { s = Math.round(s || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const date = d => d ? new Date(d).toLocaleDateString('de-DE') : '–';
const ROLE = { admin: 'Administrator', hr: 'Personalleitung', staff: 'Mitarbeiter' };
const W = 'offen begonnen angeschaut bestanden'.split(' ');
const pill = s => `<span class="pill s-${esc(s)}">${esc(s)}</span>`;
const I = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 11 12 4l9 7v9h-6v-6H9v6H3z"/></svg>',
  learn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="14"/><path d="m10 9 5 3-5 3z"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>',
  admin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="7" width="14" height="11"/><path d="m16 11 6-3v9l-6-3"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>',
  cert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="9" r="6"/><path d="M8.5 14 7 22l5-3 5 3-1.5-8"/></svg>',
  back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 5l-7 7 7 7"/></svg>'
};
let ME = null;
const PK = window.SimpleWebAuthnBrowser, PK_OK = !!(window.PublicKeyCredential && PK);
let TRUST_DAYS = 30;
const pkSkipped = () => { try { return !!localStorage.getItem('aca-pk-skip'); } catch { return false; } };
// Nach der Anmeldung: einmal Face ID / Passkey anbieten, solange keiner eingerichtet ist
async function afterLogin(r) {
  ME = await api('/api/me');
  if (PK_OK && r && r.passkeys === 0 && !pkSkipped()) return viewPkOffer();
  if (location.hash === '#/') route(); else location.hash = '#/';
}
async function passkeyLogin(errEl) {
  try {
    const opts = await api('/api/passkey/login/options', { method: 'POST' });
    let resp; try { resp = await PK.startAuthentication({ optionsJSON: opts }); } catch { if (errEl) errEl.textContent = 'Anmeldung mit Face ID abgebrochen.'; return; }
    await api('/api/passkey/login/verify', { method: 'POST', body: { response: resp } });
    ME = await api('/api/me'); if (location.hash === '#/') route(); else location.hash = '#/';
  } catch (x) { if (errEl) errEl.textContent = x.message; else toast(x.message); }
}
async function passkeyRegister() {
  const opts = await api('/api/passkey/register/options', { method: 'POST' });
  let resp; try { resp = await PK.startRegistration({ optionsJSON: opts }); }
  catch (e) { throw new Error(e.name === 'InvalidStateError' ? 'Auf diesem Gerät ist schon ein Passkey eingerichtet.' : 'Einrichtung abgebrochen.'); }
  await api('/api/passkey/register/verify', { method: 'POST', body: { response: resp } });
}
const mb = b => b ? (b >= 1048576 * 1024 ? (b / 1073741824).toFixed(1).replace('.', ',') + ' GB' : Math.max(1, Math.round(b / 1048576)) + ' MB') : '–';

// ---------- Neue Inhalte: Zähler wie bei WhatsApp ----------
let NEW = 0;
const nbadge = n => n ? `<span class="nb">${n > 99 ? '99+' : n}</span>` : '';
function paintNew() {
  document.querySelectorAll('[data-nb]').forEach(el => el.innerHTML = nbadge(NEW));
  try { if ('setAppBadge' in navigator) NEW ? navigator.setAppBadge(NEW) : navigator.clearAppBadge(); } catch {}
}
async function refreshNew() { if (!ME) return; try { NEW = (await api('/api/new')).count; paintNew(); } catch {} }
setInterval(refreshNew, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshNew(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

// ---------- Push-Benachrichtigungen ----------
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
async function pushState() {
  if (!pushSupported) return isIOS && !standalone ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  try { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); if (sub && Notification.permission === 'granted') return 'on'; } catch {}
  return 'off';
}
async function enablePush() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return toast('Benachrichtigungen wurden nicht erlaubt.');
    const { key } = await api('/api/push/key');
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
    await api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
    toast('Benachrichtigungen sind an'); api('/api/push/test', { method: 'POST' }).catch(() => {});
    return true;
  } catch (x) { toast('Das hat nicht geklappt: ' + x.message); }
}
async function disablePush() {
  try { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
    if (sub) { await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); } toast('Benachrichtigungen sind aus'); } catch (x) { toast(x.message); }
}
async function pushCard() {
  const st = await pushState(); const el = $('#pushcard'); if (!el) return;
  if (st === 'on' || st === 'unsupported' || ls.get('push-hide') === '1') { el.innerHTML = ''; return; }
  el.innerHTML = st === 'ios-install'
    ? `<div class="card pushc"><b>Nichts Neues mehr verpassen</b><div class="muted" style="margin-top:4px">Damit das iPhone dich bei neuen Videos benachrichtigt: in Safari unten auf <b>Teilen</b> tippen → <b>Zum Home-Bildschirm</b>. Dann die Academy über das neue Symbol öffnen.</div><div class="btns"><button class="btn small ghost" id="ph">Später</button></div></div>`
    : st === 'denied'
    ? `<div class="card pushc"><b>Benachrichtigungen sind blockiert</b><div class="muted" style="margin-top:4px">Einschalten in den Einstellungen des Handys bei „akbari Academy“ bzw. im Browser.</div><div class="btns"><button class="btn small ghost" id="ph">Ausblenden</button></div></div>`
    : `<div class="card pushc"><b>Bei neuen Videos Bescheid bekommen?</b><div class="muted" style="margin-top:4px">Du bekommst eine kurze Nachricht aufs Handy, sobald in deinen Bereichen etwas Neues freigegeben wird.</div><div class="btns"><button class="btn small" id="pon">Benachrichtigungen einschalten</button><button class="btn small ghost" id="ph">Später</button></div></div>`;
  const on = $('#pon'); if (on) on.onclick = async () => { if (await enablePush()) pushCard(); };
  $('#ph').onclick = () => { ls.set('push-hide', '1'); el.innerHTML = ''; };
}

async function api(url, opt = {}) {
  const r = await fetch(url, { credentials: 'same-origin', ...opt, headers: opt.body && !(opt.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {},
    body: opt.body && !(opt.body instanceof FormData) ? JSON.stringify(opt.body) : opt.body });
  let d = null; try { d = await r.json(); } catch {}
  if (r.status === 401 && !url.startsWith('/api/login') && !url.startsWith('/api/invite') && !url.startsWith('/api/2fa') && !url.startsWith('/api/passkey')) { ME = null; location.hash = '#/login'; throw new Error('Bitte anmelden.'); }
  if (!r.ok) throw new Error(d?.error || 'Das hat nicht geklappt.');
  return d;
}
function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(e._t); e._t = setTimeout(() => e.hidden = true, 3200); }
// Fenster (Modal): auf dem iPhone bleibt die Kopfzeile mit × immer erreichbar, unten gibt es „Abbrechen“,
// und die Zurück-Geste bzw. Esc schließt das Fenster, statt die Seite zu verlassen.
let mPushed = false, mAfter = null;
function modal(html, closeLabel = 'Abbrechen') {
  const wasOpen = !$('#modal').hidden;
  $('#modalIn').innerHTML = html + `<div class="mfoot"><button type="button" class="btn ghost block" data-close>${esc(closeLabel)}</button></div>`;
  $('#modal').hidden = false; document.body.classList.add('noscroll'); $('#modalIn').scrollTop = 0;
  if (!wasOpen && !mPushed) { try { history.pushState({ modal: 1 }, ''); mPushed = true; } catch {} }
}
function hideModal() { $('#modal').hidden = true; document.body.classList.remove('noscroll'); }
function closeModal(after) {
  if ($('#modal').hidden) { if (typeof after === 'function') after(); return; }
  hideModal();
  if (!mPushed) { if (typeof after === 'function') after(); return; }
  mPushed = false; let done = false;
  const fin = () => { if (done) return; done = true; mAfter = null; if (typeof after === 'function') after(); };
  mAfter = fin; history.back(); setTimeout(fin, 600);
}
function dropModal() { hideModal(); mPushed = false; }
addEventListener('popstate', () => { if (mAfter) return mAfter(); if (mPushed) { mPushed = false; hideModal(); } });
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal(); });

// Löschen mit Warnhinweis: zeigt vorher genau, was alles mit gelöscht wird
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
async function askDelete(o) {
  let lines = o.lines || [], extra = o.extra || '';
  if (o.impact) {
    let i; try { i = await api(o.impact); } catch (x) { return toast(x.message); }
    lines = [i.courses ? plural(i.courses, 'Kurs', 'Kurse') : '', i.lessons ? plural(i.lessons, 'Lektion', 'Lektionen') : '',
      i.videos ? plural(i.videos, 'Videodatei', 'Videodateien') + ' auf dem Server' : '', i.questions ? plural(i.questions, 'Quizfrage', 'Quizfragen') : '',
      i.learners ? `Lernfortschritt, Quiz-Ergebnisse und Lektions-Zertifikate von ${plural(i.learners, 'Mitarbeiter', 'Mitarbeitern')}` : ''].filter(Boolean);
    if (!lines.length) lines = ['nur der leere Eintrag selbst – es hängen keine Inhalte daran'];
    if (i.processing) extra += `<p class="muted" style="margin-top:10px">${plural(i.processing, 'Video wird', 'Videos werden')} gerade noch umgewandelt und ${i.processing === 1 ? 'wird' : 'werden'} ebenfalls verworfen.</p>`;
    if (i.quals.length) extra += `<p class="muted" style="margin-top:10px">Betroffene Qualifikationen: ${i.quals.map(esc).join(', ')}. Sie bleiben bestehen, bereits ausgestellte Qualifikations-Zertifikate auch – bitte die Kurse dort bei Bedarf neu zuordnen.</p>`;
  }
  modal(`<div class="row"><div class="eyebrow">${esc(o.what)} löschen</div><button data-close aria-label="Schließen">×</button></div>
   <div class="h1">${esc(o.name)}</div>
   <div class="warn"><b>Achtung: Löschen kann nicht rückgängig gemacht werden.</b><br>Endgültig gelöscht wird:<ul>${lines.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>${extra}
   <label class="chk" style="margin-top:14px"><input type="checkbox" id="dk"> Ich habe verstanden, dass diese Daten danach weg sind.</label>
   <div class="err" id="de"></div>
   <div class="btns" style="flex-direction:column"><button class="btn block btn-del" id="dgo" disabled>Endgültig löschen</button></div>`, 'Abbrechen – nichts löschen');
  $('#dk').onchange = e => $('#dgo').disabled = !e.target.checked;
  $('#dgo').onclick = async () => { $('#dgo').disabled = true; $('#dgo').textContent = 'Wird gelöscht …';
    try { await api(o.url, { method: 'DELETE' }); closeModal(o.done); toast('Gelöscht'); }
    catch (x) { $('#de').textContent = x.message; $('#dgo').disabled = false; $('#dgo').textContent = 'Endgültig löschen'; } };
}
async function copy(text) { try { await navigator.clipboard.writeText(text); toast('Link kopiert'); } catch { toast('Bitte den Link markieren und kopieren'); } }
window.academyCopy = copy;

function chrome(active) {
  const logged = !!ME;
  $('#hdr').hidden = !logged; $('#tabbar').hidden = !logged;
  if (!logged) return;
  const items = [['#/', 'home', 'Start'], ['#/lernen', 'learn', 'Lernen'], ['#/zertifikate', 'cert', 'Zertifikate'], ['#/hochladen', 'up', 'Hochladen']];
  if (ME.role !== 'staff') items.push(['#/verwaltung', 'admin', 'Verwaltung']);
  const html = items.map(([h, ic, l]) => `<a href="${h}" class="${active === ic ? 'on' : ''}"><span class="nic">${I[ic]}${ic === 'learn' ? '<span data-nb></span>' : ''}</span>${l}</a>`).join('');
  $('#hnav').innerHTML = html; $('#tabbar').innerHTML = html;
  $('#usr').innerHTML = `<a href="#/konto" title="Face ID, gemerkte Geräte">${esc(ME.name)}</a><button id="logout">Abmelden</button>`;
  $('#logout').onclick = async () => { await api('/api/logout', { method: 'POST' }); ME = null; NEW = 0; paintNew(); location.hash = '#/login'; };
  paintNew();
}

// ---------- Anmelden ----------
function viewLogin() {
  chrome();
  app.innerHTML = `<div class="login"><div class="l"><img src="/img/wortmarke-cremeweiss.svg" alt="akbari aesthetics"><div class="claim">Academy</div></div>
  <div class="r"><form class="panel" id="f"><div class="eyebrow">Willkommen</div><div class="h1">Melde dich an</div>
   <label class="lbl" for="em">E-Mail</label><input id="em" type="email" autocomplete="username" required>
   <label class="lbl" for="pw">Passwort</label><input id="pw" type="password" autocomplete="current-password" required>
   <div class="err" id="err"></div><button class="btn block">Anmelden</button>
   ${PK_OK ? '<button type="button" class="btn ghost block" id="pkl" style="margin-top:10px">Mit Face ID / Passkey anmelden</button>' : ''}
   <p class="muted" style="margin-top:16px">Zugang erhältst du per Einladungslink von der Personalleitung. Passwort vergessen? Dann bitte die Personalleitung um einen neuen Link.</p>
  </form></div></div>`;
  $('#f').onsubmit = async e => { e.preventDefault(); $('#err').textContent = '';
    try { const r = await api('/api/login', { method: 'POST', body: { email: $('#em').value, password: $('#pw').value } }); if (r.next) { TRUST_DAYS = r.trustDays ?? TRUST_DAYS; return viewTwofa(r.next); } await afterLogin(r); }
    catch (x) { $('#err').textContent = x.message; } };
  if ($('#pkl')) $('#pkl').onclick = () => passkeyLogin($('#err'));
}
// Zwei-Faktor: Einrichten (QR-Code) oder Code eingeben
async function viewTwofa(step) {
  chrome();
  let s = null;
  if (step === 'setup') { try { s = await api('/api/2fa/setup'); } catch (x) { return viewLogin(); } }
  app.innerHTML = `<div class="login"><div class="l"><img src="/img/wortmarke-cremeweiss.svg" alt="akbari aesthetics"><div class="claim">Academy</div></div>
  <div class="r"><form class="panel" id="f"><div class="eyebrow">Zwei-Faktor-Anmeldung</div>
   ${s ? `<div class="h1">Einmal einrichten</div><p class="muted">Als Administrator bzw. Personalleitung brauchst du einen zweiten Schutz. Scanne den Code mit einer Authenticator-App (z. B. Google Authenticator, Microsoft Authenticator oder in den iPhone-Passwörtern) und gib dann den 6-stelligen Code ein.</p>
   <img src="${s.qr}" alt="QR-Code" style="width:200px;height:200px;background:#fff;display:block;margin:12px auto"><p class="muted" style="word-break:break-all">Schlüssel zum Abtippen: <b>${esc(s.secret)}</b></p>`
   : `<div class="h1">Bestätigungscode</div><p class="muted">Bitte den aktuellen 6-stelligen Code aus deiner Authenticator-App eingeben.</p>`}
   <label class="lbl" for="tc">Code</label><input id="tc" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required>
   ${TRUST_DAYS ? `<label class="chk" style="margin-top:12px"><input type="checkbox" id="trust"> Diesem Gerät ${TRUST_DAYS} Tage vertrauen – dann reicht hier das Passwort. Nur auf eigenen Geräten.</label>` : ''}
   <div class="err" id="err"></div><button class="btn block">Anmelden</button>
   <p class="muted" style="margin-top:16px">Handy verloren? Dann bitte einen Administrator um einen neuen Einladungslink.</p></form></div></div>`;
  $('#tc').focus();
  $('#f').onsubmit = async e => { e.preventDefault(); $('#err').textContent = '';
    try { const r = await api('/api/2fa/verify', { method: 'POST', body: { code: $('#tc').value, trust: !!($('#trust') && $('#trust').checked) } }); await afterLogin(r); }
    catch (x) { $('#err').textContent = x.message; if (/gesperrt|anmelden/i.test(x.message)) setTimeout(() => viewLogin(), 2500); } };
}
function viewPkOffer() {
  chrome();
  app.innerHTML = `<div class="login"><div class="l"><img src="/img/wortmarke-cremeweiss.svg" alt="akbari aesthetics"><div class="claim">Academy</div></div>
  <div class="r"><div class="panel"><div class="eyebrow">Schneller anmelden</div><div class="h1">Nächstes Mal mit Face ID?</div>
   <p class="muted">Mit einem Passkey meldest du dich auf diesem Gerät per Face ID, Touch ID oder Geräte-PIN an – ohne Passwort und ohne Code. Das ist auch sicherer, weil der Passkey nur auf der echten Academy-Seite funktioniert.</p>
   <div class="err" id="err"></div>
   <div class="btns" style="flex-direction:column"><button class="btn block" id="pkr">Face ID / Passkey einrichten</button><button class="btn ghost block" id="pks">Später</button></div></div></div></div>`;
  const go = () => { if (location.hash === '#/') route(); else location.hash = '#/'; };
  $('#pkr').onclick = async () => { try { await passkeyRegister(); toast('Passkey eingerichtet'); go(); } catch (x) { $('#err').textContent = x.message; } };
  $('#pks').onclick = () => { try { localStorage.setItem('aca-pk-skip', '1'); } catch {} go(); };
}
// ---------- Mein Zugang: Passkeys und gemerkte Geräte ----------
async function viewAccount() {
  chrome('');
  const z = await api('/api/zugang');
  const d = v => v ? esc(String(v).slice(0, 16)) : '–';
  app.innerHTML = `<div class="wrap narrow"><div class="eyebrow">Mein Zugang</div><div class="h1">${esc(ME.name)}</div><p class="muted">${esc(ME.email)}</p>
   <div class="card" style="margin-top:16px"><b>Face ID / Passkeys</b><p class="muted" style="margin-top:6px">Anmelden per Face ID, Touch ID oder Geräte-PIN – ohne Passwort. Auf iPhone und Mac gilt der Passkey über den iCloud-Schlüsselbund auch auf deinen anderen Apple-Geräten.</p>
    <div class="stack" style="margin-top:10px">${z.passkeys.map(p => `<div class="row" style="flex-wrap:wrap"><div><b>${esc(p.name)}</b><div class="muted">eingerichtet ${d(p.created_at)} · zuletzt ${d(p.last_used)}</div></div><button class="btn small ghost" data-pk="${esc(p.id)}">Entfernen</button></div>`).join('') || '<p class="muted">Noch kein Passkey eingerichtet.</p>'}</div>
    ${PK_OK ? '<div class="btns"><button class="btn" id="pkr">Passkey auf diesem Gerät einrichten</button></div>' : '<p class="muted">Dieser Browser unterstützt keine Passkeys.</p>'}<div class="err" id="err"></div></div>
   ${ME.role !== 'staff' || z.geraete.length ? `<div class="card" style="margin-top:16px"><b>Gemerkte Geräte</b><p class="muted" style="margin-top:6px">Auf gemerkten Geräten entfällt der Code aus der Authenticator-App${z.trustDays ? ` für ${z.trustDays} Tage` : ''}. Ein neuer Einladungslink beendet alle gemerkten Geräte.</p>
    <div class="stack" style="margin-top:10px">${z.geraete.map(g => `<div class="row" style="flex-wrap:wrap"><div><b>${esc(g.name)}${g.dieses ? ' (dieses)' : ''}</b><div class="muted">seit ${d(g.created_at)} · gültig bis ${date(g.bis)}</div></div><button class="btn small ghost" data-g="${esc(g.id)}">Entfernen</button></div>`).join('') || '<p class="muted">Kein Gerät gemerkt.</p>'}</div>
    ${z.trustDays && !z.geraete.some(g => g.dieses) ? '<div class="btns"><button class="btn ghost" id="gt">Dieses Gerät merken</button></div>' : ''}</div>` : ''}</div>`;
  if ($('#pkr')) $('#pkr').onclick = async () => { try { await passkeyRegister(); toast('Passkey eingerichtet'); viewAccount(); } catch (x) { $('#err').textContent = x.message; } };
  if ($('#gt')) $('#gt').onclick = async () => { await api('/api/zugang/geraet', { method: 'POST' }); toast('Dieses Gerät ist gemerkt'); viewAccount(); };
  app.querySelectorAll('[data-pk]').forEach(b => b.onclick = async () => { if (!confirm('Diesen Passkey entfernen?')) return; await api('/api/zugang/passkey/' + encodeURIComponent(b.dataset.pk), { method: 'DELETE' }); viewAccount(); });
  app.querySelectorAll('[data-g]').forEach(b => b.onclick = async () => { await api('/api/zugang/geraet/' + encodeURIComponent(b.dataset.g), { method: 'DELETE' }); viewAccount(); });
}
async function viewInvite(t) {
  chrome();
  let u; try { u = await api('/api/invite/' + encodeURIComponent(t)); } catch (x) { app.innerHTML = `<div class="wrap narrow"><div class="h1">Link ungültig</div><p class="muted">${esc(x.message)}</p><div class="btns"><a class="btn" href="#/login">Zur Anmeldung</a></div></div>`; return; }
  app.innerHTML = `<div class="login"><div class="l"><img src="/img/wortmarke-cremeweiss.svg" alt="akbari aesthetics"><div class="claim">Academy</div></div>
  <div class="r"><form class="panel" id="f"><div class="eyebrow">Einladung</div><div class="h1">Hallo ${esc(u.name)}</div>
   <p class="muted">Lege dein Passwort fest. Du meldest dich danach mit ${esc(u.email)} an.</p>
   <label class="lbl" for="p1">Neues Passwort (mind. 10 Zeichen)</label><input id="p1" type="password" autocomplete="new-password" minlength="10" required>
   <label class="lbl" for="p2">Passwort wiederholen</label><input id="p2" type="password" autocomplete="new-password" required>
   <div class="err" id="err"></div><button class="btn block">Zugang aktivieren</button>
   <p class="muted" style="margin-top:16px">Tipp: Im Browser „Zum Home-Bildschirm“ wählen – dann startet die Academy wie eine App.</p></form></div></div>`;
  $('#f').onsubmit = async e => { e.preventDefault();
    if ($('#p1').value !== $('#p2').value) return $('#err').textContent = 'Die Passwörter stimmen nicht überein.';
    try { const r = await api('/api/invite/' + encodeURIComponent(t), { method: 'POST', body: { password: $('#p1').value } }); if (r.next) { TRUST_DAYS = r.trustDays ?? TRUST_DAYS; return viewTwofa(r.next); } toast('Willkommen in der akbari Academy'); await afterLogin({ ...r, passkeys: 0 }); }
    catch (x) { $('#err').textContent = x.message; } };
}

// ---------- Mitarbeiter ----------
async function viewHome() {
  chrome('home');
  const [d, mq] = await Promise.all([api('/api/home'), api('/api/quals/mine')]);
  const mqq = mq.quals.filter(q => q.courses.length); const nq = mqq.find(q => q.state === 'abnahme') || mqq.find(q => q.state === 'in Arbeit') || mqq.find(q => q.state === 'offen');
  const earned = mq.quals.filter(q => q.state === 'erreicht');
  const h = new Date().getHours(), greet = h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend';
  const c = d.continue;
  NEW = d.newCount; paintNew();
  app.innerHTML = `<div class="wrap">
   <div class="hero"><div class="eyebrow">${greet}</div><div class="h1">${esc(ME.name.split(' ')[0])}</div>
    <div class="row" style="font-size:13px;opacity:.85;margin-top:8px"><span>Dein Fortschritt</span><span>${d.total} %</span></div><div class="bar"><i style="width:${d.total}%"></i></div>
    ${earned.length ? `<div style="font-size:12px;margin-top:12px;opacity:.9">Qualifiziert: ${earned.map(q => esc(q.name)).join(' · ')}</div>` : ''}</div>
   ${nq ? `<a class="card" href="#/zertifikate" style="margin-bottom:18px;border-color:var(--gold)"><div class="row"><div><div class="eyebrow" style="margin:0">Nächste Qualifikation</div><b>${esc(nq.name)}</b></div>${qpill(nq.state)}</div><div class="muted" style="margin-top:4px">${nq.state === 'abnahme' ? 'Alle Kurse bestanden – wartet auf die praktische Abnahme' : nq.courses.filter(c => c.done).length + ' von ' + nq.courses.length + ' Kursen bestanden'}</div><div class="bar"><i style="width:${nq.pct}%"></i></div></a>` : ''}
   ${d.newCount ? `<div class="row" style="margin-bottom:8px"><div class="eyebrow" style="margin:0">Neu für dich ${nbadge(d.newCount)}</div><button class="lnk muted" id="rall" style="font-size:12px">Alle als gesehen markieren</button></div>
    <div class="grid2" style="margin-bottom:18px">${d.newLessons.map(l => `<a class="card newc" href="#/lektion/${l.id}"><div class="row"><b>${esc(l.title)}</b><span class="pill s-neu">Neu</span></div><div class="muted" style="margin-top:4px">${esc(l.area)} · ${esc(l.course)}${l.duration ? ' · ' + fmt(l.duration) + ' Min.' : ''}</div></a>`).join('')}</div>
    ${d.newCount > d.newLessons.length ? `<p class="muted" style="margin:-8px 0 18px">… und ${d.newCount - d.newLessons.length} weitere unter „Lernen“.</p>` : ''}` : ''}
   <div id="pushcard" style="margin-bottom:18px"></div>
   ${c || d.mandatory.length ? `<div class="eyebrow">Als Nächstes</div><div class="grid2">
    ${c ? `<a class="card" href="#/lektion/${c.id}"><div class="row"><b>${esc(c.title)}</b>${pill(c.state)}</div><div class="muted" style="margin-top:4px">${esc(c.area)} · ${esc(c.course)}${c.duration ? ' · ' + fmt(c.duration) + ' Min.' : ''}</div><div class="bar"><i style="width:${c.seenPct}%"></i></div></a>` : ''}
    ${d.mandatory.map(m => `<a class="card" href="#/bereich/${m.area}" style="border-color:var(--gold)"><div class="row"><b>Pflicht: ${esc(m.title)}</b><span class="pill s-pflicht">${m.due ? 'bis ' + date(m.due) : 'Pflicht'}</span></div><div class="muted" style="margin-top:4px">${m.progress} % erledigt</div><div class="bar"><i style="width:${m.progress}%"></i></div></a>`).join('')}
   </div>` : ''}
   <div class="h2">Deine Bereiche</div>
   ${d.areas.length ? `<div class="grid2">${d.areas.map(a => `<a class="card area" href="#/bereich/${a.id}"><div class="ic">${esc(a.name[0])}${a.newCount ? `<span class="nb">${a.newCount}</span>` : ''}</div><div class="tx"><b>${esc(a.name)}</b><span>${a.courses.length} Kurse · ${a.lessonCount} Lektionen</span><div class="bar"><i style="width:${a.progress}%"></i></div></div></a>`).join('')}</div>` : '<div class="empty">Noch keine Bereiche freigeschaltet.</div>'}
   ${d.locked.length ? `<div class="h2" style="color:var(--tau);font-size:13px">Weitere Bereiche</div><div class="grid2">${d.locked.map(a => `<div class="card area" style="opacity:.45"><div class="ic">${esc(a.name[0])}</div><div class="tx"><b>${esc(a.name)}</b><span>Freischaltung durch die Personalleitung</span></div></div>`).join('')}</div>` : ''}
  </div>`;
  const ra = $('#rall'); if (ra) ra.onclick = async () => { await api('/api/new/read-all', { method: 'POST' }); NEW = 0; paintNew(); viewHome(); };
  pushCard();
}
async function viewLearn() {
  chrome('learn');
  const d = await api('/api/home');
  NEW = d.newCount; paintNew();
  app.innerHTML = `<div class="wrap"><div class="eyebrow">Lernen</div><div class="h1">Alle Kurse</div>
   ${d.areas.map(a => `<div class="h2">${esc(a.name)}</div><div class="grid2">${a.courses.map(c => `<a class="card" href="#/bereich/${a.id}"><div class="row"><b>${esc(c.title)}</b><span>${c.newCount ? `<span class="pill s-neu">${c.newCount} neu</span> ` : ''}${c.mandatory ? '<span class="pill s-pflicht">Pflicht</span>' : ''}</span></div><div class="muted">${c.lessons.length} Lektionen · ${c.progress} %</div><div class="bar"><i style="width:${c.progress}%"></i></div></a>`).join('') || '<div class="empty">Noch keine Kurse.</div>'}</div>`).join('')}
  </div>`;
}
async function viewArea(id) {
  chrome('learn');
  const a = await api('/api/areas/' + id);
  app.innerHTML = `<div class="wrap"><a class="back" href="#/">${I.back} Zurück</a>
   <div class="eyebrow">Bereich</div><div class="h1">${esc(a.name)}</div><div class="muted">${a.courses.length} Kurse · Fortschritt ${a.progress} %</div><div class="bar"><i style="width:${a.progress}%"></i></div>
   ${a.courses.map(c => `<div class="h2">${esc(c.title)} ${c.mandatory ? `<span class="pill s-pflicht">Pflicht${c.due ? ' bis ' + date(c.due) : ''}</span>` : ''}</div>
    ${c.lessons.length ? `<div class="grid2">${c.lessons.map((l, i) => `<a class="card" href="#/lektion/${l.id}"><div class="row"><span style="font-size:11px;color:var(--tau);font-weight:600">LEKTION ${i + 1}${l.duration ? ' · ' + fmt(l.duration) + ' MIN.' : ''}</span>${l.ready ? (l.isNew ? '<span class="pill s-neu">Neu</span>' : pill(l.state)) : '<span class="pill s-entwurf">wird umgewandelt</span>'}</div><div style="font-weight:600;margin-top:6px;line-height:1.35">${esc(l.title)}</div></a>`).join('')}</div>` : '<div class="empty">Noch keine Lektionen.</div>'}`).join('')}
  </div>`;
}

let tracker = null;
async function viewLesson(id) {
  chrome('learn');
  if (tracker) tracker.stop();
  const l = await api('/api/lessons/' + id);
  refreshNew();
  const thr = ME.settings.watchThreshold;
  const watched = l.seenPct >= thr;
  const media = l.status !== 'ready' ? `<div class="processing">Das Video wird gerade für alle Geräte umgewandelt. Bitte in ein paar Minuten neu laden.</div>`
    : l.video ? `<div class="player"><video id="v" src="${esc(l.video)}" controls playsinline preload="metadata" controlslist="nodownload"></video></div><div class="seenbar" id="sb"></div>`
    : '<div class="processing">Kein Video vorhanden.</div>';
  app.innerHTML = `<div class="wrap"><a class="back" href="#/bereich/${l.course.areaId}">${I.back} ${esc(l.course.area)}</a>
   <div class="lwrap"><div>${media}</div><div>
    <div class="eyebrow">${esc(l.course.title)}</div><div class="h1">${esc(l.title)}</div>
    ${l.description ? `<p class="muted" style="white-space:pre-line">${esc(l.description)}</p>` : ''}
    <div class="meter"><div><b id="pct">${l.seenPct} %</b><span>tatsächlich gesehen</span></div><div><b id="st">${watched ? '✓' : thr + ' %'}</b><span id="stl">${watched ? 'als angeschaut gezählt' : 'nötig für „angeschaut“'}</span></div></div>
    <div class="note">Vorspulen ist möglich, zählt aber nicht. Gezählt werden nur Sekunden, die wirklich abgespielt wurden (goldene Markierung unter dem Video).</div>
    <div class="btns" style="flex-direction:column">
     ${l.questions.length ? `<button class="btn block" id="qbtn" ${watched ? '' : 'disabled'}>${l.state === 'bestanden' ? 'Quiz wiederholen' : watched ? 'Weiter zum Quiz' : 'Quiz ab ' + thr + ' % gesehen'}</button>` : ''}
     ${l.state === 'bestanden' ? `<div class="note" style="margin-top:0">Bestanden${l.bestScore != null ? ' mit ' + l.bestScore + ' %' : ''}.</div>` : ''}
    </div>
   </div></div></div>`;
  const qb = $('#qbtn'); if (qb) qb.onclick = () => location.hash = '#/quiz/' + l.id;
  const v = $('#v'); if (!v) return;
  let seen = (l.seen || '').split(''), dur = l.duration, pending = new Set(), last = null;
  const draw = () => { const sb = $('#sb'); if (!sb || !dur) return; let out = '', st = null;
    for (let i = 0; i <= dur; i++) { const s = seen[i] === '1'; if (s && st === null) st = i; if (!s && st !== null) { out += `<i style="left:${st / dur * 100}%;width:${(i - st) / dur * 100}%"></i>`; st = null; } }
    sb.innerHTML = out; };
  const flush = async (keep) => {
    if (!pending.size || !dur) return; const secs = [...pending]; pending.clear();
    const body = JSON.stringify({ seconds: secs, duration: dur });
    if (keep) { fetch('/api/lessons/' + l.id + '/progress', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' }); return; }
    try { const r = await api('/api/lessons/' + l.id + '/progress', { method: 'POST', body: { seconds: secs, duration: dur } });
      seen = r.seen.split(''); $('#pct') && ($('#pct').textContent = r.seenPct + ' %'); draw();
      if (r.newQuals?.length) toast('Neue Qualifikation erreicht: ' + r.newQuals.join(', '));
      if (r.watched && qb && qb.disabled) { qb.disabled = false; qb.textContent = 'Weiter zum Quiz'; $('#st').textContent = '✓'; $('#stl').textContent = 'als angeschaut gezählt'; toast('Video angeschaut – das Quiz ist frei'); }
    } catch {} };
  v.addEventListener('loadedmetadata', () => { if (!dur && isFinite(v.duration)) dur = Math.round(v.duration); draw(); });
  v.addEventListener('timeupdate', () => {
    const t = v.currentTime;
    // nur normales Abspielen zählt: kein Sprung, nicht beim Spulen
    if (!v.paused && !v.seeking && last !== null && t - last >= 0 && t - last < 1.6 * (v.playbackRate || 1)) {
      const s = Math.floor(t); if (seen[s] !== '1') { pending.add(s); seen[s] = '1'; }
    }
    last = t;
  });
  v.addEventListener('seeking', () => { last = null; });
  v.addEventListener('pause', () => flush());
  v.addEventListener('ended', () => { const s = Math.floor(v.duration) - 1; if (s >= 0 && seen[s] !== '1' && last !== null) pending.add(s); flush(); });
  const iv = setInterval(() => flush(), 5000);
  const vis = () => { if (document.hidden) flush(true); };
  document.addEventListener('visibilitychange', vis);
  tracker = { stop() { clearInterval(iv); document.removeEventListener('visibilitychange', vis); flush(true); tracker = null; } };
}

async function viewQuiz(id) {
  chrome('learn');
  if (tracker) tracker.stop();
  const l = await api('/api/lessons/' + id);
  const ans = []; let q = 0;
  const step = () => {
    const Q = l.questions[q];
    app.innerHTML = `<div class="wrap narrow"><a class="back" href="#/lektion/${l.id}">${I.back} Zur Lektion</a>
     <div class="qsteps">${l.questions.map((_, i) => `<i class="${i <= q ? 'done' : ''}"></i>`).join('')}</div>
     <div class="eyebrow">Frage ${q + 1} von ${l.questions.length}</div><div class="h1" style="font-size:20px;margin-bottom:18px">${esc(Q.text)}</div>
     ${Q.options.map((o, i) => `<button class="qopt ${ans[q] === i ? 'sel' : ''}" data-i="${i}">${esc(o)}</button>`).join('')}
     <div class="btns"><button class="btn block" id="nx" ${ans[q] === undefined ? 'disabled' : ''}>${q < l.questions.length - 1 ? 'Nächste Frage' : 'Auswerten'}</button></div></div>`;
    app.querySelectorAll('.qopt').forEach(b => b.onclick = () => { ans[q] = +b.dataset.i; step(); });
    $('#nx').onclick = async () => { if (q < l.questions.length - 1) { q++; step(); return; }
      try { const r = await api(`/api/lessons/${l.id}/quiz`, { method: 'POST', body: { answers: ans } }); result(r); } catch (x) { toast(x.message); } };
  };
  const result = r => {
    app.innerHTML = `<div class="wrap narrow"><div class="result"><div class="eyebrow">${r.passed ? 'Bestanden' : 'Noch nicht bestanden'}</div><div class="big">${r.score} %</div>
     <div class="muted">${r.result.filter(x => x.ok).length} von ${r.result.length} richtig · Bestehensgrenze ${r.passScore} %</div></div>
     <div class="stack">${l.questions.map((Q, i) => `<div class="card"><b>${i + 1}. ${esc(Q.text)}</b><div class="muted" style="margin-top:6px">${r.result[i].ok ? '✓ richtig' : '✗ richtig wäre: ' + esc(Q.options[r.result[i].correct])}</div></div>`).join('')}</div>
     <div class="btns" style="flex-direction:column">${r.newQuals?.length ? `<div class="note" style="margin:0 0 6px"><b>Neue Qualifikation erreicht:</b> ${r.newQuals.map(esc).join(', ')}</div>` : ''}${r.passed ? `<a class="btn block" href="#/zertifikat/l/${l.id}">Zertifikat ansehen</a><a class="btn ghost block" href="#/bereich/${l.course.areaId}">Weiter</a>` : `<button class="btn block" id="again">Quiz wiederholen</button><a class="btn ghost block" href="#/lektion/${l.id}">Video noch einmal ansehen</a>`}</div></div>`;
    const a = $('#again'); if (a) a.onclick = () => { ans.length = 0; q = 0; step(); };
  };
  if (!l.questions.length) { app.innerHTML = '<div class="wrap narrow"><div class="empty">Für diese Lektion gibt es kein Quiz.</div></div>'; return; }
  step();
}

async function viewUpload() {
  chrome('up');
  const opts = await api('/api/upload/options');
  const staff = ME.role !== 'staff';
  app.innerHTML = `<div class="wrap narrow"><div class="eyebrow">Neues Schulungsvideo</div><div class="h1">Video hochladen</div>
   <p class="muted">Hochformat oder Querformat, ruhiger Hintergrund. Keine Patientinnen und keine Patientendaten im Bild.</p>
   <div class="note">Große Videos sind kein Problem: Die Academy verkleinert jedes Video nach dem Hochladen automatisch auf Handy-Qualität (meist auf ein Zehntel). <b>Tipp fürs iPhone:</b> Einstellungen → Kamera → Video aufnehmen → <b>1080p HD bei 30 fps</b>, unter Formate „High Efficiency“ – dann geht schon das Hochladen deutlich schneller.</div>
   <form id="f" style="margin-top:16px">
    <label class="pick">${I.cam}<b>Jetzt filmen</b><span class="muted">öffnet die Handykamera</span><input type="file" accept="video/*" capture="environment" id="cam"></label>
    <label class="pick">${I.file}<b>Video auswählen</b><span class="muted">aus Mediathek oder Ordner</span><input type="file" accept="video/*,.mov,.mp4,.m4v" id="lib"></label>
    <div id="chosen" class="note" hidden></div>
    <label class="lbl" for="ti">Titel</label><input id="ti" required maxlength="200" placeholder="z. B. Rückrufe und Wiedervorlage">
    <label class="lbl" for="ar">Bereich</label><select id="ar">${opts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select>
    <label class="lbl" for="co">Kurs</label><select id="co"></select>
    <div id="nc" hidden><label class="lbl" for="nct">Name des neuen Kurses</label><input id="nct" maxlength="200"></div>
    <label class="lbl" for="de">Kurze Beschreibung (optional)</label><textarea id="de" rows="3" maxlength="4000"></textarea>
    <label class="chk"><input type="checkbox" id="scr"> Bildschirmaufnahme (z. B. T2Med) – kleine Schrift soll scharf bleiben</label>
    ${ME.role === 'admin' ? '<label class="chk"><input type="checkbox" id="pb"> Sofort für Mitarbeiter freigeben</label>' : '<p class="muted" style="margin-top:12px">Das Video wird nach der Freigabe durch einen Administrator sichtbar.</p>'}
    <div class="err" id="err"></div>
    <div class="upbar" id="ub" hidden><i style="width:0"></i></div>
    <div class="btns"><button class="btn block" id="go">Hochladen</button></div>
   </form></div>`;
  let file = null;
  const setCourses = () => { const a = opts.find(x => x.id === +$('#ar').value);
    $('#co').innerHTML = (a?.courses || []).map(c => `<option value="${c.id}">${esc(c.title)}</option>`).join('') + (staff ? '<option value="new">+ Neuer Kurs …</option>' : '');
    $('#nc').hidden = $('#co').value !== 'new'; };
  $('#ar').onchange = setCourses; $('#co').onchange = () => $('#nc').hidden = $('#co').value !== 'new'; setCourses();
  const pick = e => { file = e.target.files[0]; if (!file) return; $('#chosen').hidden = false; $('#chosen').textContent = `Ausgewählt: ${file.name} (${mb(file.size)})${file.size > 1073741824 ? ' – sehr groß, das Hochladen kann über WLAN einige Minuten dauern' : ''}`;
    if (!$('#ti').value) $('#ti').value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '); };
  $('#cam').onchange = pick; $('#lib').onchange = pick;
  $('#f').onsubmit = e => { e.preventDefault(); $('#err').textContent = '';
    if (!file) return $('#err').textContent = 'Bitte zuerst ein Video filmen oder auswählen.';
    if (!$('#co').value) return $('#err').textContent = 'In diesem Bereich gibt es noch keinen Kurs. Bitte die Verwaltung fragen.';
    const fd = new FormData(); fd.append('title', $('#ti').value); fd.append('description', $('#de').value);
    if ($('#co').value === 'new') { fd.append('new_course', $('#nct').value || 'Neuer Kurs'); fd.append('area_id', $('#ar').value); } else fd.append('course_id', $('#co').value);
    if ($('#pb')?.checked) fd.append('publish', '1');
    if ($('#scr').checked) fd.append('quality', 'screen');
    fd.append('video', file);
    const x = new XMLHttpRequest(); x.open('POST', '/api/upload'); $('#ub').hidden = false; $('#go').disabled = true; $('#go').textContent = 'Wird hochgeladen …';
    x.upload.onprogress = ev => { if (ev.lengthComputable) $('#ub i').style.width = (ev.loaded / ev.total * 100) + '%'; };
    x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch {}
      if (x.status !== 200) { $('#err').textContent = d.error || 'Upload fehlgeschlagen.'; $('#go').disabled = false; $('#go').textContent = 'Hochladen'; return; }
      app.innerHTML = `<div class="wrap narrow"><div class="eyebrow">Hochgeladen</div><div class="h1">Danke!</div>
       <p class="muted">Das Video (${mb(file.size)}) wird jetzt auf Handy-Größe verkleinert. ${d.published ? 'Es erscheint danach automatisch im Kurs.' : 'Ein Administrator prüft es, ergänzt bei Bedarf die Quizfragen und gibt es frei.'}</p>
       <div class="btns"><a class="btn" href="#/hochladen" data-act="rehash">Weiteres Video</a><a class="btn ghost" href="#/">Zur Startseite</a></div></div>`; };
    x.onerror = () => { $('#err').textContent = 'Verbindung unterbrochen. Bitte erneut versuchen.'; $('#go').disabled = false; $('#go').textContent = 'Hochladen'; };
    x.send(fd); };
}

// ---------- Verwaltung ----------
const adminTabs = a => `<div class="tabs"><a href="#/verwaltung" class="${a === 'o' ? 'on' : ''}">Fortschritt</a><a href="#/verwaltung/qualifikationen" class="${a === 'q' ? 'on' : ''}">Qualifikationen</a><a href="#/verwaltung/mitarbeiter" class="${a === 'm' ? 'on' : ''}">Mitarbeiter</a>${ME.role === 'admin' ? `<a href="#/verwaltung/inhalte" class="${a === 'i' ? 'on' : ''}">Inhalte</a><a href="#/verwaltung/protokoll" class="${a === 'p' ? 'on' : ''}">Protokoll</a>` : ''}</div>`;
let areaFilter = '';
async function viewOverview() {
  chrome('admin');
  const [o, u] = await Promise.all([api('/api/admin/overview' + (areaFilter ? '?area=' + areaFilter : '')), api('/api/admin/users')]);
  const rows = o.rows.filter(r => r.active);
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.progress, 0) / rows.length) : 0;
  const mandOpen = rows.filter(r => r.mandatoryOpen > 0).length;
  app.innerHTML = `<div class="wrap"><div class="eyebrow noprint">Verwaltung</div><div class="h1">Schulungsfortschritt</div>
   <div class="print-only muted">akbari aesthetics · Schulungsnachweise · Stand ${date(new Date())}</div>
   ${adminTabs('o')}
   <div class="kpis noprint"><div class="kpi"><span>Mitarbeitende</span><b>${rows.length}</b></div><div class="kpi"><span>Ø Fortschritt</span><b>${avg} %</b><div class="bar"><i style="width:${avg}%;background:var(--gold)"></i></div></div>
    <div class="kpi"><span>Pflicht offen bei</span><b>${mandOpen}</b></div><div class="kpi"><span>Bestanden (30 Tage)</span><b>${o.passedMonth}</b></div></div>
   ${o.pending && ME.role === 'admin' ? `<a class="note noprint" style="display:block;margin:0 0 14px;text-decoration:none" href="#/verwaltung/inhalte"><b>${o.pending} Video(s) warten auf Freigabe.</b> Jetzt prüfen →</a>` : ''}
   <div class="tools"><select id="af"><option value="">Alle Bereiche</option>${u.areas.map(a => `<option value="${a.id}" ${+areaFilter === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select><span class="sp"></span>
    <a class="btn small ghost" href="/api/admin/export.csv${areaFilter ? '?area=' + areaFilter : ''}">Excel (CSV)</a><button class="btn small" data-act="print">PDF-Nachweis</button></div>
   ${rows.length ? `<div class="tw desk"><table><tr><th>Mitarbeiter</th><th>Rolle</th><th>Fortschritt</th><th>Offen</th><th>Begonnen</th><th>Angeschaut</th><th>Bestanden</th><th>Pflicht offen</th><th>Zuletzt aktiv</th></tr>
    ${rows.map(r => { const c = s => r.items.filter(i => i.state === s).length;
      return `<tr class="click" data-u="${r.id}"><td><b>${esc(r.name)}</b>${r.invited ? ' <span class="pill s-entwurf">eingeladen</span>' : ''}</td><td>${ROLE[r.role]}</td><td><span class="bar"><i style="width:${r.progress}%"></i></span>${r.progress} %</td><td>${c('offen')}</td><td>${c('begonnen')}</td><td>${c('angeschaut')}</td><td>${c('bestanden')}</td><td>${r.mandatoryOpen ? `<span class="pill s-pflicht">${r.mandatoryOpen}</span>` : '–'}</td><td>${date(r.last_seen)}</td></tr>`; }).join('')}</table></div>
   <div class="mlist">${rows.map(r => `<button class="card" data-u="${r.id}"><div class="row"><b>${esc(r.name)}</b><b>${r.progress} %</b></div><div class="muted">${ROLE[r.role]} · zuletzt ${date(r.last_seen)}${r.mandatoryOpen ? ' · Pflicht offen: ' + r.mandatoryOpen : ''}</div><div class="bar"><i style="width:${r.progress}%"></i></div></button>`).join('')}</div>` : '<div class="empty">Noch keine Mitarbeiter angelegt. Unter „Mitarbeiter“ einladen.</div>'}
  </div>`;
  $('#af').onchange = e => { areaFilter = e.target.value; viewOverview(); };
  app.querySelectorAll('[data-u]').forEach(el => el.onclick = () => personDetail(rows.find(r => r.id === +el.dataset.u)));
}
function personDetail(r) {
  modal(`<div class="row"><div class="eyebrow">Nachweise</div><button data-close aria-label="Schließen">×</button></div>
   <div class="h1">${esc(r.name)}</div><div class="muted">${esc(r.email)} · ${ROLE[r.role]}</div><div class="bar"><i style="width:${r.progress}%"></i></div>
   <div class="h2">Lektionen</div><div class="stack">${r.items.map(i => `<div class="card"><div class="row"><b style="font-size:13px">${esc(i.title)}</b>${pill(i.state)}</div>
    <div class="muted" style="font-size:12px;margin-top:4px">${esc(i.area)} · ${esc(i.course)}${i.mandatory ? ' · Pflicht' : ''}<br>gesehen ${i.seenPct} %${i.score != null ? ' · Quiz ' + i.score + ' %' : ''}${i.passed ? ' · bestanden am ' + date(i.passed) : i.watched ? ' · angeschaut am ' + date(i.watched) : ''}</div></div>`).join('') || '<div class="empty">Keine Lektionen zugeordnet.</div>'}</div>`, 'Schließen');
}

async function viewUsers() {
  chrome('admin');
  const d = await api('/api/admin/users');
  const an = id => d.areas.find(a => a.id === id)?.name;
  app.innerHTML = `<div class="wrap"><div class="eyebrow">Verwaltung</div><div class="h1">Mitarbeiter</div>${adminTabs('m')}
   <div class="tools"><span class="sp"></span><button class="btn small" id="inv">+ Mitarbeiter einladen</button></div>
   <div class="stack">${d.users.map(u => `<div class="card"><div class="row" style="flex-wrap:wrap"><div><b>${esc(u.name)}</b> ${u.active ? '' : '<span class="pill s-offen">deaktiviert</span>'} ${u.invite ? `<span class="pill s-entwurf">Einladung offen${u.invite_until ? ' bis ' + date(u.invite_until) : ''}</span>` : ''}${u.invite_expired ? '<span class="pill s-offen">Einladung abgelaufen – neuen Link erstellen</span>' : ''}${u.role !== 'staff' && !u.invite ? (u.totp_enabled ? ' <span class="pill s-bestanden">2FA aktiv</span>' : ' <span class="pill s-offen">2FA noch nicht eingerichtet</span>') : ''}
     <div class="muted">${esc(u.email)} · ${ROLE[u.role]}${u.role === 'staff' ? ' · ' + (u.areas.map(an).filter(Boolean).map(esc).join(', ') || 'nur Onboarding') : ''}</div></div>
     <div class="btns" style="margin:0"><button class="btn small ghost" data-e="${u.id}">Bearbeiten</button><button class="btn small ghost" data-l="${u.id}">Neuer Link</button></div></div>
     ${u.invite ? `<div class="copy" style="margin-top:10px"><input readonly value="${esc(u.invite)}"><button class="btn small" data-c="${esc(u.invite)}">Kopieren</button></div>` : ''}</div>`).join('')}</div></div>`;
  const form = (u = {}) => `<div class="row"><div class="eyebrow">${u.id ? 'Mitarbeiter bearbeiten' : 'Mitarbeiter einladen'}</div><button data-close aria-label="Schließen">×</button></div>
   <div class="h1">${u.id ? esc(u.name) : 'Neue Einladung'}</div>
   <label class="lbl" for="un">Vorname Name</label><input id="un" value="${esc(u.name || '')}">
   ${u.id ? '' : '<label class="lbl" for="ue">E-Mail</label><input id="ue" type="email">'}
   <label class="lbl" for="ur">Rolle</label><select id="ur">${Object.entries(ROLE).filter(([k]) => ME.role === 'admin' || k === 'staff').map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
   <label class="lbl">Bereiche</label>${d.areas.map(a => `<label class="chk"><input type="checkbox" value="${a.id}" class="ua" ${a.for_all ? 'checked disabled' : (u.areas || []).includes(a.id) ? 'checked' : ''}> ${esc(a.name)}${a.for_all ? ' (für alle)' : ''}</label>`).join('')}
   ${u.id ? `<label class="chk"><input type="checkbox" id="uact" ${u.active ? 'checked' : ''}> Zugang aktiv</label>` : ''}
   <div class="err" id="uerr"></div>
   <div class="btns" style="flex-direction:column"><button class="btn block" id="usave">${u.id ? 'Speichern' : 'Einladung erstellen'}</button>
   ${u.id && ME.role === 'admin' && u.id !== ME.id ? '<button class="btn danger block" id="udel">Mitarbeiter und alle Daten löschen</button>' : ''}</div><div id="ures"></div>`;
  const bind = u => {
    $('#usave').onclick = async () => { const areas = [...document.querySelectorAll('.ua:checked:not(:disabled)')].map(x => +x.value);
      try {
        if (u?.id) { await api('/api/admin/users/' + u.id, { method: 'PUT', body: { name: $('#un').value, role: $('#ur').value, areas, active: $('#uact').checked } }); closeModal(); toast('Gespeichert'); viewUsers(); }
        else { const r = await api('/api/admin/users', { method: 'POST', body: { name: $('#un').value, email: $('#ue').value, role: $('#ur').value, areas } });
          $('#ures').innerHTML = `<div class="note"><b>Einladung erstellt.</b> Diesen Link per E-Mail oder WhatsApp schicken:<div class="copy" style="margin-top:8px"><input readonly value="${esc(r.invite)}"><button class="btn small" id="cp">Kopieren</button></div></div>`;
          $('#cp').onclick = () => copy(r.invite); $('#usave').disabled = true; viewUsers(); }
      } catch (x) { $('#uerr').textContent = x.message; } };
    const del = $('#udel'); if (del) del.onclick = () => askDelete({ what: 'Mitarbeiter', name: u.name, url: '/api/admin/users/' + u.id, done: viewUsers,
      lines: ['der Zugang von ' + u.email, 'Lernfortschritt und Quiz-Ergebnisse', 'alle Zertifikate und Qualifikationen dieser Person'],
      extra: '<p class="muted" style="margin-top:10px">Müssen Schulungsnachweise aufbewahrt werden? Dann besser nur „Zugang aktiv“ abwählen.</p>' });
  };
  $('#inv').onclick = () => { modal(form()); bind(); };
  app.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { const u = d.users.find(x => x.id === +b.dataset.e); modal(form(u)); bind(u); });
  app.querySelectorAll('[data-c]').forEach(b => b.onclick = () => copy(b.dataset.c));
  app.querySelectorAll('[data-l]').forEach(b => b.onclick = async () => { try { await api(`/api/admin/users/${b.dataset.l}/invite`, { method: 'POST' }); toast('Neuer Link erstellt'); viewUsers(); } catch (x) { toast(x.message); } });
}

async function viewContent() {
  chrome('admin');
  const [d, vs] = await Promise.all([api('/api/admin/content'), api('/api/admin/videos/stats')]);
  app.innerHTML = `<div class="wrap"><div class="eyebrow">Verwaltung</div><div class="h1">Inhalte</div>${adminTabs('i')}
   <div class="note" style="margin:0 0 12px">Speicher: ${vs.count} Videos, zusammen ${mb(vs.total)}.${vs.old ? ` ${vs.old} ältere Videos sind noch nicht verkleinert. <button class="btn small" id="rc" style="margin-left:6px">Jetzt verkleinern</button>` : ''}</div>
   <div class="tools"><p class="muted">Struktur: Bereich → Kurs → Lektion (Video + Quiz). Neue Videos kommen über „Hochladen“.</p><span class="sp"></span><button class="btn small" id="na">+ Bereich</button><a class="btn small ghost" href="#/hochladen">+ Video</a></div>
   <div class="tree">${d.map(a => `<div class="area-h"><b>${esc(a.name)}${a.for_all ? ' · für alle' : ''}</b><div class="btns" style="margin:0"><button class="btn small ghost" data-ea="${a.id}">Bearbeiten</button><button class="btn small ghost" data-nc="${a.id}">+ Kurs</button><button class="btn small ghost" data-da="${a.id}" aria-label="Bereich löschen">Löschen</button></div></div>
    ${a.courses.map(c => `<div class="course-h"><div><b>${esc(c.title)}</b> ${c.mandatory ? `<span class="pill s-pflicht">Pflicht${c.due_date ? ' bis ' + date(c.due_date) : ''}</span>` : ''}</div><div class="btns" style="margin:0"><button class="btn small ghost" data-ec="${c.id}">Bearbeiten</button><button class="btn small danger" data-dc="${c.id}">Löschen</button></div></div>
     ${c.lessons.map(l => `<div class="les"><div><b style="font-size:14px">${esc(l.title)}</b><div class="muted" style="font-size:12px">${l.duration ? fmt(l.duration) + ' Min. · ' : ''}${l.questions} Quizfragen${l.author ? ' · von ' + esc(l.author) : ''}${l.bytes ? ' · Video ' + (l.orig_bytes && l.orig_bytes > l.bytes ? mb(l.orig_bytes) + ' → ' : '') + mb(l.bytes) : ''}</div></div>
      <div class="row">${l.status === 'processing' ? '<span class="pill s-entwurf">wird umgewandelt</span>' : l.published ? '<span class="pill s-bestanden">sichtbar</span>' : '<span class="pill s-pflicht">wartet auf Freigabe</span>'}<a class="btn small ghost" href="#/verwaltung/lektion/${l.id}">Bearbeiten</a><button class="btn small danger" data-dl="${l.id}">Löschen</button></div></div>`).join('') || '<div class="les muted">Noch keine Lektionen.</div>'}`).join('')}`).join('')}</div></div>`;
  const areaForm = a => { modal(`<div class="row"><div class="eyebrow">Bereich</div><button data-close aria-label="Schließen">×</button></div>
    <label class="lbl" for="an">Name</label><input id="an" value="${esc(a?.name || '')}"><label class="chk"><input type="checkbox" id="afa" ${a?.for_all ? 'checked' : ''}> Für alle Mitarbeiter</label>
    <div class="err" id="e"></div><div class="btns" style="flex-direction:column"><button class="btn block" id="s">Speichern</button>${a ? '<button class="btn danger block" id="x">Bereich mit allen Inhalten löschen …</button>' : ''}</div>`);
    $('#s').onclick = async () => { try { await api('/api/admin/areas' + (a ? '/' + a.id : ''), { method: a ? 'PUT' : 'POST', body: { name: $('#an').value, for_all: $('#afa').checked } }); closeModal(); viewContent(); } catch (x) { $('#e').textContent = x.message; } };
    if (a) $('#x').onclick = () => delArea(a); };
  const delArea = a => askDelete({ what: 'Bereich', name: a.name, impact: `/api/admin/areas/${a.id}/impact`, url: `/api/admin/areas/${a.id}?all=1`, done: viewContent });
  const delCourse = c => askDelete({ what: 'Kurs', name: c.title, impact: `/api/admin/courses/${c.id}/impact`, url: `/api/admin/courses/${c.id}?all=1`, done: viewContent });
  const delLesson = l => askDelete({ what: 'Lektion', name: l.title, impact: `/api/admin/lessons/${l.id}/impact`, url: `/api/admin/lessons/${l.id}`, done: viewContent });
  const courseForm = (c, areaId) => { modal(`<div class="row"><div class="eyebrow">Kurs</div><button data-close aria-label="Schließen">×</button></div>
    <label class="lbl" for="ct">Titel</label><input id="ct" value="${esc(c?.title || '')}">
    <label class="lbl" for="ca">Bereich</label><select id="ca">${d.map(a => `<option value="${a.id}" ${(c?.area_id || areaId) === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
    <label class="chk"><input type="checkbox" id="cm" ${c?.mandatory ? 'checked' : ''}> Pflichtschulung</label>
    <label class="lbl" for="cd">Frist (optional)</label><input id="cd" type="date" value="${esc(c?.due_date || '')}">
    <div class="err" id="e"></div><div class="btns" style="flex-direction:column"><button class="btn block" id="s">Speichern</button>${c ? '<button class="btn danger block" id="x">Kurs mit allen Lektionen löschen …</button>' : ''}</div>`);
    $('#s').onclick = async () => { const body = { title: $('#ct').value, area_id: +$('#ca').value, mandatory: $('#cm').checked, due_date: $('#cd').value };
      try { await api('/api/admin/courses' + (c ? '/' + c.id : ''), { method: c ? 'PUT' : 'POST', body }); closeModal(); viewContent(); } catch (x) { $('#e').textContent = x.message; } };
    if (c) $('#x').onclick = () => delCourse(c); };
  $('#na').onclick = () => areaForm();
  const rc = $('#rc'); if (rc) rc.onclick = async () => { rc.disabled = true; const r = await api('/api/admin/videos/recompress', { method: 'POST' }); toast(`${r.queued} Videos werden im Hintergrund verkleinert`); };
  app.querySelectorAll('[data-ea]').forEach(b => b.onclick = () => areaForm(d.find(a => a.id === +b.dataset.ea)));
  app.querySelectorAll('[data-nc]').forEach(b => b.onclick = () => courseForm(null, +b.dataset.nc));
  app.querySelectorAll('[data-ec]').forEach(b => b.onclick = () => courseForm(d.flatMap(a => a.courses).find(c => c.id === +b.dataset.ec)));
  app.querySelectorAll('[data-da]').forEach(b => b.onclick = () => delArea(d.find(a => a.id === +b.dataset.da)));
  app.querySelectorAll('[data-dc]').forEach(b => b.onclick = () => delCourse(d.flatMap(a => a.courses).find(c => c.id === +b.dataset.dc)));
  app.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => delLesson(d.flatMap(a => a.courses).flatMap(c => c.lessons).find(l => l.id === +b.dataset.dl)));
}

async function viewLessonEdit(id) {
  chrome('admin');
  const [l, d] = await Promise.all([api('/api/admin/lessons/' + id), api('/api/admin/content')]);
  const qs = l.questions.length ? l.questions : [{ text: '', options: ['', '', ''], correct: 0 }];
  const qhtml = () => qs.map((q, i) => `<div class="qedit" data-q="${i}"><div class="row"><b>Frage ${i + 1}</b><button class="btn small danger" data-rq="${i}">Entfernen</button></div>
    <input class="qt" style="margin-top:8px" placeholder="Frage" value="${esc(q.text)}">
    ${q.options.map((o, j) => `<div class="opt"><input type="radio" name="c${i}" value="${j}" ${q.correct === j ? 'checked' : ''} title="richtige Antwort"><input class="qo" placeholder="Antwort ${j + 1}" value="${esc(o)}">${q.options.length > 2 ? `<button type="button" class="btn small ghost" data-ro="${i}-${j}" aria-label="Antwort entfernen" title="Antwort entfernen">×</button>` : ''}</div>`).join('')}
    <button class="btn small ghost" style="margin-top:8px" data-ao="${i}">+ Antwort</button></div>`).join('');
  const sync = () => document.querySelectorAll('.qedit').forEach((el, i) => { qs[i].text = el.querySelector('.qt').value; qs[i].options = [...el.querySelectorAll('.qo')].map(x => x.value);
    const r = el.querySelector('input[type=radio]:checked'); qs[i].correct = r ? +r.value : 0; });
  const draw = () => {
    app.innerHTML = `<div class="wrap narrow"><a class="back" href="#/verwaltung/inhalte">${I.back} Inhalte</a><div class="eyebrow">Lektion bearbeiten</div><div class="h1">${esc(l.title)}</div>
     ${l.video ? `<div class="player" style="margin-top:12px"><video src="/media/${l.id}?v=${encodeURIComponent(l.video)}" controls playsinline preload="metadata"></video></div>` : `<div class="processing" style="margin-top:12px">${l.status === 'processing' ? 'Wird umgewandelt …' : 'Kein Video'}</div>`}
     <label class="lbl" for="lt">Titel</label><input id="lt" value="${esc(l.title)}">
     <label class="lbl" for="ld">Beschreibung</label><textarea id="ld" rows="3">${esc(l.description)}</textarea>
     <label class="lbl" for="lc">Kurs</label><select id="lc">${d.flatMap(a => a.courses.map(c => `<option value="${c.id}" ${c.id === l.course_id ? 'selected' : ''}>${esc(a.name)} › ${esc(c.title)}</option>`)).join('')}</select>
     <label class="lbl" for="ls">Reihenfolge im Kurs</label><input id="ls" type="number" value="${l.sort}">
     <label class="chk"><input type="checkbox" id="lp" ${l.published ? 'checked' : ''}> Für Mitarbeiter sichtbar (freigegeben)</label>
     <div class="h2">Quiz (3–5 Fragen empfohlen, Kreis = richtige Antwort)</div><div id="qs">${qhtml()}</div>
     <button class="btn small ghost" id="aq">+ Frage</button>
     <div class="err" id="e"></div>
     <div class="btns" style="flex-direction:column"><button class="btn block" id="s">Speichern</button><a class="btn ghost block" href="#/verwaltung/inhalte">Abbrechen – nicht speichern</a><button class="btn danger block" id="x">Lektion mit Video löschen …</button></div></div>`;
    $('#aq').onclick = () => { sync(); qs.push({ text: '', options: ['', '', ''], correct: 0 }); draw(); };
    app.querySelectorAll('[data-rq]').forEach(b => b.onclick = () => { sync(); qs.splice(+b.dataset.rq, 1); if (!qs.length) qs.push({ text: '', options: ['', '', ''], correct: 0 }); draw(); });
    app.querySelectorAll('[data-ao]').forEach(b => b.onclick = () => { sync(); qs[+b.dataset.ao].options.push(''); draw(); });
    $('#s').onclick = async () => { sync();
      try { await api('/api/admin/lessons/' + l.id, { method: 'PUT', body: { title: $('#lt').value, description: $('#ld').value, course_id: +$('#lc').value, sort: +$('#ls').value || 0, published: $('#lp').checked, questions: qs } });
        toast('Gespeichert'); location.hash = '#/verwaltung/inhalte'; } catch (x) { $('#e').textContent = x.message; } };
    $('#x').onclick = () => askDelete({ what: 'Lektion', name: l.title, impact: `/api/admin/lessons/${l.id}/impact`, url: `/api/admin/lessons/${l.id}`, done: () => location.hash = '#/verwaltung/inhalte' });
    app.querySelectorAll('[data-ro]').forEach(b => b.onclick = () => { sync(); const [i, j] = b.dataset.ro.split('-').map(Number); const q = qs[i];
      q.options.splice(j, 1); if (q.correct === j) q.correct = 0; else if (q.correct > j) q.correct--; draw(); });
  };
  draw();
}

// ---------- Zertifikate & Qualifikationen ----------
const QS = { erreicht: ['s-bestanden', 'erreicht'], abnahme: ['s-pflicht', 'Abnahme offen'], 'in Arbeit': ['s-begonnen', 'in Arbeit'], offen: ['s-offen', 'offen'], gesperrt: ['s-offen', 'Voraussetzung fehlt'], abgelaufen: ['s-pflicht', 'Auffrischung nötig'] };
const qpill = s => `<span class="pill ${QS[s][0]}">${QS[s][1]}</span>`;
window.academyQpill = qpill;
async function viewCerts() {
  chrome('cert');
  const d = await api('/api/quals/mine');
  const areas = [...new Set(d.quals.map(q => q.area || 'Allgemein'))];
  app.innerHTML = `<div class="wrap"><div class="eyebrow">Zertifikate</div><div class="h1">Deine Qualifikationen</div>
   <p class="muted">Jede Qualifikation gibt dir bestimmte Aufgaben in der Praxisklinik frei. Du erreichst sie, wenn alle zugehörigen Kurse bestanden sind${d.quals.some(q => q.requiresSignoff) ? ' – manche zusätzlich mit praktischer Abnahme' : ''}.</p>
   ${areas.map(a => `<div class="h2">${esc(a)}</div><div class="grid2">${d.quals.filter(q => (q.area || 'Allgemein') === a).map(q => `<div class="card qcard ${q.state === 'erreicht' ? 'got' : ''}">
     <div class="row"><div><div class="eyebrow" style="margin:0">Stufe ${q.level}</div><b style="font-size:16px">${esc(q.name)}</b></div>${qpill(q.state)}</div>
     <div class="bar"><i style="width:${q.state === 'erreicht' ? 100 : q.pct}%"></i></div>
     <div class="lbl" style="margin-top:14px">${q.state === 'erreicht' ? 'Du darfst' : 'Gibt frei'}</div><ul class="tasks">${q.tasks.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
     <div class="lbl">Kurse</div><ul class="clist">${q.courses.map(c => `<li class="${c.done ? 'ok' : ''}">${c.done ? '✓' : c.empty ? '·' : c.pct + ' %'} <span>${esc(c.title)}</span></li>`).join('')}</ul>
     ${q.prereq && q.state === 'gesperrt' ? `<div class="muted" style="margin-top:8px">Voraussetzung: ${esc(q.prereq)}</div>` : ''}
     ${q.state === 'abnahme' ? '<div class="note">Alle Kurse bestanden. Jetzt fehlt nur noch die praktische Abnahme durch die Praxisleitung.</div>' : ''}
     ${q.earned ? `<div class="muted" style="margin-top:8px">Erreicht am ${date(q.earned)}${q.expires ? ' · gültig bis ' + date(q.expires) : ''}</div><div class="btns"><a class="btn small" href="#/zertifikat/q/${q.id}">Zertifikat ansehen</a></div>` : ''}
    </div>`).join('')}</div>`).join('') || '<div class="empty">Noch keine Qualifikationen festgelegt.</div>'}
   <div class="h2">Lektions-Zertifikate</div>
   ${d.lessons.length ? `<div class="stack">${d.lessons.map(l => `<a class="card row" href="#/zertifikat/l/${l.id}"><div><b>${esc(l.title)}</b><div class="muted">${esc(l.area)} · ${esc(l.course)} · ${date(l.passed_at || l.watched_at)}${l.best_score != null ? ' · Quiz ' + l.best_score + ' %' : ''}</div></div><span class="pill s-bestanden">Zertifikat</span></a>`).join('')}</div>` : '<div class="empty">Nach jeder bestandenen Lektion erscheint hier dein Zertifikat.</div>'}
  </div>`;
}
async function viewCert(type, id, user) {
  chrome('cert');
  const c = await api(`/api/certs/${type === 'q' ? 'qual' : 'lesson'}/${id}${user ? '?user=' + user : ''}`);
  const q = c.type === 'qual';
  app.innerHTML = `<div class="wrap"><div class="noprint row" style="margin-bottom:16px"><a class="back" style="margin:0" href="#" data-act="back">${I.back} Zurück</a><button class="btn small" data-act="print">Drucken / als PDF speichern</button></div>
   <div class="certificate"><div class="cin">
    <img src="/img/wortmarke-mahagoni.svg" alt="akbari aesthetics" class="cl">
    <div class="ct">${q ? 'Qualifikations-Zertifikat' : 'Teilnahme-Zertifikat'}</div>
    <div class="cs">akbari Academy</div>
    <p class="cp">Hiermit wird bestätigt, dass</p>
    <div class="cn">${esc(c.name)}</div>
    <p class="cp">${q ? `die Qualifikation` : `die Lektion`}</p>
    <div class="cq">${esc(q ? c.qual : c.title)}</div>
    <p class="cp">${q ? `(Stufe ${c.level}${c.area ? ' · ' + esc(c.area) : ''}) erfolgreich erworben hat.` : `im Kurs „${esc(c.course)}“ (${esc(c.area)}) erfolgreich abgeschlossen hat${c.score != null ? ` – Quiz ${c.score} %` : ''}.`}</p>
    ${q ? `<div class="cgrid"><div><div class="lbl">Freigegebene Aufgaben</div><ul class="tasks">${c.tasks.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
      <div><div class="lbl">Absolvierte Kurse</div><ul class="tasks">${c.courses.map(x => `<li>${esc(x.title)}</li>`).join('')}</ul></div></div>` : ''}
    <div class="cfoot"><div><div class="lbl">Datum</div>${date(c.date)}${c.expires ? `<div class="lbl">Gültig bis</div>${date(c.expires)}` : ''}</div>
     <div><div class="lbl">Zertifikats-Nr.</div>${esc(c.no)}${c.signedBy ? `<div class="lbl">Praktische Abnahme</div>${esc(c.signedBy)}` : ''}</div>
     <div class="sig"><div class="sl"></div>Azarm Akbari<br><span>Fachärztin für Plastische und Ästhetische Chirurgie<br>Praxisklinik akbari aesthetics</span></div></div>
   </div></div></div>`;
}

async function viewMatrix() {
  chrome('admin');
  const m = await api('/api/admin/matrix');
  const areas = [...new Set(m.quals.map(q => q.area || 'Allgemein'))];
  const cell = (u, q) => { const s = u.quals.find(x => x.id === q.id);
    const txt = { erreicht: '✓', abnahme: 'Abnahme', 'in Arbeit': s.pct + ' %', offen: '', gesperrt: '–', abgelaufen: '!' }[s.state];
    return `<td class="mx mx-${s.state.replace(' ', '')}" data-u="${u.id}" data-q="${q.id}" title="${esc(q.name)}: ${QS[s.state][1]}">${txt}</td>`; };
  app.innerHTML = `<div class="wrap"><div class="eyebrow">Verwaltung</div><div class="h1">Qualifikationen</div>${adminTabs('q')}
   <div class="tools"><p class="muted">Wer ist wofür qualifiziert? ✓ = erreicht · Abnahme = Kurse bestanden, praktische Abnahme offen · % = in Arbeit · ! = Auffrischung nötig. Zelle antippen für Details.</p>
    <span class="sp"></span>${ME.role === 'admin' ? '<button class="btn small" id="qdef">Qualifikationen festlegen</button>' : ''}</div>
   ${m.users.length ? `<div class="tw"><table class="matrix"><tr><th rowspan="2">Mitarbeiter</th>${areas.map(a => `<th colspan="${m.quals.filter(q => (q.area || 'Allgemein') === a).length}" class="ah">${esc(a)}</th>`).join('')}</tr>
    <tr>${m.quals.map(q => `<th class="qh"><span>${esc(q.name)}</span></th>`).join('')}</tr>
    ${m.users.map(u => `<tr><td><button class="lnk" data-p="${u.id}"><b>${esc(u.name)}</b></button></td>${m.quals.map(q => cell(u, q)).join('')}</tr>`).join('')}</table></div>` : '<div class="empty">Noch keine Mitarbeiter.</div>'}
  </div>`;
  const q$ = id => m.quals.find(q => q.id === id);
  app.querySelectorAll('td.mx').forEach(td => td.onclick = () => {
    const u = m.users.find(x => x.id === +td.dataset.u), q = q$(+td.dataset.q), s = u.quals.find(x => x.id === q.id);
    modal(`<div class="row"><div class="eyebrow">${esc(q.area || '')} · Stufe ${q.level}</div><button data-close aria-label="Schließen">×</button></div>
     <div class="h1">${esc(q.name)}</div><div class="muted">${esc(u.name)}</div><div style="margin-top:10px">${qpill(s.state)}</div>
     <div class="lbl">Gibt frei</div><ul class="tasks">${q.tasks.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
     ${s.earned ? `<p class="muted">Erreicht am ${date(s.earned)}${s.signedBy ? ' · Abnahme: ' + esc(s.signedBy) : ''}${s.expires ? ' · gültig bis ' + date(s.expires) : ''}</p>` : ''}
     <div class="err" id="e"></div><div class="btns" style="flex-direction:column">
      ${s.state === 'abnahme' ? '<button class="btn block" id="so">Praktische Abnahme bestätigen</button>' : ''}
      ${s.earned ? `<a class="btn ghost block" href="#/zertifikat/q/${q.id}/${u.id}">Zertifikat ansehen</a><button class="btn ghost block" id="rf">Auffrischung anstoßen (Kurse neu absolvieren)</button>` : ''}
      ${s.earned && ME.role === 'admin' ? '<button class="btn danger block" id="rv">Qualifikation entziehen</button>' : ''}</div>`, 'Schließen');
    const act = (id, url, msg) => { const b = $(id); if (b) b.onclick = async () => { try { await api(url, { method: 'POST', body: { user_id: u.id } }); closeModal(); toast(msg); viewMatrix(); } catch (x) { $('#e').textContent = x.message; } }; };
    act('#so', `/api/admin/quals/${q.id}/signoff`, 'Abnahme bestätigt – Zertifikat ausgestellt');
    act('#rf', `/api/admin/quals/${q.id}/refresh`, 'Auffrischung angestoßen');
    act('#rv', `/api/admin/quals/${q.id}/revoke`, 'Qualifikation entzogen');
  });
  app.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { const u = m.users.find(x => x.id === +b.dataset.p);
    const got = m.quals.filter(q => ['erreicht'].includes(u.quals.find(x => x.id === q.id).state));
    modal(`<div class="row"><div class="eyebrow">Wer darf was?</div><button data-close aria-label="Schließen">×</button></div><div class="h1">${esc(u.name)}</div>
     <div class="lbl">Qualifikationen</div>${got.length ? got.map(q => `<div class="card" style="margin-bottom:8px"><b>${esc(q.name)}</b><ul class="tasks">${q.tasks.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('') : '<div class="empty">Noch keine Qualifikation erreicht.</div>'}`, 'Schließen'); });
  const d = $('#qdef'); if (d) d.onclick = () => location.hash = '#/verwaltung/qualifikationen/festlegen';
}

async function viewQualDefs() {
  chrome('admin');
  const d = await api('/api/admin/quals');
  app.innerHTML = `<div class="wrap"><a class="back" href="#/verwaltung/qualifikationen">${I.back} Qualifikationen</a><div class="eyebrow">Verwaltung</div><div class="h1">Qualifikationen festlegen</div>
   <p class="muted">Eine Qualifikation bündelt Kurse eines Bereichs. Sind alle Kurse bestanden (und ggf. die Voraussetzung erfüllt), wird das Zertifikat ausgestellt – mit praktischer Abnahme erst nach Bestätigung durch die Praxisleitung.</p>
   <div class="tools"><span class="sp"></span><button class="btn small" id="nq">+ Qualifikation</button></div>
   <div class="stack">${d.quals.map(q => `<div class="card"><div class="row" style="flex-wrap:wrap"><div><div class="eyebrow" style="margin:0">${esc(q.area || 'ohne Bereich')} · Stufe ${q.level}</div><b>${esc(q.name)}</b>
     <div class="muted">${q.courses.length} Kurse${q.prereq_id ? ' · Voraussetzung: ' + esc(d.quals.find(x => x.id === q.prereq_id)?.name || '') : ''}${q.requires_signoff ? ' · praktische Abnahme' : ''}${q.valid_months ? ' · gültig ' + q.valid_months + ' Monate' : ''}</div></div>
     <button class="btn small ghost" data-q="${q.id}">Bearbeiten</button></div><div class="muted" style="margin-top:6px">Gibt frei: ${q.tasks.map(esc).join(' · ') || '–'}</div></div>`).join('')}</div></div>`;
  const form = q => { modal(`<div class="row"><div class="eyebrow">Qualifikation</div><button data-close aria-label="Schließen">×</button></div>
    <label class="lbl" for="qn">Name</label><input id="qn" value="${esc(q?.name || '')}" placeholder="z. B. Empfang Stufe 2">
    <label class="lbl" for="qa">Bereich</label><select id="qa"><option value="">–</option>${d.areas.map(a => `<option value="${a.id}" ${q?.area_id === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
    <label class="lbl" for="ql">Stufe</label><input id="ql" type="number" min="1" value="${q?.level || 1}">
    <label class="lbl" for="qp">Voraussetzung</label><select id="qp"><option value="">keine</option>${d.quals.filter(x => x.id !== q?.id).map(x => `<option value="${x.id}" ${q?.prereq_id === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
    <label class="lbl" for="qt">Freigegebene Aufgaben (eine pro Zeile)</label><textarea id="qt" rows="5" placeholder="Telefonanrufe annehmen&#10;Patientinnen in T2Med anlegen">${esc((q?.tasks || []).join('\n'))}</textarea>
    <label class="lbl">Kurse, die bestanden sein müssen</label><div class="cpick">${d.courses.map(c => `<label class="chk"><input type="checkbox" class="qc" value="${c.id}" ${q?.courses.some(x => x.id === c.id) ? 'checked' : ''}> ${esc(c.area)} › ${esc(c.title)}</label>`).join('')}</div>
    <label class="chk"><input type="checkbox" id="qs" ${q?.requires_signoff ? 'checked' : ''}> Praktische Abnahme durch Praxisleitung nötig</label>
    <label class="lbl" for="qv">Gültigkeit in Monaten (0 = unbegrenzt)</label><input id="qv" type="number" min="0" value="${q?.valid_months || 0}">
    <label class="lbl" for="qd">Beschreibung (optional)</label><textarea id="qd" rows="2">${esc(q?.description || '')}</textarea>
    <div class="err" id="e"></div><div class="btns" style="flex-direction:column"><button class="btn block" id="s">Speichern</button>${q ? '<button class="btn danger block" id="x">Qualifikation löschen</button>' : ''}</div>`);
    $('#s').onclick = async () => { const body = { name: $('#qn').value, area_id: +$('#qa').value || null, level: +$('#ql').value || 1, prereq_id: +$('#qp').value || null, tasks: $('#qt').value.split('\n'),
      course_ids: [...document.querySelectorAll('.qc:checked')].map(x => +x.value), requires_signoff: $('#qs').checked, valid_months: +$('#qv').value || 0, description: $('#qd').value };
      try { await api('/api/admin/quals' + (q ? '/' + q.id : ''), { method: q ? 'PUT' : 'POST', body }); closeModal(); toast('Gespeichert'); viewQualDefs(); } catch (x) { $('#e').textContent = x.message; } };
    const x = $('#x'); if (x) x.onclick = () => askDelete({ what: 'Qualifikation', name: q.name, url: '/api/admin/quals/' + q.id, done: viewQualDefs,
      lines: ['die Qualifikation „' + q.name + '“ mit ihren freigegebenen Aufgaben', 'alle dafür bereits ausgestellten Qualifikations-Zertifikate'],
      extra: '<p class="muted" style="margin-top:10px">Kurse, Lektionen und Videos bleiben erhalten.</p>' }); };
  $('#nq').onclick = () => form();
  app.querySelectorAll('[data-q]').forEach(b => b.onclick = () => form(d.quals.find(q => q.id === +b.dataset.q)));
}

// ---------- Protokoll (Administrator) ----------
async function viewAudit() {
  chrome('admin');
  const d = await api('/api/admin/audit');
  const b = d.sicherung || {};
  const line = (ok, t) => `<div class="row" style="justify-content:flex-start;gap:8px"><b style="min-width:16px">${ok ? '✓' : '!'}</b><span>${t}</span></div>`;
  app.innerHTML = `<div class="wrap"><div class="eyebrow">Verwaltung</div><div class="h1">Protokoll &amp; Sicherheit</div>${adminTabs('p')}
   <div class="card" style="margin-bottom:16px"><b>Sicherheit</b><div class="muted" style="margin-top:8px;line-height:1.7">
    ${line(d.verschluesselung, d.verschluesselung ? 'Zwei-Faktor-Schlüssel und Sicherungen werden verschlüsselt.' : 'DATA_KEY fehlt: Sicherungen sind unverschlüsselt.')}
    ${line(!!b.lokal, b.lokal ? `Letzte Sicherung auf dem Server: ${esc(b.lokal.zeit)}` : 'Seit dem letzten Start noch keine Sicherung (erste nach 1 Minute).')}
    ${line(!!b.extern, b.extern ? `Letzte Sicherung außer Haus: ${esc(b.extern.zeit)} · ${b.extern.videos} Videos` : (d.extern ? 'Sicherung außer Haus eingerichtet, noch keine seit dem letzten Start.' : 'Keine Sicherung außer Haus eingerichtet (OFFSITE_DIR).'))}
    ${b.fehler ? line(false, `Sicherung fehlgeschlagen am ${esc(b.fehler.zeit)}: ${esc(b.fehler.text)}`) : ''}</div></div>
   <div class="row" style="margin-bottom:12px;justify-content:flex-start;gap:12px;flex-wrap:wrap"><button class="btn small" id="chk">Protokoll auf Veränderungen prüfen</button><span id="chkr" class="muted"></span></div>
   <div class="card" style="overflow-x:auto"><table style="width:100%;font-size:12px;border-collapse:collapse">${d.rows.map(a => `<tr style="border-bottom:1px solid rgba(0,0,0,.06)"><td style="white-space:nowrap;padding:4px 8px 4px 0">${esc(a.ts)}</td><td style="padding:4px 8px">${esc(a.who)}</td><td style="padding:4px 8px">${esc(a.action)}</td><td style="padding:4px 8px">${esc(a.detail)}</td><td style="padding:4px 0;white-space:nowrap">${esc(a.ip)}</td></tr>`).join('') || '<tr><td>Noch keine Einträge.</td></tr>'}</table></div></div>`;
  $('#chk').onclick = async () => { const r = await api('/api/admin/audit/check');
    $('#chkr').textContent = r.ok ? `Unverändert (${r.count} Einträge geprüft).` : `Achtung: Eintrag ${r.broken_at} (${r.ts}) wurde nachträglich verändert oder ein Eintrag davor gelöscht.`; };
}

// ---------- Router ----------
async function route() {
  if (tracker && !location.hash.startsWith('#/lektion/')) tracker.stop();
  dropModal(); window.scrollTo(0, 0);
  const h = location.hash.replace(/^#/, '') || '/';
  const m = h.match(/^\/einladung\/(.+)$/); if (m) return viewInvite(m[1]);
  if (h === '/login') { if (!ME) return viewLogin(); location.hash = '#/'; return; }
  if (!ME) { try { ME = await api('/api/me'); refreshNew(); } catch { return; } }
  try {
    let x;
    if (h === '/') return await viewHome();
    if (h === '/lernen') return await viewLearn();
    if ((x = h.match(/^\/bereich\/(\d+)$/))) return await viewArea(x[1]);
    if ((x = h.match(/^\/lektion\/(\d+)$/))) return await viewLesson(x[1]);
    if ((x = h.match(/^\/quiz\/(\d+)$/))) return await viewQuiz(x[1]);
    if (h === '/hochladen') return await viewUpload();
    if (h === '/zertifikate') return await viewCerts();
    if (h === '/konto') return await viewAccount();
    if ((x = h.match(/^\/zertifikat\/(q|l)\/(\d+)(?:\/(\d+))?$/))) return await viewCert(x[1], x[2], x[3]);
    if (ME.role !== 'staff') {
      if (h === '/verwaltung') return await viewOverview();
      if (h === '/verwaltung/mitarbeiter') return await viewUsers();
      if (h === '/verwaltung/qualifikationen') return await viewMatrix();
      if (ME.role === 'admin' && h === '/verwaltung/qualifikationen/festlegen') return await viewQualDefs();
      if (ME.role === 'admin' && h === '/verwaltung/inhalte') return await viewContent();
      if (ME.role === 'admin' && h === '/verwaltung/protokoll') return await viewAudit();
      if (ME.role === 'admin' && (x = h.match(/^\/verwaltung\/lektion\/(\d+)$/))) return await viewLessonEdit(x[1]);
    }
    location.hash = '#/';
  } catch (e) { if (ME) app.innerHTML = `<div class="wrap narrow"><div class="empty">${esc(e.message)}</div><div class="btns"><a class="btn" href="#/">Zur Startseite</a></div></div>`; }
}
// Aktionen ohne Inline-JavaScript (Content-Security-Policy)
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]'); if (!a) return;
  if (a.dataset.act === 'print') { e.preventDefault(); print(); }
  else if (a.dataset.act === 'back') { e.preventDefault(); history.back(); }
  else if (a.dataset.act === 'rehash') setTimeout(() => dispatchEvent(new HashChangeEvent('hashchange')), 0);
});
addEventListener('hashchange', route);
route();
}
