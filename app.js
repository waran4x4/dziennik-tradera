'use strict';
/* Dziennik tradera — wersja 1 (3.12.2026). Strona statyczna (GitHub Pages) + Supabase (logowanie, baza, zrzuty).
   Bezpieczeństwo: klucz publiczny jest jawny z założenia — dostęp pilnują reguły RLS w bazie. Teksty użytkowników
   wstawiane wyłącznie przez textContent (żadnego innerHTML z danymi), restrykcyjne CSP w index.html. */
const SB_URL = 'https://vticqhkeoyaqvubsobkf.supabase.co';
const SB_KEY = 'sb_publishable_tEsdREIEjhbjxCPD6MJ3MA_Y5vaYB5H';
// każde zapytanie do serwera ma limit czasu — strona nigdy nie wisi w nieskończoność
function fetchZLimitem(u, o = {}) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 30000);
  if (o.signal) { if (o.signal.aborted) c.abort(); else o.signal.addEventListener('abort', () => c.abort()); }
  return fetch(u, { ...o, signal: c.signal }).finally(() => clearTimeout(t));
}
const sb = window.supabase.createClient(SB_URL, SB_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'dziennik-tradera-auth' },
  global: { fetch: fetchZLimitem }
});
const INSTR = ['US100', 'NQ', 'MNQ', 'ES', 'XAUUSD', 'EURUSD', 'GBPUSD', 'DAX'];
const WYNIKI = [['TP', 'TP'], ['SL', 'SL'], ['BE', 'BE'], ['ręczne', 'Ręcznie']];
const SESJE = ['Azja', 'Londyn', 'Nowy Jork', 'Popołudnie'];

let me = null;          // { user, profile }
let modalClose = null;

// ---------- narzędzia DOM (bez innerHTML z danymi) ----------
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
const $ = s => document.querySelector(s);
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms); }
const fmt = (v, d = 2) => v == null || isNaN(v) ? '—' : Number(v).toLocaleString('pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtRR = v => v == null ? '—' : (v > 0 ? '+' : '') + fmt(v, 2) + 'R';
const cls = v => v > 0 ? 'pos' : v < 0 ? 'neg' : '';
function plDate(iso) { if (!iso) return ''; return new Date(iso).toLocaleString('pl-PL', { timeZone: 'Europe/Warsaw', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
function sesja(iso) {
  if (!iso) return '';
  const hNY = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  return hNY >= 18 ? 'Azja' : hNY < 6 ? 'Londyn' : hNY < 12 ? 'Nowy Jork' : 'Popołudnie';
}
const kier = t => t.typ === 'buy' ? 'long' : 'short';
const wygrana = t => t.wynik === 'TP' || (t.wynik === 'ręczne' && (t.rr > 0 || t.zysk > 0));
const przegrana = t => t.wynik === 'SL' || (t.wynik === 'ręczne' && (t.rr < 0 || t.zysk < 0));
function polskiBlad(e) {
  const m = String(e?.message || e || '');
  if (/Invalid login credentials/i.test(m)) return 'Zły e-mail lub hasło.';
  if (/already registered|already exists/i.test(m)) return 'Konto z tym adresem już istnieje.';
  if (/Password should be at least|weak_password|password.*(short|length)/i.test(m)) return 'Hasło jest za słabe — minimum 10 znaków, najlepiej litery, cyfry i znak specjalny.';
  if (/rate limit|too many/i.test(m)) return 'Za dużo prób — odczekaj chwilę.';
  if (/should be different|same_password/i.test(m)) return 'Nowe hasło musi być inne niż obecne.';
  if (/Signups not allowed/i.test(m)) return 'Rejestracja jest wyłączona — poproś administratora o konto.';
  if (/Database error saving new user/i.test(m)) return 'Nie udało się założyć konta (np. zajęty nick). Spróbuj innego nicku.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Brak połączenia z serwerem.';
  if (/row-level security|violates|permission denied/i.test(m)) return 'Brak uprawnień do tej operacji.';
  return m || 'Coś poszło nie tak.';
}

// ---------- zrzuty ----------
async function kompresuj(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  let b = await new Promise(r => c.toBlob(r, 'image/webp', 0.85));
  if (!b || b.type !== 'image/webp') b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  if (b.size > 3 * 1024 * 1024) b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.7));
  return b;
}
// miniatura: ten sam plik z dopiskiem _m (np. abc.webp -> abc_m.webp), max 480 px — do kart na listach
const miniatura = p => p ? p.replace(/(\.[a-z0-9]+)$/i, '_m$1') : p;
const zMini = L => L.filter(Boolean).flatMap(p => [p, miniatura(p)]);
async function zrobMiniature(blob) {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, 480 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  let b = await new Promise(r => c.toBlob(r, 'image/webp', 0.8));
  if (!b || b.type !== 'image/webp') b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
  return b;
}
async function wyslijZrzut(blob) {
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${me.user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from('zrzuty').upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: '604800' });
  if (error) throw error;
  try { const m = await zrobMiniature(blob); await sb.storage.from('zrzuty').upload(miniatura(path), m, { contentType: m.type, upsert: false, cacheControl: '604800' }); } catch (_) {}
  return path;
}
// podpisane adresy zdjęć: ważne 6 h i pamiętane w przeglądarce, żeby przeglądarka mogła brać zdjęcia z pamięci podręcznej
const URL_KEY = 'dziennik-tradera-adresy', URL_WAZNOSC = 6 * 3600, URL_ZAPAS = 1800;
const URLS = new Map(), BRAK = new Set();
try { const now = Date.now() / 1000; for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(URL_KEY) || '{}'))) if (v && v.exp - now > URL_ZAPAS) URLS.set(k, v); } catch (_) {}
const swiezy = p => { const v = p && URLS.get(p); return v && v.exp - Date.now() / 1000 > URL_ZAPAS ? v : null; };
function zapiszUrls() { try { const o = {}; for (const [k, v] of URLS) if (swiezy(k)) o[k] = v; localStorage.setItem(URL_KEY, JSON.stringify(o)); } catch (_) {} }
function wyczyscUrls() { URLS.clear(); BRAK.clear(); try { localStorage.removeItem(URL_KEY); } catch (_) {} }
async function podpisz(paths, kubel = 'zrzuty') {
  const klucz = p => kubel === 'zrzuty' ? p : kubel + ':' + p;
  const need = [...new Set(paths.filter(p => p && !swiezy(klucz(p)) && !BRAK.has(klucz(p))))];
  if (!need.length) return;
  const exp = Math.floor(Date.now() / 1000) + URL_WAZNOSC;
  const { data } = await sb.storage.from(kubel).createSignedUrls(need, URL_WAZNOSC);
  for (const x of data || []) { if (x.signedUrl && !x.error) URLS.set(klucz(x.path), { u: x.signedUrl, exp }); else if (x.path) BRAK.add(klucz(x.path)); }
  zapiszUrls();
}
// zdjęcia profilowe i bannery (kubełek „profilowe”)
const adresyProf = paths => podpisz(paths.filter(Boolean), 'profilowe');
const adres = p => (p && swiezy('profilowe:' + p)?.u) || null;
function awatar(p, cls) {
  const u = adres(p?.avatar);
  return h('div', { class: 'avatar' + (cls ? ' ' + cls : '') }, u ? h('img', { src: u, alt: '' }) : (p?.nick || '?').slice(0, 1).toUpperCase());
}
function svgIkona(d, vb = '0 0 24 24') {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', vb); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); svg.append(p); return svg;
}
// przycięcie obrazka „cover” do W×H (bez powiększania małych zdjęć), WebP albo JPEG
async function przytnij(file, W, H) {
  const bmp = await createImageBitmap(file);
  const s = Math.max(W / bmp.width, H / bmp.height), sw = W / s, sh = H / s;
  const k = Math.max(1, s), ow = Math.round(W / k), oh = Math.round(H / k);
  const c = document.createElement('canvas'); c.width = ow; c.height = oh;
  c.getContext('2d').drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, ow, oh);
  let b = await new Promise(r => c.toBlob(r, 'image/webp', 0.86));
  if (!b || b.type !== 'image/webp') b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.86));
  return b;
}
async function adresy(paths, mini) {
  const P = paths.filter(Boolean);
  if (mini) { await podpisz(P.map(miniatura)); await podpisz(P.filter(p => !swiezy(miniatura(p)))); }
  else await podpisz(P);
  return p => { if (!p) return null; const v = (mini && swiezy(miniatura(p))) || swiezy(p); return v ? v.u : null; };
}
function ladowanie(txt = 'Ładowanie…') {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'ldsvg'); svg.setAttribute('viewBox', '0 0 92 92'); svg.setAttribute('aria-hidden', 'true');
  for (const [c, d] of [['g', 'M8 74 L34 44 L50 60 L82 24'], ['g', 'M64 22 H84 V42'], ['l', 'M8 74 L34 44 L50 60 L82 24'], ['a', 'M64 22 H84 V42']]) {
    const p = document.createElementNS(NS, 'path'); p.setAttribute('class', c); p.setAttribute('pathLength', '100'); p.setAttribute('d', d); svg.append(p);
  }
  return h('div', { class: 'boot' }, h('div', { class: 'ld' }, svg, h('span', null, txt)));
}
function lightbox(src) { const o = h('div', { class: 'lb', onclick: () => o.remove() }, h('img', { src, alt: 'zrzut' })); document.body.append(o); }

// ---------- pomiar czasu ładowania (zapis lokalny, tylko na tym urządzeniu) ----------
const CZASY_KEY = 'dziennik-tradera-czasy';
const pomiar = {};
function zapiszPomiar() {
  try {
    const L = JSON.parse(localStorage.getItem(CZASY_KEY) || '[]');
    L.unshift({ d: new Date().toISOString(), ...pomiar, razem: Math.round(performance.now()) });
    localStorage.setItem(CZASY_KEY, JSON.stringify(L.slice(0, 10)));
  } catch (_) {}
}

// ---------- sesja i profil ----------
async function wczytajMnie() {
  let t = performance.now();
  const { data: { session } } = await sb.auth.getSession();
  pomiar.sesja = Math.round(performance.now() - t);
  if (!session) { me = null; return; }
  t = performance.now();
  const { data: profile } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  pomiar.profil = Math.round(performance.now() - t);
  try { await adresyProf([profile?.avatar, profile?.banner]); } catch (_) {}
  me = { user: session.user, profile };
}
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { me = null; hasloSprawdzone = false; usunCzat(); usunPowiadomienia(); wyczyscUrls(); route(); } });

// ---------- ekran logowania / rejestracji ----------
function ekranLogowania() {
  let tryb = 'login';
  const err = h('div', { class: 'err' });
  const form = h('div');
  const box = h('div', { class: 'authbox' },
    h('div', { class: 'logo' }, 'Dziennik ', h('b', null, 'tradera')),
    h('div', { class: 'sub' }, 'Zapisuj swoje trade’y i porównuj się ze znajomymi.'),
    h('div', { class: 'tabs' },
      h('button', { class: 'on', 'data-t': 'login', onclick: () => przelacz('login') }, 'Logowanie'),
      h('button', { 'data-t': 'rej', onclick: () => przelacz('rej') }, 'Rejestracja')),
    form, err);
  function przelacz(t) { tryb = t; for (const b of box.querySelectorAll('.tabs button')) b.classList.toggle('on', b.dataset.t === t); err.textContent = ''; rysuj(); }
  function rysuj() {
    form.replaceChildren();
    const email = h('input', { type: 'email', autocomplete: 'email', required: true, maxlength: 120 });
    const pass = h('input', { type: 'password', autocomplete: tryb === 'login' ? 'current-password' : 'new-password', required: true, maxlength: 72 });
    if (tryb === 'login') {
      const go = h('button', { class: 'btn', onclick: async () => {
        err.textContent = ''; go.disabled = true;
        const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
        go.disabled = false;
        if (error) { err.textContent = polskiBlad(error); return; }
        await wczytajMnie(); location.hash = '#/'; route();
      } }, 'Zaloguj się');
      pass.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
      form.append(h('label', { class: 'f' }, h('span', null, 'E-mail'), email), h('label', { class: 'f' }, h('span', null, 'Hasło'), pass), go,
        h('div', { class: 'hint' }, 'Zostajesz zalogowany na tym urządzeniu, dopóki się nie wylogujesz.'));
    } else {
      const nick = h('input', { type: 'text', maxlength: 24, autocomplete: 'nickname', placeholder: '3–24 znaki: litery, cyfry, _ . -' });
      const pass2 = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 72 });
      const kod = h('input', { type: 'text', maxlength: 40, autocomplete: 'off', placeholder: 'od administratora' });
      const go = h('button', { class: 'btn', onclick: async () => {
        err.textContent = '';
        if (!/^[A-Za-z0-9_.ąćęłńóśźżĄĆĘŁŃÓŚŹŻ-]{3,24}$/.test(nick.value.trim())) { err.textContent = 'Nick: 3–24 znaki, litery, cyfry, _ . -'; return; }
        if (pass.value.length < 10 || !/[A-Za-z]/.test(pass.value) || !/[0-9]/.test(pass.value)) { err.textContent = 'Hasło: co najmniej 10 znaków, w tym litery i cyfry.'; return; }
        if (pass.value !== pass2.value) { err.textContent = 'Hasła się różnią.'; return; }
        go.disabled = true;
        const { data, error } = await sb.auth.signUp({ email: email.value.trim(), password: pass.value, options: { data: { nick: nick.value.trim(), kod_zaproszenia: kod.value.trim() } } });
        go.disabled = false;
        if (error) { err.textContent = polskiBlad(error); return; }
        if (!data.session) { err.textContent = 'Konto założone — potwierdź adres e-mail i zaloguj się.'; przelacz('login'); return; }
        await wczytajMnie(); location.hash = '#/'; route();
      } }, 'Załóż konto');
      form.append(h('label', { class: 'f' }, h('span', null, 'Nick (widoczny dla innych)'), nick),
        h('label', { class: 'f' }, h('span', null, 'E-mail'), email),
        h('label', { class: 'f' }, h('span', null, 'Hasło (min. 10 znaków, litery i cyfry)'), pass),
        h('label', { class: 'f' }, h('span', null, 'Powtórz hasło'), pass2),
        h('label', { class: 'f' }, h('span', null, 'Kod zaproszenia'), kod),
        h('div', { class: 'hint' }, 'Bez kodu konto czeka na zatwierdzenie przez administratora.'), go);
    }
  }
  rysuj();
  return h('div', { class: 'auth' }, box);
}

