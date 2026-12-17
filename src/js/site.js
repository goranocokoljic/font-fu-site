// The only script of the site. Everything works without it; it adds three comforts:
// the visitor's own system first among the download buttons, the live demo on a click,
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

  // --- the live demo: nothing of it is requested before the click. Without this script the
  // start button is a plain link to /demo/.
  // The demo hears its keyboard shortcuts only while the focus is inside its frame: keys
  // pressed there stay there, and this page passes none on. The focus comes back to the page
  // with 'Back to the page', or when the demo asks for it (Esc at its top level; PLAN.md, S3).
  var demo = document.querySelector('[data-demo]');
  if (demo) {
    var frame = demo.querySelector('.demo__frame');
    var start = demo.querySelector('[data-demo-start]');
    var load = function () {
      var old = frame.querySelector('iframe');
      if (old) old.remove();
      var f = document.createElement('iframe');
      f.src = '/demo/';
      f.title = 'Font Fu, live demo';
      f.loading = 'eager';
      frame.appendChild(f);
      demo.classList.add('is-live');
      f.focus();
    };
    if (start) start.addEventListener('click', function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return; // a new tab or window, as for any link
      e.preventDefault();
      load();
    });
    var leave = demo.querySelector('[data-demo-leave]');
    if (leave) {
      leave.addEventListener('click', function () { leave.focus(); }); // Safari does not focus a clicked button
      window.addEventListener('message', function (e) {
        var f = frame.querySelector('iframe');
        if (!f || e.source !== f.contentWindow || e.origin !== location.origin) return;
        if (e.data && e.data.type === 'fontfu-demo:leave') leave.focus();
      });
    }
    var reset = demo.querySelector('[data-demo-reset]');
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
