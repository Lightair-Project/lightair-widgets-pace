// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Pace's theme and its run state, shared by every widget in the pack.
// The run (clock, splits, personal best, best segments, attempts) is one small object. Each Pace
// widget keeps a copy in Lightair's storage and passes changes to the others on the same page
// engine (BroadcastChannel), so a hotkey that presses "split" on the splits also moves the
// timer, the sum of best, the attempts and the prediction. A widget on its own still works.
var Pace = (function () {
  var root = document.documentElement;
  var S = null, ready = false, subs = [], ticks = [], bc = null;
  var MINUS = '−';

  // ---- theme
  function theme(f) {
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--ah', f.accent || '#3DDC84');
    set('--be', f.behind || '#FF6B6B');
    set('--go', f.gold || '#F5C542');
    set('--po', String((+f.plateOpacity || 88) / 100));
    set('--s', String((+f.textSize || 100) / 100));
  }

  // ---- times
  function parseTime(s) {
    s = String(s == null ? '' : s).trim();
    if (!s || s === '-' || s === '—') return null;
    var parts = s.split(':');
    if (parts.length > 3) return null;
    var t = 0;
    for (var i = 0; i < parts.length; i++) {
      var v = parseFloat(parts[i]);
      if (!isFinite(v) || v < 0) return null;
      t = t * 60 + v;
    }
    return t;
  }
  function lines(text) { return String(text == null ? '' : text).split(/\r?\n/).map(function (x) { return x.trim(); }); }
  function names(text) { return lines(text).filter(function (x) { return x; }).slice(0, 40); }
  function times(text) {
    var l = lines(text);
    while (l.length && !l[l.length - 1]) l.pop();
    var t = l.map(parseTime);
    return t.some(function (x) { return x != null; }) ? t : null;
  }
  function dec() { var d = parseInt(Kit.fields().decimals, 10); return d >= 0 && d <= 3 ? d : 2; }
  // 292.1 -> "4:52.10" (cut, not rounded, as a clock shows it); 3725 -> "1:02:05.00"
  function fmt(t, d) {
    if (t == null || isNaN(t)) return '—';
    if (d == null) d = dec();
    var k = Math.pow(10, d);
    t = Math.floor(Math.abs(t) * k + 1e-6) / k;
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t - h * 3600 - m * 60;
    var ss = s.toFixed(d);
    if (s < 10) ss = '0' + ss;
    return (h ? h + ':' + (m < 10 ? '0' + m : m) : String(m)) + ':' + ss;
  }
  // a difference with its sign: "−9.05", "+1:02.30"
  function delta(t, d) {
    if (t == null || isNaN(t)) return '';
    if (d == null) d = dec();
    var a = Math.abs(t);
    return (t < 0 ? MINUS : '+') + (a < 60 ? a.toFixed(d) : fmt(a, d));
  }

  // ---- state
  function fresh() {
    return { rev: 0, meta: null, seed: {}, pb: null, bests: null, attempts: 0, finished: 0,
      run: { status: 'idle', startedAt: 0, elapsed: 0, cuts: [], prev: null } };
  }
  S = fresh();
  function post(type) {
    if (!bc) return;
    try { bc.postMessage(type === 'hello' ? { t: 'hello' } : { t: 'state', s: S }); } catch (e) {}
  }
  function changed() { subs.forEach(function (fn) { try { fn(S); } catch (e) { console.error(e); } }); }
  function commit() { S.rev++; Kit.put('pace', S); post(); changed(); }
  function adopt(s) {
    if (!s || !s.run || !(s.rev > S.rev)) return;
    S = s; Kit.put('pace', S); changed();
  }
  try {
    bc = new BroadcastChannel('lightair-pace');
    bc.onmessage = function (m) {
      var d = m.data || {};
      if (d.t === 'state') adopt(d.s);
      else if (d.t === 'hello' && S.rev > 0) post();
    };
  } catch (e) { bc = null; }

  // the Splits widget's settings are the run's definition: names, game, comparison, and the
  // typed starting times (used again whenever the typed text changes)
  function syncMeta() {
    var f = Kit.fields(), dirty = false;
    if (f.splitNames === undefined) return;
    var meta = { names: names(f.splitNames), game: String(f.game || ''), cat: String(f.category || ''), cmp: f.comparison || 'pb' };
    if (JSON.stringify(meta) !== JSON.stringify(S.meta)) { S.meta = meta; dirty = true; }
    S.seed = S.seed || {};
    if (f.pbTimes !== S.seed.pb) { S.seed.pb = f.pbTimes; S.pb = times(f.pbTimes); dirty = true; }
    if (f.bestSegments !== S.seed.bests) { S.seed.bests = f.bestSegments; S.bests = times(f.bestSegments); dirty = true; }
    if (dirty) commit();
  }

  function now() { return Date.now(); }
  function elapsed() {
    var r = S.run;
    return r.status === 'running' ? Math.max(0, now() - r.startedAt) : (r.elapsed || 0);
  }
  function nSplits() { return S.meta ? S.meta.names.length : 0; }
  function lastCut(cuts) {
    for (var i = cuts.length - 1; i >= 0; i--) if (cuts[i] != null) return cuts[i];
    return 0;
  }
  function segOf(cuts, i) {
    if (cuts[i] == null) return null;
    if (i === 0) return cuts[0];
    return cuts[i - 1] == null ? null : cuts[i] - cuts[i - 1];
  }
  function bank(r) {
    // best segments from the completed splits of this run
    var b = (S.bests || []).slice();
    r.cuts.forEach(function (c, i) {
      var s = segOf(r.cuts, i);
      if (s != null && (b[i] == null || s < b[i])) b[i] = s;
    });
    S.bests = b.some(function (x) { return x != null; }) ? b : null;
  }
  function startRun() {
    var r = S.run;
    r.status = 'running'; r.startedAt = now(); r.elapsed = 0; r.cuts = []; r.prev = null;
    if (Kit.fields().countAttempts !== false) S.attempts++;
  }
  function finishRun() {
    var r = S.run, n = nSplits();
    r.elapsed = elapsed(); r.status = 'finished';
    r.prev = { pb: S.pb, bests: S.bests, pbTotal: pbTotal() };
    S.finished++;
    bank(r);
    var complete = n > 0 && r.cuts.length >= n && r.cuts.every(function (c) { return c != null; });
    var total = r.elapsed / 1000;
    if (complete && (pbTotal() == null || total < pbTotal())) S.pb = r.cuts.slice();
  }
  function pbTotal() {
    if (!S.pb) return null;
    for (var i = S.pb.length - 1; i >= 0; i--) if (S.pb[i] != null) return S.pb[i];
    return null;
  }

  function cmd(name) {
    var r = S.run, n = nSplits(), t = now(), did = true;
    switch (name) {
      case 'split':
        if (r.status === 'idle') startRun();
        else if (r.status === 'paused') { r.status = 'running'; r.startedAt = t - r.elapsed; }
        else if (r.status === 'running') {
          r.cuts.push(elapsed() / 1000);
          if (r.cuts.length >= n) finishRun();
        } else did = false;
        break;
      case 'start':
        if (r.status === 'idle') startRun();
        else if (r.status === 'paused') { r.status = 'running'; r.startedAt = t - r.elapsed; }
        else did = false;
        break;
      case 'pause':
        if (r.status === 'running') { r.elapsed = elapsed(); r.status = 'paused'; } else did = false;
        break;
      case 'undo':
        if (r.status === 'finished') {
          if (r.prev) { S.pb = r.prev.pb; S.bests = r.prev.bests; }
          S.finished = Math.max(0, S.finished - 1);
          r.status = 'running'; r.startedAt = t - r.elapsed; r.cuts.pop(); r.prev = null;
        } else if ((r.status === 'running' || r.status === 'paused') && r.cuts.length) r.cuts.pop();
        else did = false;
        break;
      case 'skip':
        if ((r.status === 'running' || r.status === 'paused') && r.cuts.length < n - 1) r.cuts.push(null);
        else did = false;
        break;
      case 'reset':
        if (r.status === 'idle') { did = false; break; }
        if (r.status !== 'finished') bank(r);
        S.run = { status: 'idle', startedAt: 0, elapsed: 0, cuts: [], prev: null };
        break;
      case 'clearTimes':
        S.pb = times(S.seed.pb); S.bests = times(S.seed.bests);
        break;
      case 'addAttempt': S.attempts++; break;
      case 'takeAttempt': S.attempts = Math.max(0, S.attempts - 1); break;
      case 'addFinished': S.finished++; break;
      case 'takeFinished': S.finished = Math.max(0, S.finished - 1); break;
      case 'resetAttempts': S.attempts = 0; S.finished = 0; break;
      default: did = false;
    }
    if (did) commit();
  }

  // ---- what the widgets show
  function cum(a) {
    if (!a) return null;
    var out = [], t = 0, ok = true;
    for (var i = 0; i < a.length; i++) { if (a[i] == null) ok = false; t += a[i] || 0; out.push(ok ? t : null); }
    return out;
  }
  function view() {
    var m = S.meta || { names: [], game: '', cat: '', cmp: 'pb' }, r = S.run, cuts = r.cuts || [];
    var n = m.names.length, idx = Math.min(cuts.length, n), el = elapsed() / 1000;
    var live = r.status === 'running' || r.status === 'paused';
    // a finished run is shown against the times it was run against, not the ones it just set
    var was = r.status === 'finished' && r.prev ? r.prev : null;
    var bests = (was ? was.bests : S.bests) || [], pb = S.pb || [];
    var ref = m.cmp === 'best' ? cum(was ? was.bests : S.bests) : m.cmp === 'none' ? null : (was ? was.pb : S.pb);
    var rows = m.names.map(function (name, i) {
      var rf = ref ? ref[i] : null, row = { name: name, state: i < idx ? 'done' : (i === idx && r.status !== 'finished' ? 'cur' : 'next'), delta: '', dcls: '', time: fmt(rf) };
      if (i < idx) {
        var c = cuts[i];
        if (c == null) { row.time = '—'; return row; }
        row.time = fmt(c);
        var sg = segOf(cuts, i);
        row.gold = sg != null && bests[i] != null && sg < bests[i];
        if (rf != null) {
          var dl = c - rf;
          row.delta = (row.gold ? '◆ ' : '') + delta(dl);
          row.dcls = row.gold ? 'gold' : dl <= 0 ? 'ahead' : 'behind';
        } else if (row.gold) { row.delta = '◆'; row.dcls = 'gold'; }
      } else if (row.state === 'cur' && live && rf != null) {
        var d2 = el - rf;
        row.delta = delta(d2); row.dcls = d2 <= 0 ? 'ahead' : 'behind';
      }
      return row;
    });
    // time save left, and the best the rest of the run could be
    var save = 0, rest = 0, haveBest = true, haveSave = false;
    for (var i = idx; i < n; i++) {
      if (bests[i] == null) { haveBest = false; continue; }
      rest += bests[i];
      var ps = pb[i] != null ? pb[i] - (i ? (pb[i - 1] || 0) : 0) : null;
      if (ps != null && pb[i - 1] !== null) { save += Math.max(0, ps - bests[i]); haveSave = true; }
    }
    var sob = null;
    if (n && bests.length >= n && bests.slice(0, n).every(function (x) { return x != null; })) sob = bests.slice(0, n).reduce(function (a, b) { return a + b; }, 0);
    var pbt = pbTotal();
    var cur = null, dcls = '', done = r.status === 'finished';
    if (live && ref && idx < n && ref[idx] != null) cur = el - ref[idx];
    if (done && ref && ref[n - 1] != null && cuts[n - 1] != null) cur = cuts[n - 1] - ref[n - 1];
    if (cur != null) dcls = cur <= 0 ? 'ahead' : 'behind';
    return {
      meta: m, status: r.status, rows: rows, idx: idx, n: n, el: el, live: live,
      cmpLabel: m.cmp === 'none' ? 'no comparison' : m.cmp === 'best' ? 'best segments' : 'personal best',
      cmpShort: m.cmp === 'none' ? '' : m.cmp === 'best' ? 'best segments' : 'PB',
      save: live || r.status === 'idle' ? (haveSave ? save : null) : 0,
      bestPossible: r.status === 'finished' ? el : (haveBest && n ? lastCut(cuts) + rest : null),
      sob: sob, pb: pbt, delta: cur, dcls: dcls,
      split: done ? 'Finished' : (idx < n && live ? m.names[idx] : (m.game ? m.game + (m.cat ? ' · ' + m.cat : '') : 'Ready')),
      attempts: S.attempts, finished: S.finished,
      rate: S.attempts ? Math.round(S.finished / S.attempts * 100) : 0
    };
  }

  // sets an element's text; a changed number rolls in (not the running clock, which ticks in place)
  function put(el, text, roll) {
    if (el._t === text) return;
    var first = el._t === undefined;
    el._t = text; el.textContent = text;
    if (roll && !first) { el.classList.remove('roll'); void el.offsetWidth; el.classList.add('roll'); }
  }
  function cls(el, c) { if (el._c !== c) { el._c = c; el.className = c; } }

  Kit.onFields(function (f) { theme(f); if (ready) { syncMeta(); changed(); } });
  if (window.lightair) {
    lightair.on('load', function () {
      var s = Kit.get('pace', null);
      if (s && s.run) S = s;
      ready = true;
      syncMeta();
      post('hello');
      changed();
    });
    lightair.on('storage', function () { adopt(Kit.get('pace', null)); });
    lightair.on('button', cmd);
  }
  setInterval(function () {
    if (S.run.status === 'running') ticks.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } });
  }, 50);

  return {
    state: function () { return S; }, view: view, cmd: cmd, fmt: fmt, delta: delta, dec: dec, put: put, cls: cls,
    parseTime: parseTime, onChange: function (fn) { subs.push(fn); }, onTick: function (fn) { ticks.push(fn); }, now: now
  };
})();