// ---------- układ po zalogowaniu ----------
function menuKonta(aktywne) {
  const nick = me.profile?.nick || '';
  const zamknijMenu = () => { box.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); };
  const btn = h('button', { class: 'btn ghost sm umbtn' + (aktywne ? ' on' : ''), 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: 'Konto',
    onclick: e => { e.stopPropagation(); const o = !box.classList.contains('open'); box.classList.toggle('open', o); btn.setAttribute('aria-expanded', String(o)); } },
    awatar(me.profile), h('span', null, nick), h('span', { class: 'chev', 'aria-hidden': 'true' }, '▾'));
  const lista = h('div', { class: 'umenu', role: 'menu', onclick: zamknijMenu },
    h('div', { class: 'umhead' }, h('div', { class: 'mu' }, 'Zalogowany jako'), h('b', null, nick)),
    h('a', { href: '#/profil/' + me.user.id, role: 'menuitem' }, 'Mój profil'),
    h('a', { href: '#/ustawienia', role: 'menuitem' }, 'Ustawienia'),
    h('div', { class: 'umsep' }),
    h('button', { class: 'umout', role: 'menuitem', onclick: async () => { await sb.auth.signOut(); location.hash = ''; } }, 'Wyloguj'));
  const box = h('div', { class: 'um' }, btn, lista);
  box.zamknij = zamknijMenu;
  return box;
}
const zamknijMenuKonta = e => { for (const m of document.querySelectorAll('.um.open')) if (!e || e.type === 'keydown' || !m.contains(e.target)) m.zamknij(); };
document.addEventListener('click', zamknijMenuKonta);
document.addEventListener('keydown', e => { if (e.key === 'Escape') zamknijMenuKonta(e); });
function uklad(aktywny, ...tresc) {
  const link = (href, txt, k) => h('a', { href, class: aktywny === k ? 'on' : '' }, txt);
  const nav = h('nav', null,
    link('#/', 'Strona główna', 'glowna'),
    link('#/traderzy', 'Profile', 'traderzy'),
    me.profile?.admin ? link('#/admin', 'Admin', 'admin') : null);
  const wykres = h('a', { class: 'btn ghost wykres' + (aktywny === 'wykres' ? ' on' : ''), href: '#/wykres', title: 'Wykres US100 (Skilling) na żywo' },
    svgIkona('M3 17l6-6 4 4 8-8M15 7h6v6'), 'Wykres NQ · Skilling');
  const top = h('div', { class: 'top' }, h('a', { class: 'logo', href: '#/' }, 'Dziennik ', h('b', null, 'tradera')), nav, wykres, h('div', { class: 'sp' }),
    me.profile?.zatwierdzony ? h('button', { class: 'btn', onclick: () => formularz() }, '+ Dodaj trade') : null,
    powEl ? powEl.przycisk : null,
    menuKonta(aktywny === 'moj' || aktywny === 'ustawienia'));
  const banner = me.profile && !me.profile.zatwierdzony
    ? h('div', { class: 'banner' }, 'Twoje konto czeka na zatwierdzenie przez administratora. Do tego czasu nie widzisz innych i nie możesz dodawać trade’ów.') : null;
  return h('div', null, top, h('div', { class: 'wrap' + (aktywny === 'wykres' ? ' pelny' : '') }, banner, ...tresc));
}

// ---------- statystyki ----------
function statystyki(list) {
  const w = list.filter(wygrana).length, l = list.filter(przegrana).length, be = list.filter(t => t.wynik === 'BE').length;
  const rrs = list.filter(t => t.rr != null).map(t => +t.rr);
  const suma = rrs.reduce((a, b) => a + b, 0);
  const usd = list.filter(t => t.zysk != null && t.zysk !== 0).reduce((a, t) => a + (+t.zysk), 0);
  return { n: list.length, w, l, be, wr: w + l ? 100 * w / (w + l) : null, suma: rrs.length ? suma : null, sr: rrs.length ? suma / rrs.length : null, usd };
}
function kartyStat(list) {
  const s = statystyki(list), L = list.filter(t => t.typ === 'buy'), S = list.filter(t => t.typ === 'sell');
  const sl = statystyki(L), ss = statystyki(S);
  const k = (l, v, c) => h('div', { class: 'card' }, h('div', { class: 'l' }, l), h('div', { class: 'v ' + (c || '') }, v));
  return h('div', { class: 'cards' },
    k('Trade’y', String(s.n)),
    k('Skuteczność (bez BE)', s.wr == null ? '—' : fmt(s.wr, 1) + '%'),
    k('TP / SL / BE', `${s.w} / ${s.l} / ${s.be}`),
    k('Suma RR', fmtRR(s.suma), cls(s.suma)),
    k('Średni RR', fmtRR(s.sr), cls(s.sr)),
    k('Long', `${sl.n} · ${sl.wr == null ? '—' : fmt(sl.wr, 0) + '%'} · ${fmtRR(sl.suma)}`, cls(sl.suma)),
    k('Short', `${ss.n} · ${ss.wr == null ? '—' : fmt(ss.wr, 0) + '%'} · ${fmtRR(ss.suma)}`, cls(ss.suma)));
}

// ---------- czat na żywo (prawa kolumna strony głównej) ----------
const sprzataj = [];   // funkcje sprzątające wywoływane przy zmianie widoku (np. zamknięcie kanału czatu)
function godzinaCzat(iso) {
  const d = new Date(iso), g = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? g : d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' }) + ' ' + g;
}
let czatEl = null;
function zapewnijCzat() { if (czatEl || !me?.profile?.zatwierdzony) return; czatEl = panelCzatu(); document.body.append(czatEl); }
function usunCzat() { if (!czatEl) return; try { czatEl.zamknijKanal(); } catch (_) {} czatEl.remove(); czatEl = null; }
const CZAT_KEY = 'dziennik-tradera-czat-otwarty';
function panelCzatu() {
  const NA_RAZ = 50, wiad = new Map();
  let najstarsza = null, nicki = new Map(), pierwszeLaczenie = true, nowe = 0, wzmianki = 0, otwarty = false;
  try { otwarty = localStorage.getItem(CZAT_KEY) === '1'; } catch (_) {}
  const kropka = h('span', { class: 'czkropka', title: 'łączenie…' });
  const znaczek = h('span', { class: 'czbadge', hidden: true });
  const glowka = h('button', { class: 'czhead', 'aria-expanded': 'false', onclick: () => przelacz() },
    svgIkona('M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z'), h('b', null, 'Czat na żywo'), znaczek, kropka, h('span', { class: 'czchev', 'aria-hidden': 'true' }, '▴'));
  const starsze = h('button', { class: 'btn ghost sm czstarsze', hidden: true, onclick: () => wczytaj(true) }, 'Pokaż starsze');
  const lista = h('div', { class: 'czlista' }, starsze);
  const pusto = h('div', { class: 'mu czpusto', hidden: true }, 'Brak wiadomości — napisz pierwszą.');
  const licznik = h('span', { class: 'mu czlicz' }, '0/500');
  const pole = h('textarea', { rows: '2', maxlength: '500', placeholder: 'Napisz wiadomość… (@ — oznacz kogoś, Enter — wyślij, Shift+Enter — nowa linia)' });
  const btn = h('button', { class: 'btn sm', onclick: () => wyslij() }, 'Wyślij');
  const podp = h('div', { class: 'czpodp', hidden: true, role: 'listbox', 'aria-label': 'Oznacz osobę' });
  const panel = h('aside', { class: 'czat', 'aria-label': 'Czat na żywo' }, glowka,
    h('div', { class: 'czbody' }, lista, pusto, h('div', { class: 'czform' }, podp, pole, h('div', { class: 'czdol' }, licznik, btn))));
  // ---- oznaczanie @nick ----
  const ZN = 'A-Za-z0-9_.ąćęłńóśźżĄĆĘŁŃÓŚŹŻ-';
  const reWzm = new RegExp('(^|[^A-Za-z0-9_])@([' + ZN + ']{1,24})', 'g');
  const reWpis = new RegExp('(^|[^A-Za-z0-9_])@([' + ZN + ']{0,24})$');
  function tekstZWzm(t) {
    const mapa = new Map(); for (const p of nicki.values()) if (p?.nick) mapa.set(p.nick.toLowerCase(), p);
    const out = []; let ost = 0, mnie = false, x;
    reWzm.lastIndex = 0;
    while ((x = reWzm.exec(t))) {
      let n = x[2];
      while (n && !mapa.has(n.toLowerCase()) && /[.-]$/.test(n)) n = n.slice(0, -1);
      const p = n && mapa.get(n.toLowerCase());
      if (!p) continue;
      const at = x.index + x[1].length;
      if (at > ost) out.push(t.slice(ost, at));
      const ja = p.id === me.user.id; if (ja) mnie = true;
      out.push(h('a', { class: 'czwzm' + (ja ? ' ja' : ''), href: '#/profil/' + p.id }, '@' + p.nick));
      ost = at + 1 + n.length; reWzm.lastIndex = ost;
    }
    if (ost < t.length) out.push(t.slice(ost));
    return { tresc: out, mnie };
  }
  let podpL = [], podpI = 0, podpOd = -1;
  function zamknijPodp() { podp.hidden = true; podpL = []; podpI = 0; }
  function rysujPodp() {
    podp.replaceChildren(...podpL.map((p, i) => h('button', { type: 'button', class: 'czpodp-el' + (i === podpI ? ' on' : ''), role: 'option', 'aria-selected': String(i === podpI),
      onmousedown: e => { e.preventDefault(); wstawNick(p); } }, awatar(p, 'mini'), h('span', null, '@' + p.nick))));
    podp.hidden = false;
  }
  function aktualizujPodp() {
    const poz = pole.selectionStart;
    if (poz !== pole.selectionEnd) return zamknijPodp();
    const x = pole.value.slice(0, poz).match(reWpis);
    if (!x) return zamknijPodp();
    const q = x[2].toLowerCase();
    podpL = [...nicki.values()].filter(p => p?.nick && p.id !== me.user.id && p.nick !== '?' && p.nick.toLowerCase().startsWith(q))
      .sort((a, b) => a.nick.localeCompare(b.nick, 'pl')).slice(0, 6);
    if (!podpL.length) return zamknijPodp();
    podpOd = poz - x[2].length - 1; podpI = Math.min(podpI, podpL.length - 1);
    rysujPodp();
  }
  function wstawNick(p) {
    const poz = pole.selectionStart, v = pole.value;
    pole.value = (v.slice(0, podpOd) + '@' + p.nick + ' ' + v.slice(poz)).slice(0, 500);
    const k = Math.min(podpOd + p.nick.length + 2, pole.value.length); pole.setSelectionRange(k, k);
    zamknijPodp(); licznik.textContent = pole.value.length + '/500'; pole.focus();
  }
  function przelacz(stan = !otwarty) {
    otwarty = stan;
    panel.classList.toggle('open', otwarty); glowka.setAttribute('aria-expanded', String(otwarty));
    try { localStorage.setItem(CZAT_KEY, otwarty ? '1' : '0'); } catch (_) {}
    if (otwarty) { nowe = 0; wzmianki = 0; znaczek.hidden = true; znaczek.classList.remove('at'); lista.scrollTop = lista.scrollHeight; setTimeout(() => { lista.scrollTop = lista.scrollHeight; pole.focus({ preventScroll: true }); }, 280); }
  }
  const nick = async id => {
    if (!nicki.has(id)) { const { data } = await sb.from('profiles').select('id,nick,avatar').eq('id', id).maybeSingle(); if (data) await adresyProf([data.avatar]); nicki.set(id, data || { id, nick: '?' }); }
    return nicki.get(id);
  };
  const blisko = () => !otwarty || lista.scrollHeight - lista.scrollTop - lista.clientHeight < 80;
  const odswiezPusto = () => { pusto.hidden = wiad.size > 0; };
  function wiersz(m, p) {
    const moj = m.user_id === me.user.id;
    const { tresc, mnie } = tekstZWzm(m.tresc);
    const el = h('div', { class: 'czmsg' + (moj ? ' moj' : '') + (mnie && !moj ? ' wzm' : '') },
      h('div', { class: 'czmeta' }, awatar(p, 'mini'), h('a', { href: '#/profil/' + m.user_id }, p.nick), h('span', { class: 'mu' }, godzinaCzat(m.created_at)),
        (moj || me.profile?.admin) ? h('button', { class: 'czdel', title: 'Usuń wiadomość', 'aria-label': 'Usuń wiadomość', onclick: () => usunWiad(m.id) }, '×') : null),
      h('div', { class: 'cztxt' }, tresc));
    el.doMnie = mnie && !moj;
    return el;
  }
  async function dodaj(m, naKoniec = true, naZywo = false) {
    if (wiad.has(m.id)) return;
    const p = await nick(m.user_id);
    if (wiad.has(m.id)) return;
    const el = wiersz(m, p); wiad.set(m.id, el);
    if (naKoniec) { const dol = blisko() || m.user_id === me.user.id; lista.append(el); if (dol) lista.scrollTop = lista.scrollHeight; }
    else starsze.after(el);
    if (naZywo && !otwarty && m.user_id !== me.user.id) {
      nowe++; if (el.doMnie) wzmianki++;
      znaczek.textContent = (wzmianki ? '@ ' : '') + (nowe > 99 ? '99+' : String(nowe)); znaczek.hidden = false; znaczek.classList.toggle('at', wzmianki > 0);
      znaczek.title = wzmianki ? 'Ktoś Cię oznaczył' : 'Nowe wiadomości';
    }
    odswiezPusto();
  }
  function zdejmij(id) { const el = wiad.get(id); if (el) { el.remove(); wiad.delete(id); } odswiezPusto(); }
  async function wczytaj(tylkoStarsze) {
    let q = sb.from('czat').select('id,user_id,tresc,created_at').order('created_at', { ascending: false }).limit(NA_RAZ);
    if (tylkoStarsze && najstarsza) q = q.lt('created_at', najstarsza);
    const { data, error } = await q;
    if (error) { toast(polskiBlad(error)); return; }
    const L = data || [];
    if (L.length) { const o = L[L.length - 1].created_at; if (!najstarsza || o < najstarsza) najstarsza = o; }
    if (tylkoStarsze) {
      const h0 = lista.scrollHeight;
      for (const m of L) await dodaj(m, false);
      lista.scrollTop += lista.scrollHeight - h0;
      starsze.hidden = L.length < NA_RAZ;
    } else {
      for (const m of L.slice().reverse()) await dodaj(m, true);
      if (pierwszeLaczenie) { starsze.hidden = L.length < NA_RAZ; lista.scrollTop = lista.scrollHeight; }
    }
    odswiezPusto();
  }
  async function wyslij() {
    const t = pole.value.trim();
    if (!t || btn.disabled) return;
    btn.disabled = true;
    const { data, error } = await sb.from('czat').insert({ tresc: t }).select('id,user_id,tresc,created_at').single();
    btn.disabled = false;
    if (error) { toast(polskiBlad(error)); return; }
    pole.value = ''; licznik.textContent = '0/500'; pole.focus();
    await dodaj(data);
  }
  async function usunWiad(id) {
    const { error } = await sb.from('czat').delete().eq('id', id);
    if (error) { toast(polskiBlad(error)); return; }
    zdejmij(id);
  }
  pole.addEventListener('keydown', e => {
    if (!podp.hidden && podpL.length && !e.isComposing) {
      if (e.key === 'ArrowDown') { e.preventDefault(); podpI = (podpI + 1) % podpL.length; rysujPodp(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); podpI = (podpI - 1 + podpL.length) % podpL.length; rysujPodp(); return; }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); wstawNick(podpL[podpI]); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); zamknijPodp(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); wyslij(); }
  });
  pole.addEventListener('input', () => { licznik.textContent = pole.value.length + '/500'; aktualizujPodp(); });
  pole.addEventListener('click', aktualizujPodp);
  pole.addEventListener('blur', () => setTimeout(zamknijPodp, 150));
  (async () => {
    const { data } = await sb.from('profiles').select('id,nick,avatar');
    await adresyProf((data || []).map(p => p.avatar));
    for (const p of data || []) nicki.set(p.id, p);
    await wczytaj(false); pierwszeLaczenie = false;
  })();
  const kanal = sb.channel('czat-' + crypto.randomUUID())
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'czat' }, p => { if (p.new?.id) dodaj(p.new, true, true); })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'czat' }, p => { if (p.old?.id) zdejmij(p.old.id); })
    .subscribe(st => {
      const ok = st === 'SUBSCRIBED';
      kropka.classList.toggle('ok', ok); kropka.title = ok ? 'na żywo' : (st === 'CLOSED' ? 'rozłączono' : 'łączenie…');
      if (ok && !pierwszeLaczenie) wczytaj(false);   // po ponownym połączeniu dociągnij to, co przyszło w przerwie
    });
  panel.zamknijKanal = () => sb.removeChannel(kanal);
  // z powiadomienia: otwórz czat i podświetl wiadomość (jeśli jest wśród wczytanych)
  panel.pokaz = id => {
    przelacz(true);
    setTimeout(() => { const el = wiad.get(id); if (!el) return; el.scrollIntoView({ block: 'center' }); el.classList.remove('blysk'); void el.offsetWidth; el.classList.add('blysk'); }, 330);
  };
  if (otwarty) przelacz(true);
  return panel;
}

