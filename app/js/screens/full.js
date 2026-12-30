// Home as a TV: the focused channel plays across the whole screen, its name and programme over it, and one row of
// channels low on the screen. The rows are Home's (home.js), the live picture is GuidePanel's (list.js), over the whole screen. Settings > Home
// can keep the picture still, and a TV that answers slowly while it plays gets a still one by itself. While a station plays there
// is no picture (a TV cannot play both): the theme's light then, and large bars that dance.
(function (App) {
  'use strict';
  var UI = App.UI, Home = App.Screens.Home, Wide = App.Screens.Wide.prototype;
  var PRESSES = 12;   // this many answers are timed before deciding that the TV is slow

  function Full(ctx) {
    Home.call(this, ctx);
    this.el.removeChild(this.header);
    this.stand();
    this.took = [];
  }
  var P = Full.prototype = Object.create(Home.prototype);
  for (var k in Wide) P[k] = Wide[k];
  P.makeRows = Wide.shelf;

  P.still = function () {
    var store = this.ctx.store, how = store.choice('homePicture');
    return this.ctx.bar.on || how === 'still' || (how === 'auto' && !!store.setting('slowPicture'));
  };
  // The clock and the hints stand over the picture too: dark around it in every theme.
  P.look = function () { this.calm = this.still(); return ' full' + (this.calm ? ' calm' : ' over') + (this.ctx.store.choice('sideMenu') === 'shown' ? ' beside' : ''); };

  P.how = function (ch) { return ch.r || this.still() ? 'off' : this.ctx.store.choice('homeSound') === 'on' ? 'sound' : 'silent'; };

  P.ok = function () {
    var self = this, item = this.rows.current(), pos = this.rows.pos, key = this.row().key;
    if (item.make) { item.ok(); return; }
    if (item.r) { this.ctx.play(this.items, pos.c); return; }
    this.keep = true;                  // full screen keeps the stream, and so does coming back
    this.ctx.play(this.items, pos.c, function (c, r, id) { self.back = { id: id, key: r === undefined ? key : self.rows.rows[r].key }; }, '', null, this.rows.rows, pos.r);
  };

  P.onFocus = function (item) {
    this.ctx.bar.drop();
    if (!this.showing) this.attend(item);
    if (this.hintsFor !== this.hintKey()) this.showHints();
  };

  // The whole channel list is here (the app starts on a copy with Home's own channels). False: the list on screen came from the copy.
  P.settled = function () {
    this.rows.rows.forEach(function (row) { if (row.load) row.items = null; });
    return !this.row().load;
  };

  // The green button: Home's sound.
  P.extra = function (list) {
    if (this.rows.rows.length > 1) list.splice(1, 0, ['updown', 'More rows']);
    if (this.ctx.bar.on) list.push(['', 'Stop radio', 'red']);
    if (!this.still()) list.push(['', this.ctx.store.choice('homeSound') === 'on' ? 'Sound off' : 'Sound on', 'green']);
  };
  P.sound = function () {
    var store = this.ctx.store;
    if (this.still()) return false;
    store.setChoice('homeSound', store.choice('homeSound') === 'on' ? 'off' : 'on');
    if (this.previewing) this.ctx.tuner.setMuted(store.choice('homeSound') === 'off');
    this.showHints();
    return true;
  };

  P.showEditing = function () {
    this.rows.editing = this.editing;
    this.el.classList.toggle('editing', !!this.editing);
    this.rows.words();
    this.showHints();
  };

  // Every few seconds: what is on moves along with the clock.
  P.tick = function () {
    var ch = this.current(), minute = Math.floor(Date.now() / 60000);
    if (ch && minute !== this.minute && !this.showing && ch === this.rows.current()) this.showInfo(ch);
    this.minute = minute;
  };

  P.onShow = function () {
    var back = this.back, item;
    this.el.className = 'screen home' + this.look() + this.words();
    this.station();
    this.showing = true;               // one change, however often the focus moves meanwhile
    Home.prototype.onShow.call(this);
    this.showing = this.shown = false; // and the name comes at once
    this.back = null;
    item = this.rows.current();
    if (item.make) { this.showItem(item); return; }
    this.attend(item);
    if (back || this.previewing === item.id) this.startPreview();
  };

  P.onHide = function () {
    Home.prototype.onHide.call(this);
    if (!this.keep && !this.ctx.bar.on) this.stopPreview();
    clearTimeout(this.timer);
    this.keep = false;
    this.previewing = null;
    this.calm = null;
  };
  P.destroy = P.onHide;
  P.onVisibility = function (hidden) { if (hidden) this.stopPreview(); else this.focusChanged(); };

  // The radio started or stopped: Home with or without a picture. The player keeps the focus.
  P.onRadio = function () {
    var bar = this.ctx.bar, at = bar.at, still = this.still(), was = this.calm;
    if (!this.rows) return;
    if (was === null || was === still) { this.station(); this.radioChanged(); return; }
    this.calm = still;                 // drawing Home again asks here once more
    this.ctx.refresh(this);
    if (at >= 0) bar.focus(at);
  };

  P.onAction = function (a) {
    if (a === 'red') return this.stopRadio();
    if (a === 'green' && !this.editing) return this.sound();
    if (this.previewing) this.time();
    return Home.prototype.onAction.call(this, a);
  };

  // From a press to the frame after the one that answers it, while the picture plays or starts.
  P.time = function () {
    var self = this, at = performance.now(), took = this.took, store = this.ctx.store;
    if (store.choice('homePicture') !== 'auto') return;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (took.push(performance.now() - at) < PRESSES) return;
        took.sort(function (x, y) { return x - y; });
        if (took.splice(0)[PRESSES / 2] <= App.config.slowPress || self.still()) return;
        store.setSetting('slowPicture', true);
        UI.toast('Home shows a still picture now, to stay fast on this TV. Settings can change it');
        self.ctx.refresh(self);
      });
    });
  };

  App.Screens.Full = Full;
})(window.App = window.App || {});
