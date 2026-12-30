// Which addresses the app may contact. Channels, stations and logos come from public lists that anyone can
// add to, so an address inside the network the TV is on (a printer, a router, an office server) is never used.
// Plain ES2016 and no DOM: it also runs in the list's Web Worker and in Node.
(function (App) {
  'use strict';
  var LOCAL_NAME = /(^|\.)(localhost|local|localdomain|lan|home|internal|intranet|private|corp|home\.arpa)$/;

  function publicV4(a, b, c) {
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || (b === 0 && c === 0))) || (a === 198 && (b === 18 || b === 19)));
  }

  // host: as URL writes it, so 2130706433, 0x7f.1 and 127.1 are all 127.0.0.1 here.
  function publicHost(host) {
    host = host.toLowerCase().replace(/\.$/, '');
    if (host.charAt(0) === '[') return /^\[[23][0-9a-f]{3}:/.test(host) && !/^\[(2002|2001:0?):/.test(host);   // not the kinds that wrap an IPv4 address
    var m = /^(\d+)\.(\d+)\.(\d+)\.\d+$/.exec(host);
    if (m) return publicV4(+m[1], +m[2], +m[3]);
    return host.indexOf('.') > 0 && !LOCAL_NAME.test(host);   // a name without a dot is one the network itself answers
  }

  // Is this a web address outside the TV's own network?
  function isPublicUrl(url) {
    try {
      var u = new URL(url);
      return /^https?:$/.test(u.protocol) && publicHost(u.hostname);
    } catch (e) { return false; }
  }

  App.isPublicUrl = isPublicUrl;
  // A picture may also come inside the list itself: that asks nobody.
  App.isPublicPicture = function (url) { return /^data:image\//.test(url || '') || App.isPublicUrl(url); };
})((typeof window !== 'undefined' ? window : self).App = (typeof window !== 'undefined' ? window : self).App || {});