// ---------- powiadomienia (dzwonek w nagłówku, panel wysuwany z prawej) ----------
const IKONA_DZWONEK = 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0';
const IKONA_OK = 'M20 6L9 17l-5-5';
const POW_OPIS = {
  komentarz: 'skomentował(a) Twój trade',
  wzmianka_kom: 'oznaczył(a) Cię w komentarzu',
  watek: 'napisał(a) pod trade’em, który komentujesz',
  wzmianka_czat: 'oznaczył(a) Cię na czacie',
  nowe_konto: 'założył(a) konto — czeka na zatwierdzenie',
  zatwierdzone: 'Twoje konto zostało zatwierdzone — witaj w ekipie!'
};
const POW_PUSTO = 'Nie masz powiadomień. Pojawią się tu komentarze pod Twoimi trade’ami, odpowiedzi w rozmowach i oznaczenia @nick.';
const TYTUL = document.title.replace(/^\(\d+\+?\)\s*/, '') || 'Dziennik tradera';
function ustawTytul(n) { document.title = (n ? '(' + (n > 99 ? '99+' : n) + ') ' : '') + TYTUL; }
// „dziś, 17:04 · 5 min temu” / „wczoraj, 21:13” / „12.12, 09:30”
function godzinaPow(iso) {
  const d = new Date(iso), teraz = new Date(), wcz = new Date(teraz);
  wcz.setDate(teraz.getDate() - 1);
  const g = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  let s = d.toDateString() === teraz.toDateString() ? 'dziś, ' + g
    : d.toDateString() === wcz.toDateString() ? 'wczoraj, ' + g
    : d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', ...(d.getFullYear() !== teraz.getFullYear() ? { year: 'numeric' } : {}) }) + ', ' + g;
  const min = Math.floor((teraz - d) / 60000);
  if (min < 60) s += ' · ' + (min < 1 ? 'przed chwilą' : min + ' min temu');
  return s;
}
let powEl = null;
function zapewnijPowiadomienia() { if (powEl || !me?.user) return; powEl = panelPowiadomien(); document.body.append(powEl.tlo, powEl.panel); }
function usunPowiadomienia() { if (!powEl) return; try { powEl.zamknijKanal(); } catch (_) {} powEl.tlo.remove(); powEl.panel.remove(); powEl = null; ustawTytul(0); }
function panelPowiadomien() {
  const NA_RAZ = 30, poz = new Map(), nicki = new Map(), trejdy = new Map();
  let nieprz = 0, otwarty = false, zaladowane = false, laduje = null, najstarsza = null, pierwsze = true, tLicz = 0, tPotw = 0;
  const znaczek = h('span', { class: 'powbadge', hidden: true });
  const przycisk = h('button', { class: 'btn ghost dzwonek', type: 'button', title: 'Powiadomienia', 'aria-label': 'Powiadomienia', 'aria-haspopup': 'dialog', 'aria-expanded': 'false',
    onclick: e => { e.stopPropagation(); przelacz(); } }, svgIkona(IKONA_DZWONEK), znaczek);
  const tlo = h('div', { class: 'powtlo', onclick: () => przelacz(false) });
  const lista = h('div', { class: 'powlista' });
  const pusto = h('div', { class: 'mu powpusto' }, 'Ładowanie…');
  const starsze = h('button', { class: 'btn ghost sm', hidden: true, onclick: () => wczytaj(true) }, 'Pokaż starsze');
  const wyczysc = h('button', { class: 'btn ghost sm', hidden: true, onclick: () => wyczyscWszystkie() }, 'Wyczyść wszystkie');
  const zamk = h('button', { class: 'powx', 'aria-label': 'Zamknij powiadomienia', onclick: () => przelacz(false) }, '×');
  const panel = h('aside', { class: 'pow', role: 'dialog', 'aria-label': 'Powiadomienia' },
    h('div', { class: 'powhead' }, svgIkona(IKONA_DZWONEK), h('h2', null, 'Powiadomienia'), wyczysc, zamk),
    h('div', { class: 'powbody' }, lista, pusto, h('div', { class: 'powstopka' }, starsze)));
  function licznik() {
    znaczek.textContent = nieprz > 99 ? '99+' : String(nieprz); znaczek.hidden = !nieprz;
    przycisk.setAttribute('aria-label', nieprz ? 'Powiadomienia — nowe: ' + nieprz : 'Powiadomienia');
    ustawTytul(nieprz);
  }
  async function odswiezLicznik() {
    const { count, error } = await sb.from('powiadomienia').select('id', { count: 'exact', head: true }).eq('user_id', me.user.id).eq('przeczytane', false);
    if (error) return;
    if (otwarty) { nieprz = 0; if (count) oznaczPrzeczytane(); } else nieprz = count || 0;
    licznik();
  }
  const odswiezPozniej = () => { clearTimeout(tLicz); tLicz = setTimeout(odswiezLicznik, 400); };
  const oznaczPrzeczytane = () => sb.from('powiadomienia').update({ przeczytane: true }).eq('user_id', me.user.id).eq('przeczytane', false).then(() => {});
  const odswiezPusto = () => { if (zaladowane) pusto.textContent = POW_PUSTO; pusto.hidden = poz.size > 0; wyczysc.hidden = poz.size === 0; };
  async function nickiStart() {
    const { data } = await sb.from('profiles').select('id,nick,avatar');
    await adresyProf((data || []).map(p => p.avatar));
    for (const p of data || []) nicki.set(p.id, p);
  }
  const profil = async id => {
    if (!id) return null;
    if (!nicki.has(id)) { const { data } = await sb.from('profiles').select('id,nick,avatar').eq('id', id).maybeSingle(); if (data) await adresyProf([data.avatar]); nicki.set(id, data || null); }
    return nicki.get(id);
  };
  async function dociagnijTrejdy(L) {
    const ids = [...new Set(L.map(n => n.trade_id).filter(id => id && !trejdy.has(id)))];
    if (!ids.length) return;
    const { data } = await sb.from('trades').select('id,user_id,symbol,typ,wynik,rr,zysk,open_utc,created_at,setup,notatka,zrzut1,zrzut2').in('id', ids);
    for (const t of data || []) trejdy.set(t.id, t);
    for (const id of ids) if (!trejdy.has(id)) trejdy.set(id, null);
  }
  function opisTrejda(t) {
    const wl = t.user_id === me.user.id ? 'Twój' : (nicki.get(t.user_id)?.nick || '');
    return kier(t).toUpperCase() + ' ' + (t.symbol || '') + (wl ? ' (' + wl + ')' : '');
  }
  const nickAutora = n => nicki.get(n.autor_id)?.nick || (n.typ === 'nowe_konto' ? n.tresc : 'Ktoś');
  function wiersz(n) {
    const sys = n.typ === 'zatwierdzone';
    const nick = nickAutora(n);
    const ikona = sys ? h('div', { class: 'avatar powsys' }, svgIkona(IKONA_OK)) : awatar(nicki.get(n.autor_id) || { nick });
    const cytat = ['komentarz', 'wzmianka_kom', 'watek', 'wzmianka_czat'].includes(n.typ) && n.tresc
      ? h('div', { class: 'powcytat' }, tekstZOznaczeniami(n.tresc, nicki).tresc) : null;
    // klik w @nick w cytacie prowadzi do profilu, a nie otwiera powiadomienia
    if (cytat) cytat.addEventListener('click', e => { if (e.target.closest('a')) { e.stopPropagation(); przelacz(false); } });
    const czas = h('time', { datetime: n.created_at, title: plDate(n.created_at) }, godzinaPow(n.created_at));
    const t = n.trade_id ? trejdy.get(n.trade_id) : null;
    const el = h('div', { class: 'powel' + (n.przeczytane ? '' : ' nowe'), role: 'button', tabindex: '0', onclick: () => otworz(n),
        onkeydown: e => { if (e.target === el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); otworz(n); } } },
      ikona,
      h('div', { class: 'powtresc' },
        h('div', { class: 'powlinia' }, sys ? null : h('b', null, nick), sys ? null : ' ', POW_OPIS[n.typ] || 'nowe powiadomienie'),
        cytat,
        h('div', { class: 'mu powmeta' }, czas, t ? ' · ' + opisTrejda(t) : (n.trade_id ? ' · trade niedostępny' : ''))),
      h('button', { class: 'powdel', title: 'Usuń powiadomienie', 'aria-label': 'Usuń powiadomienie', onclick: e => { e.stopPropagation(); usunJedno(n.id); } }, '×'));
    el.dataset.czas = n.created_at; el.czas = czas;
    return el;
  }
  async function dodaj(n) {
    if (poz.has(n.id)) return;
    await Promise.all([profil(n.autor_id), dociagnijTrejdy([n])]);
    if (poz.has(n.id)) return;
    const el = wiersz(n); poz.set(n.id, { n, el });
    const nast = [...lista.children].find(x => x.dataset.czas < n.created_at);
    if (nast) nast.before(el); else lista.append(el);
    odswiezPusto();
  }
  function zdejmij(id) { const x = poz.get(id); if (x) { x.el.remove(); poz.delete(id); odswiezPusto(); } if (nieprz) odswiezPozniej(); }
  async function wczytaj(tylkoStarsze) {
    let q = sb.from('powiadomienia').select('id,typ,autor_id,trade_id,komentarz_id,czat_id,tresc,przeczytane,created_at')
      .eq('user_id', me.user.id).order('created_at', { ascending: false }).limit(NA_RAZ);
    if (tylkoStarsze && najstarsza) q = q.lt('created_at', najstarsza);
    starsze.disabled = true;
    const { data, error } = await q;
    starsze.disabled = false;
    if (error) { pusto.textContent = polskiBlad(error); pusto.hidden = false; return; }
    const L = data || [];
    if (L.length) { const o = L[L.length - 1].created_at; if (!najstarsza || o < najstarsza) najstarsza = o; }
    await dociagnijTrejdy(L);
    for (const n of L) await dodaj(n);
    if (tylkoStarsze || !zaladowane) starsze.hidden = L.length < NA_RAZ;
    zaladowane = true; odswiezPusto();
  }
  async function przelacz(stan = !otwarty) {
    if (stan === otwarty) return;
    otwarty = stan;
    panel.classList.toggle('open', otwarty); tlo.classList.toggle('open', otwarty);
    przycisk.classList.toggle('on', otwarty); przycisk.setAttribute('aria-expanded', String(otwarty));
    document.body.classList.toggle('powotw', otwarty);
    if (otwarty) {
      zamknijMenuKonta();
      setTimeout(() => { if (otwarty) zamk.focus({ preventScroll: true }); }, 60);
      for (const { el } of poz.values()) el.czas.textContent = godzinaPow(el.dataset.czas);
      // licznik zeruje się od razu; nowe zostają podświetlone, dopóki panel jest otwarty (w bazie oznaczamy je po wczytaniu listy)
      nieprz = 0; licznik();
      if (!zaladowane) { laduje = laduje || (async () => { await nickiStart(); await wczytaj(false); })(); await laduje; }
      oznaczPrzeczytane();
    } else {
      for (const { n, el } of poz.values()) { n.przeczytane = true; el.classList.remove('nowe'); }
      if (panel.contains(document.activeElement)) przycisk.focus({ preventScroll: true });
    }
  }
  async function przyszlo(n) {
    if (poz.has(n.id)) return;
    if (n.typ === 'zatwierdzone') { try { await wczytajMnie(); route(); } catch (_) {} }
    if (otwarty) { await dodaj(n); oznaczPrzeczytane(); return; }
    nieprz++; licznik();
    if (zaladowane) await dodaj(n); else await profil(n.autor_id);
    toast(n.typ === 'zatwierdzone' ? POW_OPIS.zatwierdzone : nickAutora(n) + ' ' + (POW_OPIS[n.typ] || 'nowe powiadomienie'), 4000);
  }
  async function otworz(n) {
    przelacz(false);
    if (!n.przeczytane) { n.przeczytane = true; sb.from('powiadomienia').update({ przeczytane: true }).eq('id', n.id).then(() => {}); }
    if (n.typ === 'nowe_konto') { location.hash = '#/admin'; return; }
    if (n.typ === 'zatwierdzone') { location.hash = '#/'; return; }
    if (n.typ === 'wzmianka_czat') { if (czatEl?.pokaz) czatEl.pokaz(n.czat_id); else toast('Czat jest dostępny po zatwierdzeniu konta.'); return; }
    if (!n.trade_id) return;
    if (!trejdy.get(n.trade_id)) { trejdy.delete(n.trade_id); await dociagnijTrejdy([n]); }
    const t = trejdy.get(n.trade_id);
    if (!t) { toast('Tego trade’a już nie ma albo nie masz do niego dostępu.'); return; }
    const p = (await profil(t.user_id)) || { id: t.user_id, nick: '?' };
    szczegoly(t, p, t.user_id === me.user.id, null, n.komentarz_id);
  }
  async function usunJedno(id) {
    const { error } = await sb.from('powiadomienia').delete().eq('id', id);
    if (error) { toast(polskiBlad(error)); return; }
    zdejmij(id);
  }
  async function wyczyscWszystkie() {
    if (!wyczysc.classList.contains('potw')) {
      wyczysc.classList.add('potw'); wyczysc.textContent = 'Na pewno? Kliknij jeszcze raz';
      clearTimeout(tPotw); tPotw = setTimeout(() => { wyczysc.classList.remove('potw'); wyczysc.textContent = 'Wyczyść wszystkie'; }, 3500);
      return;
    }
    clearTimeout(tPotw); wyczysc.classList.remove('potw'); wyczysc.textContent = 'Wyczyść wszystkie';
    const { error } = await sb.from('powiadomienia').delete().eq('user_id', me.user.id);
    if (error) { toast(polskiBlad(error)); return; }
    for (const { el } of poz.values()) el.remove();
    poz.clear(); najstarsza = null; starsze.hidden = true; nieprz = 0; licznik(); odswiezPusto();
  }
  const esc = e => { if (otwarty && e.key === 'Escape') { e.preventDefault(); przelacz(false); } };
  document.addEventListener('keydown', esc);
  const kanal = sb.channel('pow-' + crypto.randomUUID())
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'powiadomienia', filter: 'user_id=eq.' + me.user.id }, p => { if (p.new?.id && p.new.user_id === me.user.id) przyszlo(p.new); })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'powiadomienia', filter: 'user_id=eq.' + me.user.id }, p => {
      // przeczytane na innym urządzeniu / w innej karcie
      const x = p.new?.id && poz.get(p.new.id);
      if (x && p.new.przeczytane && !otwarty) { x.n.przeczytane = true; x.el.classList.remove('nowe'); }
      if (!otwarty) odswiezPozniej();
    })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'powiadomienia' }, p => { if (p.old?.id) zdejmij(p.old.id); })
    .subscribe(st => {
      if (st !== 'SUBSCRIBED') return;
      if (!pierwsze) { odswiezLicznik(); if (zaladowane) wczytaj(false); }   // po ponownym połączeniu dociągnij to, co przyszło w przerwie
      pierwsze = false;
    });
  odswiezLicznik();
  return { przycisk, panel, tlo, zamknijPanel: () => przelacz(false), zamknijKanal: () => { sb.removeChannel(kanal); document.removeEventListener('keydown', esc); } };
}

