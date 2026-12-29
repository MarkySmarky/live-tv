// Home as a TV: the focused channel plays across the whole screen, its name and programme over it, and one row of
// channels low on the screen. The rows are Home's (home.js), the live picture is GuidePanel's (list.js). Settings > Home
// can keep the picture still, and a TV that answers slowly while it plays gets a still one by itself.
(function (App) {
  'use strict';
  var UI = App.UI, Home = App.Screens.Home, Panel = App.Screens.GuidePanel;
  var PRESSES = 12;   // this many answers are timed before deciding that the TV is slow

  function Full(ctx) {
    Home.call(this, ctx);
    this.el.removeChild(this.header);
    this.el.appendChild(UI.el('div', 'curtain'));   // between the picture and everything else until it plays
    this.pstate = this.el.appendChild(UI.el('div', 'pstate'));
    this.info = this.el.appendChild(UI.el('div', 'full-info'));
    this.items = [];                   // the focused channel's row
    this.grid = { index: 0 };          // what GuidePanel asks of its list
    this.took = [];
    this.bar = UI.loadbar();
  }
  var P = Full.prototype = Object.create(Home.prototype);
  ['current', 'focusChanged', 'rested', 'held', 'startPreview', 'stopPreview', 'hushPreview', 'onState', 'stopButton',
    'stopRadio', 'radioChanged', 'showStation', 'showInfo'].forEach(function (k) { P[k] = Panel.prototype[k]; });

  P.still = function () {
    var store = this.ctx.store, how = store.choice('homePicture');
    return how === 'still' || (how === 'auto' && !!store.setting('slowHome'));
  };
  // The clock and the hints stand over the picture too: dark around it in every theme.
  P.look = function () { return ' full' + (this.still() ? ' calm' : ' over') + (this.ctx.store.choice('sideMenu') === 'shown' ? ' beside' : ''); };

  P.how = function (ch) { return ch.r || this.still() ? 'off' : this.ctx.store.choice('homeSound') === 'on' ? 'sound' : 'silent'; };

  // Full screen keeps the stream, and so does coming back.
  P.play = function (list, i) {
    this.follow = this.keep = !list[i].r;
    this.ctx.play(list, i, this.follow ? function () {} : null);
  };

  // Until the picture comes, only a line on the channel's own card moves: no box, no words.
  P.showState = function (st) {
    var opening = (st.type === 'idle' || st.type === 'tuning') && !st.station && !st.channel.r && !this.still(), on = this.bar.parentNode;
    this.el.classList.toggle('live', st.type === 'playing' || st.type === 'buffering');
    if (opening && on !== this.card) this.card.appendChild(this.bar);
    if (!opening && on) on.removeChild(this.bar);
    if (!opening) return Panel.prototype.showState.call(this, st);
    this.radioBox = '';
    this.pstate.className = 'pstate ' + st.type;
    this.pstate.innerHTML = '';
  };

  // A tile that is no channel leaves the picture as it is.
  P.onFocus = function (item) {
    var ch = this.current(), r = this.rows.pos.r, rows = this.rows.rowEls;
    this.ctx.bar.drop();
    if (this.here !== rows[r]) {
      if (this.here) this.here.classList.remove('here');
      this.here = rows[r];
      this.here.classList.add('here');
    }
    if (item.ch) {
      this.card = this.rows.tracks[r].children[this.rows.pos.c].firstChild;
      this.items = this.row().items.map(function (x) { return x.ch; });
      this.grid.index = this.rows.pos.c;
      if (!this.showing && (!ch || ch.id !== item.id)) this.focusChanged();
    }
    if (this.hintsFor !== this.hintKey()) this.showHints();
  };

  // The green button: Home's sound.
  P.extra = function (list) {
    if (this.rows.rows.length > 1) list.splice(1, 0, ['updown', 'More rows']);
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

  // Every few seconds: what is on moves along with the clock.
  P.tick = function () {
    var ch = this.current(), minute = Math.floor(Date.now() / 60000);
    if (ch && minute !== this.minute && !this.showing) this.showInfo(ch);
    this.minute = minute;
  };

  // The channel went off-air: its badge.
  P.refreshRow = function () {
    var item = this.rows.current(), tile = this.rows.tracks[this.rows.pos.r].children[this.rows.pos.c];
    if (item.ch === this.current()) tile.appendChild(UI.el('div', 'badge off', 'May be off-air'));
  };

  P.onShow = function () {
    var back = this.follow, store = this.ctx.store, ch;
    this.el.className = 'screen home' + this.look() + ' name-' + store.choice('homeName') + (store.choice('homeShow') === 'off' ? ' noshow' : '') +
      (this.el.classList.contains('live') ? ' live' : '');
    this.spot = App.cover;
    this.showing = true;               // one change, however often the focus moves meanwhile
    Home.prototype.onShow.call(this);
    this.showing = this.shown = false; // and the name comes at once
    ch = this.current();
    if (!ch) return;
    if (back || this.previewing === ch.id) { this.showInfo(ch); this.startPreview(); } else this.focusChanged();
  };

  P.onHide = function () {
    Home.prototype.onHide.call(this);
    if (!this.keep && !this.ctx.bar.on) this.stopPreview();
    clearTimeout(this.timer);
    this.keep = false;
    this.previewing = null;
  };
  P.destroy = P.onHide;
  P.onVisibility = function (hidden) { if (hidden) this.stopPreview(); else this.focusChanged(); };
  P.onRadio = function () { if (this.rows) this.radioChanged(); };

  P.onAction = function (a) {
    if (a === 'red') return this.stopRadio();
    if (a === 'green' && !this.editing) return this.sound();
    if (this.previewing && this.ctx.tuner.state.type === 'playing') this.time();
    return Home.prototype.onAction.call(this, a);
  };

  // From a press to the frame after the one that answers it, while the picture plays.
  P.time = function () {
    var self = this, at = performance.now(), took = this.took, store = this.ctx.store;
    if (store.choice('homePicture') !== 'auto') return;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (took.push(performance.now() - at) < PRESSES) return;
        took.sort(function (x, y) { return x - y; });
        if (took.splice(0)[PRESSES / 2] <= App.config.slowPress || self.still()) return;
        store.setSetting('slowHome', true);
        UI.toast('Home shows a still picture now, to stay fast on this TV. Settings can change it');
        self.ctx.refresh(self);
      });
    });
  };

  App.Screens.Full = Full;
})(window.App = window.App || {});
