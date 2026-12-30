// Home: a greeting, then Favorites, Recent (watched lately, not a favorite) and Browse (pinned
// countries and categories, then all of them). Each channel shows once. Before there is anything
// of the person's own, their country's channels come first.
(function (App) {
  'use strict';
  var UI = App.UI;
  var RECENT_SHOWN = 4;
  var START_SHOWN = 8;    // the country's channels at first launch, before "See all"
  var WARM_DELAY = 400;   // ms the focus rests on a channel before its stream is checked

  function Home(ctx) {
    this.ctx = ctx;
    this.section = 'home';
    this.el = UI.el('div', 'screen home');
    // The header: the greeting. The weather, date and time beside it are the shell's.
    this.header = UI.el('div', 'header');
    var hi = UI.el('div', 'hero-hi');
    this.title = UI.el('h1');
    hi.appendChild(this.title);
    this.header.appendChild(hi);
    this.el.appendChild(this.header);
    this.ticker = null;
    this.warmTimer = null;
    this.follow = false;   // watching from Home: come back to the channel it ended on
    this.rows = null;      // built by onShow
  }

  function nothing() {}

  // Full screen from Home, zapping through the channel's own country.
  Home.prototype.play = function (list, i) {
    this.follow = !list[i].r;   // stations are not in Recent
    this.ctx.play(list, i);
  };

  // Items: { id, make(), ok(), fav(), yellow: what fav does, for the hint bar }.
  Home.prototype.channelItems = function (list, showCountry) {
    var ctx = this.ctx, self = this;
    if (this.look) return list;   // the row over the picture draws them itself (js/shelf.js)
    return list.map(function (ch, i) {
      return {
        id: ch.id, ch: ch, yellow: ctx.store.isFav(ch.id) ? 'Remove favorite' : 'Favorite',
        make: function () {
          return UI.channelTile(ch, ctx.store, { showCountry: showCountry, country: ctx.catalog.countryByCode[ch.c], card: true, mark: true });
        },
        ok: function () { self.play(list, i); },
        fav: function () { ctx.toggleFav(ch); }
      };
    });
  };

  Home.prototype.startRow = function () {
    var ctx = this.ctx, code = ctx.localCountry, list = ctx.catalog.listFor('country', code);
    var items = this.channelItems(list, false).slice(0, START_SHOWN);
    if (items.length) items.push({
      make: function () { return UI.actionTile('See all', App.Format.channels(list.length), 'more'); },
      ok: function () { ctx.openList('country', code); },
      fav: nothing
    });
    return { key: 'start', title: ctx.catalog.titleFor('country', code), cls: 'channels', fixed: true, items: items };
  };

  // A door: a circle with its name, or a card in the row over the picture (which says the name and sub in large letters).
  Home.prototype.door = function (id, name, art, ok, cls, sub) {
    var big = !!this.look;
    return { id: id, name: name, sub: sub, fav: nothing, ok: ok, make: function () { return big ? UI.artTile(name, art()) : UI.roundTile(name, art(), cls); } };
  };

  Home.prototype.browseRow = function () {
    var ctx = this.ctx, cat = ctx.catalog, self = this;
    function icon(id) { return function () { return UI.iconArt(id); }; }
    var items = ctx.store.pins().filter(function (p) {   // a pinned country can leave the channel list
      return p.type === 'country' ? cat.countryByCode[p.id] : cat.categoryById[p.id];
    }).map(function (p) {
      var land = p.type === 'country' && cat.countryByCode[p.id];
      var d = self.door(p.type + ':' + p.id, cat.titleFor(p.type, p.id), land ? function () { return UI.flagArt(land); } : icon(p.id),
        function () { ctx.openList(p.type, p.id); }, '', App.Format.channels((land || cat.categoryById[p.id]).count));
      d.yellow = 'Unpin';
      d.fav = function () { ctx.togglePin(p.type, p.id); };
      return d;
    });
    items.push(this.door('countries', 'All countries', icon('countries'), function () { ctx.openCountries(); }, items.length ? 'apart' : '', cat.data.countries.length + ' countries'),
      this.door('categories', 'All categories', icon('categories'), function () { ctx.openCategories(); }, '', cat.data.categories.length + ' categories'),
      this.door('radio', 'Radio', icon('radio'), function () { ctx.goSection('radio'); }, '', 'Stations from every country'));
    return { key: 'browse', title: 'Browse', cls: 'browse', items: items };
  };

  Home.prototype.build = function () {
    var ctx = this.ctx, cat = ctx.catalog, store = ctx.store, self = this;
    var favorites = cat.listFor('favorites'), recent = cat.homeRecent(RECENT_SHOWN);
    var byKey = {
      favorites: { key: 'favorites', title: 'Favorites', cls: 'channels favorites', items: this.channelItems(favorites, true) },
      recent: { key: 'recent', title: 'Recent', cls: 'channels recent', items: this.channelItems(recent, true) }
    };
    var code = ctx.localCountry, land = cat.countryByCode[code];
    if (this.look && land) byKey.country = { key: 'country', code: code, title: land.name, load: function () { return ctx.catalog.listFor('country', code); } };
    byKey.browse = this.browseRow();
    // The person's layout: their order (empty rows included, so they keep their place), minus hidden.
    this.allKeys = App.Nav.arrangeRows(Object.keys(byKey), store.homeOrder());
    var rows = this.allKeys.map(function (k) { return byKey[k]; })
      .filter(function (row) { return (row.load || row.items.length) && !store.isHidden(row.key); });

    var channelsHidden = store.isHidden('favorites') && store.isHidden('recent');
    if (!favorites.length && !recent.length && !channelsHidden && !this.look) {
      var start = this.startRow();
      if (start.items.length) rows.unshift(start);
    }
    if (!rows.length) {  // every row hidden: one tile brings them back (no hunting through Settings)
      rows.push({ key: 'empty', title: 'Home is empty', fixed: true, items: [{
        name: 'Show all rows', sub: 'Bring back every Home row',
        make: function () { return UI.actionTile(this.name, this.sub, 'all'); },
        ok: function () { store.resetHome(); self.onShow(); },
        fav: nothing
      }] });
    }

    // The focus stays on the same tile, even when it moved to another row; else about where it was.
    // At launch: the channel watched last.
    var was = this.rows && this.rows.pos, last = cat.listFor('recent')[0];
    this.pendingFocus = was ? { key: this.rows.rows[was.r].key, c: was.c, id: this.rows.current().id }
      : { key: rows[0].key, c: 0, id: last && last.id };
    if (this.rows) this.el.removeChild(this.rows.el);
    this.rows = this.makeRows(rows);
    this.el.appendChild(this.rows.el);   // focus needs layout (offsets): onShow does it, once attached
    this.tick();
  };

  Home.prototype.makeRows = function (rows) {
    var self = this;
    return new UI.Rows(rows, function (item) { self.onFocus(item); });
  };

  // Focus the tile with this id, in the row with this key if it is there. False: no such tile.
  Home.prototype.focusId = function (id, key) {
    var at = this.rows.find(id, this.rows.rows.map(function (row) { return row.key; }).indexOf(key));
    if (at) this.rows.focus(at);
    return !!at;
  };

  // Resting on a channel checks its stream in the background, so OK starts on one that works.
  Home.prototype.onFocus = function (item) {
    var ctx = this.ctx;
    clearTimeout(this.warmTimer);
    ctx.bar.drop();
    if (item.ch) this.warmTimer = setTimeout(function () { ctx.warm([item.ch]); }, WARM_DELAY);
    if (this.hintsFor !== this.hintKey()) this.showHints();
  };

  // Everything the rows are made from, besides the channel list itself.
  Home.prototype.signature = function () {
    var d = this.ctx.store.d;
    return JSON.stringify([d.favorites, d.pins, d.recent, d.failed, d.home, d.settings, this.ctx.localCountry]);
  };

  // Every few seconds: the greeting.
  Home.prototype.tick = function () {
    this.title.textContent = App.Format.greeting(new Date().getHours());
  };

  Home.prototype.onHide = function () {
    clearInterval(this.ticker);
    clearTimeout(this.warmTimer);
    this.ticker = null;
    this.editing = false;
  };
  Home.prototype.destroy = Home.prototype.onHide;

  Home.prototype.onShow = function () {
    var self = this;
    clearInterval(this.ticker);
    this.ticker = setInterval(function () {
      self.tick();
    }, 10000);
    // Making every tile again costs the TV a freeze: only when something Home shows has changed.
    var sig = this.signature(), cat = this.ctx.catalog;
    if (sig !== this.builtSig || cat !== this.builtFrom) {
      this.build();
      this.builtSig = sig;
      this.builtFrom = cat;
      var p = this.pendingFocus;
      if (!this.focusId(p.id, p.key)) this.rows.restore(p.key, p.c);
    } else this.tick();
    if (this.follow) {
      var last = cat.listFor('recent')[0];
      if (last) this.focusId(last.id);
      this.follow = false;
    }
    if (this.back) this.focusId(this.back.id, this.back.key);
    this.showEditing();
  };

  Home.prototype.row = function () { return this.rows.rows[this.rows.pos.r]; };

  Home.prototype.showEditing = function () {
    var on = this.editing && this.rows.pos ? this.rows.pos.r : -1;
    this.rows.rowEls.forEach(function (el, r) { el.classList.toggle('editing', r === on); });  // the pointer may have left the edited row
    this.showHints();
  };

  // What the yellow button does here.
  Home.prototype.yellow = function () {
    var item = this.rows.current();
    return item.make ? item.yellow : this.ctx.store.isFav(item.id) ? 'Remove favorite' : 'Favorite';
  };

  // What the hint bar depends on: drawn again only when this changes, not on every move.
  Home.prototype.hintKey = function () {
    return [this.editing, this.row().key, this.yellow()].join();
  };

  Home.prototype.showHints = function () {
    var row = this.row(), yellow = this.yellow(), list;
    this.hintsFor = this.hintKey();
    if (this.editing) {
      list = [['updown', 'Move row'], ['', 'Hide row', 'yellow'], ['OK', 'Done']];
      if (row.key === 'favorites' && row.items.length > 1) list.unshift(['leftright', 'Move channel']);
    } else {
      list = [['OK', 'Open'], ['left', 'Menu']];
      if (this.extra) this.extra(list);
      if (yellow) list.push(['', yellow, 'yellow']);
      if (!row.fixed) list.push(['', 'Edit rows', 'blue']);
      list.push(['Back', 'Exit']);
    }
    UI.hints(list);
  };

  // Edit mode (Blue): Up/Down move the focused row, Left/Right the focused favorite, Yellow hides
  // the row, OK/Back/Blue finish.
  Home.prototype.onEdit = function (a) {
    var row = this.row(), store = this.ctx.store;
    if (a === 'up' || a === 'down') {
      var shown = this.rows.rows.map(function (x) { return x.key; });
      store.setHomeOrder(App.Nav.moveKey(this.allKeys, row.key, a, shown));
    } else if ((a === 'left' || a === 'right') && row.key === 'favorites') {
      var ids = row.items.map(function (x) { return x.id; });
      store.setFavorites(App.Nav.moveKey(store.favorites(), this.rows.current().id, a === 'left' ? 'up' : 'down', ids));
    } else if (a === 'fav') {
      store.hideRow(row.key);
      UI.toast('Hidden. Settings > Home shows it again');
      this.editing = false;
    } else if (a === 'ok' || a === 'back' || a === 'blue') {
      this.editing = false;
    }
    this.onShow();
    return true;  // every other key does nothing while editing
  };

  Home.prototype.onAction = function (a) {
    var on = this.rows.current();
    if (this.editing) return this.onEdit(a);
    if (a === 'blue') { if (!this.row().fixed) { this.editing = true; this.showEditing(); } return true; }
    if (a === 'ok') { if (this.look) this.ok(); else on.ok(); return true; }
    if (a === 'fav') { if (on.make) on.fav(); else this.ctx.toggleFav(on); this.onShow(); return true; }
    if (a === 'left' || a === 'right' || a === 'up' || a === 'down') return this.rows.move(a) || (a !== 'left' && a !== 'up');
    return false;
  };

  App.Screens = App.Screens || {};
  App.Screens.Home = Home;
})(window.App = window.App || {});
