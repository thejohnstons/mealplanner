/* =====================================================================
   Getaways: the Johnstons' holiday planner.
   One page per trip: day by day (like the old spreadsheet), a running
   budget, bookings with cancel-by and pay-by dates, credits and refunds,
   and lists (to do, packing for each person, to buy, remember).
   Everything is shared (households/johnston/trip_*), so Thea and Nathan
   plan together and see each other's changes as they happen.
   ===================================================================== */
import * as F from '/family.js';

const $ = s => document.querySelector(s);
const esc = F.esc;
const TODAY = () => F.isoDate(new Date());

/* ---------- Dates and money ---------- */
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return F.isoDate(d); };
const daysBetween = (a, b) => Math.round((parseD(b) - parseD(a)) / 864e5);
const short = s => F.DAYS[parseD(s).getDay()].slice(0, 3);
const nice = (s, yr) => { if(!s) return ''; const d = parseD(s); return short(s) + ' ' + d.getDate() + ' ' + F.MONTHS[d.getMonth()].slice(0, 3) + (yr || d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''); };
const dm = s => { const d = parseD(s); return d.getDate() + ' ' + F.MONTHS[d.getMonth()].slice(0, 3); };
const range = (a, b) => { const out = []; if(!a || !b || b < a) return out; for(let d = a; d <= b && out.length < 400; d = addDays(d, 1)) out.push(d); return out; };
const num = v => { const n = parseFloat(String(v ?? '').replace(/[$,\s]/g, '')); return isFinite(n) ? n : 0; };
const money = v => { const n = Math.round(num(v)); return (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-AU'); };
const PEOPLE = ['Thea', 'Nathan', 'Thomas', 'Isabel', 'Everyone'];
const PCOL = {Thea:'blush', Nathan:'sky', Thomas:'butter', Isabel:'lilac', Everyone:''};

/* SA government school holidays (education.sa.gov.au); independent schools can differ */
const SA_HOLS = [['2027-04-10','2027-04-25','Autumn 2027'],['2027-07-03','2027-07-18','Winter 2027'],['2027-09-25','2027-10-10','Spring 2027']];

/* Budget groups. Bookings land in a group by kind; day-by-day costs get their own line. */
const CATS = [['flights','Flights','✈️'],['stays','Stays','🏡'],['car','Car & getting around','🚗'],['activities','Activities & tickets','🎟️'],['food','Food & groceries','🧺'],
  ['insurance','Insurance','🛟'],['kids','Kids’ gear (seats, etc.)','🧸'],['spending','Spending money','👛'],['other','Other','📌']];
const catName = k => (CATS.find(c => c[0] === k) || CATS[CATS.length - 1])[1];
const KINDS = [['stay','Stay','🏡','stays'],['flight','Flight','✈️','flights'],['car','Car & transport','🚗','car'],['activity','Activity / tickets','🎟️','activities'],['other','Other','📌','other']];
const kindOf = k => KINDS.find(x => x[0] === k) || KINDS[4];
const SUGGEST = [['Travel insurance','insurance'],['Kids’ car seats','kids'],['Groceries','food'],['Eating out & treats','food'],['Petrol','car'],['Spending money','spending'],['Souvenirs','spending'],['Parking & tolls','car']];
const LISTS = [['todo','To book & do','✅'],['pack','Packing','🧳'],['buy','To buy','🛍️'],['remember','Remember','💭']];

/* ---------- State ---------- */
let user = null, me = 'Someone';
let D = {trips:[], days:{}, bookings:[], costs:[], items:[], credits:[], log:[], goals:[], goallog:[]};
let route = {trip:null, tab:'days', list:'todo'};
let pendingRender = false, narrow = window.innerWidth < 821;

const tripById = id => D.trips.find(t => t.id === id);
const ofTrip = (arr, id) => arr.filter(x => x.trip === id);

/* ---------- Saving (shared collections) ---------- */
const saveErr = () => toast('Saved on this device. It will sync when you’re back online.');
const put = (c, it) => F.put(c, it).catch(saveErr);
const patch = (c, id, d) => F.patch(c, id, d).catch(saveErr);
const del = (c, id) => F.remove(c, id).catch(saveErr);
function logIt(trip, text){ put('trip_log', {id:F.uid('l'), trip, who:me, text, at:Date.now()}); }

/* ---------- Money in AUD ---------- */
const rateOf = t => num(t && t.rate) || 0;
function aud(amount, cur, t){ const a = num(amount); if(!cur || cur === 'AUD') return a; return rateOf(t) ? a * rateOf(t) : a; }
const curOpts = (t, sel) => ['AUD', ...(t.cur2 ? [t.cur2] : [])].map(c => `<option ${c === (sel || 'AUD') ? 'selected' : ''}>${c}</option>`).join('');

function budget(t){
  const rows = [];
  ofTrip(D.bookings, t.id).forEach(b => { const total = aud(b.cost, b.cur, t); const paid = b.status === 'paid' ? total : aud(b.paid, b.cur, t);
    rows.push({cat:kindOf(b.kind)[3], name:b.name || kindOf(b.kind)[1], amount:total, paid:Math.min(paid, total || paid), src:'booking', id:b.id, priced:num(b.cost) > 0}); });
  ofTrip(D.costs, t.id).forEach(c => { const total = aud(c.amount, c.cur, t); rows.push({cat:c.cat || 'other', name:c.name, amount:total, paid:c.paid ? total : 0, src:'cost', id:c.id, priced:num(c.amount) > 0}); });
  const dayTotal = range(t.from, t.to).reduce((s, d) => s + num((D.days[t.id + '_' + d] || {}).cost), 0);
  if(dayTotal) rows.push({cat:'activities', name:'Day-by-day costs', amount:dayTotal, paid:0, src:'days', priced:true});
  const planned = rows.reduce((s, r) => s + r.amount, 0), paid = rows.reduce((s, r) => s + r.paid, 0);
  return {rows, planned, paid, toPrice:rows.filter(r => !r.priced).length};
}
function toBook(t){ return ofTrip(D.bookings, t.id).filter(b => !b.status || b.status === 'idea').length + ofTrip(D.items, t.id).filter(i => i.list === 'todo' && !i.done).length; }
function deadlines(t){
  const out = [];
  ofTrip(D.bookings, t.id).forEach(b => { if(b.cancelBy && b.status !== 'cancelled') out.push({date:b.cancelBy, text:`Free cancellation ends: ${b.name || kindOf(b.kind)[1]}`, b});
    if(b.payBy && b.status !== 'paid') out.push({date:b.payBy, text:`Pay ${b.payNote || 'the rest'}: ${b.name || kindOf(b.kind)[1]}`, b}); });
  ofTrip(D.items, t.id).forEach(i => { if(i.list === 'todo' && i.due && !i.done) out.push({date:i.due, text:i.text}); });
  ofTrip(D.credits, t.id).forEach(c => { if(c.validUntil && num(c.credit) > num(c.used)) out.push({date:c.validUntil, text:`Use credit by: ${c.what}`}); });
  return out.sort((a, b) => a.date < b.date ? -1 : 1);
}

/* ---------- Routing: #trip/<id>/<tab> ---------- */
function readHash(){ const p = location.hash.replace(/^#\/?/, '').split('/'); route.trip = p[0] === 'trip' ? p[1] : null; route.tab = p[2] || 'days'; }
function go(trip, tab){ location.hash = trip ? `trip/${trip}/${tab || 'days'}` : ''; }
window.addEventListener('hashchange', () => { readHash(); render(); window.scrollTo(0, 0); });

/* ---------- Render ---------- */
function render(){
  if(!user) return;
  // Keep whatever box is being typed in (and its text) when the page redraws, e.g. when the other person saves something
  const ae = document.activeElement, keep = ae && ae.id && ae.closest && ae.closest('#app') && ae.matches('input,textarea,select') ? {id:ae.id, v:ae.value, s:ae.selectionStart, e:ae.selectionEnd} : null;
  pendingRender = false;
  $('#who').innerHTML = `<span>${F.DEMO ? 'Demo · nothing is saved' : 'Saves as you type'}</span><span><span class="av" title="Thea">T</span><span class="av" title="Nathan">N</span></span>`;
  const t = route.trip && tripById(route.trip);
  $('#app').innerHTML = t ? tripView(t) : (route.trip && !loaded ? '<p class="empty">Loading…</p>' : home());
  $('#foot').innerHTML = `${F.DEMO ? 'Demo' : esc(user.email)} · ${F.stylePicker()} · <button class="link" type="button" id="out">Sign out</button>`;
  document.title = t ? `${t.name} · Getaways` : 'Getaways';
  if(keep){ const el = document.getElementById(keep.id); if(el){ if(el.tagName !== 'SELECT') el.value = keep.v; el.focus({preventScroll:true}); try{ if(keep.s != null) el.setSelectionRange(keep.s, keep.e); }catch(e){} } }
}
window.addEventListener('resize', () => { const n = window.innerWidth < 821; if(n !== narrow){ narrow = n; render(); } });

const STICKERS = ['<path d="M2 36 17 10l8 12 6-8 15 22Z" fill="#FAF5EE"/><circle cx="38" cy="8" r="4" fill="#F6E39A"/>',
  '<path d="M4 26 40 10l-9 24-8-10Z" fill="#FAF5EE"/><path d="m23 24-3 10"/>',
  '<path d="M4 32c6 0 6-5 12-5s6 5 12 5 6-5 12-5" /><circle cx="24" cy="12" r="7" fill="#F6E39A"/>'];
const sticker = (i, bg) => `<span class="stk" style="background:var(--${bg})" aria-hidden="true"><svg width="46" height="40" viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">${STICKERS[i % STICKERS.length]}</svg></span>`;
const TRIP_BG = ['sky','butter','blush','lilac','peri'];

function home(){
  const up = D.trips.filter(t => !t.to || t.to >= TODAY()).sort((a, b) => (a.from || '9') < (b.from || '9') ? -1 : 1);
  const past = D.trips.filter(t => t.to && t.to < TODAY()).sort((a, b) => a.from < b.from ? 1 : -1);
  const card = (t, i) => { const bud = budget(t), n = range(t.from, t.to).length, until = t.from ? daysBetween(TODAY(), t.from) : null, bg = t.colour || TRIP_BG[i % TRIP_BG.length];
    const when = until == null ? 'Dates to pick' : until > 60 ? `${Math.round(until / 30.4)} months to go` : until > 1 ? `${until} days to go` : until >= 0 ? 'Almost time!' : 'Happening now';
    return `<a class="trip" href="#trip/${esc(t.id)}/days" style="background:var(--${bg})">${sticker(i, 'olive')}
      <p class="mono">${esc(when)}</p><h2>${esc(t.name)}</h2>
      <p style="margin:0;font-weight:500">${t.from ? `${nice(t.from, 1)} – ${nice(t.to, 1)} · ${n} days` : 'No dates yet'}</p>
      ${(t.places||[]).length ? `<div class="chips" style="margin:10px 0">${t.places.map(p => `<span class="chip">${esc(p)}</span>`).join('')}</div>` : '<div style="height:10px"></div>'}
      <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700"><span>${money(bud.planned)} planned</span><span>${money(bud.paid)} paid</span></div>
      <div class="bar" style="margin-top:6px"><i style="width:${bud.planned ? Math.min(100, bud.paid / bud.planned * 100) : 0}%"></i></div>
      <p style="margin:8px 0 0;font-size:13px">${toBook(t)} to book or do${bud.toPrice ? ` · ${bud.toPrice} costs to price` : ''}</p></a>`; };
  return `<p class="mono">Thea &amp; Nathan · planning together</p><h1 class="big" style="color:var(--hot);margin-bottom:4px">Our getaways</h1>
    <p class="note" style="margin-top:0">Every trip, day by day, with the budget, bookings and lists in one place.</p>
    ${up.length ? `<div class="trips">${up.map(card).join('')}</div>` : '<div class="card butter"><b>No getaways yet.</b><p class="note" style="margin:4px 0 0">Tap below to plan your first one: pick the dates and Getaways makes a row for every day.</p></div>'}
    <button class="btn dash wide" type="button" id="newTrip" style="max-width:520px">+ Plan a new getaway</button>
    ${past.length ? `<h2 class="mono" style="margin:28px 0 10px">Past trips</h2><div class="trips">${past.map((t, i) => card(t, i + up.length)).join('')}</div>` : ''}`;
}

/* ---------- One trip ---------- */
function tripView(t){
  const n = range(t.from, t.to).length, until = t.from ? daysBetween(TODAY(), t.from) : null;
  const tab = route.tab;
  const tabs = [['days','Day by day','🗓️'],['budget','Budget','💰'],['bookings','Bookings','🏡'],['lists','Lists','✅']];
  let body = tab === 'budget' ? budgetTab(t) : tab === 'bookings' ? bookingsTab(t) : tab === 'lists' ? listsTab(t) : daysTab(t);
  return `<div class="thead"><div><p class="mono"><a href="#" style="text-decoration:none">‹ All getaways</a>${until != null && until > 0 ? ` · ${until > 60 ? Math.round(until / 30.4) + ' months' : until + ' days'} to go` : ''}</p>
      <h1 class="big">${esc(t.name)}</h1></div>
    <div class="dates">
      <div><span class="l" style="margin-top:0">From</span><button class="dbtn" type="button" data-dates="${esc(t.id)}">${t.from ? nice(t.from, 1) : 'Pick dates'} <span aria-hidden="true">▾</span></button></div>
      <div><span class="l" style="margin-top:0">To</span><button class="dbtn" type="button" data-dates="${esc(t.id)}">${t.to ? nice(t.to, 1) : 'Pick dates'} <span aria-hidden="true">▾</span></button></div>
      ${n ? `<span class="dbtn" style="background:var(--butter)">${n} days · ${n - 1} nights</span>` : ''}
      <button class="dbtn" type="button" data-tset="${esc(t.id)}" aria-label="Trip settings">⚙️</button>
    </div></div>
    <div class="tabs" role="tablist" aria-label="Trip sections">${tabs.map(([k, l, e]) => `<button type="button" role="tab" aria-selected="${tab === k}" data-tab="${k}"><span class="e" aria-hidden="true">${e}</span>${l}</button>`).join('')}</div>
    <div class="split"><section>${body}</section><aside>${sideBar(t)}</aside></div>`;
}

function sideBar(t){
  const bud = budget(t), dl = deadlines(t).filter(x => x.date >= addDays(TODAY(), -1)).slice(0, 5), log = ofTrip(D.log, t.id).sort((a, b) => b.at - a.at).slice(0, 6);
  const jar = D.goals.find(g => /holiday/i.test(g.name || '')), jarBal = jar ? num(jar.start) + D.goallog.filter(x => x.goal === jar.id).reduce((s, x) => s + num(x.amt), 0) : null;
  return `<div class="card butter"><p class="mono">Running budget</p><p class="money">${money(bud.planned)}</p>
      <p style="margin:0 0 8px;font-size:13px">planned · ${money(bud.paid)} paid${bud.toPrice ? ` · ${bud.toPrice} to price` : ''}</p>
      ${jar ? `<p style="margin:0;font-size:13px">🫙 Holiday jar in Our Budget: <b>${money(jarBal)}</b></p>` : ''}
      <button class="link" type="button" data-tab="budget">See the budget ›</button></div>
    ${dl.length ? `<div class="card"><p class="mono" style="margin-bottom:6px">Coming up</p>${dl.map(x => `<div class="row"><span class="tag ${daysBetween(TODAY(), x.date) <= 14 ? 'warn' : 'mid'}">${dm(x.date)}</span><span class="grow" style="font-size:13.5px">${esc(x.text)}</span></div>`).join('')}</div>` : ''}
    <div class="card dashed"><p class="mono" style="margin-bottom:8px">Ideas to fit in</p>${ideasHTML(t)}</div>
    ${log.length ? `<div class="card sky log"><p class="mono" style="margin-bottom:6px">Who changed what</p>${log.map(l => `<p><b>${esc(l.who)}</b> ${esc(l.text)} <span class="s" style="display:inline">· ${ago(l.at)}</span></p>`).join('')}</div>` : ''}`;
}
const ago = at => { const m = Math.round((Date.now() - at) / 6e4); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };

function ideasHTML(t){
  const ideas = ofTrip(D.items, t.id).filter(i => i.list === 'ideas'), days = range(t.from, t.to);
  return `${ideas.length ? ideas.map(i => `<div class="row"><span class="grow"><b style="font-size:14px">${esc(i.text)}</b></span>
      ${days.length ? `<label class="sr" for="iday-${esc(i.id)}">Add ${esc(i.text)} to a day</label><select class="f" id="iday-${esc(i.id)}" data-ideaday="${esc(i.id)}" style="width:auto;min-height:36px;padding:4px 8px;font-size:13px"><option value="">Add to a day…</option>${days.map(d => `<option value="${d}">${nice(d)}</option>`).join('')}</select>` : ''}
      <button class="x" type="button" data-del="trip_items|${esc(i.id)}" aria-label="Remove idea ${esc(i.text)}" style="width:36px;height:36px;font-size:16px">×</button></div>`).join('') : '<p class="note" style="margin:0 0 6px">Places and things you might do. Add them to a day when you decide.</p>'}
    <form class="addrow" data-add="ideas"><label class="sr" for="newIdea">New idea</label><input class="f" id="newIdea" name="text" placeholder="e.g. Hot pools" autocomplete="off"><button class="btn sm" type="submit">Add</button></form>`;
}

/* ---------- Day by day ---------- */
function staysOn(t, d){ return ofTrip(D.bookings, t.id).filter(b => b.kind === 'stay' && b.from && b.to && b.from <= d && d < b.to); }
function checkOut(t, d){ return ofTrip(D.bookings, t.id).filter(b => b.kind === 'stay' && b.to === d); }
function stayCell(t, d){
  const s = staysOn(t, d), out = checkOut(t, d).filter(b => !s.includes(b));
  const one = b => { const first = b.from === d, nights = daysBetween(b.from, b.to);
    return `<div>${b.link ? `<a href="${esc(b.link)}" target="_blank" rel="noopener">${esc(b.name || 'Stay')} ↗</a>` : `<button class="link" type="button" data-book="${esc(b.id)}" style="padding:0">${esc(b.name || 'Stay')}</button>`}
      <span class="s">${first ? `Check in · ${nights} night${nights === 1 ? '' : 's'}${num(b.cost) ? ' · ' + money(aud(b.cost, b.cur, t)) : ''}` : 'continued'}</span></div>`; };
  return `${s.map(one).join('')}${out.map(b => `<span class="s">Check out: ${esc(b.name || 'stay')}</span>`).join('')}${!s.length ? `<button class="link" type="button" data-newbook="stay|${d}" style="font-size:12.5px;padding:2px 0">+ stay</button>` : ''}`;
}
const FIELDS = [['where','Where we’ll be'],['travel','Travel'],['doing','What we’re doing'],['food','Food'],['cost','Cost (AUD)'],['notes','Notes']];
function cell(t, d, f, v, ph){
  const id = `c-${d}-${f}`, lab = `<label class="sr" for="${id}">${FIELDS.find(x => x[0] === f)[1]}, ${nice(d)}</label>`;
  if(f === 'cost') return lab + `<input class="c n" id="${id}" inputmode="decimal" data-day="${d}" data-f="cost" value="${v ? esc(v) : ''}" placeholder="–">`;
  if(f === 'where') return lab + `<input class="c" id="${id}" list="places-${esc(t.id)}" data-day="${d}" data-f="where" value="${esc(v || '')}" placeholder="${esc(ph || '')}" autocomplete="off">`;
  return lab + `<textarea class="c" id="${id}" rows="1" data-day="${d}" data-f="${f}" placeholder="${esc(ph || '')}">${esc(v || '')}</textarea>`;
}
function daysTab(t){
  const days = range(t.from, t.to);
  if(!days.length) return `<div class="card butter"><b>Pick your dates first.</b><p class="note">Tap From or To above. You’ll get a row for every day, ready for where you’ll be, travel, stays and plans.</p><button class="btn" type="button" data-dates="${esc(t.id)}">Pick dates</button></div>`;
  const places = [...new Set([...(t.places || []), ...days.map(d => (D.days[t.id + '_' + d] || {}).where).filter(Boolean)])];
  const dl = `<datalist id="places-${esc(t.id)}">${places.map(p => `<option value="${esc(p)}">`).join('')}</datalist>`;
  const aside = Object.values(D.days).filter(x => x.trip === t.id && (x.date < t.from || x.date > t.to) && ['where','travel','doing','food','cost','notes'].some(f => x[f]));
  const total = days.reduce((s, d) => s + num((D.days[t.id + '_' + d] || {}).cost), 0);
  const setAside = aside.length ? `<div class="card lilac" style="margin-top:14px"><p class="mono" style="margin-bottom:6px">Set aside: outside your dates (${aside.length})</p>
      <p class="note" style="margin-top:0">Plans from days you took off. They come back if the dates cover them again.</p>
      ${aside.sort((a, b) => a.date < b.date ? -1 : 1).map(x => `<div class="row"><span class="grow"><b>${nice(x.date, 1)}</b><span class="s">${esc([x.where, x.travel, x.doing, x.notes].filter(Boolean).join(' · '))}</span></span><button class="btn soft sm" type="button" data-del="trip_days|${esc(x.id)}">Delete</button></div>`).join('')}</div>` : '';
  if(narrow){
    return dl + days.map((d, i) => { const r = D.days[t.id + '_' + d] || {}, stay = staysOn(t, d)[0];
      return `<div class="dcard"><header><b class="mono" style="font-size:12px">${nice(d)}</b><span style="font-size:13px">Day ${i + 1}</span></header><div class="b">
        <label for="c-${d}-where">Where we’ll be</label>${cell(t, d, 'where', r.where, stay ? stay.place || '' : '').replace(/<label[^>]*>.*?<\/label>/, '')}
        <label for="c-${d}-travel">Travel</label>${cell(t, d, 'travel', r.travel, 'Flights, drives, times').replace(/<label[^>]*>.*?<\/label>/, '')}
        <label>Stay</label><div style="padding:2px 6px;font-size:14px">${stayCell(t, d)}</div>
        <label for="c-${d}-doing">What we’re doing</label>${cell(t, d, 'doing', r.doing, '').replace(/<label[^>]*>.*?<\/label>/, '')}
        <label for="c-${d}-food">Food</label>${cell(t, d, 'food', r.food, '').replace(/<label[^>]*>.*?<\/label>/, '')}
        <label for="c-${d}-cost">Cost (AUD)</label>${cell(t, d, 'cost', r.cost).replace(/<label[^>]*>.*?<\/label>/, '')}
        <label for="c-${d}-notes">Notes</label>${cell(t, d, 'notes', r.notes, '').replace(/<label[^>]*>.*?<\/label>/, '')}
      </div></div>`; }).join('') + `<p class="note">Day-by-day costs: <b>${money(total)}</b>. They’re added to the budget.</p>` + setAside;
  }
  return dl + `<div class="tw"><table class="days"><thead><tr><th scope="col" style="width:8%">DATE</th><th scope="col" style="width:4%">DAY</th><th scope="col" style="width:13%">WHERE WE’LL BE</th><th scope="col" style="width:13%">TRAVEL</th><th scope="col" style="width:13%">STAY</th><th scope="col" style="width:19%">WHAT WE’RE DOING</th><th scope="col" style="width:11%">FOOD</th><th scope="col" style="width:6%;text-align:right">COST</th><th scope="col" style="width:13%">NOTES</th></tr></thead><tbody>
    ${days.map((d, i) => { const r = D.days[t.id + '_' + d] || {}, stay = staysOn(t, d)[0], wk = i && parseD(d).getDay() === 1;
      return `<tr class="${wk ? 'wk' : ''}"><td class="dd">${dm(d)}</td><td class="dw">${short(d)}</td><td>${cell(t, d, 'where', r.where, stay ? stay.place || '' : '')}</td><td>${cell(t, d, 'travel', r.travel)}</td><td class="stay">${stayCell(t, d)}</td>
        <td>${cell(t, d, 'doing', r.doing)}</td><td>${cell(t, d, 'food', r.food)}</td><td>${cell(t, d, 'cost', r.cost)}</td><td>${cell(t, d, 'notes', r.notes)}</td></tr>`; }).join('')}
    </tbody><tfoot><tr><td>Total</td><td><br></td><td>${places.length} place${places.length === 1 ? '' : 's'}</td><td><br></td><td>${(n => n + (n === 1 ? ' stay' : ' stays'))(ofTrip(D.bookings, t.id).filter(b => b.kind === 'stay').length)}</td><td><br></td><td><br></td><td class="r num">${money(total)}</td><td style="font-weight:500;font-size:13px">Budget: ${money(budget(t).planned)}</td></tr></tfoot></table></div>
    <p class="note">Click any box to type. “Where we’ll be” suggests places you’ve used. Stays come from the Bookings tab, so add each Airbnb once and it shows on every night.</p>${setAside}`;
}

/* ---------- Budget ---------- */
function budgetTab(t){
  const bud = budget(t), byCat = CATS.map(([k, l, e]) => ({k, l, e, rows:bud.rows.filter(r => r.cat === k)})).filter(c => c.rows.length);
  const costs = ofTrip(D.costs, t.id).sort((a, b) => (a.at || 0) - (b.at || 0));
  const have = new Set(costs.map(c => c.name));
  return `<div class="card butter"><p class="mono">Planned so far</p><p class="money" style="font-size:40px">${money(bud.planned)}</p>
      <p style="margin:0 0 10px">${money(bud.paid)} paid · ${money(bud.planned - bud.paid)} still to pay${bud.toPrice ? ` · <b>${bud.toPrice} to price</b>` : ''} · in AUD${t.cur2 ? ` (1 ${esc(t.cur2)} = $${rateOf(t) ? rateOf(t).toFixed(3) : '?'} AUD)` : ''}</p>
      <div class="bar"><i style="width:${bud.planned ? Math.min(100, bud.paid / bud.planned * 100) : 0}%"></i></div></div>
    ${byCat.length ? `<div class="card">${byCat.map(c => { const tot = c.rows.reduce((s, r) => s + r.amount, 0), pd = c.rows.reduce((s, r) => s + r.paid, 0);
        return `<div class="row"><span aria-hidden="true">${c.e}</span><span class="grow"><b>${esc(c.l)}</b><span class="s">${c.rows.map(r => esc(r.name)).join(', ')}</span></span><span class="r"><b class="num">${money(tot)}</b><span class="s">${money(pd)} paid</span></span></div>`; }).join('')}</div>` : ''}
    <h2 class="mono" style="margin:20px 0 8px">Other costs</h2>
    <p class="note" style="margin-top:0">Things that aren’t bookings: insurance, groceries, spending money and so on. Bookings and day-by-day costs are added automatically.</p>
    <div class="card" style="padding:4px 12px">${costs.length ? costs.map(c => `<div class="row" style="flex-wrap:wrap">
        <label class="sr" for="cn-${esc(c.id)}">Cost name</label><input class="c" id="cn-${esc(c.id)}" data-cost="${esc(c.id)}" data-f="name" value="${esc(c.name)}" style="flex:2 1 180px;font-weight:700">
        <label class="sr" for="cc-${esc(c.id)}">Group</label><select class="c" id="cc-${esc(c.id)}" data-cost="${esc(c.id)}" data-f="cat" style="flex:1 1 140px">${CATS.map(([k, l]) => `<option value="${k}" ${k === c.cat ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        <label class="sr" for="ca-${esc(c.id)}">Amount</label><input class="c n" id="ca-${esc(c.id)}" inputmode="decimal" data-cost="${esc(c.id)}" data-f="amount" value="${num(c.amount) ? esc(c.amount) : ''}" placeholder="to price" style="flex:0 1 100px">
        ${t.cur2 ? `<label class="sr" for="cu-${esc(c.id)}">Currency</label><select class="c" id="cu-${esc(c.id)}" data-cost="${esc(c.id)}" data-f="cur" style="flex:0 0 80px">${curOpts(t, c.cur)}</select>` : ''}
        <label style="display:flex;gap:6px;align-items:center;font-size:13px;font-weight:700"><input type="checkbox" class="chk" data-costpaid="${esc(c.id)}" ${c.paid ? 'checked' : ''}> Paid</label>
        <button class="x" type="button" data-del="trip_costs|${esc(c.id)}" aria-label="Remove ${esc(c.name)}" style="width:36px;height:36px;font-size:16px">×</button></div>`).join('') : '<p class="empty">No other costs yet.</p>'}
      <form class="addrow" data-addcost="1" style="padding:8px 0"><label class="sr" for="newCost">New cost</label><input class="f" id="newCost" name="text" placeholder="Add a cost, e.g. Travel insurance" autocomplete="off"><button class="btn sm" type="submit">Add</button></form></div>
    ${SUGGEST.filter(([n]) => !have.has(n)).length ? `<p class="mono" style="margin:4px 0 8px">Quick add</p><div class="chips">${SUGGEST.filter(([n]) => !have.has(n)).map(([n, c]) => `<button class="chip" type="button" data-suggest="${esc(n)}|${c}">+ ${esc(n)}</button>`).join('')}</div>` : ''}`;
}

/* ---------- Bookings ---------- */
function bookingsTab(t){
  const bs = ofTrip(D.bookings, t.id), cr = ofTrip(D.credits, t.id);
  const status = b => b.status === 'paid' ? '<span class="tag ok">Paid</span>' : b.status === 'booked' ? `<span class="tag mid">Booked${num(b.paid) ? ' · ' + money(aud(b.paid, b.cur, t)) + ' paid' : ''}</span>` : b.status === 'cancelled' ? '<span class="tag">Cancelled</span>' : '<span class="tag">Not booked</span>';
  const card = b => { const k = kindOf(b.kind), dates = b.kind === 'stay' && b.from && b.to ? `${nice(b.from)} – ${nice(b.to)} · ${daysBetween(b.from, b.to)} nights` : b.from ? nice(b.from) + (b.time ? ' · ' + b.time : '') : '';
    return `<div class="card" style="display:flex;gap:12px;align-items:flex-start"><span class="av" style="width:44px;height:44px;border-radius:14px;background:var(--${{stay:'blush',flight:'sky',car:'butter',activity:'olive'}[b.kind] || 'lilac'});flex:none" aria-hidden="true">${k[2]}</span>
      <div class="grow"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b style="font-size:15px">${esc(b.name || k[1])}</b><b class="num">${num(b.cost) ? money(aud(b.cost, b.cur, t)) + (b.cur && b.cur !== 'AUD' ? ` <span class="s" style="display:inline">(${esc(b.cur)} ${num(b.cost).toLocaleString('en-AU')})</span>` : '') : '<span class="s" style="display:inline">no price yet</span>'}</b></div>
        <span class="s">${esc([dates, b.place, b.ref ? 'Ref ' + b.ref : ''].filter(Boolean).join(' · '))}</span>
        <div class="chips" style="margin-top:6px">${status(b)}${b.cancelBy ? `<span class="tag ${b.cancelBy < addDays(TODAY(), 14) && b.cancelBy >= TODAY() ? 'warn' : ''}">Free cancel until ${dm(b.cancelBy)}</span>` : ''}${b.payBy && b.status !== 'paid' ? `<span class="tag ${b.payBy < addDays(TODAY(), 14) ? 'warn' : 'mid'}">Pay ${esc(b.payNote || 'the rest')} by ${dm(b.payBy)}</span>` : ''}</div>
        ${b.notes ? `<p class="note" style="margin:6px 0 0">${esc(b.notes)}</p>` : ''}
        <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:4px">${b.link ? `<a class="link" href="${esc(b.link)}" target="_blank" rel="noopener">Open link ↗</a>` : ''}<button class="link" type="button" data-book="${esc(b.id)}">Edit</button></div></div></div>`; };
  const groups = KINDS.map(k => ({k, list:bs.filter(b => (b.kind || 'other') === k[0]).sort((a, b) => (a.from || '') < (b.from || '') ? -1 : 1)}));
  return `<div class="chips" style="margin-bottom:14px">${KINDS.map(k => `<button class="chip" type="button" data-newbook="${k[0]}|"><span aria-hidden="true">${k[2]}</span> + ${esc(k[1])}</button>`).join('')}</div>
    ${bs.length ? groups.filter(g => g.list.length).map(g => `<h2 class="mono" style="margin:16px 0 8px">${({stay:'Stays', flight:'Flights', car:'Car & transport', activity:'Activities & tickets', other:'Other'})[g.k[0]]} · ${g.list.length}</h2>${g.list.map(card).join('')}`).join('') : '<div class="card butter"><b>Nothing booked yet.</b><p class="note" style="margin:4px 0 0">Add stays (paste the Airbnb link), flights, the hire car and activities. Add cancel-by and pay-by dates and they show in Coming up.</p></div>'}
    <h2 class="mono" style="margin:24px 0 8px">Credits &amp; refunds</h2>
    <div class="card" style="padding:4px 12px">${cr.length ? cr.map(c => `<div class="row" style="flex-wrap:wrap"><span class="grow" style="min-width:180px"><b>${esc(c.what)}</b><span class="s">${esc([c.ref ? 'Ref ' + c.ref : '', c.validUntil ? 'Valid until ' + nice(c.validUntil, 1) : '', c.note].filter(Boolean).join(' · '))}</span></span>
        <span class="r"><b class="num">${money(num(c.credit) - num(c.used))} left</b><span class="s">${money(c.credit)} credit · ${money(c.used)} used</span></span><button class="link" type="button" data-credit="${esc(c.id)}">Edit</button></div>`).join('') : '<p class="note">Flight credits, vouchers and refunds you’re waiting on, with the amount used, valid-until date and reference number.</p>'}
      <button class="btn soft sm" type="button" data-credit="" style="margin:8px 0">+ Add a credit or refund</button></div>`;
}

/* ---------- Lists ---------- */
function listsTab(t){
  const L = route.list, items = ofTrip(D.items, t.id).filter(i => i.list === L).sort((a, b) => (a.done - b.done) || ((a.at || 0) - (b.at || 0)));
  const row = i => `<div class="row ${i.done ? 'done' : ''}"><input type="checkbox" class="chk" id="it-${esc(i.id)}" data-tick="${esc(i.id)}" ${i.done ? 'checked' : ''}>
      <label class="grow" for="it-${esc(i.id)}"><b style="font-weight:500">${esc(i.text)}</b>${i.due ? `<span class="s">By ${nice(i.due)}</span>` : ''}${i.sent ? '<span class="s">Sent to Our List ✓</span>' : ''}</label>
      ${L === 'buy' && !i.done ? `<button class="btn soft sm" type="button" data-tolist="${esc(i.id)}">→ Our List</button>` : ''}
      <button class="x" type="button" data-del="trip_items|${esc(i.id)}" aria-label="Remove ${esc(i.text)}" style="width:36px;height:36px;font-size:16px">×</button></div>`;
  const addForm = (extra, ph) => `<form class="addrow" data-add="${L}"${extra}><label class="sr" for="add-${L}${extra ? '-' + esc(extra.match(/"(.*)"/)[1]) : ''}">Add</label><input class="f" id="add-${L}${extra ? '-' + esc(extra.match(/"(.*)"/)[1]) : ''}" name="text" placeholder="${ph}" autocomplete="off">${L === 'todo' ? `<label class="sr" for="due-todo">Due by</label><input class="f" type="date" id="due-todo" name="due" style="flex:0 0 160px">` : ''}<button class="btn sm" type="submit">Add</button></form>`;
  let body;
  if(L === 'pack'){
    body = `<div class="ppl">${PEOPLE.map(p => { const mine = items.filter(i => (i.who || 'Everyone') === p), done = mine.filter(i => i.done).length;
      return `<div class="card ${PCOL[p]}" style="padding:10px 14px"><div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:16px">${p}</b><span class="s">${mine.length ? `${done} of ${mine.length} packed` : ''}</span></div>
        <div style="background:#fff;border-radius:12px;padding:0 10px;margin-top:6px">${mine.map(row).join('') || '<p class="note" style="margin:0;padding:8px 0">Nothing yet.</p>'}</div>${addForm(` data-who="${p}"`, 'Add an item')}</div>`; }).join('')}</div>
      ${D.trips.length > 1 ? `<button class="btn soft sm" type="button" data-copypack="1">Copy a packing list from another trip</button>` : ''}`;
  } else {
    body = `<div class="card" style="padding:4px 14px">${items.map(row).join('') || `<p class="empty">${{todo:'Things to book and get done, with a due date if there is one.', buy:'Things to buy before you go. Send them to Our List when you’re ready.', remember:'Anything you don’t want to forget: passports, pet sitter, mail…'}[L]}</p>`}
      ${addForm('', {todo:'e.g. Book travel insurance', buy:'e.g. Warm layers for the kids', remember:'e.g. Ask about the dog sitter'}[L])}</div>`;
  }
  return `<div class="chips" style="margin-bottom:14px" role="tablist" aria-label="Lists">${LISTS.map(([k, l, e]) => { const n = ofTrip(D.items, t.id).filter(i => i.list === k && !i.done).length;
      return `<button class="chip" type="button" role="tab" aria-pressed="${L === k}" aria-selected="${L === k}" data-list="${k}"><span aria-hidden="true">${e}</span> ${l}${n ? ` · ${n}` : ''}</button>`; }).join('')}</div>${body}`;
}

/* ---------- Sheets ---------- */
let sheetCleanup = null;
function openSheet(title, html, onMount){
  $('#sheetTitle').textContent = title; $('#sheetBody').innerHTML = html; $('#sheet').hidden = false;
  const first = $('#sheetBody').querySelector('input,select,textarea,button'); if(first && !narrow) first.focus();
  if(onMount) sheetCleanup = onMount($('#sheetBody')) || null;
}
function closeSheet(){ $('#sheet').hidden = true; $('#sheetBody').innerHTML = ''; if(sheetCleanup) sheetCleanup(); sheetCleanup = null; if(pendingRender) render(); }
$('#sheet').addEventListener('click', e => { if(e.target.id === 'sheet' || e.target.closest('[data-close]')) closeSheet(); });
document.addEventListener('keydown', e => { if(e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

/* A two-month range calendar: tap a start day, then an end day */
function calendar(st){
  const months = [0, 1].map(k => { const d = new Date(st.y, st.m + k, 1); return [d.getFullYear(), d.getMonth()]; });
  const end = st.b || st.a, holDay = s => SA_HOLS.some(([a, b]) => s >= a && s <= b);
  return `<div class="calnav"><button class="btn soft sm" type="button" data-calmove="-1" aria-label="Earlier months">‹</button><span class="s">${st.a ? (st.b ? `${nice(st.a, 1)} – ${nice(st.b, 1)} · ${range(st.a, st.b).length} days` : `From ${nice(st.a, 1)}: now tap the last day`) : 'Tap the first day'}</span><button class="btn soft sm" type="button" data-calmove="1" aria-label="Later months">›</button></div>
    <div class="cal">${months.map(([y, m]) => { const lead = (new Date(y, m, 1).getDay() + 6) % 7, dim = new Date(y, m + 1, 0).getDate();
      let cells = ''; for(let i = 0; i < lead; i++) cells += '<span></span>';
      for(let n = 1; n <= dim; n++){ const s = F.isoDate(new Date(y, m, n)), cls = [st.a && s >= st.a && end && s <= end ? 'in' : '', s === st.a || s === end ? 'edge' : '', holDay(s) ? 'hol' : ''].join(' ');
        cells += `<button type="button" class="${cls}" data-cd="${s}" aria-label="${nice(s, 1)}${holDay(s) ? ', school holidays' : ''}" aria-pressed="${s === st.a || s === end}">${n}</button>`; }
      return `<div><p class="mh">${F.MONTHS[m]} ${y}</p><div class="wkh"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div><div class="mg">${cells}</div></div>`; }).join('')}</div>
    <p class="note" style="margin:6px 0 0">Underlined days are SA government school holidays. Check your school’s dates too.</p>`;
}
function wireCalendar(body, st, onChange){
  const draw = () => { body.querySelector('#calBox').innerHTML = calendar(st); onChange && onChange(); };
  body.querySelector('#calBox').addEventListener('click', e => {
    const mv = e.target.closest('[data-calmove]'); if(mv){ const d = new Date(st.y, st.m + num(mv.dataset.calmove), 1); st.y = d.getFullYear(); st.m = d.getMonth(); return draw(); }
    const c = e.target.closest('[data-cd]'); if(!c) return; const s = c.dataset.cd;
    if(!st.a || st.b){ st.a = s; st.b = null; } else if(s < st.a){ st.b = st.a; st.a = s; } else st.b = s;
    draw();
  });
  draw();
  return st;
}
const calStart = a => { const d = a ? parseD(a) : new Date(); return {y:d.getFullYear(), m:d.getMonth()}; };

function newTripSheet(){
  const st = {a:null, b:null, ...calStart()};
  const others = D.trips.slice().sort((a, b) => (a.from || '') < (b.from || '') ? 1 : -1);
  openSheet('Plan a new getaway', `<label class="l" for="tn">Name</label><input class="f" id="tn" placeholder="e.g. New Zealand" autocomplete="off">
    <label class="l" for="tp">Places (optional)</label><input class="f" id="tp" placeholder="e.g. Christchurch, Wanaka, Queenstown" autocomplete="off">
    <span class="l">Dates</span><div class="chips" style="margin-bottom:8px">${SA_HOLS.filter(h => h[1] >= TODAY()).map(h => `<button class="chip" type="button" data-hol="${h[0]}|${h[1]}">SA school holidays: ${h[2]}</button>`).join('')}</div>
    <div id="calBox"></div>
    ${others.length ? `<label class="l" for="tcopy">Start with lists from</label><select class="f" id="tcopy"><option value="">Nothing: a blank getaway</option>${others.map(o => `<option value="${esc(o.id)}">${esc(o.name)}${o.from ? ' · ' + nice(o.from, 1) : ''}</option>`).join('')}</select><p class="note">Copies packing, to-do and to-buy lists (unticked) and the other-cost names, without amounts.</p>` : ''}
    <button class="btn wide" type="button" id="tgo">Make the days</button>`, body => {
    const upd = () => { body.querySelector('#tgo').textContent = st.a && st.b ? `Make ${range(st.a, st.b).length} days` : st.a ? 'Pick the last day' : 'Make the getaway (dates later)'; };
    wireCalendar(body, st, upd);
    body.querySelectorAll('[data-hol]').forEach(b => b.onclick = () => { const [a, c] = b.dataset.hol.split('|'); st.a = a; st.b = c; Object.assign(st, calStart(a)); body.querySelector('#calBox').innerHTML = calendar(st); upd(); });
    body.querySelector('#tgo').onclick = async () => {
      const name = body.querySelector('#tn').value.trim(); if(!name){ body.querySelector('#tn').focus(); return toast('Give it a name first'); }
      if(st.a && !st.b) st.b = st.a;
      const id = F.uid('t'), places = body.querySelector('#tp').value.split(',').map(s => s.trim()).filter(Boolean);
      const t = {id, name, from:st.a || '', to:st.b || '', places, cur2:'', rate:0, colour:TRIP_BG[D.trips.length % TRIP_BG.length], createdAt:Date.now(), by:me};
      await put('trip_trips', t); logIt(id, `started planning ${name}`);
      const cp = body.querySelector('#tcopy') && body.querySelector('#tcopy').value;
      if(cp){ ofTrip(D.items, cp).filter(i => ['pack','todo','buy'].includes(i.list)).forEach(i => put('trip_items', {...i, id:F.uid('i'), trip:id, done:false, due:'', at:Date.now()}));
        ofTrip(D.costs, cp).forEach(c => put('trip_costs', {id:F.uid('c'), trip:id, name:c.name, cat:c.cat, amount:'', cur:'AUD', paid:false, at:Date.now()})); }
      closeSheet(); go(id, 'days'); toast(`${name} is ready ✈️`);
    };
  });
}

function datesSheet(t){
  const st = {a:t.from || null, b:t.to || null, ...calStart(t.from)};
  openSheet('Trip dates', `<div class="chips" style="margin-bottom:8px">${SA_HOLS.filter(h => h[1] >= TODAY()).map(h => `<button class="chip" type="button" data-hol="${h[0]}|${h[1]}">SA school holidays: ${h[2]}</button>`).join('')}</div>
    <div id="calBox"></div><p class="note">Days you add get new rows. Days you take off keep their plans in “Set aside”, so nothing is lost.</p><button class="btn wide" type="button" id="dgo">Save dates</button>`, body => {
    wireCalendar(body, st);
    body.querySelectorAll('[data-hol]').forEach(b => b.onclick = () => { const [a, c] = b.dataset.hol.split('|'); st.a = a; st.b = c; Object.assign(st, calStart(a)); body.querySelector('#calBox').innerHTML = calendar(st); });
    body.querySelector('#dgo').onclick = () => { if(!st.a) return toast('Tap the first day'); const b = st.b || st.a;
      patch('trip_trips', t.id, {from:st.a, to:b}); logIt(t.id, `set the dates to ${dm(st.a)} – ${dm(b)}`); closeSheet(); toast('Dates saved ✓'); };
  });
}

function tripSettings(t){
  openSheet('Trip settings', `<label class="l" for="sn">Name</label><input class="f" id="sn" value="${esc(t.name)}">
    <label class="l" for="sp">Places (for the “Where we’ll be” suggestions)</label><input class="f" id="sp" value="${esc((t.places || []).join(', '))}" placeholder="e.g. Christchurch, Twizel, Wanaka">
    <div class="grid2"><div><label class="l" for="sc">Second currency (optional)</label><input class="f" id="sc" value="${esc(t.cur2 || '')}" placeholder="e.g. NZD" maxlength="3" style="text-transform:uppercase"></div>
    <div><label class="l" for="sr">1 of it = how many AUD?</label><div style="display:flex;gap:8px"><input class="f" id="sr" inputmode="decimal" value="${rateOf(t) || ''}" placeholder="e.g. 0.91"><button class="btn soft sm" type="button" id="rateGet">Today’s rate</button></div></div></div>
    <p class="note">Costs in the second currency are shown in AUD using this rate. Update it closer to the trip.</p>
    <span class="l">Card colour</span><div class="chips">${TRIP_BG.map(c => `<button class="chip" type="button" data-col="${c}" aria-pressed="${(t.colour || 'sky') === c}" style="background:var(--${c})">${c}</button>`).join('')}</div>
    <button class="btn wide" type="button" id="sgo">Save</button>
    <button class="btn soft wide" type="button" id="sdel" style="color:#A3322A">Delete this getaway</button>`, body => {
    let col = t.colour || 'sky';
    body.querySelectorAll('[data-col]').forEach(b => b.onclick = () => { col = b.dataset.col; body.querySelectorAll('[data-col]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
    body.querySelector('#rateGet').onclick = async () => { const c = body.querySelector('#sc').value.trim().toUpperCase(); if(!c) return toast('Type the currency first, e.g. NZD');
      try{ const j = await (await fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(c)}&to=AUD`)).json(); const r = j && j.rates && j.rates.AUD;
        if(r){ body.querySelector('#sr').value = r; toast(`1 ${c} = $${r} AUD today`); } else toast('Couldn’t find that currency'); }catch(e){ toast('Couldn’t get the rate just now. Type it in instead.'); } };
    body.querySelector('#sgo').onclick = () => { const name = body.querySelector('#sn').value.trim() || t.name;
      patch('trip_trips', t.id, {name, places:body.querySelector('#sp').value.split(',').map(s => s.trim()).filter(Boolean), cur2:body.querySelector('#sc').value.trim().toUpperCase(), rate:num(body.querySelector('#sr').value), colour:col});
      logIt(t.id, 'updated the trip settings'); closeSheet(); toast('Saved ✓'); };
    body.querySelector('#sdel').onclick = () => confirmSheet(`Delete ${t.name}?`, 'This deletes the days, bookings, budget and lists for both of you. It can’t be undone.', 'Delete it', async () => {
      const all = [['trip_days', Object.values(D.days).filter(x => x.trip === t.id)], ['trip_bookings', ofTrip(D.bookings, t.id)], ['trip_costs', ofTrip(D.costs, t.id)], ['trip_items', ofTrip(D.items, t.id)], ['trip_credits', ofTrip(D.credits, t.id)], ['trip_log', ofTrip(D.log, t.id)]];
      for(const [c, rows] of all) rows.forEach(r => del(c, r.id)); await del('trip_trips', t.id); go(null); toast('Deleted'); });
  });
}
function confirmSheet(title, text, yes, onYes){
  openSheet(title, `<p>${esc(text)}</p><button class="btn wide" type="button" id="cy" style="background:#A3322A">${esc(yes)}</button><button class="btn soft wide" type="button" data-close>Cancel</button>`, body => { body.querySelector('#cy').onclick = () => { closeSheet(); onYes(); }; });
}

function bookingSheet(t, b){
  const isNew = !b.id; b = {kind:'stay', status:'idea', cur:'AUD', ...b};
  const k = kindOf(b.kind);
  openSheet(isNew ? `Add a ${k[1].toLowerCase()}` : `Edit ${b.name || k[1].toLowerCase()}`, `
    <span class="l">Type</span><div class="chips">${KINDS.map(x => `<button class="chip" type="button" data-kind="${x[0]}" aria-pressed="${x[0] === b.kind}"><span aria-hidden="true">${x[2]}</span> ${esc(x[1])}</button>`).join('')}</div>
    <label class="l" for="bn">Name</label><input class="f" id="bn" value="${esc(b.name || '')}" placeholder="${b.kind === 'stay' ? 'e.g. Wanaka Airbnb' : b.kind === 'flight' ? 'e.g. Adelaide → Christchurch' : 'Name'}">
    <label class="l" for="bl">Link (Airbnb, booking page…)</label><input class="f" id="bl" type="url" value="${esc(b.link || '')}" placeholder="Paste the link">
    <div class="grid2"><div><label class="l" for="bf" id="bfl">${b.kind === 'stay' ? 'Check in' : 'Date'}</label><input class="f" id="bf" type="date" value="${esc(b.from || '')}"></div>
      <div><label class="l" for="bt" id="btl">${b.kind === 'stay' ? 'Check out' : 'Time (optional)'}</label>${b.kind === 'stay' ? `<input class="f" id="bt" type="date" value="${esc(b.to || '')}">` : `<input class="f" id="bt" value="${esc(b.time || '')}" placeholder="e.g. 6:05 am">`}</div></div>
    ${b.kind === 'stay' ? `<label class="l" for="bp">Place (fills “Where we’ll be”)</label><input class="f" id="bp" value="${esc(b.place || '')}" placeholder="e.g. Wanaka">` : ''}
    <div class="grid2"><div><label class="l" for="bc">Total cost</label><div style="display:flex;gap:8px"><input class="f" id="bc" inputmode="decimal" value="${num(b.cost) ? esc(b.cost) : ''}" placeholder="0">${t.cur2 ? `<select class="f" id="bcu" style="width:90px">${curOpts(t, b.cur)}</select>` : ''}</div></div>
      <div><label class="l" for="bpd">Paid so far</label><input class="f" id="bpd" inputmode="decimal" value="${num(b.paid) ? esc(b.paid) : ''}" placeholder="0"></div></div>
    <span class="l">Status</span><div class="chips">${[['idea','Not booked'],['booked','Booked'],['paid','Paid in full'],['cancelled','Cancelled']].map(([v, l]) => `<button class="chip" type="button" data-st="${v}" aria-pressed="${b.status === v}">${l}</button>`).join('')}</div>
    <div class="grid2"><div><label class="l" for="bcb">Free cancellation until</label><input class="f" id="bcb" type="date" value="${esc(b.cancelBy || '')}"></div>
      <div><label class="l" for="bpb">Pay the rest by</label><input class="f" id="bpb" type="date" value="${esc(b.payBy || '')}"></div></div>
    <label class="l" for="bpn">What’s due then (optional)</label><input class="f" id="bpn" value="${esc(b.payNote || '')}" placeholder="e.g. the second half">
    <label class="l" for="br">Reference number</label><input class="f" id="br" value="${esc(b.ref || '')}">
    <label class="l" for="bno">Notes</label><textarea class="f" id="bno">${esc(b.notes || '')}</textarea>
    <button class="btn wide" type="button" id="bgo">${isNew ? 'Add' : 'Save'}</button>${isNew ? '' : '<button class="btn soft wide" type="button" id="bdel">Delete</button>'}`, body => {
    let kind = b.kind, status = b.status;
    body.querySelectorAll('[data-kind]').forEach(x => x.onclick = () => { const vals = collect(); bookingSheet(t, {...b, ...vals, kind:x.dataset.kind}); });
    body.querySelectorAll('[data-st]').forEach(x => x.onclick = () => { status = x.dataset.st; body.querySelectorAll('[data-st]').forEach(y => y.setAttribute('aria-pressed', String(y === x))); });
    const v = id => (body.querySelector(id) || {}).value || '';
    const collect = () => ({name:v('#bn').trim(), link:v('#bl').trim(), from:v('#bf'), ...(kind === 'stay' ? {to:v('#bt'), place:v('#bp').trim()} : {time:v('#bt').trim(), to:''}),
      cost:v('#bc'), cur:v('#bcu') || 'AUD', paid:v('#bpd'), status, cancelBy:v('#bcb'), payBy:v('#bpb'), payNote:v('#bpn').trim(), ref:v('#br').trim(), notes:v('#bno').trim()});
    body.querySelector('#bgo').onclick = () => { const vals = collect();
      if(kind === 'stay' && vals.from && vals.to && vals.to <= vals.from) return toast('Check out needs to be after check in');
      if(vals.link && !/^https?:\/\//i.test(vals.link)) vals.link = 'https://' + vals.link;
      const id = b.id || F.uid('b'); put('trip_bookings', {...b, ...vals, id, kind, trip:t.id, at:b.at || Date.now()});
      if(kind === 'stay' && vals.place && !(t.places || []).includes(vals.place)) patch('trip_trips', t.id, {places:[...(t.places || []), vals.place]});
      logIt(t.id, `${isNew ? 'added' : 'updated'} ${vals.name || kindOf(kind)[1].toLowerCase()}${!isNew && status !== b.status ? ` (${{idea:'not booked', booked:'booked', paid:'paid', cancelled:'cancelled'}[status]})` : ''}`);
      closeSheet(); toast(isNew ? 'Added ✓' : 'Saved ✓'); };
    const d = body.querySelector('#bdel'); if(d) d.onclick = () => confirmSheet(`Delete ${b.name || 'this booking'}?`, 'It comes off the budget and the day-by-day plan.', 'Delete', () => { del('trip_bookings', b.id); logIt(t.id, `deleted ${b.name || 'a booking'}`); });
  });
}

function creditSheet(t, c){
  const isNew = !c.id;
  openSheet(isNew ? 'Add a credit or refund' : 'Edit credit', `<label class="l" for="cw">What</label><input class="f" id="cw" value="${esc(c.what || '')}" placeholder="e.g. Qantas flight credit">
    <div class="grid2"><div><label class="l" for="ca">Credit amount</label><input class="f" id="ca" inputmode="decimal" value="${num(c.credit) ? esc(c.credit) : ''}"></div><div><label class="l" for="cu">Amount used</label><input class="f" id="cu" inputmode="decimal" value="${num(c.used) ? esc(c.used) : ''}"></div></div>
    <div class="grid2"><div><label class="l" for="cv">Valid until</label><input class="f" id="cv" type="date" value="${esc(c.validUntil || '')}"></div><div><label class="l" for="crf">Reference number</label><input class="f" id="crf" value="${esc(c.ref || '')}"></div></div>
    <label class="l" for="cno">Notes</label><textarea class="f" id="cno">${esc(c.note || '')}</textarea>
    <button class="btn wide" type="button" id="cgo">${isNew ? 'Add' : 'Save'}</button>${isNew ? '' : '<button class="btn soft wide" type="button" id="cdel">Delete</button>'}`, body => {
    const v = id => body.querySelector(id).value;
    body.querySelector('#cgo').onclick = () => { const what = v('#cw').trim(); if(!what) return toast('What is the credit for?');
      put('trip_credits', {...c, id:c.id || F.uid('r'), trip:t.id, what, credit:v('#ca'), used:v('#cu'), validUntil:v('#cv'), ref:v('#crf').trim(), note:v('#cno').trim()});
      logIt(t.id, `${isNew ? 'added' : 'updated'} a credit: ${what}`); closeSheet(); };
    const d = body.querySelector('#cdel'); if(d) d.onclick = () => { del('trip_credits', c.id); closeSheet(); };
  });
}

function toOurList(t, it){
  const L = [['groceries','🥦 Groceries'],['home','🏠 Home'],['kids','🧸 Kids'],['clothes','👕 Clothes']];
  openSheet('Send to Our List', `<p class="note" style="margin-top:0">“${esc(it.text)}” goes on this list in Our List:</p><div class="chips">${L.map(([k, l]) => `<button class="chip" type="button" data-ol="${k}">${l}</button>`).join('')}</div>`, body => {
    body.querySelectorAll('[data-ol]').forEach(b => b.onclick = () => {
      put('shop_items', {id:F.uid('i'), text:it.text, qty:'', list:b.dataset.ol, aisle:'Other', done:false, need:'now', at:Date.now(), by:me, note:`For ${t.name}`});
      patch('trip_items', it.id, {sent:b.dataset.ol, done:true}); closeSheet(); toast('Added to Our List ✓'); });
  });
}

function copyPackSheet(t){
  const others = D.trips.filter(o => o.id !== t.id && ofTrip(D.items, o.id).some(i => i.list === 'pack'));
  if(!others.length) return toast('No other trip has a packing list yet');
  openSheet('Copy a packing list', `<p class="note" style="margin-top:0">Adds every item (unticked) for each person. Items already on this list are skipped.</p><div class="chips">${others.map(o => `<button class="chip" type="button" data-cp="${esc(o.id)}">${esc(o.name)}</button>`).join('')}</div>`, body => {
    body.querySelectorAll('[data-cp]').forEach(b => b.onclick = () => {
      const have = new Set(ofTrip(D.items, t.id).filter(i => i.list === 'pack').map(i => (i.who || 'Everyone') + '|' + i.text.toLowerCase()));
      const add = ofTrip(D.items, b.dataset.cp).filter(i => i.list === 'pack' && !have.has((i.who || 'Everyone') + '|' + i.text.toLowerCase()));
      add.forEach(i => put('trip_items', {...i, id:F.uid('i'), trip:t.id, done:false, at:Date.now()}));
      logIt(t.id, `copied ${add.length} packing items`); closeSheet(); toast(`${add.length} items added`); });
  });
}

/* ---------- Toast ---------- */
let toastT = null;
function toast(msg){ const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 2600); }

/* ---------- Events ---------- */
document.addEventListener('click', e => {
  const t = e.target.closest('button,a'); if(!t || t.closest('#sheet') && !t.matches('[data-close]')) return;
  const d = t.dataset, trip = route.trip && tripById(route.trip);
  if(t.id === 'newTrip') return newTripSheet();
  if(t.id === 'out'){ F.logOut(); return; }
  if(d.stylePick){ F.saveStyle(user && user.email, d.stylePick); return render(); }
  if(d.tab && trip){ return go(trip.id, d.tab); }
  if(d.dates){ const tt = tripById(d.dates); if(tt) datesSheet(tt); return; }
  if(d.tset){ const tt = tripById(d.tset); if(tt) tripSettings(tt); return; }
  if(d.list){ route.list = d.list; return render(); }
  if(!trip) return;
  if(d.newbook != null){ const [kind, date] = d.newbook.split('|'); return bookingSheet(trip, {kind, from:date || '', to:date ? addDays(date, 1) : ''}); }
  if(d.book){ const b = D.bookings.find(x => x.id === d.book); if(b) bookingSheet(trip, b); return; }
  if(d.credit != null){ return creditSheet(trip, D.credits.find(x => x.id === d.credit) || {}); }
  if(d.tolist){ const it = D.items.find(x => x.id === d.tolist); if(it) toOurList(trip, it); return; }
  if(d.copypack) return copyPackSheet(trip);
  if(d.suggest){ const [name, cat] = d.suggest.split('|'); put('trip_costs', {id:F.uid('c'), trip:trip.id, name, cat, amount:'', cur:'AUD', paid:false, at:Date.now()}); logIt(trip.id, `added ${name} to the budget`); return; }
  if(d.del){ const [c, id] = d.del.split('|'); const row = (c === 'trip_days' ? Object.values(D.days) : D[{trip_items:'items', trip_costs:'costs'}[c]] || []).find(x => x.id === id);
    del(c, id); if(row && c !== 'trip_days') logIt(trip.id, `removed ${row.text || row.name || 'an item'}`); return; }
});
document.addEventListener('change', e => {
  const el = e.target, trip = route.trip && tripById(route.trip); if(!trip || el.closest('#sheet')) return;
  if(el.dataset.day){ const d = el.dataset.day, f = el.dataset.f, id = trip.id + '_' + d, val = f === 'cost' ? (el.value.trim() ? String(num(el.value)) : '') : el.value.trim();
    const cur = D.days[id] || {}; if((cur[f] || '') === val) return;
    D.days[id] = {...cur, id, trip:trip.id, date:d, [f]:val};
    put('trip_days', D.days[id]);
    if(f === 'where' && val && !(trip.places || []).includes(val)) patch('trip_trips', trip.id, {places:[...(trip.places || []), val]});
    if(val) logIt(trip.id, `${{where:'set where you’ll be', travel:'added travel', doing:'added plans', food:'added food', cost:'added a cost', notes:'added a note'}[f]} on ${nice(d)}${f === 'cost' ? '' : ': ' + val.slice(0, 40)}`);
    return; }
  if(el.dataset.cost){ const c = D.costs.find(x => x.id === el.dataset.cost); if(!c) return; const f = el.dataset.f, val = f === 'amount' ? (el.value.trim() ? String(num(el.value)) : '') : el.value;
    patch('trip_costs', c.id, {[f]:val}); if(f === 'amount' && val) logIt(trip.id, `priced ${c.name}: ${money(aud(val, c.cur, trip))}`); return; }
  if(el.dataset.costpaid){ const c = D.costs.find(x => x.id === el.dataset.costpaid); patch('trip_costs', el.dataset.costpaid, {paid:el.checked}); if(c && el.checked) logIt(trip.id, `paid ${c.name}`); return; }
  if(el.dataset.tick){ const it = D.items.find(x => x.id === el.dataset.tick); patch('trip_items', el.dataset.tick, {done:el.checked}); if(it && el.checked && it.list === 'todo') logIt(trip.id, `ticked off ${it.text}`); return; }
  if(el.dataset.ideaday){ const it = D.items.find(x => x.id === el.dataset.ideaday), d = el.value; if(!it || !d) return;
    const id = trip.id + '_' + d, cur = D.days[id] || {}, doing = [cur.doing, it.text].filter(Boolean).join(', ');
    D.days[id] = {...cur, id, trip:trip.id, date:d, doing}; put('trip_days', D.days[id]); del('trip_items', it.id); logIt(trip.id, `added ${it.text} to ${nice(d)}`); toast(`Added to ${nice(d)} ✓`); el.blur(); return; }
});
document.addEventListener('submit', e => {
  const f = e.target, trip = route.trip && tripById(route.trip); if(!trip) return; e.preventDefault();
  const text = (f.elements.text && f.elements.text.value || '').trim(); if(!text) return;
  if(f.dataset.addcost){ put('trip_costs', {id:F.uid('c'), trip:trip.id, name:text, cat:'other', amount:'', cur:'AUD', paid:false, at:Date.now()}); logIt(trip.id, `added ${text} to the budget`); }
  else if(f.dataset.add){ const list = f.dataset.add; put('trip_items', {id:F.uid('i'), trip:trip.id, list, text, done:false, at:Date.now(), by:me, ...(f.dataset.who ? {who:f.dataset.who} : {}), ...(f.elements.due && f.elements.due.value ? {due:f.elements.due.value} : {})});
    if(list !== 'pack') logIt(trip.id, `added “${text}” to ${{todo:'to do', buy:'to buy', remember:'remember', ideas:'ideas'}[list] || 'a list'}`); }
  f.reset(); const inp = f.querySelector('input[name="text"]'); if(inp) inp.focus();
});

/* ---------- Start ---------- */
let loaded = false, renderSoon = null;
const soon = () => { clearTimeout(renderSoon); renderSoon = setTimeout(render, 40); };
function start(){
  $('#signin').onclick = () => F.signIn().catch(() => $('#gatemsg').textContent = 'Sign-in didn’t work. Please try again.');
  F.watchUser(async (u, why) => {
    user = u;
    if(!u){ $('#gate').hidden = false; $('#shell').hidden = true; if(why === 'noConfig') $('#gatemsg').textContent = 'This app isn’t connected yet.'; return; }
    me = F.DEMO ? 'You' : (String(u.displayName || u.email || 'Someone').split(/[ @]/)[0] || 'Someone');
    $('#gate').hidden = true; $('#shell').hidden = false; F.setOwner(u.email); F.loadStyle(u.email).then(render);
    readHash();
    const L = (c, k, map) => F.listen(c, rows => { D[k] = map ? map(rows) : rows; if(c === 'trip_trips') loaded = true; soon(); }, () => { if(c.startsWith('trip_')) toast('Couldn’t load your getaways. Check you’re signed in.'); });
    L('trip_trips', 'trips'); L('trip_days', 'days', rows => Object.fromEntries(rows.map(r => [r.id, r]))); L('trip_bookings', 'bookings'); L('trip_costs', 'costs');
    L('trip_items', 'items'); L('trip_credits', 'credits'); L('trip_log', 'log');
    L('budget_goals', 'goals'); L('budget_goallog', 'goallog');
    render();
  });
}
start();
