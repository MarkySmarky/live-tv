// Full-screen player. Shows what the shared tuner is doing: tuning in (with source fallback),
// playing (nothing over the picture), buffering (corner badge) or off-air (buttons; it never switches by itself).
(function (App) {
  'use strict';
  var UI = App.UI;
  var REST = 80;    // the focus rests this long before the name follows, as on Home: drawing it for every channel passed is slow
  var CARDS = 250;  // and this long before its programmes do: five pictures
  var STEP = 290;   // a card with its gap (.stile); the row shows six
  var ZAP_MS = 300; // CH+/CH- pressed again within this: skip along, tune where it stops

  function Player(ctx, list, index, onReturn, home) {
    var self = this;
    this.ctx = ctx;
    this.list = list;
    this.index = index;
    this.onReturn = onReturn || null;   // set when the screen below takes the stream back
    this.home = home;                   // Home is below it, not a list
    this.fullscreen = true;             // no side menu here
    this.unit = 'channel';
    this.st = { type: 'idle' };
    this.btn = 0;
    this.lastIndex = null;              // the channel before this one (Blue flips back)
    this.el = UI.el('div', 'screen player');
    this.state = UI.el('div', 'state');
    this.el.appendChild(this.state);
    this.strip = null; // the channel bar, opened with OK or an arrow
    this.el.addEventListener('click', function (e) { if (e.target === self.state && !self.strip) self.openStrip(); });
  }

  Player.prototype.channel = function () { return this.list[this.index]; };
  Player.prototype.neighbour = function (d) {
    var n = this.list.length;
    return n > 1 ? this.list[(this.index + d + n) % n] : null;
  };

  Player.prototype.onShow = function () { this.start(); };

  Player.prototype.start = function () {
    var self = this, tuner = this.ctx.tuner;
    this.endZap();
    tuner.place(null);
    tuner.setMuted(false);
    tuner.tune(this.channel(), function (st) { self.onState(st); });
  };

  Player.prototype.onState = function (st) {
    var ch = this.channel(), store = this.ctx.store;
    this.st = st;
    if (st.type === 'offair' && this.strip) this.closeStrip(); // its buttons need the screen
    this.render();
    if (this.strip) this.drawStrip();
    if (st.type === 'playing') {
      store.clearFailed(ch.id);
      store.addRecent(ch);
      if (this.ctx.warm) this.ctx.warm([this.neighbour(1), this.neighbour(-1)]);  // CH+/CH- next
    } else if (st.type === 'offair') {
      store.markFailed(ch.id, st.reason);
    }
    this.renderHints();
  };

  Player.prototype.render = function () {
    var st = this.st, ch = this.channel(), s = this.state, self = this;
    s.innerHTML = '';
    s.className = 'state ' + st.type;
    if (st.type === 'tuning' && this.strip) {
      // light runs through the name on the bar
    } else if (st.type === 'tuning') {
      var box = UI.el('div', 'center');
      box.appendChild(UI.plate(ch, 'big lit', true));
      box.appendChild(UI.el('div', 'msg', ch.n));
      box.appendChild(UI.el('div', 'note', st.source > 1
        ? 'Source ' + (st.source - 1) + " didn't answer · trying " + st.source + ' of ' + st.total
        : 'Connecting…'));
      box.appendChild(UI.loadbar());
      s.appendChild(box);
    } else if (st.type === 'buffering') {
      var b = UI.el('div', 'buffer-badge');
      b.appendChild(UI.spinner());
      b.appendChild(UI.el('span', null, st.note));
      s.appendChild(b);
    } else if (st.type === 'offair') {
      var c = UI.el('div', 'center');
      c.appendChild(ch.r ? UI.stationPlate(ch, 'big lit grey', 96) : UI.plate(ch, 'big lit grey', true));
      var country = this.ctx.catalog.countryByCode[ch.c], words = App.Format.offAir(st.reason, ch, country ? country.name : '');
      c.appendChild(UI.el('div', 'msg', words.msg));
      c.appendChild(UI.el('div', 'note', words.note));
      var btns = UI.el('div', 'buttons'), next = this.neighbour(1);
      this.buttons = [];
      if (next) this.buttons.push(['Next ' + this.unit + ': ' + next.n, function () { self.zap(1); }]);
      this.buttons.push(['Try again', function () { self.ctx.tuner.stop(); self.start(); }]);
      this.buttons.push([this.home ? 'Back to Home' : 'Back to list', function () { self.ctx.back(); }]);
      this.buttons.forEach(function (bt, i) {
        var e = UI.el('div', 'obtn', bt[0]);
        e.addEventListener('mouseenter', function () { self.focusButton(i); });
        e.addEventListener('click', function () { bt[1](); });
        btns.appendChild(e);
      });
      c.appendChild(btns);
      s.appendChild(c);
      this.focusButton(0);
    }
  };

  Player.prototype.focusButton = function (i) {
    var els = this.state.querySelectorAll('.obtn');
    if (!els.length) return;
    this.btn = Math.max(0, Math.min(i, els.length - 1));
    for (var k = 0; k < els.length; k++) els[k].classList.toggle('focused', k === this.btn);
  };

  Player.prototype.renderHints = function () {
    var t = this.st.type;
    if (this.strip) { UI.hints([]); return; }   // the bar sits where the hints go
    if (t === 'tuning') UI.hints([['CH+/CH−', 'Skip to next ' + this.unit], ['Back', 'Cancel']]);
    else if (t === 'offair') UI.hints([['OK', 'Choose'], ['CH+/CH−', 'Change ' + this.unit], ['Back', 'Back']]);
    else UI.hints([]);
  };

  Player.prototype.zap = function (delta) {
    var n = this.list.length;
    if (n < 2) return;
    // The strip stays up while the next channel tunes in, instead of a full-screen loader.
    if (!this.strip) this.openStrip();
    var self = this, to = (this.index + delta + n) % n, skipping = !!this.zapTimer;
    if (skipping) {                            // loading a stream stalls the TV: not for one skipped past
      if (to === this.lastIndex) this.lastIndex = this.index;
      this.index = to;
      this.ctx.tuner.hush();
      this.st = { type: 'tuning', channel: this.channel(), source: 1, total: 1 };
      this.render();
    } else this.goTo(to);
    this.endZap();
    this.zapTimer = setTimeout(function () {
      self.zapTimer = null;
      if (skipping) self.start();
    }, ZAP_MS);
    this.strip.at = this.index;
    this.moveStrip(0);
  };

  // CH+ goes on through the list, or back when Settings says so; CH- does the opposite.
  Player.prototype.zapKey = function (a) {
    this.zap((a === 'chup') === (this.ctx.store.choice('chUp') === 'next') ? 1 : -1);
  };

  Player.prototype.endZap = function () { clearTimeout(this.zapTimer); this.zapTimer = null; };

  Player.prototype.goTo = function (i) {
    if (i === this.index) return;
    this.lastIndex = this.index;
    this.index = i;
    this.start();
  };

  // App went to the background (Home button / input switch): stop streaming; resume on return.
  Player.prototype.onVisibility = function (hidden) {
    if (hidden) { this.endZap(); this.ctx.tuner.stop(); } else this.start();
  };

  // The channel bar: Home's row over the picture, in list order, with the focused channel's name and its programmes as
  // picture cards above it (Home draws the name: full.js). Left/Right look along it while the channel keeps playing, OK
  // switches, CH+/CH- switch at once. Back or a quiet moment hides it. The time stands on its top right.
  Player.prototype.openStrip = function () {
    var el = UI.el('div', 'strip full');
    this.strip = { el: el, at: this.index, tiles: {} };   // tiles: list position -> element
    this.strip.cards = el.appendChild(UI.el('div', 'scards'));
    this.info = el.appendChild(UI.el('div', 'full-info'));
    this.strip.clock = el.appendChild(UI.el('div', 'sclock'));
    this.el.appendChild(el);
    this.render();                             // the full-screen loader makes way: the bar has its own
    this.moveStrip(0);
    this.renderHints();
  };

  Player.prototype.moveStrip = function (d) {
    var st = this.strip, n = this.list.length;
    st.at = Math.max(0, Math.min(n - 1, st.at + d)); // stops at the ends, like every other list
    this.drawStrip();
    this.drawName();
    this.keepStrip();
  };

  Player.prototype.keepStrip = function () {
    var self = this;
    clearTimeout(this.stripTimer);
    this.stripTimer = setTimeout(function () { self.closeStrip(); }, this.ctx.store.choice('barSeconds') * 1000);
  };

  Player.prototype.drawStrip = function () {
    var st = this.strip, n = this.list.length, i, kept = false;
    UI.time(st.clock, new Date(), this.ctx.store.setting('h12'));
    // The row moves as on Home. Only the tiles in view and one on each side exist; those still in view are kept: making
    // them again reloads their logos, which froze the TV on every press.
    var x = Math.max(0, Math.min(st.at - 1, n - 6)) * STEP,   // whole cards: one always stands on the edge
      from = Math.max(0, Math.floor(x / STEP) - 1), to = Math.min(n - 1, from + 8);
    for (i in st.tiles) if (i >= from && i <= to) kept = true;
    if (!kept) {                               // just opened, or round the list's end: nothing to slide
      if (st.list) st.el.removeChild(st.list);
      st.tiles = {};
      st.list = UI.el('div', 'slist row channels');
    }
    for (i in st.tiles) if (i < from || i > to) { st.list.removeChild(st.tiles[i]); delete st.tiles[i]; }
    for (i = to; i >= from; i--) {
      if (!st.tiles[i]) st.tiles[i] = st.list.insertBefore(this.stripTile(i), st.tiles[i + 1] || null);
      this.updateTile(st.tiles[i], i);
    }
    st.list.style.transform = 'translateX(' + -x + 'px)';
    if (!kept) st.el.appendChild(st.list);
    st.el.classList.toggle('opening', st.at === this.index && this.st.type === 'tuning');
  };

  Player.prototype.stripTile = function (i) {
    var ch = this.list[i], t = UI.channelTile(ch, this.ctx.store, { card: true, bare: true }), cap = UI.el('div', 'scap'), self = this;
    t.classList.add('stile');
    t.style.left = i * STEP + 'px';
    t.addEventListener('click', function () { self.strip.at = i; self.stripAction('ok'); });
    cap.appendChild(UI.el('i', 'dot'));        // the channel playing now
    if (ch.o) cap.appendChild(UI.el('span', 'snum', String(ch.o)));
    t.appendChild(cap);
    return t;
  };

  Player.prototype.updateTile = function (t, i) {
    t.classList.toggle('focused', i === this.strip.at);
    t.classList.toggle('current', i === this.index);
  };

  // The focused channel's name, and its programmes once the focus rests.
  Player.prototype.drawName = function () {
    var st = this.strip, ch = this.list[st.at], opening = !st.named, self = this;
    if (st.named === ch.id) return;
    st.named = ch.id;
    st.cards.innerHTML = '';                   // empty hides the programmes
    st.el.classList.toggle('guided', !!App.Epg.ids[ch.id]);
    clearTimeout(this.nameTimer);
    clearTimeout(this.cardsTimer);
    function draw() { App.Screens.Full.prototype.showInfo.call(self, ch); }
    if (opening) { draw(); this.drawCards(); return; }
    this.nameTimer = setTimeout(draw, REST);
    this.cardsTimer = setTimeout(function () { self.drawCards(); }, CARDS);
  };

  // The show on now in the middle, two before and two after it.
  Player.prototype.drawCards = function () {
    var st = this.strip, ch = this.list[st.at];
    App.Epg.lookup(ch.id, function (r) {
      if (!r || st.named !== ch.id || st.cards.firstChild) return;   // the focus has moved on
      for (var i = r.at - 2; i <= r.at + 2; i++) {
        st.cards.appendChild(r.list[i] ? programmeCard(r.list[i], i === r.at ? r.progress : null) : UI.el('div', 'scard empty'));
      }
    });
  };

  // progress: 0..1 for the show on now, null for the others.
  function programmeCard(p, progress) {
    var on = progress !== null, c = UI.el('div', 'scard' + (on ? ' now' : '')), src = App.Epg.picture(p, 360, 202);
    if (App.isPublicUrl(src)) {
      var img = new Image();
      img.onload = function () { c.classList.add('has-pic'); };
      img.onerror = function () { c.removeChild(img); };
      img.src = src;
      c.appendChild(img);
    }
    var show = UI.el('div', 'show', p.title);
    show.dir = 'auto';
    c.appendChild(show);
    var times = UI.el('div', 'stimes');
    if (on) times.appendChild(UI.el('b', null, 'NOW'));
    times.appendChild(document.createTextNode(App.Epg.clock(p.since) + (on ? ' – ' + App.Epg.clock(p.till) : '')));
    c.appendChild(times);
    if (on) {
      var bar = UI.el('i', 'prog'), fill = UI.el('i');
      fill.style.width = Math.round(100 * progress) + '%';
      bar.appendChild(fill);
      c.appendChild(bar);
    }
    return c;
  }

  Player.prototype.closeStrip = function () {
    if (!this.strip) return;
    clearTimeout(this.stripTimer);
    clearTimeout(this.nameTimer);
    clearTimeout(this.cardsTimer);
    this.el.removeChild(this.strip.el);
    this.strip = null;
    this.render();       // still tuning: the full-screen loader takes over
    this.renderHints();
  };

  Player.prototype.stripAction = function (a) {
    if (a === 'left' || a === 'right') { this.moveStrip(a === 'left' ? -1 : 1); return true; }
    if (a === 'chup' || a === 'chdown') { this.zapKey(a); return true; }
    if (a === 'up' || a === 'down') { this.keepStrip(); return true; }
    var at = this.strip.at;
    this.closeStrip();
    if (a === 'ok') { this.goTo(at); return true; }
    if (a === 'back') return true;
    return this.onAction(a); // CH+/CH-, numbers, colours act as usual
  };

  Player.prototype.onAction = function (a) {
    if (this.strip) return this.stripAction(a);
    var off = this.st.type === 'offair';
    if (/^digit/.test(a)) { this.typeDigit(a.slice(5)); return true; }
    if (a === 'blue') { if (this.lastIndex !== null) this.goTo(this.lastIndex); return true; }
    if (a === 'chup' || a === 'chdown') { this.zapKey(a); return true; }
    if (a === 'up' || a === 'down') { this.openStrip(); return true; }
    if (off && (a === 'left' || a === 'right')) { this.focusButton(this.btn + (a === 'left' ? -1 : 1)); return true; }
    if (off && a === 'ok') { this.buttons[this.btn][1](); return true; }
    if (a === 'ok' || a === 'left' || a === 'right') { this.openStrip(); return true; }
    if (a === 'fav') {
      this.ctx.toggleFav(this.channel());
      return true;
    }
    return false;
  };

  // Number buttons: 1 then 1 = channel 11, after a short pause (like a cable box).
  Player.prototype.typeDigit = function (d) {
    var self = this;
    this.typed = (this.typed || '') + d;
    clearTimeout(this.typeTimer);
    this.typeTimer = setTimeout(function () {
      var n = Number(self.typed);
      self.typed = '';
      for (var i = 0; i < self.list.length; i++) if (self.list[i].o === n) { self.goTo(i); return; }
      var catalog = self.ctx.catalog;
      var same = (catalog.byCountry[self.channel().c] || []).filter(function (ch) { return ch.o === n; });
      UI.toast(same.length && !catalog.shown(same).length
        ? 'Channel ' + n + " failed recently. Settings > Channels that didn't play shows it."
        : 'No channel ' + n + ' in this list');
    }, this.typed.length >= 2 ? 0 : 1500);
  };

  Player.prototype.destroy = function () {
    clearTimeout(this.stripTimer);
    clearTimeout(this.nameTimer);
    clearTimeout(this.cardsTimer);
    clearTimeout(this.typeTimer);
    this.endZap();
    if (this.onReturn) this.onReturn(this.index); // the guide list takes the stream back
    else this.ctx.tuner.stop();
  };

  App.Screens = App.Screens || {};
  App.Screens.Player = Player;
})(window.App = window.App || {});
