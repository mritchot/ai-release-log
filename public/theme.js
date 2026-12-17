/* ritchot.me theme control. One localStorage key ("theme") holding
   "light" or "dark"; absence means follow the system. Loaded synchronously
   in <head> so the attribute lands before first paint, with no flash of the
   other theme. With JS off nothing runs: no attribute, no control, pure
   prefers-color-scheme. */
(function () {
  'use strict';
  var KEY = 'theme';
  var root = document.documentElement;

  function stored() {
    var t = null;
    try {
      t = localStorage.getItem(KEY);
    } catch (e) {
      /* storage blocked: behave as system */
    }
    return t === 'light' || t === 'dark' ? t : 'system';
  }

  /* persist only on a user toggle: the pre-paint call re-applies what is
     already stored, and a synchronous write is not free at that moment */
  function apply(mode, persist) {
    if (mode === 'system') {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = mode;
    }
    if (!persist) return;
    try {
      if (mode === 'system') {
        localStorage.removeItem(KEY);
      } else {
        localStorage.setItem(KEY, mode);
      }
    } catch (e) {
      /* storage blocked: the attribute still applies for this page */
    }
  }

  apply(stored(), false);

  /* footer control: a click cycles system, light and dark */
  var NAME = { system: 'Auto', light: 'Light', dark: 'Dark' };
  var NEXT = { system: 'light', light: 'dark', dark: 'system' };

  /* the name starts with the visible words (WCAG 2.5.3) */
  function label(mode) {
    return 'Theme: ' + NAME[mode] + '. Activate for ' + NAME[NEXT[mode]] + '.';
  }

  document.addEventListener('DOMContentLoaded', function () {
    // the button is statically reserved in the footer (zero layout shift);
    // wiring it up and making it visible is this script's job
    var btn = document.querySelector('.theme-toggle');
    if (!btn) return;
    var state = btn.querySelector('.theme-state');
    var mode = stored();
    function set(m, persist) {
      mode = m;
      apply(m, persist);
      state.textContent = NAME[m];
      btn.setAttribute('aria-label', label(m));
    }
    btn.addEventListener('click', function () {
      set(NEXT[mode], true);
    });
    set(mode, false);
    btn.style.visibility = 'visible';
  });
})();
