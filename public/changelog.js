/* Counts this page view once a person interacts with the page: a wheel turn,
   tap, key press or pointer movement. Then counts each filter chosen and
   each announcement opened. Sends the address and the referrer, the new
   address, or the announcement's id, nothing else; sets no cookie and
   stores nothing. */
(function () {
  'use strict';
  if (navigator.webdriver || location.hostname.indexOf('stats.') === 0) return;
  var events = ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchstart'];
  function post(fields) {
    var body = new URLSearchParams(fields);
    if (!(navigator.sendBeacon && navigator.sendBeacon('/hit', body))) {
      fetch('/hit', { method: 'POST', body: body, keepalive: true }).catch(function () {});
    }
  }
  function send(e) {
    if (!e.isTrusted) return;
    events.forEach(function (n) { removeEventListener(n, send, true); });
    post({ p: location.pathname + location.search, r: document.referrer });
  }
  function open(e) {
    var a = e.isTrusted && e.button < 2 && e.target.closest('.post .title a');
    if (a) post({ o: a.closest('.post').id.slice(2) });
  }
  addEventListener('click', open);
  addEventListener('auxclick', open);
  /* the filters say when they have changed the address */
  document.addEventListener('filtered', function () { post({ f: location.pathname + location.search }); });
  events.forEach(function (n) { addEventListener(n, send, { capture: true, passive: true }); });
})();

/* The timeline: which day is current, and which rings its dot has passed.
   Without this script the dates still hold their place; only the shading
   is missing. */
(function () {
  'use strict';
  if (!document.querySelector('.when')) return;
  var queued = false;

  function draw() {
    queued = false;
    var days = document.querySelectorAll('.day');
    if (!days.length) return;
    /* where a date sticks, in pixels from the top of the window */
    var stick = parseFloat(getComputedStyle(days[0].querySelector('.when')).top) || 0;
    var current = days[0];
    days.forEach(function (d) {
      if (d.getBoundingClientRect().top <= stick + 24) current = d;
    });
    days.forEach(function (d) {
      var box = d.getBoundingClientRect();
      d.classList.toggle('on', d === current);
      d.querySelector('.when').classList.toggle('leaving', d.nextElementSibling !== null && d.nextElementSibling.matches('.day') && box.bottom < stick + 30);
      if (box.bottom < 0 || box.top > innerHeight) return;
      d.querySelectorAll('.post').forEach(function (p) {
        p.classList.toggle('passed', box.top < stick && p.getBoundingClientRect().top < stick + 10);
      });
    });
  }

  function queue() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(draw);
  }

  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  document.addEventListener('results', queue);
  queue();
})();

/* Filters without a page load. The form works as a plain GET without this
   script: it submits, and the server renders the same page. Here a change
   fetches that page and swaps in the filters and the results. */