// ---------- wykres NQ (widżet TradingView w ramce — bez obcych skryptów na naszej stronie) ----------
const TV_SYMBOL = 'SKILLING:US100';
function widokWykresu() {
  const q = new URLSearchParams({ frameElementId: 'tv', symbol: TV_SYMBOL, interval: '5', theme: 'dark', style: '1', timezone: 'Europe/Warsaw', locale: 'pl',
    symboledit: '1', saveimage: '0', withdateranges: '1', hidesidetoolbar: '0', toolbarbg: '131822' });
  const ramka = h('iframe', { class: 'tvramka', src: 'https://s.tradingview.com/widgetembed/?' + q.toString(), title: 'Wykres US100 (Skilling) — TradingView',
    allowfullscreen: true, loading: 'eager', sandbox: 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms' });
  $('#app').replaceChildren(uklad('wykres',
    h('div', { class: 'tvpasek' }, h('h1', null, 'Wykres NQ'), h('span', { class: 'mu' }, 'US100 · Skilling · dane z TradingView'),
      h('div', { class: 'sp' }),
      me.profile?.zatwierdzony ? h('button', { class: 'btn sm', onclick: () => oknoSkryptu() }, svgIkona('M8 9l-4 3 4 3M16 9l4 3-4 3M13 6l-2 12'), 'Nasz skrypt') : null,
      h('a', { class: 'btn ghost sm', href: 'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(TV_SYMBOL), target: '_blank', rel: 'noopener noreferrer' }, 'Otwórz w TradingView ↗')),
    h('div', { class: 'tvbox' }, ramka)));
}

async function oknoSkryptu() {
  const { data: s, error } = await sb.from('skrypty').select('nazwa,opis,wersja,kod,updated_at').eq('id', 'nq-zestaw').maybeSingle();
  if (error || !s) { toast(error ? polskiBlad(error) : 'Skrypt nie jest jeszcze dostępny.'); return; }
  const kod = h('textarea', { class: 'kod', readonly: true, spellcheck: 'false', wrap: 'off', 'aria-label': 'Kod skryptu Pine' }); kod.value = s.kod;
  const kopiuj = h('button', { class: 'btn', onclick: async () => {
    try { await navigator.clipboard.writeText(s.kod); kopiuj.textContent = 'Skopiowano ✓'; setTimeout(() => { kopiuj.textContent = 'Kopiuj kod'; }, 2500); }
    catch (_) { kod.focus(); kod.select(); toast('Zaznaczyłem kod — naciśnij Ctrl+C.'); }
  } }, 'Kopiuj kod');
  const pobierz = h('button', { class: 'btn ghost', onclick: () => {
    const u = URL.createObjectURL(new Blob([s.kod], { type: 'text/plain;charset=utf-8' }));
    const a = h('a', { href: u, download: 'NQ_zestaw.pine' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000);
  } }, 'Pobierz plik .pine');
  const krok = (n, ...t) => h('li', null, h('b', null, n + '. '), ...t);
  okno(h('div', null,
    h('h2', null, s.nazwa),
    h('div', { class: 'mu' }, (s.wersja ? 'Wersja ' + s.wersja + ' · ' : '') + 'aktualizacja ' + plDate(s.updated_at)),
    s.opis ? h('p', null, s.opis) : null,
    h('ol', { class: 'kroki' },
      krok(1, 'Kliknij „Kopiuj kod”.'),
      krok(2, 'Otwórz TradingView (przycisk „Otwórz w TradingView ↗”) i na dole wykresu kliknij „Pine Editor”.'),
      krok(3, 'Kliknij w edytor, zaznacz wszystko (Ctrl+A) i wklej (Ctrl+V).'),
      krok(4, 'Kliknij „Zapisz” (dowolna nazwa), potem „Dodaj do wykresu”.'),
      krok(5, 'Moduły włączasz i wyłączasz w Ustawieniach wskaźnika (ikona zębatki przy nazwie „NQ ALL”). Domyślnie jest tak, jak ma Jakub.')),
    h('div', { class: 'banner' }, 'Działa na darmowym koncie TradingView. Skrypt jest tylko dla naszej ekipy — nie publikuj go na TradingView (przycisk „Publish”) i nie wrzucaj nigdzie publicznie.'),
    kod,
    h('div', { class: 'acts' }, pobierz, kopiuj)));
}

// ---------- strona główna ----------
function temu(iso) {
  const s = Math.round((Date.now() - new Date(iso)) / 1000);
  if (s < 60) return 'przed chwilą';
  const m = Math.round(s / 60); if (m < 60) return m + ' min temu';
  const g = Math.round(m / 60); if (g < 24) return g + ' godz. temu';
  const d = Math.round(g / 24); if (d < 7) return d + (d === 1 ? ' dzień temu' : ' dni temu');
  return new Date(iso).toLocaleDateString('pl-PL');
}
async function widokGlownej() {
  const app = $('#app');
  if (!me.profile?.zatwierdzony) { app.replaceChildren(uklad('glowna', h('h1', null, 'Najnowsze trade’y'), h('div', { class: 'empty' }, 'Trade’y innych zobaczysz po zatwierdzeniu konta.'))); return; }
  const NA_STRONE = 30;
  let od = 0;
  const nickiP = sb.from('profiles').select('id,nick,avatar').then(async r => { const L = r.data || []; await adresyProf(L.map(p => p.avatar)); return new Map(L.map(p => [p.id, p])); });
  const lista = h('div', { class: 'grid feed' });
  const wiecej = h('button', { class: 'btn ghost', onclick: () => dociagnij() }, 'Pokaż starsze');
  const stopka = h('div', { class: 'more' }, wiecej);
  async function dociagnij() {
    wiecej.disabled = true; wiecej.textContent = 'Ładowanie…';
    const [nicki, { data: tr, error }] = await Promise.all([nickiP, sb.from('trades').select('id,user_id,symbol,typ,wynik,rr,zysk,open_utc,created_at,setup,notatka,zrzut1,zrzut2')
      .order('created_at', { ascending: false }).range(od, od + NA_STRONE - 1)]);
    if (error) { toast(polskiBlad(error)); }
    const L = tr || []; od += L.length;
    const [url, ileKom] = await Promise.all([adresy(L.flatMap(t => [t.zrzut1, t.zrzut2]), true), liczKomentarze(L.map(t => t.id))]);
    for (const t of L) lista.append(kartaTrade(t, url, nicki.get(t.user_id) || { id: t.user_id, nick: '?' }, t.user_id === me.user.id, true, ileKom.get(t.id) || 0));
    if (!od) lista.replaceWith(h('div', { class: 'empty' }, 'Nikt jeszcze nie dodał trade’a. Bądź pierwszy — kliknij „+ Dodaj trade”.'));
    wiecej.disabled = false; wiecej.textContent = 'Pokaż starsze';
    stopka.hidden = L.length < NA_STRONE;
  }
  app.replaceChildren(uklad('glowna', h('h1', { class: 'srodek' }, 'Najnowsze trade’y'), h('div', { class: 'mu podtytul srodek' }, 'Ostatnio dodane przez wszystkich — kliknij kartę, żeby zobaczyć szczegóły, albo nick, żeby wejść na profil.'), lista, stopka));
  await dociagnij();
}

// ---------- profil ----------
async function widokProfilu(uid) {
  const app = $('#app');
  const { data: p } = await sb.from('profiles').select('id,nick,opis,publiczny,zatwierdzony,created_at,avatar,banner').eq('id', uid).maybeSingle();
  if (!p) { app.replaceChildren(uklad('', h('div', { class: 'empty' }, 'Nie ma takiego profilu albo nie masz do niego dostępu.'))); return; }
  await adresyProf([p.avatar, p.banner]);
  const mine = uid === me.user.id;
  const { data: trades, error } = await sb.from('trades').select('id,user_id,symbol,typ,wynik,rr,zysk,open_utc,setup,notatka,zrzut1,zrzut2').eq('user_id', uid).order('open_utc', { ascending: false }).limit(1000);
  if (error) { toast(polskiBlad(error)); }
  const list = trades || [];
  const ileKomP = liczKomentarze(list.map(t => t.id));
  const fK = h('select', null, h('option', { value: '' }, 'Kierunek: wszystkie'), h('option', { value: 'buy' }, 'Long'), h('option', { value: 'sell' }, 'Short'));
  const fW = h('select', null, h('option', { value: '' }, 'Wynik: wszystkie'), ...WYNIKI.map(([v, t]) => h('option', { value: v }, t)));
  const fS = h('select', null, h('option', { value: '' }, 'Sesja: wszystkie'), ...SESJE.map(s => h('option', { value: s }, s)));
  const statBox = h('div'), gridBox = h('div');
  async function rysuj() {
    const L = list.filter(t => (!fK.value || t.typ === fK.value) && (!fW.value || t.wynik === fW.value) && (!fS.value || sesja(t.open_utc) === fS.value));
    statBox.replaceChildren(kartyStat(L));
    if (!L.length) { gridBox.replaceChildren(h('div', { class: 'empty' }, mine ? (me.profile.zatwierdzony ? 'Nie masz jeszcze trade’ów — kliknij „+ Dodaj trade”.' : 'Brak trade’ów.') : 'Brak trade’ów do pokazania.')); return; }
    const [url, ileKom] = await Promise.all([adresy(L.flatMap(t => [t.zrzut1, t.zrzut2]), true), ileKomP]);
    gridBox.replaceChildren(h('div', { class: 'grid' }, L.map(t => kartaTrade(t, url, p, mine, false, ileKom.get(t.id) || 0))));
  }
  for (const f of [fK, fW, fS]) f.addEventListener('change', rysuj);
  const ban = adres(p.banner);
  const adminWyglad = (!mine && me.profile?.admin && (p.avatar || p.banner)) ? h('div', { class: 'acts lewo' },
    p.avatar ? h('button', { class: 'btn ghost sm', onclick: () => adminUsunWyglad(p, 'avatar') }, 'Usuń zdjęcie profilowe (admin)') : null,
    p.banner ? h('button', { class: 'btn ghost sm', onclick: () => adminUsunWyglad(p, 'banner') }, 'Usuń banner (admin)') : null) : null;
  app.replaceChildren(uklad(mine ? 'moj' : 'traderzy',
    h('div', { class: 'phero' }, h('div', { class: 'pbanner' }, ban ? h('img', { src: ban, alt: '' }) : null),
      h('div', { class: 'phead' }, awatar(p, 'duzy'),
        h('div', { class: 'pinfo' }, h('h1', null, p.nick, !p.publiczny ? h('span', { class: 'tag' }, 'prywatny') : null),
          h('div', { class: 'mu' }, p.opis || (mine ? 'Dodaj opis w Ustawieniach.' : '')),
          h('div', { class: 'mu' }, 'Od ' + new Date(p.created_at).toLocaleDateString('pl-PL'))),
        mine ? h('a', { class: 'btn ghost sm pedyt', href: '#/ustawienia' }, 'Zmień zdjęcie / banner') : null)),
    adminWyglad, statBox, h('div', { class: 'filters' }, fK, fW, fS), gridBox));
  await rysuj();
}
function kartaTrade(t, url, p, mine, autor, ileKom = 0) {
  const img = path => { const u = path && url(path); return h('div', null, u ? h('img', { src: u, alt: '', loading: 'lazy' }) : 'brak zdjęcia'); };
  const kb = h('span', { class: 'kombadge' });
  const ustawKom = n => { kb.replaceChildren(svgIkona(IKONA_KOM), String(n)); kb.hidden = !n; kb.title = n + ' ' + odmianaKom(n); };
  ustawKom(ileKom);
  return h('div', { class: 'tc', onclick: () => szczegoly(t, p, mine, ustawKom) },
    h('div', { class: 'imgs' }, img(t.zrzut1), img(t.zrzut2)),
    h('div', { class: 'body' },
      autor ? h('div', { class: 'autor' }, awatar(p),
        h('a', { href: '#/profil/' + p.id, onclick: e => e.stopPropagation() }, p.nick), h('span', { class: 'mu' }, temu(t.created_at || t.open_utc))) : null,
      h('div', { class: 'row' }, h('span', { class: 'b ' + kier(t) }, kier(t).toUpperCase()), t.wynik ? h('span', { class: 'b ' + t.wynik }, t.wynik === 'ręczne' ? 'RĘCZNIE' : t.wynik) : null,
        h('span', { class: 'b ses' }, t.symbol || ''), h('span', { class: 'rr ' + cls(t.rr) }, fmtRR(t.rr))),
      h('div', { class: 'mu tcdol' }, h('span', null, plDate(t.open_utc) + ' · ' + sesja(t.open_utc)), kb),
      t.notatka ? h('div', { class: 'opis' }, t.notatka) : null));
}
async function szczegoly(t, p, mine, poZmianieKom, podswietl) {
  const url = await adresy([t.zrzut1, t.zrzut2]);
  const fig = (path, cap) => h('figure', null, h('figcaption', null, cap), path && url(path) ? h('img', { src: url(path), alt: cap, onclick: () => lightbox(url(path)) }) : h('div', { class: 'empty' }, 'brak'));
  const f = (l, v, c) => h('div', null, h('span', null, l), h('b', { class: c || '' }, v));
  const kom = sekcjaKomentarzy(t, poZmianieKom, podswietl);
  okno(h('div', null,
    h('h2', null, `${kier(t).toUpperCase()} ${t.symbol || ''} — ${t.wynik === 'ręczne' ? 'ręcznie' : (t.wynik || '')}`),
    h('div', { class: 'mu' }, `${p.nick} · ${plDate(t.open_utc)} · sesja ${sesja(t.open_utc)}`),
    h('div', { class: 'facts' }, f('RR', fmtRR(t.rr), cls(t.rr)), f('Wynik $', t.zysk ? fmt(t.zysk) : '—', cls(t.zysk)), f('Setup', t.setup || '—')),
    h('div', { class: 'dimgs' }, fig(t.zrzut1, 'Zdjęcie 1 — wejście / setup'), fig(t.zrzut2, 'Zdjęcie 2 — wynik')),
    t.notatka ? h('div', { class: 'opisfull' }, t.notatka) : null,
    (mine || me.profile?.admin) ? h('div', { class: 'acts' },
      !mine ? h('span', { class: 'mu' }, 'Uprawnienia administratora') : null,
      h('button', { class: 'btn danger', onclick: () => usun(t) }, 'Usuń'),
      h('button', { class: 'btn', onclick: () => { zamknij(); formularz(t); } }, 'Edytuj')) : null,
    kom));
  // kanał „na żywo” komentarzy zamykany razem z oknem
  const zamknijOkno = modalClose;
  modalClose = () => { kom.zamknijKanal(); zamknijOkno(); };
}
async function usun(t) {
  const btns = h('div', { class: 'acts' },
    h('button', { class: 'btn ghost', onclick: zamknij }, 'Anuluj'),
    h('button', { class: 'btn danger', onclick: async () => {
      const { error } = await sb.from('trades').delete().eq('id', t.id);
      if (error) { toast(polskiBlad(error)); return; }
      const files = zMini([t.zrzut1, t.zrzut2]);
      if (files.length) await sb.storage.from('zrzuty').remove(files);
      zamknij(); toast('Usunięto trade.'); route();
    } }, 'Usuń na zawsze'));
  okno(h('div', null, h('h2', null, 'Usunąć ten trade?'), h('div', { class: 'mu' }, 'Trade i jego zdjęcia zostaną skasowane — tego nie da się cofnąć.'), btns));
}

// ---------- komentarze pod trade'ami ----------
const KOM_MAX = 1000;
const IKONA_KOM = 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z';
const odmianaKom = n => n === 1 ? 'komentarz' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? 'komentarze' : 'komentarzy';
const ZN_NICK = 'A-Za-z0-9_.ąćęłńóśźżĄĆĘŁŃÓŚŹŻ-';
// liczba komentarzy dla listy trade'ów (porcjami po 100, żeby adres zapytania nie był za długi)
async function liczKomentarze(ids) {
  const wynik = new Map();
  if (!ids.length || !(me.profile?.zatwierdzony || me.profile?.admin)) return wynik;
  const porcje = []; for (let i = 0; i < ids.length; i += 100) porcje.push(ids.slice(i, i + 100));
  const odp = await Promise.all(porcje.map(c => sb.from('komentarze').select('trade_id').in('trade_id', c).limit(5000)));
  for (const r of odp) for (const k of r.data || []) wynik.set(k.trade_id, (wynik.get(k.trade_id) || 0) + 1);
  return wynik;
}
// tekst z linkami @nick (tylko istniejące nicki); { tresc: węzły, mnie: czy oznaczono mnie }
function tekstZOznaczeniami(t, nicki) {
  const re = new RegExp('(^|[^A-Za-z0-9_])@([' + ZN_NICK + ']{1,24})', 'g');
  const mapa = new Map(); for (const p of nicki.values()) if (p?.nick) mapa.set(p.nick.toLowerCase(), p);
  const out = []; let ost = 0, mnie = false, x;
  while ((x = re.exec(t))) {
    let n = x[2];
    while (n && !mapa.has(n.toLowerCase()) && /[.-]$/.test(n)) n = n.slice(0, -1);
    const p = n && mapa.get(n.toLowerCase());
    if (!p) continue;
    const at = x.index + x[1].length;
    if (at > ost) out.push(t.slice(ost, at));
    const ja = p.id === me.user.id; if (ja) mnie = true;
    out.push(h('a', { class: 'czwzm' + (ja ? ' ja' : ''), href: '#/profil/' + p.id, onclick: () => zamknij() }, '@' + p.nick));
    ost = at + 1 + n.length; re.lastIndex = ost;
  }
  if (ost < t.length) out.push(t.slice(ost));
  return { tresc: out, mnie };
}
// podpowiedzi @nick pod polem tekstowym (strzałki / Enter / Tab / klik, Esc zamyka)
function podpowiedziNickow(pole, nicki, maks, poWstawieniu) {
  const reWpis = new RegExp('(^|[^A-Za-z0-9_])@([' + ZN_NICK + ']{0,24})$');
  const el = h('div', { class: 'czpodp', hidden: true, role: 'listbox', 'aria-label': 'Oznacz osobę' });
  let L = [], i = 0, od = -1;
  const zamknijP = () => { el.hidden = true; L = []; i = 0; };
  const rysuj = () => {
    el.replaceChildren(...L.map((p, k) => h('button', { type: 'button', class: 'czpodp-el' + (k === i ? ' on' : ''), role: 'option', 'aria-selected': String(k === i),
      onmousedown: e => { e.preventDefault(); wstaw(p); } }, awatar(p, 'mini'), h('span', null, '@' + p.nick))));
    el.hidden = false;
  };
  function aktualizuj() {
    const poz = pole.selectionStart;
    if (poz !== pole.selectionEnd) return zamknijP();
    const x = pole.value.slice(0, poz).match(reWpis);
    if (!x) return zamknijP();
    const q = x[2].toLowerCase();
    L = [...nicki.values()].filter(p => p?.nick && p.id !== me.user.id && p.nick !== '?' && p.nick.toLowerCase().startsWith(q))
      .sort((a, b) => a.nick.localeCompare(b.nick, 'pl')).slice(0, 6);
    if (!L.length) return zamknijP();
    od = poz - x[2].length - 1; i = Math.min(i, L.length - 1);
    rysuj();
  }
  function wstaw(p) {
    const poz = pole.selectionStart, v = pole.value;
    pole.value = (v.slice(0, od) + '@' + p.nick + ' ' + v.slice(poz)).slice(0, maks);
    const k = Math.min(od + p.nick.length + 2, pole.value.length); pole.setSelectionRange(k, k);
    zamknijP(); poWstawieniu(); pole.focus();
  }
  function klawisz(e) {   // true = obsłużone przez podpowiedzi
    if (el.hidden || !L.length || e.isComposing) return false;
    if (e.key === 'ArrowDown') { e.preventDefault(); i = (i + 1) % L.length; rysuj(); return true; }
    if (e.key === 'ArrowUp') { e.preventDefault(); i = (i - 1 + L.length) % L.length; rysuj(); return true; }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); wstaw(L[i]); return true; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); zamknijP(); return true; }
    return false;
  }
  pole.addEventListener('input', aktualizuj);
  pole.addEventListener('click', aktualizuj);
  pole.addEventListener('blur', () => setTimeout(zamknijP, 150));
  return { el, klawisz };
}
function sekcjaKomentarzy(t, poZmianie, podswietl) {
  const wolno = !!(me.profile?.zatwierdzony || me.profile?.admin);
  const sekcja = h('section', { class: 'kom' });
  sekcja.zamknijKanal = () => {};
  if (!wolno) { sekcja.append(h('h3', null, 'Komentarze'), h('div', { class: 'mu' }, 'Komentarze zobaczysz i dodasz po zatwierdzeniu konta.')); return sekcja; }
  const kom = new Map(), nicki = new Map();
  const licz = h('span', { class: 'mu' });
  const lista = h('div', { class: 'komlista' });
  const pusto = h('div', { class: 'mu kompusto' }, 'Ładowanie komentarzy…');
  const pole = h('textarea', { rows: '2', maxlength: String(KOM_MAX), placeholder: 'Skomentuj ten trade… (@ — oznacz kogoś, Enter — wyślij, Shift+Enter — nowa linia)' });
  const licznik = h('span', { class: 'mu czlicz' }, '0/' + KOM_MAX);
  const btn = h('button', { class: 'btn sm', onclick: () => wyslij() }, 'Dodaj komentarz');
  const podp = podpowiedziNickow(pole, nicki, KOM_MAX, () => { licznik.textContent = pole.value.length + '/' + KOM_MAX; });
  sekcja.append(h('h3', null, 'Komentarze ', licz), lista, pusto,
    h('div', { class: 'komform czform' }, podp.el, pole, h('div', { class: 'czdol' }, licznik, btn)));
  const odswiez = () => {
    const n = kom.size;
    licz.textContent = n ? '(' + n + ')' : '';
    pusto.textContent = 'Brak komentarzy — napisz pierwszy.'; pusto.hidden = n > 0;
    if (poZmianie) poZmianie(n);
  };
  const profil = async id => {
    if (!nicki.has(id)) { const { data } = await sb.from('profiles').select('id,nick,avatar').eq('id', id).maybeSingle(); if (data) await adresyProf([data.avatar]); nicki.set(id, data || { id, nick: '?' }); }
    return nicki.get(id);
  };
  function wiersz(k, p) {
    const moj = k.user_id === me.user.id;
    const moznaUsunac = moj || me.profile?.admin || t.user_id === me.user.id;
    const { tresc, mnie } = tekstZOznaczeniami(k.tresc, nicki);
    return h('div', { class: 'czmsg kommsg' + (moj ? ' moj' : '') + (mnie && !moj ? ' wzm' : '') },
      h('div', { class: 'czmeta' }, awatar(p, 'mini'), h('a', { href: '#/profil/' + k.user_id, onclick: () => zamknij() }, p.nick),
        h('span', { class: 'mu', title: plDate(k.created_at) }, temu(k.created_at)),
        moznaUsunac ? h('button', { class: 'czdel', title: 'Usuń komentarz', 'aria-label': 'Usuń komentarz', onclick: () => usunKom(k.id) }, '×') : null),
      h('div', { class: 'cztxt' }, tresc));
  }
  async function dodaj(k) {
    if (kom.has(k.id)) return;
    const p = await profil(k.user_id);
    if (kom.has(k.id)) return;
    const el = wiersz(k, p); el.dataset.czas = k.created_at; kom.set(k.id, el);
    // wstaw w kolejności czasu (na żywo może przyjść coś starszego niż ostatni)
    const nast = [...lista.children].find(x => x.dataset.czas > k.created_at);
    if (nast) nast.before(el); else lista.append(el);
    odswiez();
  }
  function zdejmij(id) { const el = kom.get(id); if (el) { el.remove(); kom.delete(id); odswiez(); } }
  async function wczytaj() {
    const { data, error } = await sb.from('komentarze').select('id,user_id,tresc,created_at').eq('trade_id', t.id).order('created_at', { ascending: true }).limit(500);
    if (error) { pusto.textContent = polskiBlad(error); return; }
    for (const k of data || []) await dodaj(k);
    odswiez();
    if (podswietl) {
      const el = kom.get(podswietl);
      if (el) setTimeout(() => { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('blysk'); }, 80);
      else toast('Ten komentarz został już usunięty.');
    }
  }
  async function wyslij() {
    const tx = pole.value.trim();
    if (!tx || btn.disabled) return;
    btn.disabled = true;
    const { data, error } = await sb.from('komentarze').insert({ trade_id: t.id, tresc: tx }).select('id,user_id,tresc,created_at').single();
    btn.disabled = false;
    if (error) { toast(polskiBlad(error)); return; }
    pole.value = ''; licznik.textContent = '0/' + KOM_MAX; pole.focus();
    await dodaj(data);
  }
  async function usunKom(id) {
    const { error } = await sb.from('komentarze').delete().eq('id', id);
    if (error) { toast(polskiBlad(error)); return; }
    zdejmij(id);
  }
  pole.addEventListener('keydown', e => {
    if (podp.klawisz(e)) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); wyslij(); }
  });
  pole.addEventListener('input', () => { licznik.textContent = pole.value.length + '/' + KOM_MAX; });
  (async () => {
    const { data } = await sb.from('profiles').select('id,nick,avatar');
    await adresyProf((data || []).map(p => p.avatar));
    for (const p of data || []) nicki.set(p.id, p);
    await wczytaj();
  })();
  const kanal = sb.channel('kom-' + t.id + '-' + crypto.randomUUID())
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'komentarze', filter: 'trade_id=eq.' + t.id }, p => { if (p.new?.id && p.new.trade_id === t.id) dodaj(p.new); })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'komentarze' }, p => { if (p.old?.id) zdejmij(p.old.id); })
    .subscribe();
  sekcja.zamknijKanal = () => sb.removeChannel(kanal);
  return sekcja;
}

