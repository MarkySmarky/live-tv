// The speed readout: how fast Live TV is on this TV, on the screen, to read out or photograph.
// Only in a build made with --speed (README.md here). It watches the app from outside and changes nothing in it,
// but for the tour: the presses that `npm run tv -- speed` makes.
(function (App) {
  'use strict';
  var QUIET = 600;     // ms without a press or a new channel before the readout is drawn: drawing it must not count
  var WATCH = 400;     // ms after a press in which the frames are timed: the moves last less
  var KEEP = 200;      // presses kept for each screen
  var started = 0, screens = {}, order = [], channels = [], tuning = 0, quiet = 0, touring = false;
  var watchUntil = 0, lastFrame = 0, watched = null;
  var box = document.createElement('div');
  box.id = 'speed';
  box.style.cssText = 'position:absolute;left:50%;top:8px;width:1000px;margin-left:-500px;z-index:99;pointer-events:none;' +
    'padding:10px 20px;background:#000;color:#fff;font-size:22px;line-height:30px;will-change:transform';

  function now() { return performance.now(); }
  function seconds(ms) { return (ms / 1000).toFixed(1) + ' s'; }
  // A TV that hangs can draw the readout before the first time is in: 0 then.
  function usual(list) { return list.slice().sort(function (a, b) { return a - b; })[Math.floor(list.length / 2)] || 0; }
  function most(list) { return Math.max.apply(null, list.concat(0)); }

  // Named by class. A screen has more of them (.screen.list.dial, and what it is doing now), so the closest name comes first.
  var NAMES = ['dial', 'search', 'stage', 'player', 'settings', 'themes-screen', 'countries-screen', 'categories-screen', 'legal', 'home', 'list'];

  // The screen on top: 'home', 'list', 'player'…, or 'menu' when that is open over it. '' while the app starts.
  function screenName() {
    var root = document.getElementById('app'), el = root && root.lastElementChild;
    if (!el) return '';
    if (document.querySelector('.menu.open')) return 'menu';
    var name = NAMES.filter(function (n) { return el.classList.contains(n); })[0] || 'other', title = el.querySelector('h1');
    return name === 'home' && title && title.textContent === 'Radio' ? 'radio' : name.replace('-screen', '');   // Radio looks like Home
  }

  function statsOf(name) {
    if (!screens[name]) { screens[name] = { presses: 0, times: [], frames: 0, ms: 0, stop: 0 }; order.push(name); }
    return screens[name];
  }

  function engine() { return (/Chrom(?:e|ium)\/(\d+)/.exec(navigator.userAgent) || [])[1] || 'unknown'; }
  function rate(s) { return s.ms ? Math.round(1000 * s.frames / s.ms) : 0; }

  function draw() {
    var lines = ['Start ' + seconds(started) + ' · version ' + App.config.version + ' · engine ' + engine() +
      ' · ' + window.innerWidth + ' x ' + window.innerHeight];
    order.forEach(function (name) {
      var s = screens[name];
      lines.push(name + ': ' + s.presses + (s.presses === 1 ? ' press' : ' presses') + ', usual ' + Math.round(usual(s.times)) + ' ms, slowest ' +
        Math.round(most(s.times)) + ' ms, ' + rate(s) + ' frames/s, longest stop ' + Math.round(s.stop) + ' ms');
    });
    if (channels.length) {
      lines.push('Channels: ' + channels.length + ' played, last ' + seconds(channels[channels.length - 1]) + ', slowest ' + seconds(most(channels)));
    }
    box.textContent = '';
    lines.forEach(function (text) { box.appendChild(document.createElement('div')).textContent = text; });
  }

  function drawWhenQuiet() {
    clearTimeout(quiet);
    quiet = setTimeout(draw, QUIET);
  }

  // The frames of the moves a press starts.
  function frame() {
    var t = now();
    watched.frames++;
    watched.ms += t - lastFrame;
    watched.stop = Math.max(watched.stop, t - lastFrame);
    lastFrame = t;
    if (t < watchUntil) requestAnimationFrame(frame); else watched = null;
  }

  // Before the app gets the press: from the button (its own time, when it has one) to the next picture on the screen.
  window.addEventListener('keydown', function (e) {
    var t = now(), name = screenName(), held = e.repeat ? ', held' : '';
    if (!name || !started) return;
    var waited = e.isTrusted && e.timeStamp > 0 ? t - e.timeStamp : 0;
    var from = waited > 0 && waited < 5000 ? t - waited : t;
    drawWhenQuiet();
    // In the next frame the app has had the press: one that opened the menu is the menu's.
    requestAnimationFrame(function () {
      var s = statsOf((screenName() === 'menu' ? 'menu' : name) + held);
      s.presses++;
      setTimeout(function () {
        s.times.push(now() - from);
        if (s.times.length > KEEP) s.times.shift();
      }, 0);
      watchUntil = t + WATCH;
      if (watched) { watched = s; return; }
      watched = s;
      lastFrame = t;
      frame();
    });
  }, true);

  // A TV channel, from the moment the app starts it until it plays. Trying its other sources is part of the wait.
  var emit = App.Tuner.prototype.emit;
  var tunedId = -1;
  App.Tuner.prototype.emit = function (state) {
    if (state.type === 'tuning' && this.tuneId !== tunedId) { tunedId = this.tuneId; tuning = now(); }
    if (state.type === 'playing' && tuning) {
      if (this.channel && !this.channel.r) channels.push(now() - tuning);
      tuning = 0;
      drawWhenQuiet();
    } else if (state.type === 'offair' || state.type === 'idle') tuning = 0;
    return emit.call(this, state);
  };

  function wait(ms) { return new Promise(function (go) { setTimeout(go, ms); }); }

  function press(keyCode, repeat) {
    var e = new Event('keydown', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'keyCode', { value: keyCode });
    Object.defineProperty(e, 'repeat', { value: !!repeat });
    document.dispatchEvent(e);
  }

  // The same presses every time, so that two versions can be compared: Home, the menu, countries, a long list with a held
  // button, the radio dial, and channels in full screen. Silent. What the person kept (favorites, recent, settings) is put back.
  var LEFT = 37, UP = 38, RIGHT = 39, DOWN = 40, STEP = 250;
  // only: one part of it, by its name in `parts`.
  function tour(only) {
    var ctx = App.ctx, store = ctx.store, kept = JSON.stringify(store.d), setMuted = ctx.tuner.setMuted, open = ctx.localCountry;
    if (touring || !started || !ctx.catalog) return Promise.reject(new Error('Live TV is still starting, or a tour is running'));
    touring = true;
    ctx.tuner.setMuted = function () { setMuted.call(ctx.tuner, true); };
    function presses(key, n, ms) {
      var p = Promise.resolve();
      for (var i = 0; i < n; i++) p = p.then(function () { press(key); return wait(ms || STEP); });
      return p;
    }
    function hold(key, n) {
      return new Promise(function (done) {
        requestAnimationFrame(function next() { if (!n--) { done(); return; } press(key, true); requestAnimationFrame(next); });
      }).then(function () { return wait(STEP); });
    }
    function menuOpen() { return !!document.querySelector('.menu.open'); }
    function toMenu(n) { return menuOpen() || !n ? Promise.resolve() : presses(LEFT, 1, 60).then(function () { return toMenu(n - 1); }); }
    // Radio needs its list from the network: without it, there is no line for the dial.
    function dial() {
      ctx.show(new App.Screens.Stations(ctx, ctx.catalog.countryByCode[open]));
      function there(n) { return screenName() === 'dial' ? presses(RIGHT, 20) : n && wait(500).then(function () { return there(n - 1); }); }
      return there(12);
    }
    function restore() {
      ctx.goSection('home');
      store.d = JSON.parse(kept);
      store.save();
      ctx.tuner.setMuted = setMuted;
      touring = false;
    }
    // Only when asked for: along Home with a picture playing at each press, for a Home that has one.
    function live(n) {
      function playing(left) { return ctx.tuner.state.type === 'playing' || !left ? wait(1000) : wait(250).then(function () { return playing(left - 1); }); }
      return n ? playing(40).then(function () { return presses(RIGHT, 1); }).then(function () { return live(n - 1); }) : Promise.resolve();
    }
    var parts = {
      home: function () {
        return presses(RIGHT, 8).then(function () { return presses(DOWN, 2); }).then(function () { return presses(UP, 2); });
      },
      menu: function () {
        return toMenu(60)                                         // Home's own presses: back along the row
          .then(function () { return presses(DOWN, 4); })
          .then(function () { return presses(RIGHT, 1); });       // closes it
      },
      countries: function () {
        ctx.openCountries();
        return wait(800).then(function () { return presses(DOWN, 8); }).then(function () { ctx.back(); });
      },
      list: function () {
        ctx.openList('country', open);
        return wait(800).then(function () { return presses(DOWN, 10); }).then(function () { return hold(DOWN, 60); });
      },
      dial: dial,
      player: function () {
        var keys = App.Platform.keys, chup = Object.keys(keys).filter(function (k) { return keys[k] === 'chup'; })[0];
        ctx.play(ctx.catalog.listFor('country', open), 0);
        return wait(5000).then(function () { return presses(+chup, 4, 5000); })
          .then(function () { return presses(RIGHT, 6); });          // along the channel bar
      }
    };
    ctx.goSection('home');
    var p = wait(1000).then(function () { screens = {}; order = []; channels = []; });
    if (only === 'live') p = p.then(function () { return live(8); });
    Object.keys(parts).forEach(function (name) { if (!only || only === name) p = p.then(parts[name]); });
    return p.then(function () { return wait(QUIET); })
      .then(function () { var r = report(); restore(); draw(); return r; }, function (e) { restore(); throw e; });
  }

  // The numbers of the readout, for a program (tools/speed/README.md).
  function report() {
    var out = { version: App.config.version, engine: engine(), start: Math.round(started), screens: {},
      channels: { played: channels.length, usual: Math.round(usual(channels)), slowest: Math.round(most(channels)) } };
    order.forEach(function (name) {
      var s = screens[name];
      out.screens[name] = { presses: s.presses, usual: Math.round(usual(s.times)), slowest: Math.round(most(s.times)), fps: rate(s), stop: Math.round(s.stop) };
    });
    return out;
  }
  App.Speed = { ready: function () { return !!started && !!App.ctx.catalog; }, report: report, tour: tour };

  // The start: until a screen of the app is drawn, not only made.
  function waitForStart() {
    if (!screenName()) { requestAnimationFrame(waitForStart); return; }
    requestAnimationFrame(function () {
      setTimeout(function () {
        var paint = performance.getEntriesByType('paint')[0];
        started = Math.max(now(), paint ? paint.startTime : 0);
        document.body.appendChild(box);
        draw();
      }, 0);
    });
  }
  waitForStart();
})(window.App = window.App || {});