(function () {
  'use strict';
  var form = document.getElementById('filters');
  if (!form) return;
  var pending = null;
  var timer = 0;
  /* the address the list now shows, and whether the last step was typing */
  var shown = location.pathname + location.search;
  var typing = false;
  /* whether Back or Forward started the request under way, and whether that
     request has a history entry to add */
  var moving = false;
  var adding = false;

  /* the form as the shortest query string */
  function address() {
    var p = new URLSearchParams();
    new FormData(form).forEach(function (value, name) {
      if (value === '' || (name === 'scope' && value === 'frontier')) return;
      p.append(name, value);
    });
    var q = p.toString();
    return '/' + (q ? '?' + q : '');
  }

  function plain(s) {
    return s.toLowerCase().replace(/[-_.\s]+/g, ' ').trim();
  }

  /* show only the options of a group whose names hold the typed text */
  function find(input) {
    var text = plain(input.value);
    var group = input.closest('.facet');
    var rest = group.querySelector('.rest');
    var found = 0;
    group.querySelectorAll('li').forEach(function (li) {
      li.hidden = text !== '' && plain(li.querySelector('.opt').textContent + ' ' + (li.dataset.also || '')).indexOf(text) < 0;
      if (!li.hidden) found += 1;
    });
    group.querySelector('.none-found').textContent = found ? '' : 'No match';
    if (rest) {
      if (text) rest.open = true;
      rest.querySelector('summary').hidden = text !== '';
    }
  }

  function openPanels() {
    var out = {};
    form.querySelectorAll('details').forEach(function (d) {
      out[d.dataset.facet] = d.open;
    });
    return out;
  }

  /* how to find the focused control again in the new markup */
  function control(el) {
    if (!el || !form.contains(el) || el.name === 'q') return null;
    if (el.matches('.find')) return '.find[data-find="' + el.dataset.find + '"]';
    if (el.name) return 'input[name="' + el.name + '"][value="' + el.value + '"]';
    if (el.matches('summary')) return 'details[data-facet="' + el.parentElement.dataset.facet + '"] summary';
    return el.matches('button') ? 'button.' + el.classList[0] : null;
  }

  /* Swap what changed and keep the reader's place: open groups, the focused
     control, the search text being typed, the groups' scroll position. */
  function swap(doc, keepOpen) {
    var next = doc.getElementById('filters');
    var results = doc.getElementById('results');
    if (!next || !results) return false;
    var held = control(document.activeElement);
    var top = form.querySelector('.filter-scroll').scrollTop;
    var toggle = form.querySelector('.toggle');
    var expanded = toggle.getAttribute('aria-expanded');

    next.querySelectorAll('details').forEach(function (d) {
      if (keepOpen[d.dataset.facet] !== undefined) d.open = keepOpen[d.dataset.facet];
    });
    form.querySelectorAll('.find').forEach(function (i) {
      var same = next.querySelector('.find[data-find="' + i.dataset.find + '"]');
      if (same && i.value) { same.value = i.value; find(same); }
    });
    next.querySelector('.toggle').setAttribute('aria-expanded', expanded);
    ['#facets', '.toggle', '.scope', '.follow'].forEach(function (s) {
      form.querySelector(s).replaceWith(next.querySelector(s));
    });
    var q = form.elements.namedItem('q');
    if (document.activeElement !== q) q.value = next.elements.namedItem('q').value;
    document.getElementById('results').replaceWith(results);
    /* the live region itself stays, so a screen reader reads the new count */
    document.getElementById('count').textContent = doc.getElementById('count').textContent;
    document.title = doc.title;
    document.querySelectorAll('head link[rel=alternate]').forEach(function (l) {
      var m = doc.querySelector('head link[type="' + l.type + '"]');
      if (m) l.href = m.getAttribute('href');
    });
    form.querySelector('.filter-scroll').scrollTop = top;
    document.dispatchEvent(new Event('results'));
    var again = held && form.querySelector(held);
    if (again) again.focus({ preventScroll: true });
    return true;
  }

  /* step: 'push' for a new history entry, 'replace' to rewrite this one */
  function go(url, step) {
    if (pending) pending.abort();
    var request = (pending = new AbortController());
    moving = !step;
    adding = step === 'push';
    document.getElementById('results').setAttribute('aria-busy', 'true');
    return fetch(url, { signal: request.signal })
      .then(function (r) {
        if (!r.ok) throw new Error(String(r.status));
        return r.text();
      })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        if (!swap(doc, openPanels())) throw new Error('unexpected page');
        shown = url.split('#')[0];
        moving = adding = false;
        if (step) history[step + 'State'](null, '', url);
        if (step === 'push') document.dispatchEvent(new Event('filtered'));
        return true;
      })
      .catch(function (err) {
        if (err.name !== 'AbortError') location.href = url;
        return false;
      });
  }

  /* after a filter change, bring the top of the list back into view */
  function toTop() {
    var results = document.getElementById('results');
    if (results.getBoundingClientRect().top < 0) results.scrollIntoView({ block: 'start' });
  }

  form.addEventListener('change', function (e) {
    if (!e.target.name || e.target.name === 'q') return;
    /* what belongs to a lab outside the frontier group cannot stay chosen in
       that scope */
    if (e.target.name === 'scope') {
      form.querySelectorAll('input[name=lab]:checked, input[name=model]:checked, input[name=product]:checked, input[name=country]:checked').forEach(function (i) {
        if (e.target.value === 'frontier' && !i.hasAttribute('data-frontier')) i.checked = false;
      });
    }
    clearTimeout(timer);
    typing = false;
    go(address(), 'push').then(function (ok) { if (ok) toTop(); });
  });

  form.addEventListener('input', function (e) {
    if (e.target.matches('.find')) find(e.target);
    if (e.target.name !== 'q') return;
    clearTimeout(timer);
    timer = setTimeout(function () {
      /* one history entry for a search, not one for each pause in typing. It
         is there once an answer has landed, and words deleted before that
         need none */
      var url = address();
      var gone = typing && adding && url === shown;
      go(url, gone || (typing && !adding) ? 'replace' : 'push').then(function (ok) { if (ok) toTop(); });
      typing = !gone;
    }, 250);
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    clearTimeout(timer);
    timer = 0;
    if (address() !== shown) go(address(), typing && !adding ? 'replace' : 'push');
    typing = false;
  });

  form.elements.namedItem('q').addEventListener('blur', function () { typing = false; });

  form.addEventListener('click', function (e) {
    var t = e.target.closest('.toggle');
    if (t) t.setAttribute('aria-expanded', t.getAttribute('aria-expanded') === 'true' ? 'false' : 'true');
    if (e.target.closest('.done')) {
      form.querySelector('.toggle').setAttribute('aria-expanded', 'false');
      var list = document.getElementById('results');
      list.scrollIntoView({ block: 'start' });
      list.tabIndex = -1;
      list.focus({ preventScroll: true });
    }
    var copy = e.target.closest('.copy');
    if (copy && navigator.clipboard) {
      navigator.clipboard.writeText(new URL(copy.dataset.href, location.href).href).then(function () {
        copy.textContent = 'Copied';
        copy.setAttribute('aria-label', copy.dataset.name + ' link copied');
        setTimeout(function () {
          copy.textContent = 'Copy link';
          copy.setAttribute('aria-label', 'Copy ' + copy.dataset.name + ' link');
        }, 2000);
      }, function () {});
    }
  });

  /* chips, tags, "Reset" and "Show more" are ordinary links to the same page */
  document.addEventListener('click', function (e) {
    var a = e.target.closest('#results .chips a, #results .tags a, #results .kicker a, #results .more a, #results .empty a, .filter-head a');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    var more = a.closest('.more');
    var first = a.hash.slice(1);
    typing = false;
    go(a.pathname + a.search, more ? 'replace' : 'push').then(function (ok) {
      if (!ok) return;
      if (more) {
        var link = document.getElementById(first) && document.getElementById(first).querySelector('a');
        if (link) link.focus({ preventScroll: true });
      } else {
        form.elements.namedItem('q').value = new URLSearchParams(location.search).get('q') || '';
        var chips = document.querySelector('#results .chips a');
        (chips || form.elements.namedItem('q')).focus({ preventScroll: true });
        toTop();
      }
    });
  });

  /* put the address's words in the search box, unless words typed since the
     last step back or forward wait to be searched */
  function words() {
    if (!timer) form.elements.namedItem('q').value = new URLSearchParams(location.search).get('q') || '';
  }

  window.addEventListener('popstate', function () {
    /* a jump within the page, such as the skip link, changes nothing here */
    if (location.pathname + location.search === shown) {
      if (moving) {
        pending.abort();
        moving = false;
        document.getElementById('results').removeAttribute('aria-busy');
        words();
      }
      return;
    }
    clearTimeout(timer);
    timer = 0;
    typing = false;
    go(location.pathname + location.search, '').then(function (ok) { if (ok) words(); });
  });
})();