// ---------- okno ----------
function okno(tresc) {
  zamknij();
  const ov = h('div', { class: 'ov', onmousedown: e => { if (e.target === ov) zamknij(); } },
    h('div', { class: 'modal' }, h('button', { class: 'x', 'aria-label': 'Zamknij', onclick: zamknij }, '×'), tresc));
  document.body.append(ov);
  const esc = e => { if (e.key === 'Escape') zamknij(); };
  document.addEventListener('keydown', esc);
  modalClose = () => { ov.remove(); document.removeEventListener('keydown', esc); document.removeEventListener('paste', wklej); };
}
function zamknij() { if (modalClose) { const f = modalClose; modalClose = null; f(); } }
let wklej = () => {};

// ---------- formularz trade'u ----------
function lokalnyCzas(iso) { const d = iso ? new Date(iso) : new Date(); const z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; }
function formularz(t) {
  const edycja = !!t;
  const st = { typ: t?.typ || 'buy', wynik: t?.wynik || 'TP', slots: [{ path: t?.zrzut1 || null, blob: null }, { path: t?.zrzut2 || null, blob: null }], aktywny: 0 };
  const data = h('input', { type: 'datetime-local', value: lokalnyCzas(t?.open_utc) });
  const instr = h('input', { type: 'text', list: 'instr', maxlength: 20, value: t?.symbol || 'US100' });
  const dl = h('datalist', { id: 'instr' }, INSTR.map(i => h('option', { value: i })));
  const rr = h('input', { type: 'number', step: '0.1', min: '-50', max: '100', placeholder: 'np. 2.5 albo -1', value: t?.rr ?? '' });
  const usd = h('input', { type: 'number', step: '0.01', placeholder: 'opcjonalnie', value: t?.zysk ? t.zysk : '' });
  const setup = h('input', { type: 'text', maxlength: 80, placeholder: 'opcjonalnie, np. VWAP ±2 SD', value: t?.setup || '' });
  const opis = h('textarea', { maxlength: 1000, placeholder: 'Dlaczego wszedłeś, co widziałeś, co zrobiłbyś inaczej…' });
  opis.value = t?.notatka || '';
  const licz = h('div', { class: 'hint' }); const odlicz = () => licz.textContent = `${opis.value.length} / 1000`; opis.addEventListener('input', odlicz); odlicz();
  const seg = (opts, key) => { const box = h('div', { class: 'seg' }); for (const [v, txt] of opts) box.append(h('button', { type: 'button', 'data-v': v, class: st[key] === v ? 'on' : '', onclick: () => {
    st[key] = v; for (const b of box.children) b.classList.toggle('on', b.dataset.v === v);
    if (key === 'wynik' && rr.value === '') { if (v === 'SL') rr.value = '-1'; if (v === 'BE') rr.value = '0'; }
  } }, txt)); return box; };
  const kierBox = seg([['buy', 'Long'], ['sell', 'Short']], 'typ');
  const wynikBox = seg(WYNIKI, 'wynik');
  const sloty = [0, 1].map(i => {
    const el = h('div', { class: 'slot', tabindex: '0' });
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    file.addEventListener('change', () => { if (file.files[0]) ustaw(i, file.files[0]); file.value = ''; });
    el.addEventListener('click', e => { if (e.target.closest('.rm')) return; st.aktywny = i; zaznacz(); });
    el.addEventListener('dblclick', () => file.click());
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('hot'); });
    el.addEventListener('dragleave', () => el.classList.remove('hot'));
    el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('hot'); const f = [...e.dataTransfer.files].find(f => f.type.startsWith('image/')); if (f) ustaw(i, f); });
    return { el, file };
  });
  function zaznacz() { sloty.forEach((s, i) => s.el.classList.toggle('on', i === st.aktywny)); }
  async function rysujSlot(i) {
    const s = st.slots[i], el = sloty[i].el; el.replaceChildren();
    const tytul = i === 0 ? 'Zdjęcie 1 — wejście / setup' : 'Zdjęcie 2 — wynik';
    if (s.blob || s.path) {
      let src = s.blob ? URL.createObjectURL(s.blob) : (await adresy([s.path]))(s.path);
      el.append(h('div', { class: 't' }, tytul), src ? h('img', { src, alt: tytul }) : 'zdjęcie',
        h('button', { type: 'button', class: 'btn ghost sm rm', onclick: () => { st.slots[i] = { path: null, blob: null, usunieto: s.path || s.usunieto }; rysujSlot(i); } }, 'Usuń'));
    } else {
      el.append(h('div', { class: 't' }, tytul), h('div', null, 'Kliknij tu i wciśnij ', h('span', { class: 'kbd' }, 'Ctrl'), ' + ', h('span', { class: 'kbd' }, 'V')),
        h('div', null, 'albo przeciągnij obraz · ', h('a', { href: '#', onclick: e => { e.preventDefault(); e.stopPropagation(); sloty[i].file.click(); } }, 'wybierz plik')), sloty[i].file);
    }
  }
  async function ustaw(i, file) {
    try { const b = await kompresuj(file); const old = st.slots[i]; st.slots[i] = { path: null, blob: b, usunieto: old.path || old.usunieto }; await rysujSlot(i);
      if (i === 0 && !st.slots[1].blob && !st.slots[1].path) { st.aktywny = 1; zaznacz(); } }
    catch (e) { toast('Nie udało się wczytać obrazu.'); }
  }
  wklej = e => {
    const item = [...(e.clipboardData?.items || [])].find(x => x.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    let i = st.aktywny;
    if (document.activeElement && ![sloty[0].el, sloty[1].el].includes(document.activeElement)) {
      const wolny = st.slots.findIndex(s => !s.blob && !s.path); if (wolny >= 0) i = wolny;
    }
    ustaw(i, item.getAsFile());
  };
  const err = h('div', { class: 'err' });
  const zapisz = h('button', { class: 'btn', onclick: async () => {
    err.textContent = '';
    const rrV = rr.value === '' ? null : Number(rr.value);
    if (!data.value) { err.textContent = 'Podaj datę i godzinę wejścia.'; return; }
    if (rrV != null && (isNaN(rrV) || rrV < -50 || rrV > 100)) { err.textContent = 'RR poza zakresem (−50 … 100).'; return; }
    zapisz.disabled = true; zapisz.textContent = 'Zapisuję…';
    try {
      const nowe = [];
      const sciezki = [];
      for (const s of st.slots) { if (s.blob) { const p = await wyslijZrzut(s.blob); nowe.push(p); sciezki.push(p); } else sciezki.push(s.path); }
      const rec = { symbol: instr.value.trim().toUpperCase().slice(0, 20) || null, typ: st.typ, wynik: st.wynik, rr: rrV,
        zysk: usd.value === '' ? 0 : Number(usd.value), open_utc: new Date(data.value).toISOString(), setup: setup.value.trim(),
        notatka: opis.value.slice(0, 1000), zrzut1: sciezki[0], zrzut2: sciezki[1] };
      const q = edycja ? sb.from('trades').update(rec).eq('id', t.id) : sb.from('trades').insert(rec);
      const { error } = await q;
      if (error) { if (nowe.length) await sb.storage.from('zrzuty').remove(zMini(nowe)); throw error; }
      const stare = st.slots.map(s => s.usunieto).filter(Boolean);
      if (stare.length) await sb.storage.from('zrzuty').remove(zMini(stare));
      zamknij(); toast(edycja ? 'Zapisano zmiany.' : 'Dodano trade.');
      location.hash = '#/profil/' + (t?.user_id || me.user.id); route();
    } catch (e) { err.textContent = polskiBlad(e); zapisz.disabled = false; zapisz.textContent = 'Zapisz'; }
  } }, 'Zapisz');
  okno(h('div', null, h('h2', null, edycja ? 'Edytuj trade' : 'Nowy trade'), dl,
    h('div', { class: 'two' },
      h('label', { class: 'f' }, h('span', null, 'Data i godzina wejścia'), data),
      h('label', { class: 'f' }, h('span', null, 'Instrument'), instr)),
    h('div', { class: 'two' },
      h('div', { class: 'f' }, h('span', { class: 'mu' }, 'Kierunek'), kierBox),
      h('div', { class: 'f' }, h('span', { class: 'mu' }, 'Wynik'), wynikBox)),
    h('div', { class: 'two' },
      h('label', { class: 'f' }, h('span', null, 'RR (zysk lub strata w R)'), rr),
      h('label', { class: 'f' }, h('span', null, 'Wynik w $'), usd)),
    h('label', { class: 'f' }, h('span', null, 'Setup'), setup),
    h('label', { class: 'f' }, h('span', null, 'Krótki opis'), opis), licz,
    h('div', { class: 'slots' }, sloty[0].el, sloty[1].el),
    h('div', { class: 'hint' }, 'Wskazówka: Win + Shift + S → zaznacz wykres → kliknij pole zdjęcia → Ctrl + V. Pierwsze wklejenie trafia do pola 1, drugie do pola 2.'),
    err, h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: zamknij }, 'Anuluj'), zapisz)));
  document.addEventListener('paste', wklej);
  rysujSlot(0); rysujSlot(1); zaznacz();
}

