/* Visit counting (#164). IF Hub's showroom is iamnotastone.com, which counts visits with
   GoatCounter; this is the hub's share of it. Counted: the library, a card opened in it,
   and a game opened in the player. Game files are never touched: nothing is injected into
   a game, and a game page inside the player's frame is not counted a second time.

   Nothing is counted anywhere else: not on the workshop site, not in the local preview.
   A page says what to count with ifhubCount(path, title); paths are relative to the hub. */
var IFHUB_COUNT = {
  hosts: ['iamnotastone.com', 'www.iamnotastone.com'],
  endpoint: 'https://iamnotastone.goatcounter.com/count',
  script: 'https://gc.zgo.at/count.js'
};

var ifhubCount = (function() {
  var enabled = IFHUB_COUNT.hosts.indexOf(location.hostname) !== -1;
  var hubDir = location.pathname.replace(/[^\/]*$/, '');   // the hub's folder, wherever it is served
  var waiting = [];

  function send(hit) {
    if (window.goatcounter && window.goatcounter.count) window.goatcounter.count(hit);
    else waiting.push(hit);
  }

  if (enabled) {
    // The pages decide what a visit is, so GoatCounter's own count on load is off.
    window.goatcounter = { no_onload: true };
    var s = document.createElement('script');
    s.async = true;
    s.src = IFHUB_COUNT.script;
    s.setAttribute('data-goatcounter', IFHUB_COUNT.endpoint);
    s.onload = function() { waiting.splice(0).forEach(send); };
    document.head.appendChild(s);
  }

  // The last thing counted, kept even when counting is off, so it can be checked locally.
  function count(path, title) {
    var hit = { path: hubDir + (path || ''), title: title || document.title };
    count.last = hit;
    if (enabled) send(hit);
    return hit;
  }
  count.enabled = enabled;
  count.last = null;
  return count;
})();
