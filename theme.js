/* Runs before first paint so saved colours and the last mode apply without a flash. */
(function () {
  var d = document.documentElement;
  try { var s = JSON.parse(localStorage.getItem('op.state') || '{}') || {}; if (s.theme === 'dark' || s.theme === 'light') d.dataset.theme = s.theme; if (!d.dataset.mode) d.dataset.mode = s.mode === 'communities' ? 'communities' : 'explore'; } catch (e) { d.dataset.mode = d.dataset.mode || 'explore'; }
})();