// ---------- traderzy ----------
async function widokTraderow() {
  const app = $('#app');
  app.replaceChildren(uklad('traderzy', h('div', { class: 'mu' }, 'Ładowanie…')));
  if (!me.profile?.zatwierdzony) { app.replaceChildren(uklad('traderzy', h('div', { class: 'empty' }, 'Profile innych zobaczysz po zatwierdzeniu konta.'))); return; }
  const [{ data: profs }, { data: trades }] = await Promise.all([
    sb.from('profiles').select('id,nick,opis,publiczny,zatwierdzony,admin,avatar').order('nick'),
    sb.from('trades').select('user_id,typ,wynik,rr,zysk').limit(10000)]);
  await adresyProf((profs || []).map(p => p.avatar));
  const by = new Map(); for (const t of trades || []) { if (!by.has(t.user_id)) by.set(t.user_id, []); by.get(t.user_id).push(t); }
  const list = (profs || []).map(p => ({ p, s: statystyki(by.get(p.id) || []) })).sort((a, b) => (b.s.suma ?? -1e9) - (a.s.suma ?? -1e9));
  app.replaceChildren(uklad('traderzy', h('h1', null, 'Profile'),
    h('div', { class: 'ulist' }, list.map(({ p, s }) => h('div', { class: 'ucard', onclick: () => location.hash = '#/profil/' + p.id },
      awatar(p),
      h('div', null, h('div', { class: 'n' }, p.nick, p.id === me.user.id ? h('span', { class: 'tag' }, 'Ty') : null, p.admin ? h('span', { class: 'tag' }, 'admin') : null, !p.publiczny ? h('span', { class: 'tag' }, 'prywatny') : null, !p.zatwierdzony ? h('span', { class: 'tag warn' }, 'niezatwierdzony') : null),
        h('div', { class: 's' }, !p.publiczny && p.id !== me.user.id && !me.profile?.admin ? 'Profil prywatny' : `${s.n} trade’ów · ${s.wr == null ? '—' : fmt(s.wr, 0) + '%'} · `, !p.publiczny && p.id !== me.user.id && !me.profile?.admin ? null : h('b', { class: cls(s.suma) }, fmtRR(s.suma)))))))));
}

