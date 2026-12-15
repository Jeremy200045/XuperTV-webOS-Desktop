// Super TV v3 — Smart TV (Samsung Tizen / LG webOS) Lightweight Web Bridge
// Translates TV remote keys (D-Pad, OK, Back, Channel +/-) and provides HTML5 <video> fallback
// when running outside the native Tauri Rust runtime.
(function () {
  if (window.__TAURI__) return; // Native Desktop/Android uses Rust + libmpv

  // Register Samsung Tizen remote media keys if available
  try {
    if (window.tizen && window.tizen.tvinputdevice) {
      ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'ChannelUp', 'ChannelDown', 'ColorF0Red', 'ColorF1Green']
        .forEach(function (k) {
          try { window.tizen.tvinputdevice.registerKey(k); } catch (_) {}
        });
    }
  } catch (_) {}

  // Normalize Tizen/webOS Back key (10009 / 461) to Escape
  window.addEventListener('keydown', function (e) {
    if (e.keyCode === 10009 || e.keyCode === 461) {
      e.preventDefault();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    }
  });
})();
