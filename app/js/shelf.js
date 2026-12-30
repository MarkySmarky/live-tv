// The one row of channels, low over the picture and the same everywhere: Home, a list, and over a channel in full screen.
// Left and Right change the channel, Up and Down the list. The chosen card always stands on the left: the row slides under it.
// Only the list you are on is drawn, and only the cards in view and one or two beside them: a country can have a thousand.
(function (App) {
  'use strict';
  var UI = App.UI;
  var STEP = 270, BEFORE = 2, AFTER = 7, PAGE = 6;

  // rows: [{ title, items, or load() for a list that is made when somebody goes there }]. An item is a channel, or
  // { name, make(), ok() }. o: { store, onFocus(item), ok(item) }.
  function Shelf(rows, o) {
    this.rows = rows;
    this.o = o;
    this.mem = [];
    this.pos = null;
    this.lines = {};                                       // the lists around this one stay drawn: their logos needn't load again
    this.el = UI.el('div', 'shelf');
    this.title = this.el.appendChild(UI.el('h2'));
    this.below = this.el.appendChild(UI.el('div', 'below'));
  }
  var P = Shelf.prototype;

  P.items = function (r) { var row = this.rows[r]; return row.items || (row.items = row.load()); };
  P.current = function () { return this.pos && this.items(this.pos.r)[this.pos.c]; };

  P.focus = function (pos) {
    var was = this.pos, turn = !was || was.r !== pos.r, line, k;
    this.pos = pos;
    this.mem[pos.r] = pos.c;
    this.el.classList.remove('blurred');
    if (turn) {
      if (was) this.el.removeChild(this.lines[was.r].el);
      for (k in this.lines) if (Math.abs(k - pos.r) > 2) delete this.lines[k];
      line = this.lines[pos.r] = this.lines[pos.r] || { el: UI.el('div', 'line') };
      line.el.className = 'line' + (!was ? '' : was.r < pos.r ? ' from-below' : ' from-above');
      this.el.appendChild(line.el);
      this.el.classList.toggle('favorites', this.rows[pos.r].key === 'favorites');
    }
    this.draw();
    this.o.onFocus(this.current());
  };

  P.draw = function () {
    var line = this.lines[this.pos.r], items = this.items(this.pos.r), at = this.pos.c, kept = false, i, t;
    var from = Math.max(0, at - BEFORE), to = Math.min(items.length - 1, at + AFTER);
    for (i in line.tiles) if (i >= from && i <= to) kept = true;
    if (!kept) {                                           // new, or a jump: nothing to slide
      line.el.textContent = '';
      line.tiles = {};
      line.track = line.el.appendChild(UI.el('div', 'track'));
    }
    for (i in line.tiles) if (i < from || i > to) { line.track.removeChild(line.tiles[i]); delete line.tiles[i]; }
    for (i = to; i >= from; i--) {
      t = line.tiles[i] = line.tiles[i] || line.track.insertBefore(this.tile(items[i], i), line.tiles[i + 1] || null);
      t.classList.toggle('focused', i === at);
      t.classList.toggle('past', i < at);
      t.classList.toggle('now', items[i] === this.now);    // the channel that plays, while somebody looks around
    }
    line.track.style.transform = 'translateX(' + -at * STEP + 'px)';
    this.words();
  };

  P.tile = function (item, i) {
    var self = this, t = item.make ? item.make() : UI.channelTile(item, this.o.store, { card: true, bare: true });
    t.style.left = i * STEP + 'px';
    t.addEventListener('click', function () {              // the first click brings a card to the left, the next one opens it
      if (i === self.pos.c && !self.el.classList.contains('blurred')) self.o.ok(item); else self.focus({ r: self.pos.r, c: i });
    });
    return t;
  };

  // "Favorites  2 of 7" above the row, and the next list's name below it.
  P.words = function () {
    var r = this.pos.r, row = this.rows[r], item = this.current(), next = this.step(1), below = next < 0 ? '' : this.rows[next].title;
    this.title.textContent = row.title + ' ';
    this.title.appendChild(UI.el('span', null, this.editing ? 'List ' + (r + 1) + ' of ' + this.rows.length
      : item.o ? 'Channel ' + item.o : this.pos.c + 1 + ' of ' + this.items(r).length));
    if (this.told === below) return;
    this.told = below;
    if (below) UI.label(this.below, 'down', below); else this.below.textContent = '';
  };

  // The next list with something in it, or -1.
  P.step = function (d) {
    for (var r = this.pos.r + d; this.rows[r]; r += d) if (this.items(r).length) return r;
    return -1;
  };

  P.move = function (dir) {
    var r = this.pos.r, c = this.pos.c;
    if (dir === 'left') c--;
    else if (dir === 'right') c++;
    else { r = this.step(dir === 'up' ? -1 : 1); c = this.mem[r] || 0; }
    if (r < 0 || !this.items(r)[c]) return false;
    this.focus({ r: r, c: c });
    return true;
  };
  P.page = function (d) {
    var r = this.pos.r;
    this.focus({ r: r, c: Math.max(0, Math.min(this.items(r).length - 1, this.pos.c + d * PAGE)) });
  };

  // The card of this channel, in list r if it is there, else in the first that has it.
  P.find = function (id, r) {
    var self = this, at = -1;
    function has(k) {
      at = -1;
      self.items(k).some(function (x, c) { if (x.id === id) at = c; return at >= 0; });
      return at >= 0 && { r: k, c: at };
    }
    var hit = r >= 0 && has(r);
    for (var k = 0; id && !hit && k < this.rows.length; k++) hit = has(k);
    return hit;
  };

  // About where the focus was, after the lists changed.
  P.restore = function (key, c) {
    var r = 0;
    this.rows.forEach(function (row, k) { if (row.key === key) r = k; });
    this.focus({ r: r, c: Math.min(c, this.items(r).length - 1) });
  };

  // The focus is elsewhere on the screen, or here again.
  P.blur = function () { this.el.classList.add('blurred'); };
  P.unblur = function () { this.el.classList.remove('blurred'); };

  // The badges changed: the chosen card again, or all of this list's.
  P.refresh = function (all) {
    var line = this.lines[this.pos.r], c = this.pos.c;
    if (all) line.tiles = {}; else { line.track.removeChild(line.tiles[c]); delete line.tiles[c]; }
    this.draw();
  };

  App.Shelf = Shelf;
})(window.App = window.App || {});
