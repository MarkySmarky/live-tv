// Starts the app. A file, not an inline <script>: Samsung TVs only run scripts from the app's files.
(function () {
  'use strict';
  // The page is 1920x1080, scaled to the screen's width. On a screen of another shape (a car's, a projector's) ask for a
  // page of that shape around it, so all of it fits: it stands in the middle, and data-shape says that something is left
  // beside or above it (styles.css, "Other shapes").
  function fitScreen() {
    var w = window.innerWidth, h = window.innerHeight, shape = w / h, root = document.documentElement;
    var width = shape > 1.78 ? Math.round(1080 * shape) : 1920, height = shape < 1.77 ? Math.round(1920 / shape) : 1080;
    var meta = document.querySelector('meta[name=viewport]'), is = meta.content.match(/\d+/g);
    // The sizes read back are rounded, so the same screen can give one a few pixels off: without the margin it never settles.
    if (Math.abs(is[0] - width) > 4 || Math.abs(is[1] - height) > 4) meta.content = 'width=' + width + ', height=' + height;
    var side = Math.max(0, (w - 1920) / 2), above = Math.max(0, (h - 1080) / 2), other = side > 4 || above > 4;
    if (other) root.setAttribute('data-shape', ''); else root.removeAttribute('data-shape');
    // Home's picture covers all of it (Tuner.place). null: an ordinary TV.
    App.cover = other ? { left: -side, top: -above, width: 1920 + 2 * side, height: 1080 + 2 * above, fit: 'cover' } : null;
    if (App.ctx) App.ctx.tuner.reshape();
  }
  fitScreen();
  window.addEventListener('resize', fitScreen);  // Android hides its bars a moment after the start
  App.boot();
})();