// ---------- ustawienia ----------
function boxCzasy() {
  let L = [];
  try { L = JSON.parse(localStorage.getItem(CZASY_KEY) || '[]'); } catch (_) {}
  const s = v => v == null ? '—' : (v / 1000).toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' s';
  return h('div', { class: 'box' }, h('h3', null, 'Szybkość ładowania (to urządzenie)'),
    h('div', { class: 'mu' }, 'Ostatnie otwarcia strony. Jeśli strona znów długo się ładuje, zrób zrzut tej tabelki.'),
    L.length ? h('div', { class: 'adm' }, h('table', { class: 't' },
      h('tr', null, ...['Kiedy', 'Sesja', 'Profil', 'Widok', 'Razem'].map(x => h('th', null, x))),
      L.map(x => h('tr', null, h('td', null, plDate(x.d)), h('td', null, s(x.sesja)), h('td', null, s(x.profil)), h('td', null, s(x.widok)), h('td', null, s(x.razem))))))
      : h('div', { class: 'mu' }, 'Brak pomiarów.'));
}
function boxWyglad() {
  const p = me.profile || {};
  const typy = 'image/png,image/jpeg,image/webp';
  const plikA = h('input', { type: 'file', accept: typy, hidden: true, onchange: e => ustawObraz('avatar', e.target.files[0]) });
  const plikB = h('input', { type: 'file', accept: typy, hidden: true, onchange: e => ustawObraz('banner', e.target.files[0]) });
  const ban = adres(p.banner);
  return h('div', { class: 'box' }, h('h3', null, 'Zdjęcie profilowe i banner'),
    h('div', { class: 'phero maly' }, h('div', { class: 'pbanner' }, ban ? h('img', { src: ban, alt: '' }) : null),
      h('div', { class: 'phead' }, awatar(p, 'duzy'), h('div', { class: 'pinfo' }, h('b', null, p.nick || '')))),
    h('div', { class: 'acts lewo' },
      h('button', { class: 'btn sm', onclick: () => plikA.click() }, 'Zmień zdjęcie'),
      p.avatar ? h('button', { class: 'btn ghost sm', onclick: () => usunObraz('avatar') }, 'Usuń zdjęcie') : null,
      h('button', { class: 'btn sm', onclick: () => plikB.click() }, 'Zmień banner'),
      p.banner ? h('button', { class: 'btn ghost sm', onclick: () => usunObraz('banner') }, 'Usuń banner') : null),
    h('div', { class: 'mu' }, 'Zdjęcie przycinam do kwadratu (środek), banner do proporcji 3:1 (np. 1500×500). JPG, PNG lub WebP.'),
    plikA, plikB);
}
async function ustawObraz(co, file) {
  if (!file) return;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { toast('Wybierz obrazek JPG, PNG lub WebP.'); return; }
  try {
    toast('Wysyłanie…', 8000);
    const blob = co === 'avatar' ? await przytnij(file, 320, 320) : await przytnij(file, 1500, 500);
    const path = `${me.user.id}/${co}-${crypto.randomUUID()}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`;
    const up = await sb.storage.from('profilowe').upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: '604800' });
    if (up.error) throw up.error;
    const stary = me.profile?.[co];
    const { error } = await sb.from('profiles').update({ [co]: path }).eq('id', me.user.id);
    if (error) { await sb.storage.from('profilowe').remove([path]); throw error; }
    if (stary) await sb.storage.from('profilowe').remove([stary]);
    await wczytajMnie();
    if (co === 'avatar') { usunCzat(); zapewnijCzat(); }
    toast(co === 'avatar' ? 'Zmieniono zdjęcie profilowe.' : 'Zmieniono banner.'); route();
  } catch (e) { toast(polskiBlad(e)); }
}
async function usunObraz(co) {
  const stary = me.profile?.[co]; if (!stary) return;
  const { error } = await sb.from('profiles').update({ [co]: null }).eq('id', me.user.id);
  if (error) { toast(polskiBlad(error)); return; }
  await sb.storage.from('profilowe').remove([stary]);
  await wczytajMnie();
  if (co === 'avatar') { usunCzat(); zapewnijCzat(); }
  toast('Usunięto.'); route();
}
function adminUsunWyglad(p, co) {
  potwierdz(co === 'avatar' ? 'Usunąć zdjęcie profilowe?' : 'Usunąć banner?', `Profil: ${p.nick}. Tego nie da się cofnąć.`, 'Usuń', async () => {
    const { data: stary, error } = await sb.rpc('admin_usun_wyglad', { uid: p.id, co });
    if (error) { toast(polskiBlad(error)); return; }
    if (stary) await sb.storage.from('profilowe').remove([stary]);
    toast('Usunięto.'); route();
  });
}
function widokUstawien() {
  const p = me.profile || {};
  const nick = h('input', { type: 'text', maxlength: 24, value: p.nick || '' });
  const opis = h('input', { type: 'text', maxlength: 300, value: p.opis || '', placeholder: 'np. NQ, sesja NY, VWAP' });
  const pub = h('input', { type: 'checkbox' }); pub.checked = p.publiczny !== false;
  const e1 = h('div', { class: 'err' });
  const zap = h('button', { class: 'btn', onclick: async () => {
    e1.textContent = '';
    if (!/^[A-Za-z0-9_.ąćęłńóśźżĄĆĘŁŃÓŚŹŻ-]{3,24}$/.test(nick.value.trim())) { e1.textContent = 'Nick: 3–24 znaki, litery, cyfry, _ . -'; return; }
    const { error } = await sb.from('profiles').update({ nick: nick.value.trim(), opis: opis.value.trim(), publiczny: pub.checked }).eq('id', me.user.id);
    if (error) { e1.textContent = /duplicate|unique/i.test(error.message) ? 'Ten nick jest zajęty.' : polskiBlad(error); return; }
    await wczytajMnie(); toast('Zapisano profil.'); route();
  } }, 'Zapisz profil');
  const p1 = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 72 }), p2 = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 72 });
  const e2 = h('div', { class: 'err' });
  const zh = h('button', { class: 'btn', onclick: async () => {
    e2.textContent = '';
    if (p1.value.length < 10 || !/[A-Za-z]/.test(p1.value) || !/[0-9]/.test(p1.value)) { e2.textContent = 'Hasło: co najmniej 10 znaków, w tym litery i cyfry.'; return; }
    if (p1.value !== p2.value) { e2.textContent = 'Hasła się różnią.'; return; }
    const { error } = await sb.auth.updateUser({ password: p1.value });
    if (error) { e2.textContent = polskiBlad(error); return; }
    p1.value = p2.value = ''; toast('Hasło zmienione.');
    sb.rpc('haslo_zmienione').then(() => {});
  } }, 'Zmień hasło');
  $('#app').replaceChildren(uklad('ustawienia', h('h1', null, 'Ustawienia'),
    boxWyglad(),
    h('div', { class: 'box' }, h('h3', null, 'Profil'),
      h('label', { class: 'f' }, h('span', null, 'Nick'), nick), h('label', { class: 'f' }, h('span', null, 'Krótki opis'), opis),
      h('label', { class: 'chk' }, pub, 'Profil publiczny — inni zatwierdzeni traderzy widzą moje trade’y'), e1, zap),
    h('div', { class: 'box' }, h('h3', null, 'Zmiana hasła'),
      h('label', { class: 'f' }, h('span', null, 'Nowe hasło (min. 10 znaków, litery i cyfry)'), p1), h('label', { class: 'f' }, h('span', null, 'Powtórz'), p2), e2, zh),
    boxCzasy(),
    h('div', { class: 'box' }, h('h3', null, 'Konto'), h('div', { class: 'mu' }, 'Zalogowany jako ' + (me.user.email || '')),
      h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: async () => { await sb.auth.signOut({ scope: 'global' }); location.hash = ''; } }, 'Wyloguj ze wszystkich urządzeń')))));
}

