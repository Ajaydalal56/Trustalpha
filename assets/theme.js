(function () {
  // Always the white (day) look.
  function apply() {
    var mode = 'day';
    var root = document.documentElement;
    if (root.getAttribute('data-tm') !== mode) root.setAttribute('data-tm', mode);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', mode === 'day' ? '#ffffff' : '#000000');
    var imgs = document.querySelectorAll('img[src*="logo-wordmark"]');
    for (var i = 0; i < imgs.length; i++) {
      var want = 'assets/' + (mode === 'day' ? 'logo-wordmark-dark.png' : 'logo-wordmark.png');
      if (imgs[i].getAttribute('src') !== want) imgs[i].setAttribute('src', want);
    }
  }
  apply();
  document.addEventListener('DOMContentLoaded', apply);
  setInterval(apply, 60000);
})();
