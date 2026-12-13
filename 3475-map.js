/* 3475 State Map — lazy-load the official WhiteoutStats map in TAL. */
(function () {
  'use strict';
  const MAP_URL = 'https://whiteoutstats.com/map?kid=3475';
  function loadMap(forceReload) {
    const frame = document.getElementById('3475-map-iframe');
    if (!frame) return;
    if (forceReload || !frame.src) frame.src = MAP_URL;
  }
  window.init3475Map = function () { loadMap(false); };
  window.reload3475Map = function () { loadMap(true); };
})();