// ---------- admin ----------
function losowyKod() { const z = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = crypto.getRandomValues(new Uint8Array(8)); const c = [...b].map(x => z[x % z.length]).join(''); return 'DT-' + c.slice(0, 4) + '-' + c.slice(4); }
function potwierdz(tytul, opis, przycisk, akcja) {
  okno(h('div', null, h('h2', null, tytul), h('div', { class: 'mu' }, opis),
    h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: zamknij }, 'Anuluj'),
      h('button', { class: 'btn danger', onclick: async e => { e.target.disabled = true; await akcja(); zamknij(); } }, przycisk))));
}
async function usunKonto(u) {
  let files = [], off = 0;
  while (true) { const { data } = await sb.storage.from('zrzuty').list(u.id, { limit: 100, offset: off }); if (!data || !data.length) break; files.push(...data.map(f => u.id + '/' + f.name)); if (data.length < 100) break; off += 100; }
  for (let i = 0; i < files.length; i += 100) await sb.storage.from('zrzuty').remove(files.slice(i, i + 100));
  const pf = (await sb.storage.from('profilowe').list(u.id, { limit: 100 })).data || [];
  if (pf.length) await sb.storage.from('profilowe').remove(pf.map(f => u.id + '/' + f.name));
  const r = await sb.rpc('admin_usun_konto', { uid: u.id });
  toast(r.error ? polskiBlad(r.error) : `Usunięto konto ${u.nick} (${files.length} zdjęć).`);
  route();
}
function edytujProfil(u) {
  const nick = h('input', { type: 'text', maxlength: 24, value: u.nick });
  const pub = h('input', { type: 'checkbox' }); pub.checked = u.publiczny;
  const err = h('div', { class: 'err' });
  okno(h('div', null, h('h2', null, 'Profil: ' + u.nick),
    h('label', { class: 'f' }, h('span', null, 'Nick'), nick),
    h('label', { class: 'chk' }, pub, 'Profil publiczny'), err,
    h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: zamknij }, 'Anuluj'),
      h('button', { class: 'btn', onclick: async () => {
        if (!/^[A-Za-z0-9_.ąćęłńóśźżĄĆĘŁŃÓŚŹŻ-]{3,24}$/.test(nick.value.trim())) { err.textContent = 'Nick: 3–24 znaki, litery, cyfry, _ . -'; return; }
        const r = await sb.rpc('admin_profil', { uid: u.id, p_nick: nick.value.trim(), p_opis: null, p_publiczny: pub.checked });
        if (r.error) { err.textContent = /duplicate|unique/i.test(r.error.message) ? 'Ten nick jest zajęty.' : polskiBlad(r.error); return; }
        zamknij(); toast('Zapisano.'); await wczytajMnie(); route();
      } }, 'Zapisz'))));
}
// hasło tymczasowe: 12 znaków bez mylących (0/O, 1/l/I), w grupach po 4, zawsze z literą i cyfrą
function losoweHaslo() {
  const z = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    const s = [...crypto.getRandomValues(new Uint8Array(12))].map(x => z[x % z.length]).join('');
    if (/[A-Za-z]/.test(s) && /[0-9]/.test(s)) return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8);
  }
}
async function kopiujTekst(t, pole) {
  try { await navigator.clipboard.writeText(t); toast('Skopiowano hasło.'); }
  catch (_) { if (pole) { pole.focus(); pole.select(); } toast('Zaznaczone — skopiuj Ctrl+C.'); }
}
function ustawHaslo(u) {
  const pole = h('input', { type: 'text', class: 'mono', maxlength: 72, autocomplete: 'off', spellcheck: 'false', value: losoweHaslo() });
  const err = h('div', { class: 'err' });
  const btn = h('button', { class: 'btn', onclick: async () => {
    err.textContent = '';
    const v = pole.value;
    if (v.length < 10 || !/[A-Za-z]/.test(v) || !/[0-9]/.test(v)) { err.textContent = 'Hasło: co najmniej 10 znaków, w tym litery i cyfry.'; return; }
    btn.disabled = true;
    const r = await sb.rpc('admin_ustaw_haslo', { uid: u.id, nowe: v });
    btn.disabled = false;
    if (r.error) { err.textContent = polskiBlad(r.error); return; }
    const pokaz = h('div', { class: 'haslo' }, v);
    okno(h('div', null, h('h2', null, 'Hasło ustawione'),
      h('div', { class: 'mu' }, 'Przekaż je ' + u.nick + ' prywatnie (nie na czacie dziennika). Logowanie: e-mail ' + (u.email || '') + ' i to hasło. Przy pierwszym logowaniu strona poprosi o ustawienie własnego.'),
      pokaz,
      h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: () => kopiujTekst(v) }, 'Kopiuj'),
        h('button', { class: 'btn', onclick: zamknij }, 'Gotowe'))));
  } }, 'Ustaw hasło');
  okno(h('div', null, h('h2', null, 'Nowe hasło: ' + u.nick),
    h('div', { class: 'mu' }, 'Dla kogoś, kto zapomniał hasła. Stare hasło przestanie działać, a ' + u.nick + ' zostanie wylogowany ze wszystkich urządzeń. Przy następnym logowaniu strona poprosi o ustawienie własnego hasła.'),
    h('label', { class: 'f' }, h('span', null, 'Hasło tymczasowe (min. 10 znaków, litery i cyfry)'), pole),
    h('div', { class: 'acts lewo' }, h('button', { class: 'btn ghost sm', onclick: () => { pole.value = losoweHaslo(); } }, 'Wylosuj inne'),
      h('button', { class: 'btn ghost sm', onclick: () => kopiujTekst(pole.value, pole) }, 'Kopiuj')),
    err,
    h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: zamknij }, 'Anuluj'), btn)));
}
// po zalogowaniu hasłem tymczasowym od admina — prośba o własne hasło
let hasloSprawdzone = false;
async function sprawdzHasloTymczasowe() {
  if (hasloSprawdzone || !me?.user) return;
  hasloSprawdzone = true;
  const { data, error } = await sb.rpc('czy_haslo_tymczasowe');
  if (!error && data) setTimeout(oknoWlasneHaslo, 400);
}
function oknoWlasneHaslo() {
  const p1 = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 72 });
  const p2 = h('input', { type: 'password', autocomplete: 'new-password', maxlength: 72 });
  const err = h('div', { class: 'err' });
  const btn = h('button', { class: 'btn', onclick: async () => {
    err.textContent = '';
    if (p1.value.length < 10 || !/[A-Za-z]/.test(p1.value) || !/[0-9]/.test(p1.value)) { err.textContent = 'Hasło: co najmniej 10 znaków, w tym litery i cyfry.'; return; }
    if (p1.value !== p2.value) { err.textContent = 'Hasła się różnią.'; return; }
    btn.disabled = true;
    const { error } = await sb.auth.updateUser({ password: p1.value });
    btn.disabled = false;
    if (error) { err.textContent = polskiBlad(error); return; }
    await sb.rpc('haslo_zmienione');
    zamknij(); toast('Hasło ustawione — od teraz logujesz się nowym.');
  } }, 'Ustaw hasło');
  okno(h('div', null, h('h2', null, 'Ustaw własne hasło'),
    h('div', { class: 'mu' }, 'Logujesz się hasłem tymczasowym od admina. Ustaw teraz własne — tymczasowe przestanie wtedy działać.'),
    h('label', { class: 'f' }, h('span', null, 'Nowe hasło (min. 10 znaków, litery i cyfry)'), p1),
    h('label', { class: 'f' }, h('span', null, 'Powtórz'), p2), err,
    h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: zamknij }, 'Później'), btn)));
  setTimeout(() => p1.focus(), 50);
}
async function widokAdmina() {
  if (!me.profile?.admin) { location.hash = ''; return; }
  const [{ data: lista, error }, { data: kod }] = await Promise.all([sb.rpc('admin_lista'), sb.rpc('admin_kod')]);
  const rpc = async (fn, args, ok) => { const r = await sb.rpc(fn, args); toast(r.error ? polskiBlad(r.error) : ok); if (!r.error) { await wczytajMnie(); route(); } };
  const kodIn = h('input', { type: 'text', maxlength: 40, value: kod || '' });
  const kodBox = h('div', { class: 'box' }, h('h3', null, 'Kod zaproszenia'),
    h('div', { class: 'mu' }, 'Nowe konto z tym kodem działa od razu; bez kodu czeka na zatwierdzenie. Zmiana kodu nie wpływa na istniejące konta.'),
    h('label', { class: 'f' }, h('span', null, 'Aktualny kod'), kodIn),
    h('div', { class: 'acts' }, h('button', { class: 'btn ghost', onclick: () => { kodIn.value = losowyKod(); } }, 'Wylosuj nowy'),
      h('button', { class: 'btn', onclick: () => rpc('admin_ustaw_kod', { nowy: kodIn.value.trim() }, 'Zapisano nowy kod.') }, 'Zapisz kod')));
  const data = d => d ? new Date(d).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
  const rows = (lista || []).map(u => {
    const ja = u.id === me.user.id;
    const status = h('td', null, u.zatwierdzony ? h('span', { class: 'tag ok' }, 'aktywny') : h('span', { class: 'tag warn' }, 'czeka / zablokowany'),
      u.admin ? h('span', { class: 'tag' }, 'admin') : null, !u.publiczny ? h('span', { class: 'tag' }, 'prywatny') : null);
    const akcje = h('td', { class: 'akcje' },
      h('button', { class: 'btn ghost sm', onclick: () => location.hash = '#/profil/' + u.id }, 'Profil'),
      h('button', { class: 'btn ghost sm', onclick: () => edytujProfil(u) }, 'Edytuj'),
      !ja && !u.admin ? h('button', { class: 'btn ghost sm', onclick: () => ustawHaslo(u) }, 'Ustaw hasło') : null,
      !u.zatwierdzony ? h('button', { class: 'btn sm', onclick: () => rpc('admin_ustaw', { uid: u.id, p_zatwierdzony: true }, 'Zatwierdzono ' + u.nick + '.') }, 'Zatwierdź') : null,
      u.zatwierdzony && !ja ? h('button', { class: 'btn ghost sm', onclick: () => potwierdz('Zablokować ' + u.nick + '?', 'Konto zostanie, ale nie zobaczy innych i nie doda trade’ów, dopóki go nie odblokujesz. Jego trade’y przestaną być widoczne dla innych.', 'Zablokuj', () => rpc('admin_ustaw', { uid: u.id, p_zatwierdzony: false }, 'Zablokowano ' + u.nick + '.')) }, 'Zablokuj') : null,
      !ja ? h('button', { class: 'btn ghost sm', onclick: () => potwierdz((u.admin ? 'Odebrać admina ' : 'Nadać admina ') + u.nick + '?', u.admin ? 'Straci dostęp do tego panelu i cudzych trade’ów.' : 'Dostanie takie same uprawnienia jak Ty: wgląd we wszystko, usuwanie trade’ów i kont, zmianę kodu.', u.admin ? 'Odbierz' : 'Nadaj', () => rpc('admin_ustaw', { uid: u.id, p_admin: !u.admin }, 'Zmieniono uprawnienia.')) }, u.admin ? 'Odbierz admina' : 'Nadaj admina') : null,
      !ja ? h('button', { class: 'btn danger sm', onclick: () => potwierdz('Usunąć konto ' + u.nick + '?', `Konto, ${u.trade_ow} trade’ów i wszystkie zdjęcia zostaną skasowane na zawsze. Tego nie da się cofnąć.`, 'Usuń na zawsze', () => usunKonto(u)) }, 'Usuń konto') : null);
    return h('tr', null, h('td', null, h('b', null, u.nick)), h('td', null, u.email), status, h('td', null, String(u.trade_ow)), h('td', null, data(u.created_at)), h('td', null, data(u.ostatnie_logowanie)), akcje);
  });
  $('#app').replaceChildren(uklad('admin', h('h1', null, 'Panel administratora'),
    error ? h('div', { class: 'err' }, polskiBlad(error)) : h('div', { class: 'adm' }, h('table', { class: 't' },
      h('tr', null, ...['Nick', 'E-mail', 'Status', 'Trade’y', 'Założone', 'Ostatnio', 'Akcje'].map(x => h('th', null, x))), rows)),
    kodBox));
}

// ---------- router ----------
async function route() {
  zamknij();
  while (sprzataj.length) { try { sprzataj.pop()(); } catch (_) {} }
  if (!me) { $('#app').replaceChildren(ekranLogowania()); return; }
  if (!me.profile) await wczytajMnie();
  zapewnijCzat();
  zapewnijPowiadomienia();
  if (powEl) powEl.zamknijPanel();
  sprawdzHasloTymczasowe();
  const [, a, b] = (location.hash || '').split('/');
  const nr = (route.nr = (route.nr || 0) + 1);
  // przy przechodzeniu między zakładkami nie zasłaniamy strony — tylko cienki pasek u góry, jeśli trwa to dłużej
  const t0 = setTimeout(() => { if (route.nr === nr) document.body.classList.add('wczyt'); }, 150);
  try {
    if (a === 'profil' && b && /^[0-9a-f-]{36}$/.test(b)) await widokProfilu(b);
    else if (a === 'traderzy') await widokTraderow();
    else if (a === 'ustawienia') widokUstawien();
    else if (a === 'admin') await widokAdmina();
    else if (a === 'wykres') widokWykresu();
    else if (!a) await widokGlownej();
    else { location.replace('#/'); }
  } catch (e) { toast(polskiBlad(e)); }
  finally { clearTimeout(t0); if (route.nr === nr) document.body.classList.remove('wczyt'); }
}
window.addEventListener('hashchange', route);
(async () => {
  // animacja startowa: zawsze jeden pełny cykl przy wejściu / odświeżeniu; strona rysuje się pod nią w tym czasie
  const boot = $('#boot'), linia = boot && boot.querySelector('.l');
  const cykl = (linia && parseFloat(getComputedStyle(linia).animationDuration) * 1000) || 1600;
  // czekamy do końca bieżącego cyklu animacji (liczonego od jej faktycznego startu), więc zawsze kończy się w całości
  const doKonca = () => { const an = linia && linia.getAnimations ? linia.getAnimations()[0] : null; const ct = an ? Number(an.currentTime) || 0 : 0; return cykl - (ct % cykl); };
  const schowaj = async () => { if (!boot) return; await new Promise(r => setTimeout(r, doKonca())); boot.classList.add('znika'); setTimeout(() => boot.remove(), 300); };
  try { await wczytajMnie(); }
  catch (e) {
    schowaj();
    $('#app').replaceChildren(h('div', { class: 'boot' }, h('div', { class: 'ld' }, h('span', null, 'Nie udało się połączyć z serwerem (' + polskiBlad(e) + ').'),
      h('button', { class: 'btn', onclick: () => location.reload() }, 'Spróbuj ponownie'))));
    return;
  }
  const t = performance.now(); await route(); if (me) { pomiar.widok = Math.round(performance.now() - t); zapiszPomiar(); }
  schowaj();
})();
