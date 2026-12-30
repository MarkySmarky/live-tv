// Guide lists: numbered channels with a live preview of the focused one.
(function (App) {
  'use strict';
  var UI = App.UI;
  var GRID = { cols: 5, tileH: 250, rowGap: 30, colGap: 30, height: 800 };

  function gridOpts(extra) {
    var o = {};
    for (var k in GRID) o[k] = GRID[k];
    for (var j in extra) o[j] = extra[j];
    return o;
  }

  // ----- Guide panel: numbered channel rows + a live preview of the focused one -----
  var PREVIEW = { left: 770, top: 170, width: 1120, height: 630 }; // screen px, the video's spot (.preview in styles.css)
  var LIST = { tileH: 92, rowGap: 8, height: 844 };
  var REST = 120; // ms without a move before the box beside the list follows
  var PAGE = 8; // rows per CH+/CH- page

  // p: the show that search found on this channel, told instead of the country.
  function guideRow(ctx, ch, i, showCountry, p) {
    var t = UI.el('div', 'tile grow');
    t.appendChild(UI.el('div', 'num', String(i + 1)));
    t.appendChild(UI.plate(ch, 'lg'));
    var info = UI.el('div', 'info'), country = ctx.catalog.countryByCode[ch.c];
    info.appendChild(UI.el('div', 'name', ch.n));
    if (p) {
      var when = info.appendChild(UI.el('div', 'where'));
      when.appendChild(UI.el('span', 'found-show', p.title)).dir = 'auto';
      when.appendChild(UI.el('span', null, '\u00a0· ' + (Date.parse(p.since) <= Date.now() ? 'Now' : App.Epg.clock(p.since))));
    } else if (showCountry && country) info.appendChild(UI.where(country, ch.r && !ctx.stations));
    t.appendChild(info);
    if (ctx.store.isFav(ch.id)) t.appendChild(UI.favBadge('favorites'));
    if (ctx.store.isFailed(ch.id)) {
      t.classList.add('failed');
      t.appendChild(UI.el('div', 'badge off', 'May be off-air'));
    }
    return t;
  }

  // opts: {items, showCountry, place, onOk(i), emptyText, shows}
  // shows: optional, channel id -> the show to tell on its row.
  // place: the country in the page's title; its flag isn't shown again here.
  function GuidePanel(ctx, opts) {
    var self = this;
    this.ctx = ctx;
    this.o = opts;
    this.items = opts.items;
    this.place = opts.place;
    this.timer = null;
    this.el = UI.el('div', 'guide');
    this.grid = new UI.VirtualGrid(gridOpts({
      items: this.items, cols: 1, tileH: LIST.tileH, rowGap: LIST.rowGap, colGap: 0,
      height: opts.height || LIST.height, emptyText: opts.emptyText,
      make: function (ch, i) { return guideRow(ctx, ch, i, opts.showCountry, opts.shows && opts.shows[ch.id]); },
      ok: function (ch, i) { opts.onOk(i); },
      onFocus: function () { self.focusChanged(); }
    }));
    this.grid.el.classList.add('guide-list');
    this.el.appendChild(this.grid.el);
    this.box = UI.el('div', 'preview');
    this.pstate = UI.el('div', 'pstate');
    this.box.appendChild(this.pstate);
    this.el.appendChild(this.box);
    this.info = UI.el('div', 'preview-info');
    this.el.appendChild(this.info);
    if (!this.items.length) this.el.classList.add('bare');  // no cards around nothing
  }

  GuidePanel.prototype.current = function () { return this.items[this.grid.index]; };
  Object.defineProperty(GuidePanel.prototype, 'index', { get: function () { return this.grid.index; } });

  GuidePanel.prototype.move = function (dir) { return this.grid.move(dir); };
  GuidePanel.prototype.page = function (delta) {
    if (!this.items.length) return;
    this.grid.setIndex(Math.max(0, Math.min(this.items.length - 1, this.grid.index + delta * PAGE)));
  };
  GuidePanel.prototype.focusFirst = function (i) { if (this.items.length) this.grid.setIndex(i || 0); };
  GuidePanel.prototype.blur = function () { this.grid.blur(); };
  GuidePanel.prototype.refocus = function () { if (this.items.length) this.grid.refocus(); };
  GuidePanel.prototype.refreshRow = function (i) { this.grid.refreshTile(i); };

  // Focus moved: the old preview stops at once. The box follows when the focus rests: drawing it for every row passed
  // took an LG from 59 frames a second to 20.
  GuidePanel.prototype.focusChanged = function () {
    var self = this, ch = this.current();
    clearTimeout(this.timer);
    clearTimeout(this.warmTimer);
    if (!ch) return;
    if (this.previewing && this.previewing !== ch.id) this.hushPreview();
    if (this.shown) this.timer = setTimeout(function () { self.rested(ch); }, REST);
    else this.rested(ch);
  };

  // Show the channel's plate and name, and tune after a rest.
  GuidePanel.prototype.rested = function (ch) {
    this.shown = true;
    this.showInfo(ch);
    if (this.held()) return;
    if (this.previewing === ch.id) return;
    this.showState({ type: 'idle', channel: ch });
    var self = this, i = this.grid.index, items = this.items;
    this.warmTimer = setTimeout(function () {          // the focused channel and its neighbours
      if (self.ctx.warm) self.ctx.warm([items[i], items[i + 1], items[i - 1]]);
    }, 150 - REST);
    this.timer = setTimeout(function () { self.startPreview(); }, (App.config.previewDelay || 750) - REST);
  };

  GuidePanel.prototype.showInfo = function (ch) {
    var cat = this.ctx.catalog, info = this.info, country = cat.countryByCode[ch.c];
    var category = ch.k.length && cat.categoryById[ch.k[0]] ? cat.categoryById[ch.k[0]].name : '';
    var guided = !!App.Epg.ids[ch.id], who = UI.el('div', 'who');
    var flag = country && this.flagOf === country.code && info.querySelector('.flag, .flag-name');   // the same country: nothing to load again
    this.flagOf = country && country.code;
    info.innerHTML = '';
    info.classList.toggle('has-guide', guided);             // known before the guide loads, so nothing jumps
    var title = who.appendChild(UI.el('div', 'title'));
    title.appendChild(UI.el('span', null, ch.n));
    if (country && !(this.place && this.place.code === country.code)) title.appendChild(flag || UI.flag(country));
    who.appendChild(UI.el('div', 'sub', category));
    info.appendChild(who);
    var turn = this.infoTurn = (this.infoTurn || 0) + 1, self = this;
    if (!guided) return;
    function show(p) {
      var s = UI.el('div', 'show', p.title);
      s.setAttribute('dir', 'auto');                         // Hebrew and Arabic titles read right to left
      return s;
    }
    App.Epg.lookup(ch.id, function (r) {
      if (self.infoTurn !== turn) return;                    // the panel was redrawn while the guide loaded
      if (!r) { info.classList.remove('has-guide'); return; }
      var box = UI.el('div', 'onnow'), now = UI.el('div', 'now'), bar = UI.el('i', 'prog'), fill = UI.el('i'), later = UI.el('div', 'later');
      now.appendChild(show(r.now));
      now.appendChild(UI.el('div', 'times', App.Epg.clock(r.now.since) + ' – ' + App.Epg.clock(r.now.till)));
      box.appendChild(now);
      fill.style.width = Math.round(100 * r.progress) + '%';
      bar.appendChild(fill);
      box.appendChild(bar);
      r.list.slice(r.at + 1, r.at + 3).forEach(function (p) {
        var next = UI.el('div', 'next');
        next.appendChild(UI.el('div', 'at', App.Epg.clock(p.since)));
        next.appendChild(show(p));
        later.appendChild(next);
      });
      box.appendChild(later);
      info.appendChild(box);
      if (self.arrange) self.arrange(info);                  // the show is the headline
    });
  };

  // ctx.bar may hold the preview back (the radio plays on, or was stopped): then the box says so.
  GuidePanel.prototype.held = function () {
    var ch = this.current(), st = ch && this.ctx.bar.holds(ch, this.ctx.stations);
    if (st) {
      clearTimeout(this.timer);
      clearTimeout(this.warmTimer);
      if (this.ctx.bar.on) this.previewing = null;    // the tuner is the radio's now: nothing here to stop or hush
      this.showState(st);
    }
    return !!st;
  };

  // sound, silent or off. Silent radio is no preview.
  GuidePanel.prototype.how = function (ch) {
    var how = this.ctx.store.choice('preview');
    if (how !== 'off' && this.silent) how = 'silent';
    return ch.r && how === 'silent' ? 'off' : how;
  };

  GuidePanel.prototype.startPreview = function () {
    var ch = this.current(), self = this, tuner = this.ctx.tuner, how;
    if (!ch || this.held()) return;
    how = this.how(ch);
    clearTimeout(this.timer);
    if (how === 'off') { this.previewing = null; tuner.stop(); this.showState({ type: 'idle', channel: ch }); return; }  // back from the player: its sound ends here
    this.previewing = ch.id;
    tuner.place(this.spot === undefined ? PREVIEW : this.spot);
    tuner.setMuted(how === 'silent');
    tuner.tune(ch, function (st) { self.onState(ch, st); });
  };

  GuidePanel.prototype.stopPreview = function () {
    clearTimeout(this.timer);
    clearTimeout(this.warmTimer);
    if (this.previewing) this.ctx.tuner.stop();
    this.previewing = null;
  };

  GuidePanel.prototype.hushPreview = function () {
    clearTimeout(this.timer);
    clearTimeout(this.warmTimer);
    this.ctx.tuner.hush();
    this.previewing = null;
  };

  // Back from the player on channel i: focus it and keep its stream (no second tune-in).
  GuidePanel.prototype.resumeAt = function (i) {
    if (!this.items.length) return;
    this.previewing = null;
    this.shown = false;                                    // the box follows at once
    this.grid.setIndex(Math.max(0, Math.min(i, this.items.length - 1)));
    if (!this.shown) this.rested(this.current());          // Signal's Home says nothing when the place is the same
    this.startPreview();
  };

  GuidePanel.prototype.onState = function (ch, st) {
    var store = this.ctx.store;
    if (ch !== this.current()) return;
    this.showState(st);
    if (st.type === 'playing') store.clearFailed(ch.id);  // previews never count as watching
    if (st.type === 'offair') {
      this.previewing = null;
      store.markFailed(ch.id, st.reason);
      this.refreshRow(this.grid.index);                    // badge only: the order stays put
    }
  };

  GuidePanel.prototype.showState = function (st) {
    var p = this.pstate, ch = st.channel;
    p.className = 'pstate ' + st.type + (ch.r ? ' radio' : '');
    var key = st.station ? ch.id + ' ' + st.station.id : '';
    if (key && key === this.radioBox) return;              // the same words: a radio hiccup draws nothing again
    this.radioBox = key;
    if (ch.r && st.type !== 'offair') { this.showStation(st); return; }
    this.disc = '';
    p.innerHTML = '';
    var mid = UI.el('div', 'mid');
    // Idle shows the tuning card already, so the logo doesn't jump from full-box to card.
    if (st.type === 'idle') {
      mid.appendChild(UI.plate(ch, 'mini lit', true));
      if (st.station) mid.appendChild(radioLine(st.station));
      if (st.note) mid.appendChild(UI.el('div', 'note', st.note));
      if (st.station) mid.appendChild(this.stopButton());
    }
    if (st.type === 'tuning') {
      mid.appendChild(UI.plate(ch, 'mini lit', true));
      mid.appendChild(UI.el('div', 'note', st.source > 1 ? 'Trying source ' + st.source + ' of ' + st.total : 'Connecting…'));
      mid.appendChild(UI.loadbar());
    } else if (st.type === 'offair') {
      mid.appendChild(UI.el('div', 'msg', App.Format.offAirShort(st.reason)));
      mid.appendChild(UI.el('div', 'note', 'Streams come and go. Try another ' + (ch.r ? 'station.' : 'channel.')));
    } else if (st.type === 'buffering') {
      var b = UI.el('div', 'buffer-badge');
      b.appendChild(UI.spinner());
      b.appendChild(UI.el('span', null, st.note));
      p.appendChild(b);
    }
    if (mid.firstChild) p.appendChild(mid);
  };

  // "Radio is playing: <station>", with the player's sound bars.
  function radioLine(station) {
    var line = UI.el('div', 'radio-is playing');
    line.appendChild(UI.waves(4));
    line.appendChild(UI.el('span', null, 'Radio is playing: '));
    line.appendChild(UI.el('span', 'station', station.n)).dir = 'auto';
    return line;
  }

  GuidePanel.prototype.stopButton = function () {
    var self = this, b = UI.el('div', 'button stop-radio');
    b.appendChild(UI.el('i', 'red-key'));
    b.appendChild(UI.el('span', null, 'Stop radio'));
    b.addEventListener('click', function () { self.stopRadio(); });
    return b;
  };

  // The red button, or a click on the line that says so: the radio stops and the preview starts at once.
  GuidePanel.prototype.stopRadio = function () {
    if (!this.radioBox) return false;
    this.ctx.bar.stop();                                   // onRadio() follows, and takes the words away
    this.startPreview();
    return true;
  };

  // The radio played, stopped or changed. A preview it held back comes once it is off.
  GuidePanel.prototype.radioChanged = function () {
    var held = !!this.radioBox;
    if (!this.held() && held && !this.ctx.bar.on) {
      this.radioBox = '';
      this.focusChanged();
    }
  };

  // Radio: the logo stays through every state, so that it isn't loaded again.
  GuidePanel.prototype.showStation = function (st) {
    var p = this.pstate, ch = st.channel;
    if (this.disc !== ch.id) {
      this.disc = ch.id;
      p.innerHTML = '';
      var mid = p.appendChild(UI.el('div', 'mid'));
      mid.appendChild(UI.disc(ch, 'mini'));
      this.note = mid.appendChild(UI.el('div', 'note'));
      mid.appendChild(UI.loadbar());
    }
    this.note.textContent = st.type === 'tuning' ? 'Connecting…' : st.note || '';
  };

  GuidePanel.prototype.destroy = function () { this.stopPreview(); };

  // ----- What every screen over the whole-screen picture has: Home (full.js), a channel list (below), and the row over a
  // channel (player.js) takes its words. The row is js/shelf.js. -----
  function Wide() {}
  var W = Wide.prototype = Object.create(GuidePanel.prototype);

  W.stand = function () {
    this.spot = App.cover;
    this.el.appendChild(UI.el('div', 'curtain'));          // between the picture and everything else until it plays
    this.pstate = this.el.appendChild(UI.el('div', 'pstate'));
    this.info = this.el.appendChild(UI.el('div', 'full-info hero'));
    this.items = [];                                       // the list the focused channel is in
    this.grid = { index: 0 };                              // what GuidePanel asks of its list
  };
  // Settings: the size of the name, and what is on.
  W.words = function () {
    var store = this.ctx.store;
    return ' name-' + store.choice('homeName') + (store.choice('homeShow') === 'off' ? ' noshow' : '') + (this.el && this.el.classList.contains('live') ? ' live' : '');
  };
  W.shelf = function (rows) {
    var self = this;
    return new App.Shelf(rows, { store: this.ctx.store, onFocus: function (item) { self.onFocus(item); }, ok: function () { self.ok(); } });
  };
  // A card that is no channel leaves the picture as it is: only the words are its own.
  W.attend = function (item) {
    var self = this;
    if (!item.make) {
      this.items = this.rows.items(this.rows.pos.r);
      this.grid.index = this.rows.pos.c;
      this.focusChanged();
      return;
    }
    clearTimeout(this.timer);
    clearTimeout(this.warmTimer);
    this.timer = setTimeout(function () { self.showItem(item); }, REST);
  };
  W.showItem = function (item) {
    var who = UI.el('div', 'who');
    this.infoTurn++;
    this.flagOf = null;
    if (!this.previewing) this.el.classList.remove('live');  // passed channels on the way here: no picture that stands still
    this.info.innerHTML = '';
    this.info.classList.remove('has-guide');
    who.appendChild(UI.el('div', 'title', item.name));
    who.appendChild(UI.el('div', 'sub', item.sub));
    this.info.appendChild(who);
  };
  W.refreshRow = function () { this.rows.refresh(); };

  // The copies of the name that light up while the channel loads (.run in styles.css).
  W.showInfo = function (ch) {
    GuidePanel.prototype.showInfo.call(this, ch);
    var name = this.info.querySelector('.title span'), sub = this.info.querySelector('.sub');
    if (sub.textContent === this.rows.rows[this.rows.pos.r].title) sub.textContent = '';   // the list is called that too
    for (var i = 0; i < 5; i++) name.appendChild(UI.el('div', 'run')).setAttribute('data-name', ch.n);
  };

  // Under the show: when it began, how far it is, when it ends.
  W.arrange = function (info) {
    var times = info.querySelector('.times'), hours = times.textContent.split(' – ');
    times.textContent = hours[0];
    times.appendChild(info.querySelector('.prog'));
    times.appendChild(document.createTextNode(hours[1]));
    info.querySelector('.onnow').insertBefore(times, info.querySelector('.later'));
    [].forEach.call(info.querySelectorAll('.at'), function (at) { at.textContent = 'Next'; });
  };

  // While the radio plays, or on a station: bars, which rise when the station is heard. Its name is in the player on Home, and in words where there is none.
  W.station = function (st) {
    var bar = this.ctx.bar, c = this.el.classList, own = st && st.channel.r, on = !!(bar.on || own);
    if (on && !this.bars) {
      this.bars = this.el.insertBefore(UI.bars(32, 4, 30, function (i, b) {
        b.style.opacity = i / 42;                        // faint beside the words
        return 190 + 75 * Math.sin(i * 0.42) + 65 * Math.sin(i * 1.7) + 45 * Math.sin(i * 3.1);
      }), this.info);
    }
    c.toggle('radio-on', on);
    c.toggle('named', bar.on && bar.shown());
    c.toggle('heard', on && (own && !bar.on ? st : bar.st).type === 'playing');
  };

  // Until the picture comes, only light runs through the channel's name: no box, no words.
  W.showState = function (st) {
    var opening = (st.type === 'idle' || st.type === 'tuning') && !st.station && !st.note && this.how(st.channel) !== 'off';
    this.station(st);
    this.el.classList.toggle('live', !st.channel.r && (st.type === 'playing' || st.type === 'buffering'));
    this.el.classList.toggle('opening', opening);
    if (!opening) return GuidePanel.prototype.showState.call(this, st);
    this.radioBox = this.disc = '';
    this.pstate.className = 'pstate ' + st.type;
    this.pstate.innerHTML = '';
  };

  // ----- Channel list screen: Home's row, with a country's categories or a category's countries below each other -----
  // country: optional, a category in one country: that country's page, on this category.
  function ChannelList(ctx, type, id, country) {
    this.ctx = ctx;
    this.type = country ? 'country' : type;
    this.id = country || id;
    this.section = type === 'favorites' ? 'favorites' : null;
    this.wide = ' full over wide' + (ctx.store.choice('sideMenu') === 'shown' ? ' beside' : '');   // app.js: the clock and the hints stand over a picture
    this.el = UI.el('div', 'screen list' + this.wide + (this.section ? ' favorites' : '') + this.words());
    this.place = ctx.catalog.countryByCode[this.id];
    this.stand();
    var header = this.el.appendChild(UI.el('div', 'header'));
    header.appendChild(UI.title(ctx.catalog.titleFor(this.type, this.id), this.place));
    this.build(0, 0, country && id);
  }
  var L = ChannelList.prototype = Object.create(W);

  L.lists = function () {
    var cat = this.ctx.catalog, type = this.type, id = this.id;
    function part(title, category, country) { return { title: title, id: type === 'country' ? category : country, load: function () { return cat.listFor('category', category, country); } }; }
    var rows = [{ title: type === 'category' ? 'All countries' : 'All channels', items: cat.listFor(type, id), code: type === 'country' && id }];
    if (type === 'country') return rows.concat(cat.categoriesIn(id).map(function (k) { return part(k.name, k.id, id); }));
    if (type !== 'category') return rows;
    var some = cat.countrySections(cat.local, id), mine = some.mine;
    return rows.concat(mine.concat(some.az.filter(function (c) { return mine.indexOf(c) < 0; })).map(function (c) { return part(c.name, id, c.code); }));
  };

  // start: a category's or a country's id, to open on its list.
  L.build = function (r, c, start) {
    var rows = this.lists(), cat = this.ctx.catalog, n = rows[0].items.length;
    if (this.rows) this.el.removeChild(this.rows.el);
    this.rows = null;
    if (!n) {
      this.stopPreview();
      this.info.innerHTML = '';
      this.el.appendChild(UI.el('div', 'empty', this.section ? 'No favorites yet. Press Yellow on any channel to add it.'
        : cat.byCountry[this.id] || cat.byCategory[this.id] ? "Every channel here failed recently. Settings > Channels that didn't play shows them." : 'No channels.'));
      return;
    }
    this.rows = this.shelf(rows);
    this.el.appendChild(this.rows.el);
    if (start) rows.forEach(function (row, k) { if (row.id === start) r = k; });
    if (!this.rows.items(r).length) r = 0;
    this.rows.focus({ r: r, c: Math.min(c, this.rows.items(r).length - 1) });
  };

  L.onFocus = function (item) {
    this.attend(item);
    if (this.stars && this.fav !== this.ctx.store.isFav(item.id)) this.hints();
  };

  L.ok = function () {
    var self = this, pos = this.rows.pos;
    clearTimeout(this.timer);
    this.ctx.play(this.items, pos.c, function (c, r) {     // the stream goes on here, on the channel it ended on
      self.resumed = true;
      self.previewing = null;
      self.shown = false;                                  // the words come at once
      self.rows.focus({ r: r === undefined ? pos.r : r, c: Math.max(0, c) });
      self.startPreview();
    }, this.ctx.catalog.titleFor(this.type, this.id), null, this.rows.rows, pos.r);
  };

  L.onShow = function () {
    // Favorites can change while watching; other lists keep their order until reopened.
    if (this.section && (this.rows ? this.rows.items(0).length : 0) !== this.ctx.catalog.listFor('favorites').length) this.build(0, this.rows ? this.rows.pos.c : 0);
    else if (this.rows) {
      if (this.stars !== this.marks()) this.rows.refresh(true);
      if (!this.resumed && !this.previewing) this.focusChanged();
    }
    this.resumed = false;
    this.hints();
  };

  // What the cards' badges depend on.
  L.marks = function () { var d = this.ctx.store.d; return JSON.stringify([d.favorites, d.failed]); };

  L.hints = function () {
    this.stars = this.marks();
    var store = this.ctx.store, pinned = store.isPinned(this.type, this.id);
    this.fav = !!this.rows && store.isFav(this.rows.current().id);
    UI.hints((this.rows ? [['OK', 'Full screen']].concat(this.rows.rows.length > 1 ? [['updown', 'More lists']] : []) : []).concat([['left', 'Menu']],
      this.rows ? [['', this.fav ? 'Remove favorite' : 'Favorite', 'yellow']] : [], this.section ? [] : [['', pinned ? 'Unpin from Home' : 'Pin to Home', 'blue']], [['Back', 'Back']]));
  };

  L.onRadio = function () { if (this.rows) this.radioChanged(); };
  L.onHide = function () { clearTimeout(this.timer); this.stars = this.marks(); };
  L.onVisibility = function (hidden) { if (hidden) this.stopPreview(); else this.focusChanged(); };

  L.onAction = function (a) {
    var rows = this.rows, on = rows && rows.current();
    if (a === 'red') return this.stopRadio();
    if (a === 'blue') {
      if (!this.section) { this.ctx.togglePin(this.type, this.id); this.hints(); }
      return true;
    }
    if (!on) return false;
    if (a === 'up' || a === 'down' || a === 'left' || a === 'right') return rows.move(a) || a !== 'left';   // Left from the first card: the side menu
    if (a === 'chup' || a === 'chdown') { rows.page(a === 'chup' ? 1 : -1); return true; }
    if (a === 'ok') { this.ok(); return true; }
    if (a === 'fav') {
      this.ctx.toggleFav(on);
      if (this.section) this.build(0, rows.pos.c); else rows.refresh();
      this.hints();
      return true;
    }
    return false;
  };

  App.Screens = App.Screens || {};
  App.Screens.ChannelList = ChannelList;
  App.Screens.GuidePanel = GuidePanel;
  App.Screens.guideRow = guideRow;
  App.Screens.Wide = Wide;
  App.Screens.gridOpts = gridOpts;
})(window.App = window.App || {});
