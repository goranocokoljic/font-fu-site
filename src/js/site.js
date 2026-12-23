// The only script of the site. Everything works without it; it adds three comforts:
// the visitor's own system first among the download buttons, the live demo in a window,
// and the name filter on the licence page.
(function () {
  'use strict';

  // --- which system is this? Phones and tablets get no highlight: Font Fu is a desktop app.
  function system() {
    var ua = navigator.userAgent || '';
    var p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    if (/Android|iPhone|iPad|iPod/i.test(ua)) return null;
    if (/Mac/i.test(p) && navigator.maxTouchPoints > 1) return null; // an iPad that says it is a Mac
    if (/Win/i.test(p)) return 'windows';
    if (/Mac/i.test(p)) return 'macos';
    if (/Linux|X11|CrOS/i.test(p)) return 'linux';
    return null;
  }
  var os = system();
  if (os) {
    document.querySelectorAll('[data-downloads]').forEach(function (group) {
      var mine = group.querySelector('[data-os="' + os + '"]');
      if (!mine) return;
      mine.classList.add('is-mine');
      if (mine.hasAttribute('data-soon')) return; // first, but not a button to press
      mine.classList.add('btn--solid');
      mine.classList.remove('btn--outline');
    });
  }

  // --- the live demo: nothing of it is requested before the click. Without this script, or in
  // a browser without <dialog>, the start button is a plain link to /demo/.
  // The demo opens in a window over the page, as large as the browser allows, so the app has
  // the room of a real window. Its frame exists only while the window is open: closing the
  // window stops the demo, and the next start is a fresh one.
  // The demo hears its keyboard shortcuts while the focus is inside its frame: keys pressed
  // there stay there, Esc included. 'Close' closes the window; so does Esc once the focus is
  // on the window's own bar, where the demo sends it when it has nothing left to close
  // (Esc at its top level; PLAN.md, S3).
  var demo = document.querySelector('[data-demo]');
  var win = demo && demo.querySelector('[data-demo-window]');
  if (win && typeof win.showModal === 'function') {
    var app = win.querySelector('[data-demo-app]');
    var start = demo.querySelector('[data-demo-start]');
    var leave = win.querySelector('[data-demo-leave]');
    var load = function () {
      app.textContent = '';
      var f = document.createElement('iframe');
      f.src = '/demo/';
      f.title = 'Font Fu, live demo';
      app.appendChild(f);
      f.focus();
    };
    if (start) start.addEventListener('click', function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return; // a new tab or window, as for any link
      e.preventDefault();
      // The width of the page's scrollbar, before it goes: site.css keeps that much space
      // at the right while the window is open, so that nothing on the page moves.
      var bar = window.innerWidth - document.documentElement.clientWidth;
      document.documentElement.style.setProperty('--scrollbar-width', (bar > 0 ? bar : 0) + 'px');
      win.showModal();
      load();
    });
    // Closing: the window goes out (site.css) and is closed when that has ended. With no
    // motion asked for, or if the end is never reported, it closes at once or after a moment.
    var closing = false;
    var shut = function () {
      if (!win.open || closing) return;
      var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (still) { win.close(); return; }
      closing = true;
      win.classList.add('is-closing');
      var timer;
      var done = function () {
        win.removeEventListener('animationend', ended);
        clearTimeout(timer);
        win.classList.remove('is-closing');
        closing = false;
        win.close();
      };
      var ended = function (e) { if (e.target === win) done(); };
      win.addEventListener('animationend', ended);
      timer = setTimeout(done, 400);
    };
    leave.addEventListener('click', shut);
    win.addEventListener('cancel', function (e) { e.preventDefault(); shut(); }); // Esc on the window's bar
    win.addEventListener('close', function () { app.textContent = ''; }); // also after Esc
    window.addEventListener('message', function (e) {
      var f = app.querySelector('iframe');
      if (!f || e.source !== f.contentWindow || e.origin !== location.origin) return;
      if (e.data && e.data.type === 'fontfu-demo:leave') leave.focus();
    });
    var reset = win.querySelector('[data-demo-reset]');
    if (reset) reset.addEventListener('click', function (e) { e.preventDefault(); load(); });
  }

  // --- licence page: filter the list of libraries by name.
  document.querySelectorAll('[data-filter]').forEach(function (input) {
    var list = document.querySelector(input.getAttribute('data-filter'));
    if (!list) return;
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      list.querySelectorAll('details').forEach(function (d) {
        d.hidden = q !== '' && d.getAttribute('data-name').indexOf(q) < 0;
      });
    });
  });
})();