// Pace "PB pace?": chat bets points on whether the run beats the personal best (!yes 100,
// !no 50, !yes all). It locks when the chosen split starts and settles when the run finishes
// or is reset, both read from the run (shared.js). The winners split everything bet, by stake.
var p = { state: 'idle', bets: {}, winner: '', paid: 0, pb: null, run: null };
var pending = {};
function save() { Kit.put('pred', p); }
function sums() {
  var t = { yes: 0, no: 0, people: 0 };
  Object.keys(p.bets).forEach(function (k) { var b = p.bets[k]; t[b.side] += b.stake; t.people++; });
  return t;
}
function pay(winner) {
  var t = sums(), pool = t.yes + t.no, win = winner ? t[winner] : 0;
  p.paid = 0;
  if (winner && !win) { pay(''); p.winner = winner; return; }
  Object.keys(p.bets).forEach(function (k) {
    var b = p.bets[k], back = !winner ? b.stake : (b.side === winner ? Math.floor(b.stake * pool / win) : 0);
    if (back > 0) { lightair.points(b.platform, b.id, b.name, back); p.paid += back; }
  });
  p.state = 'done'; p.winner = winner;
}
function draw() {
  var f = Kit.fields(), v = Pace.view(), t = sums(), pool = t.yes + t.no;
  var yp = pool ? Math.round(t.yes / pool * 100) : 0, np = pool ? 100 - yp : 0;
  var at = Math.max(0, +f.lockAt || 0), lockName = at && v.meta.names[at - 1] ? v.meta.names[at - 1] : 'the lock';
  Pace.put(document.getElementById('cap'), 'Chat prediction' + (v.meta.game ? ' · ' + v.meta.game + (v.meta.cat ? ' ' + v.meta.cat : '') : ''));
  Pace.put(document.getElementById('title'), f.title || 'PB pace?');
  var paceEl = document.getElementById('pace');
  Pace.cls(paceEl, 'mono pace ' + (v.bestPossible != null && v.pb != null && v.bestPossible > v.pb ? 'behind' : 'ahead'));
  Pace.put(paceEl, v.bestPossible == null ? '—' : Pace.fmt(v.bestPossible, 1));
  Pace.put(document.getElementById('yl'), 'beats ' + (v.pb == null ? 'PB' : Pace.fmt(v.pb, 2)));
  Pace.put(document.getElementById('nl'), 'slower than PB');
  Pace.put(document.getElementById('yp'), yp + '%', true);
  Pace.put(document.getElementById('np'), np + '%', true);
  document.getElementById('yf').style.width = yp + '%';
  document.getElementById('nf').style.width = np + '%';
  Pace.put(document.getElementById('ys'), t.yes.toLocaleString('en-US') + ' pts staked', true);
  Pace.put(document.getElementById('ns'), t.no.toLocaleString('en-US') + ' pts staked', true);
  var s;
  if (p.state === 'open') s = at ? 'Open until ' + lockName + '. !yes or !no + stake' : 'Open. !yes or !no + stake';
  else if (p.state === 'locked') s = (at ? 'Locked at ' + lockName : 'Locked') + '. Result at finish';
  else if (p.state === 'done') s = p.winner ? (p.winner === 'yes' ? 'Yes' : 'No') + ' won · ' + p.paid.toLocaleString('en-US') + ' pts paid' : 'Cancelled · points given back';
  else s = 'Not open';
  Pace.put(document.getElementById('status'), s);
  Pace.put(document.getElementById('who'), t.people + (t.people === 1 ? ' chatter' : ' chatters'));
  document.getElementById('yf').parentNode.parentNode.classList.toggle('dim', p.state === 'done' && p.winner === 'no');
  document.getElementById('nf').parentNode.parentNode.classList.toggle('dim', p.state === 'done' && p.winner === 'yes');
}
// lock at the chosen split; settle when the run that was locked in finishes or ends
function follow() {
  if (p.state !== 'open' && p.state !== 'locked') return;
  var st = Pace.state(), r = st.run, at = Math.max(0, +Kit.fields().lockAt || 0), moved = false;
  if (p.state === 'open' && at > 0 && r.status !== 'idle' && (r.cuts.length >= at - 1 || r.status === 'finished')) {
    p.state = 'locked'; p.run = r.startedAt; moved = true;
  }
  if (p.state === 'locked' && p.run) {
    if (r.startedAt === p.run && r.status === 'finished') { pay(p.pb != null && r.elapsed / 1000 < p.pb ? 'yes' : 'no'); moved = true; }
    else if (r.startedAt !== p.run || r.status === 'idle') { pay('no'); moved = true; }
  }
  if (moved) save();
}
lightair.on('load', function () {
  var s = Kit.get('pred', null); if (s) p = s;
  draw();
});
Pace.onChange(function () { follow(); draw(); });
Kit.onFields(draw);
lightair.on('button', function (b) {
  var open = p.state === 'open' || p.state === 'locked';
  if (b === 'start' && !open) {
    pending = {};
    var tot = Pace.view().pb;
    p = { state: 'open', bets: {}, winner: '', paid: 0, pb: tot, run: null };
  }
  if (b === 'lock' && p.state === 'open') { var r = Pace.state().run; p.state = 'locked'; p.run = r.status === 'idle' ? null : r.startedAt; }
  if (b === 'yesWon' && open) pay('yes');
  if (b === 'noWon' && open) pay('no');
  if (b === 'refund' && open) pay('');
  save(); draw();
});
lightair.on('event', function (e) {
  if (p.state !== 'open' || Kit.kind(e) !== 'message' || !e.user) return;
  var m = /^\s*!(yes|no)(?:\s+(\d+|all))?\s*$/i.exec(e.text || '');
  if (!m) return;
  var f = Kit.fields(), side = m[1].toLowerCase(), key = e.platform + ':' + e.user.id, had = p.bets[key];
  var other = had ? had.side : pending[key];
  if (other !== undefined && other !== side) return;
  var name = e.user.display_name || e.user.login, max = +f.maxBet || 0, min = Math.max(1, +f.minBet || 1);
  function place(amount) {
    if (max) amount = Math.min(amount, max - (had ? had.stake : 0));
    if (amount < min && !(had && amount > 0)) return;
    pending[key] = side;
    lightair.points(e.platform, e.user.id, name, -amount, function (ok) {
      if (!p.bets[key]) delete pending[key];
      if (!ok || p.state !== 'open') { if (ok) lightair.points(e.platform, e.user.id, name, amount); return; }
      var b = p.bets[key] || { platform: e.platform, id: e.user.id, name: name, side: side, stake: 0 };
      b.stake += amount; p.bets[key] = b;
      save(); draw();
    });
  }
  if (!m[2]) place(min);
  else if (m[2].toLowerCase() === 'all') lightair.points(e.platform, e.user.id, name, 0, function (ok, balance) { if (ok && balance >= 1) place(Math.floor(balance)); });
  else place(+m[2]);
});
