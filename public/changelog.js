/* Filters without a page load. The form works as a plain GET without this
   script: it submits, and the server renders the same page. Here a change
   fetches that page and swaps in the filters and the results. */
(function () {
  'use strict';
  var form = document.getElementById('filters');
  if (!form) return;
  var pending = null;
  var timer = 0;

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

  function openPanels() {
    var out = {};
    form.querySelectorAll('details').forEach(function (d) {
      out[d.dataset.facet] = d.open;
    });
    return out;
  }

  function control(el) {
    return el && el.name ? { name: el.name, value: el.value } : null;
  }

  /* Swap what changed and keep the reader's place: open groups, the focused
     control, the search text being typed, the rail's scroll position. */
  function swap(doc, keepOpen) {
    var next = doc.getElementById('filters');
    var results = doc.getElementById('results');
    if (!next || !results) return false;
    var held = control(document.activeElement);
    var top = form.parentElement.scrollTop;
    var toggle = form.querySelector('.toggle');
    var expanded = toggle.getAttribute('aria-expanded');

    next.querySelectorAll('details').forEach(function (d) {
      if (keepOpen[d.dataset.facet] !== undefined) d.open = keepOpen[d.dataset.facet];
    });
    next.querySelector('.toggle').setAttribute('aria-expanded', expanded);
    ['#facets', '.toggle'].forEach(function (s) {
      form.querySelector(s).replaceWith(next.querySelector(s));
    });
    var q = form.elements.namedItem('q');
    if (document.activeElement !== q) q.value = next.elements.namedItem('q').value;
    document.getElementById('results').replaceWith(results);
    document.title = doc.title;
    document.querySelectorAll('head link[rel=alternate]').forEach(function (l) {
      var m = doc.querySelector('head link[type="' + l.type + '"]');
      if (m) l.href = m.getAttribute('href');
    });
    form.parentElement.scrollTop = top;
    if (held && held.name !== 'q') {
      form.querySelectorAll('input').forEach(function (i) {
        if (i.name === held.name && i.value === held.value) i.focus({ preventScroll: true });
      });
    }
    return true;
  }

  function go(url, push) {
    if (pending) pending.abort();
    var request = (pending = new AbortController());
    document.getElementById('results').setAttribute('aria-busy', 'true');
    return fetch(url, { signal: request.signal })
      .then(function (r) {
        if (!r.ok) throw new Error(String(r.status));
        return r.text();
      })
      .then(function (html) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        if (!swap(doc, openPanels())) throw new Error('unexpected page');
        if (push) history.pushState(null, '', url);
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
    if (e.target.name === 'q') return;
    /* a lab outside the frontier group cannot stay chosen in that scope */
    if (e.target.name === 'scope') {
      form.querySelectorAll('input[name=lab]:checked').forEach(function (i) {
        if (e.target.value === 'frontier' && !i.hasAttribute('data-frontier')) i.checked = false;
      });
    }
    clearTimeout(timer);
    go(address(), true).then(function (ok) { if (ok) toTop(); });
  });

  form.addEventListener('input', function (e) {
    if (e.target.name !== 'q') return;
    clearTimeout(timer);
    timer = setTimeout(function () { go(address(), true).then(function (ok) { if (ok) toTop(); }); }, 250);
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    clearTimeout(timer);
    go(address(), true);
  });

  form.addEventListener('click', function (e) {
    var t = e.target.closest('.toggle');
    if (t) t.setAttribute('aria-expanded', t.getAttribute('aria-expanded') === 'true' ? 'false' : 'true');
  });

  /* chips, "Clear all" and "Show more" are ordinary links to the same page */
  document.addEventListener('click', function (e) {
    var a = e.target.closest('#results .chips a, #results .more a, #results .empty a');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    var more = a.closest('.more');
    var first = a.hash.slice(1);
    go(a.pathname + a.search, !more).then(function (ok) {
      if (!ok) return;
      if (more) {
        var link = document.getElementById(first) && document.getElementById(first).querySelector('a');
        if (link) link.focus({ preventScroll: true });
      } else {
        var chips = document.querySelector('#results .chips a');
        (chips || form.elements.namedItem('q')).focus({ preventScroll: true });
      }
    });
  });

  window.addEventListener('popstate', function () {
    go(location.pathname + location.search, false).then(function () {
      var q = new URLSearchParams(location.search).get('q') || '';
      form.elements.namedItem('q').value = q;
    });
  });
})();
