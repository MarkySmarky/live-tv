// App shell: screen stack, remote-key dispatch, Back/exit behaviour, catalog loading.
(function (App) {
  'use strict';
  var UI = App.UI, S = App.Screens;
  var stack = [];
  var root, ctx, menu, bar, weather, kind, lastBack = 0, napTimer;

  function top() { return stack[stack.length - 1]; }

  function push(screen) {
    var t = top();
    if (t) { if (t.onHide) t.onHide(); t.el.style.display = 'none'; }
    stack.push(screen);
    root.appendChild(screen.el);
    syncMenu();
    if (screen.onShow) screen.onShow();
  }

  // The strip and the clock show on every screen but the player, highlighting the screen's own section.
  function syncMenu() {
    var t = top();
    if (menu && t) menu.setSection(t.section || null, !t.fullscreen && !t.stage, !!(t.look || t.wide) && ctx.store.choice('sideMenu') === 'hidden');
    if (bar && t) bar.show((t.section === 'home' || t.bigClock) && !(t.look && ctx.store.choice('homeRadio') === 'off') ? t : null);
    showWeather();
    if (t) document.getElementById('top').className = t.fullscreen && !t.clock ? 'off' : t.stage ? 'stage-clock' : t.section === 'home' || t.bigClock ? 'big' + (t.look ? t.look() : '') : t.wide ? t.wide.slice(1) : t.panel ? 'cards' : '';
  }

  function showWeather() { if (weather) weather.show(top() && top().section === 'home' ? top() : null, bar.shown()); }

  // Every few seconds: the clock on every screen, the light (Home and the loading screen), and Settings' motion and hints.
  // The page is touched only when one of them changed: a TV draws it again even for the same words.
  var ticked;
  function tick() {
    var now = new Date(), store = ctx.store, h12 = store.setting('h12'), clock = store.choice('clock');
    var look = App.Format.sky(store.choice('light'), now) + (store.choice('motion') === 'off' ? ' still' : '') +
      (clock === 'date' ? '' : ' clock-' + clock) + (store.choice('hints') === 'off' ? ' nohints' : '');
    var key = Math.floor(now / 60000) + look + h12;
    if (key !== ticked) {
      ticked = key;
      UI.time(document.getElementById('clock'), now, h12);
      document.getElementById('date').className = h12 ? 'h12' : '';
      document.getElementById('date').textContent = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
      if (document.body.className !== look) document.body.className = look;
    }
    if (weather) weather.tick();
  }

  // The station plays, stops or changes: the menu's line, and the screen on top.
  function radioChanged() {
    menu.setRadio(bar.channel(), bar.on);
    if (top() && top().onRadio) top().onRadio();
    showWeather();
    touched(false);
  }

  // Nobody has touched the remote for a while and the radio plays: the resting screen, as a still page can burn in.
  // again: false keeps a countdown that runs (a station that buffers must not put it off for ever).
  function touched(again) {
    if (again === false && napTimer && bar.on) return;
    clearTimeout(napTimer);
    napTimer = 0;
    if (bar.on) napTimer = setTimeout(function () {
      napTimer = 0;
      if (!bar.on) return;
      if (bar.st.type !== 'playing') { touched(); return; }
      if (menu.isOpen) menu.close();
      var onDial = top() instanceof S.Dial;
      if (!onDial) ctx.openRadio();
      top().nap(!onDial);
    }, App.config.restAfter);
  }

  // Menu choice: back to Home, then open that section on top of it.
  function goSection(name) {
    if (name === 'station') { ctx.openRadio(); return; }
    var fromRadio = top().section === 'radio';
    while (stack.length > 1) pop();
    if (name === 'search') push(new S.Search(ctx, fromRadio));
    else if (name === 'radio') push(new S.Radio(ctx));
    else if (name === 'favorites') ctx.openList('favorites');
    else if (name === 'countries') ctx.openCountries();
    else if (name === 'categories') ctx.openCategories();
    else if (name === 'settings') push(new S.Settings(ctx));
  }

  // The theme's own Home, or the one chosen in Settings.
  function homeKind() { return App.Theme.find(ctx.store.choice('theme')).stage ? 'Stage' : ctx.store.choice('homeLayout') === 'rows' ? 'Home' : 'Full'; }
  function newHome() { kind = homeKind(); return new S[kind](ctx); }

  function pop() {
    var s = stack.pop();
    if (s.destroy) s.destroy();
    root.removeChild(s.el);
    if (stack.length === 1 && kind !== homeKind()) {   // another one was chosen, or a theme with its own
      stack[0].destroy();
      root.removeChild(stack[0].el);
      stack[0] = newHome();
      root.appendChild(stack[0].el);
    }
    var t = top();
    t.el.style.display = '';
    syncMenu();
    if (t.onShow) t.onShow();
  }

  // A TV channel in full screen, with the lists of the screen it came from, less what is no TV channel in them.
  function watch(ch, rows, r, onReturn, home) {
    var lists = rows.map(function (row, k) {
      return { key: row.key, code: row.code, title: row.title, from: k, load: function () {
        return (row.items || (row.items = row.load())).filter(function (x) { return x.s && !x.r; });
      } };
    }).filter(function (row) { return row.key !== 'browse'; });
    if (home && !lists.some(function (row) { return row.code === ch.c; })) {   // from Home, its own country is always there
      lists.push({ code: ch.c, title: ctx.catalog.titleFor('country', ch.c), load: function () { return ctx.catalog.listFor('country', ch.c, null, ch.id); } });
    }
    var at = lists.map(function (row) { return row.from; }).indexOf(r);
    if (at < 0) at = 0;
    lists[at].items = lists[at].load();
    var i = lists[at].items.indexOf(ch);
    if (i < 0) { lists[at].items.unshift(ch); i = 0; }
    push(new S.Player(ctx, lists, at, i, onReturn && function (row, end) {
      onReturn(row.from === undefined ? -1 : rows[row.from].items.indexOf(end), row.from, end.id);
    }, home));
  }

  function exitApp() {
    if (Date.now() - lastBack < 2500) { App.Platform.exit(window); return; }
    lastBack = Date.now();
    UI.toast('Press Back again to exit');
  }

  // A held button repeats faster than a TV can draw, and the presses pile up: the focus runs on after
  // the button is let go. So: one step per frame. Holding Back goes back once, never out of the app.
  var MOVES = { left: true, right: true, up: true, down: true, chup: true, chdown: true }, moved = false;
  function tooFast(a) {
    if (a === 'back') return true;
    if (!MOVES[a]) return false;
    if (moved) return true;
    moved = true;
    requestAnimationFrame(function () { moved = false; });
    return false;
  }

  function onKey(e) {
    if (bar) touched();
    var active = document.activeElement;
    var inInput = !!active && active.tagName === 'INPUT';
    var a = App.Keys.actionFor(e, inInput);
    if (!a) return;
    if (e.repeat && tooFast(a)) { e.preventDefault(); return; }
    if (!top()) { // still starting: only "try again" and leaving make sense
      e.preventDefault();
      if (a === 'ok' && failed) start(); else if (a === 'back') exitApp();
      return;
    }
    e.preventDefault();
    act(a);
  }

  function act(a) {
    if (early && (held.length || (!MOVES[a] && a !== 'back'))) { held.push(function () { act(a); }); return; }
    if (menu.isOpen) { menu.onAction(a); return; }
    if (bar.at >= 0 ? bar.onAction(a) : top().onAction(a)) return;
    if (bar.shown()) {
      if (a === 'up') bar.focus(2);
      if (a === 'chup' || a === 'chdown') bar.zapKey(a);
    }
    if (a === 'left' && !top().fullscreen) { menu.open(top().section); return; }
    if (a === 'back') { if (stack.length > 1) pop(); else exitApp(); }
  }

  function holdClick(e) {
    if (!early) return;
    e.stopPropagation();
    held.push(function () { e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  }

  // Touch screens and pointer remotes: a swipe or the wheel is the arrow that moves the same way.
  var SWIPE_MIN = 60, SWIPE_STEP = 150; // px: less is a tap; one more step for each
  function watchPointer() {
    var start = null, mouse = null;
    document.addEventListener('touchstart', function (e) {
      touched();
      start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    });
    // Without this some browsers count a swipe as a scroll of their own, and the next tap only "stops" it.
    document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
    document.addEventListener('touchend', function (e) {
      if (!start || !top()) return;
      var dx = e.changedTouches[0].clientX - start.x, dy = e.changedTouches[0].clientY - start.y;
      var far = Math.max(Math.abs(dx), Math.abs(dy)), wasOpen = menu.isOpen;
      start = null;
      if (far < SWIPE_MIN) return;
      var a = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'right' : 'left') : (dy < 0 ? 'down' : 'up');
      for (var n = Math.max(1, Math.floor(far / SWIPE_STEP)); n > 0 && menu.isOpen === wasOpen; n--) act(a);
    });
    document.addEventListener('wheel', function (e) {
      var a = e.deltaY > 0 ? 'down' : 'up';
      if (e.deltaY && top() && !tooFast(a)) act(a);
    });
    // Rows sliding under a resting pointer also count as "entering" a tile: don't let that take the focus.
    document.addEventListener('mousemove', function (e) { touched(); mouse = { x: e.clientX, y: e.clientY }; }, true);
    document.addEventListener('mouseenter', function (e) {
      if (mouse && e.clientX === mouse.x && e.clientY === mouse.y) e.stopPropagation();
    }, true);
  }

  function tvCountry() {
    if (App.config.homeCountry) return App.config.homeCountry;
    var m = /-([A-Za-z]{2})$/.exec(navigator.language || '');
    return m ? m[1].toUpperCase() : '';
  }
  function localCountry() { return ctx.store.country() || tvCountry(); }

  function pinLocalCountry() {
    if (ctx.catalog.countryByCode[ctx.localCountry]) ctx.store.autoPin(ctx.localCountry);
  }

  function setCatalog(data) {
    ctx.catalog = new App.Catalog(data, ctx.store);
    ctx.catalog.local = ctx.localCountry;
  }

  // The channel list: the one remembered on the TV (or the packaged one) shows at once; when it is
  // older than maxAgeHours the TV builds a fresh one from iptv-org in a background worker and
  // remembers it. A fresh list is put on screen only when nobody is looking: while the app is hidden,
  // or at the next launch.
  var Src = App.CatalogSource, building = null, waiting = null, newestDate = '';
  var starting = false, failed = false;

  // The start copy: Home's channels. Home stands on it while the full list is read (a second on a TV);
  // what needs that list waits in held.
  var START = 'livetv.start', early = false, held = [];

  function homeIds() { return ctx.store.favorites().concat(ctx.store.recent()); }

  function saveStart() {
    if (early || !ctx.catalog) return;
    var d = ctx.catalog.data, ids = homeIds();
    try {
      window.localStorage.setItem(START, JSON.stringify({ v: d.v, updated: d.updated, countries: d.countries, categories: d.categories,
        channels: d.channels.filter(function (ch) { return ids.indexOf(ch.id) >= 0; }) }));
    } catch (e) { /* storage full */ }
  }

  function startEarly() {
    var copy = Src.parse(window.localStorage.getItem(START));
    if (!copy || copy.v !== App.CATALOG_FORMAT || ctx.store.choice('startOn') !== 'home' || homeKind() === 'Stage') return;
    early = true;
    newestDate = copy.updated;
    showHome(copy);
  }

  // data: the full list, or null: the start copy is all there is.
  function endEarly(data) {
    function count() { return ctx.catalog.idsToChannels(homeIds()).length; }
    var old = ctx.catalog, was = count();
    if (data) {
      // The same list: Home keeps its tiles, and so their channels.
      var same = data.updated === old.data.updated;
      if (same) data.channels = data.channels.map(function (ch) { return old.byId[ch.id] || ch; });
      setCatalog(data);
      if (same && was === count() && !(top().settled && !top().settled())) top().builtFrom = ctx.catalog; else top().onShow();
    }
    early = false;
    held.splice(0).forEach(function (f) { f(); });
  }

  function showHome(data) {
    setCatalog(data);
    pinLocalCountry();
    push(newHome());
    var splash = document.getElementById('splash'), bar = splash.querySelector('.loadbar');
    splash.style.display = 'none';
    if (bar) splash.removeChild(bar);   // it is over: nothing hidden that moves
  }

  function cache(key) { return Src.idbCache(window.indexedDB, key); }

  function workerKit() {
    if (!App.config.useWorker || typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      return Promise.resolve(null);
    }
    return Promise.all([App.loadText('js/address.js'), App.loadText('js/catalog-build.js')]).then(function (files) {
      return { Worker: Worker, Blob: Blob, URL: URL, script: files.join('\n;') };
    }).catch(function () { return null; });
  }

  // → Promise<{ json, channels, updated }>, remembered on the TV. One build at a time.
  function buildFromIptv() {
    if (!building) {
      building = workerKit().then(function (kit) {
        return Src.build({
          api: App.config.iptvApi, minChannels: App.config.minChannels, worker: kit,
          load: function (url) { return App.loadJson(url, 120000); }
        });
      }).then(function (r) {
        newestDate = r.updated;
        return cache().put(r.json).then(function () { building = null; return r; });
      }, function (err) { building = null; throw err; });
    }
    return building;
  }

  function applyWaiting() {
    if (!waiting) return;
    var c = Src.parse(waiting);
    waiting = null;
    if (!c) return;
    setCatalog(c);
    if (stack.length === 1) top().onShow(); // refresh Home in place
  }

  function maybeRefresh() {
    if (!stack.length) { if (failed) start(); return; } // the first list never came: try again
    if (building || !Src.isStale({ updated: newestDate }, Date.now(), App.config.maxAgeHours * 3600e3)) return;
    buildFromIptv().then(function (r) {
      waiting = r.json;
      if (document.hidden) applyWaiting();
    }).catch(function (err) { console.warn('Channel list not refreshed:', err.message); });
  }

  function boot() {
    root = document.getElementById('app');
    var store = new App.Store(window.localStorage), probe = new App.Probe(), diag = new App.Diag(window.localStorage);
    ctx = {
      // The tuner checks a channel's URLs first (probe), remembers which one works (store) and
      // logs what it decided (diag; read it in the web inspector with App.ctx.diag.dump()).
      tuner: new App.Tuner(document.getElementById('video'), { probe: probe, memory: store, log: function (e) { diag.log(e); } }),
      store: store,
      probe: probe,
      diag: diag,
      // Check these channels' URLs in the background, so tuning to them starts on a live one.
      warm: function (channels) {
        channels.forEach(function (ch) {
          if (ch) probe.warm(ch.s.map(function (st) { return st.u; }), App.config.probeMs || 4000, ch.r);
        });
      },
      catalog: null,
      // Radio stations, one country at a time: nothing is asked for until Radio is opened.
      radio: new App.Radio({ load: App.loadJson, cache: cache, store: store, tvCountry: function (code) { return ctx.catalog.countryByCode[code]; } }),
      localCountry: '',
      tvCountry: tvCountry(),
      // Settings picked a country; picking the TV's own goes back to following the TV.
      setCountry: function (code) {
        ctx.store.setCountry(code === ctx.tvCountry ? '' : code);
        ctx.localCountry = ctx.catalog.local = localCountry();
        pinLocalCountry();
      },
      // onReturn(index, r, id): called when the player closes, so the list can keep the stream going. r: the list it ended in.
      // place: the country that title names, if it does. rows, r: the screen's lists, and which of them list is (js/shelf.js).
      play: function (list, i, onReturn, title, place, rows, r) {
        // No title, as on Home: CH+/CH- go on through the channel's own country, in its order, or your stations.
        // Favorites hold both kinds: CH+/CH- stay with the one that plays.
        var ch = list[i], from = list, same = function (x) { return !x.r === !ch.r; };
        if (!ch.r) {
          bar.leave();                       // the player has the sound now; a TV channel ends the radio for good
          watch(ch, rows || (title ? [{ title: title, items: list }] : []), r || 0, onReturn, !title || title === 'Home');
          return;
        }
        if (!title) list = App.yourStations(ctx);
        else if (!list.every(same)) list = list.filter(same);
        i = list.indexOf(ch);
        if (i < 0) { list = [ch].concat(list); i = 0; }
        var back = onReturn && function (end) { onReturn(from.indexOf(list[end])); };
        // A station plays on the dial. The one that already plays is not started again.
        if (bar.on && bar.channel().id === ch.id) { bar.list = list; bar.index = i; } else bar.take(list, i, true);
        push(new S.Dial(ctx, { list: list, index: i, title: title, place: place, onReturn: back }));
      },
      // What bar plays, or played last, on the dial.
      openRadio: function () {
        var t = top();
        if (t instanceof S.Dial && t.current() && t.current().id === bar.channel().id) return;
        var on = top().panel || top();
        if (on.stopPreview) on.stopPreview();
        ctx.play(bar.list, bar.index, null, 'Radio');
      },
      show: push,
      // This screen looks different now: draw it again, if it is still on top.
      refresh: function (screen) { if (screen === top()) { syncMenu(); screen.onShow(); } },
      // Another screen in this one's place, if it is still the one on top.
      swap: function (old, screen) {
        if (top() !== old) return;
        stack.pop();
        old.destroy();
        root.removeChild(old.el);
        push(screen);
      },
      openList: function (type, id, country) { push(new S.ChannelList(ctx, type, id, country)); },
      openCountries: function (onPick) { push(new S.Countries(ctx, onPick)); },
      openCategories: function () { push(new S.Categories(ctx)); },
      goSection: function (name) { goSection(name); },
      tick: tick,
      back: function () { if (stack.length > 1) pop(); },
      openSearch: function () { push(new S.Search(ctx)); },
      openThemes: function () { push(new S.Themes(ctx)); },
      openPlace: function () { push(new S.Place(ctx)); },
      openLegal: function () { push(new S.Legal()); },
      // Settings asked for a fresh list: build it and show it now.
      refreshList: function () { return buildFromIptv().then(function (r) { waiting = r.json; applyWaiting(); }); },
      toggleFav: function (ch) {
        var on = ctx.store.toggleFav(ch);
        UI.toast(on ? 'Added ' + ch.n + ' to Favorites' : 'Removed ' + ch.n + ' from Favorites');
      },
      togglePin: function (type, id) {
        var on = ctx.store.togglePin(type, id), name = ctx.catalog.titleFor(type, id);
        UI.toast(on ? 'Pinned ' + name + ' to Home' : 'Unpinned ' + name);
      }
    };
    ctx.localCountry = localCountry();
    App.Epg.h12 = store.setting('h12');
    tick();
    setInterval(tick, 10000);
    App.ctx = ctx; // handy for debugging with ares-inspect
    menu = new App.SideMenu(document.getElementById('menu'), goSection);
    bar = ctx.bar = new App.RadioBar(ctx, document.getElementById('radiobar'), document.getElementById('video-layer'), radioChanged);
    weather = ctx.weather = new App.Weather({ load: App.loadJson, store: store, storage: window.localStorage, el: document.getElementById('weather') });

    App.Platform.registerKeys(window);
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', holdClick, true);
    watchPointer();
    // Watching history and the diagnostics log are written a moment late (see Store): write them
    // now if the app is going away.
    function flush() { store.flush(); diag.flush(); saveStart(); }
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { flush(); applyWaiting(); }
      var t = top();
      bar.onVisibility(document.hidden);
      if (t && t.onVisibility) t.onVisibility(document.hidden);
      if (!document.hidden) maybeRefresh();
    });
    App.Platform.onResume(window, maybeRefresh);

    // An early version kept the list here, crowding out favorites.
    try { window.localStorage.removeItem('livetv.catalog'); } catch (e) { /* nothing to drop */ }

    startEarly();
    start();
  }

  // Remembered list first (no download); else the packaged one; else build it now.
  function start() {
    if (starting) return;
    starting = true; failed = false;
    var say = function (t, waitingForPerson) {
      document.querySelector('#splash .splash-text').textContent = t;   // shown only while waiting on the person
      document.getElementById('splash').className = waitingForPerson ? 'waiting' : '';
    };
    say('Loading channels…');
    new Promise(function (go) {
      if (early) requestAnimationFrame(function () { setTimeout(go, 0); }); else go();
    }).then(function () { return cache().get(); }).then(early ? Src.parseInSteps : Src.parse).then(function (remembered) {
      if (remembered && remembered.v === App.CATALOG_FORMAT) return remembered;
      if (remembered) {   // built by an older version of the app: rebuild now, keep it if offline
        say('Updating the channel list…');
        return buildFromIptv().then(function (r) { return Src.parse(r.json); }, function () { return remembered; });
      }
      return App.loadJson(App.config.localCatalog, 20000).then(function (d) {
        return App.isValidCatalog(d) ? d : null;
      }, function () { return null; });
    }).then(function (data) {
      if (data) return data;
      say('Getting the channel list…');
      return buildFromIptv().then(function (r) { return Src.parse(r.json); });
    }).then(function (data) {
      starting = false;
      newestDate = data.updated;
      if (early) endEarly(data);
      else {
        showHome(data);
        var last = ctx.catalog.listFor('recent'), open = ctx.store.choice('startOn');
        if (open === 'last' && last.length) top().play(last, 0);
        else if (open === 'favorites' && ctx.catalog.listFor('favorites').length) ctx.openList('favorites');
      }
      setTimeout(function () { weather.ready = true; weather.tick(); saveStart(); maybeRefresh(); }, App.config.refreshDelayMs);
    }).catch(function (err) {
      starting = false;
      if (early) { newestDate = ''; endEarly(null); return; }
      failed = true;
      console.warn('No channel list:', err.message);   // not on screen: it can hold the address
      say('Could not get the channel list. Check that the TV is online. Press OK to try again.', true);
    });
  }

  App.boot = boot;
})(window.App = window.App || {});
