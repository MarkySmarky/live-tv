// The speed readout: how fast Live TV is on this TV, on the screen, to read out or photograph.
// Only in a build made with --speed (README.md here). It watches the app from outside and changes nothing in it.
(function (App) {
  'use strict';
  var QUIET = 600;     // ms without a press or a new channel before the readout is drawn: drawing it must not count
  var WATCH = 400;     // ms after a press in which the frames are timed: the moves last less
  var KEEP = 200;      // presses kept for each screen
  var started = 0, screens = {}, order = [], channels = [], tuning = 0, quiet = 0;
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

  function draw() {
    var engine = /Chrom(?:e|ium)\/(\d+)/.exec(navigator.userAgent);
    var lines = ['Start ' + seconds(started) + ' · version ' + App.config.version + ' · engine ' + (engine ? engine[1] : 'unknown') +
      ' · ' + window.innerWidth + ' x ' + window.innerHeight];
    order.forEach(function (name) {
      var s = screens[name];
      lines.push(name + ': ' + s.presses + (s.presses === 1 ? ' press' : ' presses') + ', usual ' + Math.round(usual(s.times)) + ' ms, slowest ' +
        Math.round(most(s.times)) + ' ms, ' + (s.ms ? Math.round(1000 * s.frames / s.ms) : 0) + ' frames/s, longest stop ' + Math.round(s.stop) + ' ms');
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
    var t = now(), name = screenName();
    if (!name || !started) return;
    var waited = e.isTrusted && e.timeStamp > 0 ? t - e.timeStamp : 0;
    var from = waited > 0 && waited < 5000 ? t - waited : t;
    drawWhenQuiet();
    // In the next frame the app has had the press: one that opened the menu is the menu's.
    requestAnimationFrame(function () {
      var s = statsOf(screenName() === 'menu' ? 'menu' : name);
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

  // The start: until a screen of the app is drawn.
  function waitForStart() {
    if (!screenName()) { requestAnimationFrame(waitForStart); return; }
    setTimeout(function () {
      started = now();
      document.body.appendChild(box);
      draw();
    }, 0);
  }
  waitForStart();
})(window.App = window.App || {});
