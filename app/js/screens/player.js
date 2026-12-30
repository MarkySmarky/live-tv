// Full-screen player. Shows what the shared tuner is doing: tuning in (with source fallback),
// playing (nothing over the picture), buffering (corner badge) or off-air (buttons; it never switches by itself).
(function (App) {
  'use strict';
  var UI = App.UI;
  var REST = 120;   // the focus rests this long before the words follow, as on Home: drawing them for every channel passed is slow
  var ZAP_MS = 300; // CH+/CH- pressed again within this: skip along, tune where it stops

  // rows: the lists of the screen below (js/shelf.js); the channel is number index of list r.
  function Player(ctx, rows, r, index, onReturn, home) {
    var self = this;
    this.ctx = ctx;
    this.rows = new App.Shelf(rows, { store: ctx.store, onFocus: function (item) { self.onFocus(item); }, ok: function () { self.stripAction('ok'); } });
    this.set(r, index);
    this.onReturn = onReturn || null;   // set when the screen below takes the stream back
    this.home = home;                   // Home is below it, not a list
    this.fullscreen = true;             // no side menu here
    this.unit = 'channel';
    this.st = { type: 'idle' };
    this.btn = 0;
    this.last = null;                   // the channel before this one, { r, c } (Blue flips back)
    this.el = UI.el('div', 'screen player');
    this.state = UI.el('div', 'state');
    this.el.appendChild(this.state);
    this.strip = null; // the row of channels, opened with OK or an arrow
    this.el.addEventListener('click', function (e) { if (e.target === self.state && !self.strip) self.openStrip(); });
  }

  Player.prototype.set = function (r, i) { this.r = r; this.list = this.rows.items(r); this.index = i; };
  Player.prototype.channel = function () { return this.list[this.index]; };
  // Where CH+/CH- go: round the list. What was watched lately is no line-up: on through the channel's own country.
  Player.prototype.next = function (d) {
    var r = this.r, i = this.index, k = this.lineup(), n;
    if (this.rows.rows[r].key === 'recent' && k >= 0) { i = this.rows.items(k).indexOf(this.channel()); r = k; }
    n = this.rows.items(r).length;
    return n > 1 ? { r: r, c: (i + d + n) % n } : null;
  };
  Player.prototype.neighbour = function (d) {
    var to = this.next(d);
    return to && this.rows.items(to.r)[to.c];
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
    if (this.strip) this.opening();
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
    var self = this, to = this.next(delta), skipping = !!this.zapTimer;
    if (!to) return;
    // The row stays up while the next channel tunes in, instead of a full-screen loader.
    if (!this.strip) this.openStrip();
    if (skipping) {                            // loading a stream stalls the TV: not for one skipped past
      if (this.last && this.last.r === to.r && this.last.c === to.c) this.last = { r: this.r, c: this.index };
      this.set(to.r, to.c);
      this.ctx.tuner.hush();
      this.st = { type: 'tuning', channel: this.channel(), source: 1, total: 1 };
      this.render();
    } else this.goTo(to.r, to.c);
    this.endZap();
    this.zapTimer = setTimeout(function () {
      self.zapTimer = null;
      if (skipping) self.start();
    }, ZAP_MS);
    this.rows.now = this.channel();
    this.rows.focus(to);
  };

  // The list with every channel of this one's country, or -1.
  Player.prototype.lineup = function () {
    var c = this.channel().c;
    return this.rows.rows.map(function (row) { return row.code; }).indexOf(c);
  };

  // CH+ goes on through the list, or back when Settings says so; CH- does the opposite.
  Player.prototype.zapKey = function (a) {
    this.zap((a === 'chup') === (this.ctx.store.choice('chUp') === 'next') ? 1 : -1);
  };

  Player.prototype.endZap = function () { clearTimeout(this.zapTimer); this.zapTimer = null; };

  Player.prototype.goTo = function (r, i) {
    var was = this.channel(), from = { r: this.r, c: this.index };
    this.set(r, i);
    if (this.channel() === was) return;
    this.last = from;
    this.start();
  };

  // App went to the background (Home button / input switch): stop streaming; resume on return.
  Player.prototype.onVisibility = function (hidden) {
    if (hidden) { this.endZap(); this.ctx.tuner.stop(); } else this.start();
  };

  // The row of channels: the one of the screen below, in the same place, on the channel that plays, with the same words above
  // it. The arrows look around while the channel keeps playing, OK switches, CH+/CH- switch at once. Back or a quiet moment
  // hides it. It is made once and stays: opening it again loads no logo.
  Player.prototype.openStrip = function () {
    if (!this.box) {
      this.box = UI.el('div', 'strip full' + App.Screens.Wide.prototype.words.call({ ctx: this.ctx }));
      this.info = this.box.appendChild(UI.el('div', 'full-info hero'));
      this.box.appendChild(this.rows.el);
    }
    this.strip = this.el.appendChild(this.box);
    document.getElementById('top').className = 'full over';   // the time, where Home has it
    this.render();                             // the full-screen loader makes way: the row has its own
    this.rows.now = this.channel();
    this.named = null;                         // the words come at once
    this.rows.focus({ r: this.r, c: this.index });
    this.renderHints();
  };

  // The focused channel's words, once the focus rests.
  Player.prototype.onFocus = function (ch) {
    var self = this, first = !this.named;
    this.keepStrip();
    this.opening();
    clearTimeout(this.nameTimer);
    if (this.named === ch) return;
    this.named = ch;
    if (first) this.showInfo(ch);
    else this.nameTimer = setTimeout(function () { self.showInfo(ch); }, REST);
  };
  ['showInfo', 'arrange'].forEach(function (k) { Player.prototype[k] = App.Screens.Wide.prototype[k]; });

  Player.prototype.opening = function () {
    this.box.classList.toggle('opening', this.rows.current() === this.channel() && this.st.type === 'tuning');
  };

  Player.prototype.keepStrip = function () {
    var self = this;
    clearTimeout(this.stripTimer);
    this.stripTimer = setTimeout(function () { self.closeStrip(); }, this.ctx.store.choice('barSeconds') * 1000);
  };

  Player.prototype.closeStrip = function () {
    if (!this.strip) return;
    clearTimeout(this.stripTimer);
    clearTimeout(this.nameTimer);
    this.el.removeChild(this.box);
    document.getElementById('top').className = 'off';
    this.strip = null;
    this.render();       // still tuning: the full-screen loader takes over
    this.renderHints();
  };

  Player.prototype.stripAction = function (a) {
    var pos = this.rows.pos;
    if (a === 'left' || a === 'right' || a === 'up' || a === 'down') { this.keepStrip(); this.rows.move(a); return true; }
    if (a === 'chup' || a === 'chdown') { this.zapKey(a); return true; }
    if (a === 'fav') { this.ctx.toggleFav(this.rows.current()); this.keepStrip(); this.rows.refresh(); return true; }
    this.closeStrip();
    if (a === 'ok') { this.goTo(pos.r, pos.c); return true; }
    if (a === 'back') return true;
    return this.onAction(a); // numbers and colours act as usual
  };

  Player.prototype.onAction = function (a) {
    if (this.strip) return this.stripAction(a);
    var off = this.st.type === 'offair';
    if (/^digit/.test(a)) { this.typeDigit(a.slice(5)); return true; }
    if (a === 'blue') { if (this.last) this.goTo(this.last.r, this.last.c); return true; }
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
      var n = Number(self.typed), rows = self.rows, k = [self.r, self.lineup()], i, j;
      self.typed = '';
      for (j = 0; j < 2; j++) for (i = 0; k[j] >= 0 && i < rows.items(k[j]).length; i++) if (rows.items(k[j])[i].o === n) { self.goTo(k[j], i); return; }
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
    clearTimeout(this.typeTimer);
    this.endZap();
    if (this.onReturn) this.onReturn(this.rows.rows[this.r], this.channel()); // the guide list takes the stream back
    else this.ctx.tuner.stop();
  };

  App.Screens = App.Screens || {};
  App.Screens.Player = Player;
})(window.App = window.App || {});
