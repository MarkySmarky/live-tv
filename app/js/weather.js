// The weather on Home, beside the clock: now, or now and the next days (Settings). In the page's shell like the
// clock, so it works on every Home, and it never takes the focus.
// Where: the place chosen in Settings, else about where the TV's internet address is. Asked for only once Home
// stands, and not at all when it is off: the weather never delays anything, and without an answer nothing shows.
(function (App) {
  'use strict';
  var KEY = 'livetv.weather', MIN = 60e3, FRESH = 30 * MIN, RETRY = 10 * MIN, OLD = 180 * MIN, MOVED = 24 * 60 * MIN;
  var FAHRENHEIT = ['US', 'BS', 'BZ', 'KY', 'LR', 'PW', 'FM', 'MH'];   // countries that use it

  // The World Meteorological Organization's codes. → [icon, words]
  function sky(code, day) {
    if (code < 2) return [day ? 'sun' : 'moon', 'Clear'];
    if (code === 2) return [day ? 'weather' : 'cloud', 'Partly cloudy'];
    if (code < 45) return ['cloud', 'Cloudy'];
    if (code < 51) return ['fog', 'Fog'];
    if (code > 94) return ['storm', 'Storm'];
    return (code > 70 && code < 78) || code === 85 || code === 86 ? ['snow', 'Snow'] : ['rain', 'Rain'];
  }

  function num(v) {
    var n = typeof v === 'string' && v ? +v : v;
    if (typeof n !== 'number' || !isFinite(n)) throw new Error('not a number');
    return n;
  }
  function round(v) { return Math.round(num(v) * 100) / 100; }   // about a kilometre: enough for the weather, and no more than that is sent

  // Towns are found only in the language they are typed in.
  function language(s) { return /[\u0590-\u05ff]/.test(s) ? 'he' : /[\u0600-\u06ff]/.test(s) ? 'ar' : /[\u0400-\u04ff]/.test(s) ? 'ru' : 'en'; }

  // A place from either service (an address without a known town: its country): { n: name, c: country code, lat, lon }.
  function place(p) { return { n: p.city || p.name || p.country || '', c: p.country_code || '', lat: round(p.latitude), lon: round(p.longitude) }; }

  // The answer, checked: { t, code, day, days: [{ d, code, hi, lo }] }, in Celsius.
  function read(r) {
    var c = r.current, d = r.daily;
    return { t: num(c.temperature_2m), code: num(c.weather_code), day: !!c.is_day, days: d.time.map(function (t, i) {
      return { d: String(t), code: num(d.weather_code[i]), hi: num(d.temperature_2m_max[i]), lo: num(d.temperature_2m_min[i]) };
    }) };
  }

  // o = { load(url, ms) → Promise<JSON>, store, storage, el?, now? }
  function Weather(o) {
    this.o = o;
    this.now = o.now || function () { return Date.now(); };
    this.ready = false;    // Home stands and has settled: it may ask
    this.home = null;      // the Home on screen, or null
    this.tried = 0;
    this.d = null;         // remembered on the TV: { auto, autoAt: the place found, at, key: when and where w is from, w }
  }
  var P = Weather.prototype;

  P.saved = function () {
    if (!this.d) {
      try { this.d = JSON.parse(this.o.storage.getItem(KEY)); } catch (e) { /* none */ }
      if (!this.d || typeof this.d !== 'object') this.d = {};
    }
    return this.d;
  };

  P.place = function () { return this.o.store.place() || this.saved().auto || null; };
  function keyOf(p) { return p ? p.lat + ',' + p.lon : ''; }

  // What to show: null when there is none, it is too old, or it is another place's.
  P.current = function () {
    var d = this.saved(), age = this.now() - d.at;
    return d.w && age >= 0 && age < OLD && d.key === keyOf(this.place()) ? d.w : null;
  };

  P.locate = function () {
    var d = this.saved(), self = this, chosen = this.o.store.place(), age = this.now() - d.autoAt;
    if (chosen || (d.auto && age >= 0 && age < MOVED)) return Promise.resolve(chosen || d.auto);
    return this.o.load(App.config.placeApi, 15000).then(function (r) {
      d.autoAt = self.now();
      return (d.auto = place(r));
    }).catch(function (err) {
      if (d.auto) return d.auto;    // the TV was there before
      throw err;
    });
  };

  // Every few seconds, and when a setting changes: asks when it is time to.
  P.tick = function () {
    var self = this, d = this.saved(), age = this.now() - d.at;
    if (!this.ready || !this.home || document.hidden || this.busy || this.o.store.choice('weather') === 'off') return null;
    if (this.current() && age < FRESH) return null;
    if (this.triedFor === keyOf(this.o.store.place()) && this.now() - this.tried < RETRY) return null;
    this.tried = this.now();
    this.triedFor = keyOf(this.o.store.place());
    this.busy = true;
    return this.locate().then(function (p) {
      return self.o.load(App.config.weatherApi + '?latitude=' + p.lat + '&longitude=' + p.lon + '&timezone=auto&forecast_days=5' +
        '&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min', 15000).then(function (r) {
        d.w = read(r);
        d.at = self.now();
        d.key = keyOf(p);
        try { self.o.storage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* storage full */ }
      });
    }).catch(function () { /* nothing to show; asked again later */ }).then(function () {
      self.busy = false;
      self.draw();
      self.tick();         // another place may have been chosen meanwhile
    });
  };

  // Places with this name. → Promise<[{ n, c, lat, lon, where }]>
  P.find = function (name) {
    return this.o.load(App.config.placesApi + '?count=6&language=' + language(name) + '&name=' + encodeURIComponent(name), 15000).then(function (r) {
      return (r.results || []).map(function (x) {
        var p = place(x);
        p.where = [x.admin1, x.country].filter(function (s) { return s && s !== p.n; }).join(', ');
        return p;
      });
    });
  };

  P.degrees = function (t) {
    var unit = this.o.store.choice('degrees'), p = this.place();
    if (unit === 'auto') unit = p && FAHRENHEIT.indexOf(p.c) >= 0 ? 'f' : 'c';
    return Math.round(unit === 'f' ? t * 1.8 + 32 : t) + '°';
  };

  // ----- on screen -----
  // home: the Home on screen, or null. radio: its player has the days' place, so only now shows.
  P.show = function (home, radio) {
    this.home = home;
    this.radio = radio;
    this.draw();
    this.tick();
  };

  P.draw = function () {
    var self = this, box = this.o.el, el = App.UI.el, how = this.o.store.choice('weather'), w = this.home && how !== 'off' && this.current();
    if (!w) { box.className = 'off'; this.drawn = ''; return; }
    var panel = how === 'widget' && !this.radio && !this.home.stage, p = this.place(), now = sky(w.code, w.day);
    var is = JSON.stringify([panel, this.home.stage, p, w, this.degrees(0)]);
    box.className = panel ? 'panel' : this.home.stage ? 'on-stage' : this.radio ? 'by-radio' : '';
    if (is === this.drawn) return;    // drawn again only when it changes
    this.drawn = is;
    box.textContent = '';
    box.appendChild(App.UI.icon(now[0]));
    var text = box.appendChild(el('div', 'wnow'));
    text.appendChild(el('b', null, this.degrees(w.t)));
    text.appendChild(el('div', 'wplace', p.n || now[1]));
    if (panel) w.days.slice(0, 4).forEach(function (d, i) {
      var day = box.appendChild(el('div', 'wday')), line = day.appendChild(el('div', 'whigh')), ymd = d.d.split('-');
      line.appendChild(App.UI.icon(sky(d.code, true)[0]));
      line.appendChild(el('b', null, self.degrees(d.hi)));
      line.appendChild(el('span', null, self.degrees(d.lo)));
      day.appendChild(el('div', 'wplace', i ? new Date(ymd[0], ymd[1] - 1, ymd[2]).toLocaleDateString('en-GB', { weekday: 'short' }) : 'Today'));
    });
  };

  Weather.sky = sky;
  App.Weather = Weather;
})(window.App = window.App || {});
