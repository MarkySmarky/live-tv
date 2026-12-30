// The weather's place, from Settings: where the TV is, or a town found by its name.
(function (App) {
  'use strict';
  var UI = App.UI;

  function Place(ctx) {
    var self = this;
    this.ctx = ctx;
    this.section = 'settings';
    this.el = UI.el('div', 'screen settings');
    var header = this.el.appendChild(UI.el('div', 'header'));
    header.appendChild(UI.el('h1', null, 'Weather for'));
    this.input = header.appendChild(UI.el('input', 'search-input'));
    this.input.type = 'text';
    this.input.placeholder = 'Town or city…';
    this.input.addEventListener('input', function () {
      clearTimeout(self.timer);
      self.timer = setTimeout(function () { self.search(); }, 350);
    });
    this.input.addEventListener('click', function () { self.focus(-1); });
    this.list = this.el.appendChild(UI.el('div', 'settings-list'));
    this.note = this.el.appendChild(UI.el('div', 'empty'));
    this.index = 0;
    this.fill([]);
  }
  var P = Place.prototype;

  // The first line is always "where this TV is".
  P.fill = function (places) {
    var self = this;
    this.places = [null].concat(places);
    this.list.textContent = '';
    this.els = this.places.map(function (p, i) {
      var line = self.list.appendChild(UI.el('div', 'setting')), text = line.appendChild(UI.el('div'));
      text.appendChild(UI.el('div', 'sname', p ? p.n : 'Where this TV is'));
      text.appendChild(UI.el('div', 'shelp', p ? p.where : 'Found from its internet address, so it can be a nearby town'));
      line.addEventListener('click', function () { self.pick(i); });
      return line;
    });
  };

  P.search = function () {
    var self = this, q = this.input.value.trim();
    this.note.textContent = '';
    if (q.length < 2) { this.fill([]); return; }
    this.ctx.weather.find(q).then(function (places) {
      if (!places.length) self.note.textContent = 'No town called “' + q + '”';
      return places;
    }, function () {
      self.note.textContent = 'Could not look for it. Is the TV online?';
      return [];
    }).then(function (places) {
      if (q !== self.input.value.trim()) return;    // typed on since
      self.fill(places);
      if (self.index >= 0) self.focus(Math.min(self.index, places.length));
    });
  };

  // i: a line, or -1 for the text field.
  P.focus = function (i) {
    if (this.els[this.index]) this.els[this.index].classList.remove('focused');
    this.index = i;
    this.input.classList.toggle('focused', i < 0);
    if (i < 0) this.input.focus(); else { this.input.blur(); this.els[i].classList.add('focused'); }
  };

  P.pick = function (i) {
    var p = this.places[i];
    this.ctx.store.setPlace(p && { n: p.n, c: p.c, lat: p.lat, lon: p.lon });
    this.ctx.back();
  };

  P.onShow = function () {
    this.focus(this.index);
    UI.hints([['OK', 'Choose'], ['up', 'Search'], ['Back', 'Settings']]);
  };
  P.onHide = P.destroy = function () { clearTimeout(this.timer); this.input.blur(); };

  P.onAction = function (a) {
    if (a === 'up') this.focus(Math.max(-1, this.index - 1));
    else if (a === 'down') this.focus(Math.min(this.els.length - 1, this.index + 1));
    else if (a === 'ok') { if (this.index < 0) this.focus(this.els.length > 1 ? 1 : 0); else this.pick(this.index); }
    else return false;
    return true;
  };

  App.Screens = App.Screens || {};
  App.Screens.Place = Place;
})(window.App = window.App || {});
