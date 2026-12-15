// Super TV v3 — Universal Smart TV, Google TV & Bluetooth Remote Bridge
// Supports Samsung Tizen, LG webOS, Android TV / Google TV, IR remotes, Bluetooth keyboards & Gamepads.
(function () {
  if (window.__TAURI__) return;

  // Register Samsung Tizen hardware remote keys
  try {
    if (window.tizen && window.tizen.tvinputdevice) {
      [
        'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop',
        'MediaFastForward', 'MediaRewind', 'ChannelUp', 'ChannelDown',
        'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
      ].forEach(function (k) {
        try { window.tizen.tvinputdevice.registerKey(k); } catch (_) {}
      });
    }
  } catch (_) {}

  // Inject crisp visible TV remote focus outline
  const style = document.createElement('style');
  style.textContent = `
    .tv-remote-focus, :focus-visible {
      outline: 3px solid #5eead4 !important;
      outline-offset: 2px !important;
      box-shadow: 0 0 0 6px rgba(94, 234, 212, 0.25) !important;
      transition: transform 0.12s ease, box-shadow 0.12s ease !important;
    }
  `;
  document.head.appendChild(style);

  const FOCUSABLE_SEL = [
    'button:not([disabled])',
    'a[href]',
    'input:not([disabled])',
    '[role="button"]',
    '.media-card',
    '.poster-card',
    '.live-ch-row',
    '.live-cat-btn',
    '.dock-btn',
    '.dock-item',
    '.service-pill',
  ].join(',');

  function getVisibleFocusables() {
    const nodes = Array.from(document.querySelectorAll(FOCUSABLE_SEL));
    return nodes.filter(function (el) {
      if (el.offsetParent === null) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return false;
      if (!el.hasAttribute('tabindex') && el.tagName !== 'BUTTON' && el.tagName !== 'A' && el.tagName !== 'INPUT') {
        el.setAttribute('tabindex', '0');
      }
      return true;
    });
  }

  let currentFocus = null;
  function setFocusEl(el) {
    if (!el) return;
    if (currentFocus && currentFocus !== el) {
      currentFocus.classList.remove('tv-remote-focus');
    }
    currentFocus = el;
    el.classList.add('tv-remote-focus');
    try { el.focus({ preventScroll: false }); } catch (_) { try { el.focus(); } catch (_) {} }
    try { el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); } catch (_) {}
  }

  function moveSpatial(dir) {
    const items = getVisibleFocusables();
    if (!items.length) return;
    const active = (document.activeElement && items.includes(document.activeElement))
      ? document.activeElement
      : (currentFocus && items.includes(currentFocus) ? currentFocus : null);
    if (!active) {
      setFocusEl(items[0]);
      return;
    }

    const ar = active.getBoundingClientRect();
    const acx = ar.left + ar.width / 2;
    const acy = ar.top + ar.height / 2;
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < items.length; i++) {
      const el = items[i];
      if (el === active) continue;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = cx - acx;
      const dy = cy - acy;

      if (dir === 'left' && dx >= -4) continue;
      if (dir === 'right' && dx <= 4) continue;
      if (dir === 'up' && dy >= -4) continue;
      if (dir === 'down' && dy <= 4) continue;

      const primary = (dir === 'left' || dir === 'right') ? Math.abs(dx) : Math.abs(dy);
      const secondary = (dir === 'left' || dir === 'right') ? Math.abs(dy) : Math.abs(dx);
      const score = primary + secondary * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }

    if (best) setFocusEl(best);
  }

  function triggerEnter() {
    const target = document.activeElement && document.activeElement !== document.body
      ? document.activeElement
      : currentFocus;
    if (!target) {
      const items = getVisibleFocusables();
      if (items[0]) setFocusEl(items[0]);
      return;
    }
    if (target.tagName === 'INPUT') {
      target.focus();
      return;
    }
    target.click();
  }

  function triggerBack() {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }

  // Universal keydown handler for Samsung Tizen, LG webOS, Google TV & Bluetooth remotes
  window.addEventListener('keydown', function (e) {
    const code = e.keyCode || e.which;
    const key = e.key || '';

    // Back / Return (Tizen 10009, webOS 461)
    if (code === 10009 || code === 461 || key === 'GoBack' || key === 'BrowserBack') {
      e.preventDefault();
      triggerBack();
      return;
    }

    // Enter / OK / Select / DPadCenter (13, 23, 66)
    if (code === 13 || code === 23 || code === 66 || key === 'Enter' || key === 'Select' || key === 'DPadCenter') {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        triggerEnter();
      }
      return;
    }

    // D-Pad Arrows (37..40)
    if (code === 37 || key === 'ArrowLeft') { e.preventDefault(); moveSpatial('left'); return; }
    if (code === 39 || key === 'ArrowRight') { e.preventDefault(); moveSpatial('right'); return; }
    if (code === 38 || key === 'ArrowUp') { e.preventDefault(); moveSpatial('up'); return; }
    if (code === 40 || key === 'ArrowDown') { e.preventDefault(); moveSpatial('down'); return; }

    // Channel Up / Down (Tizen 427/428, PageUp/PageDown 33/34)
    if (code === 427 || code === 33 || key === 'ChannelUp' || key === 'PageUp') {
      const upBtn = document.getElementById('live-ch-prev') || document.querySelector('[data-action="ch-prev"]');
      if (upBtn) { e.preventDefault(); upBtn.click(); }
      return;
    }
    if (code === 428 || code === 34 || key === 'ChannelDown' || key === 'PageDown') {
      const dnBtn = document.getElementById('live-ch-next') || document.querySelector('[data-action="ch-next"]');
      if (dnBtn) { e.preventDefault(); dnBtn.click(); }
      return;
    }
  }, true);

  // Bluetooth Gamepad / Controller support (Xbox / PlayStation / Bluetooth TV remotes)
  let lastGpTs = 0;
  function pollGamepad() {
    try {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const now = Date.now();
      if (now - lastGpTs > 170) {
        for (let i = 0; i < pads.length; i++) {
          const gp = pads[i];
          if (!gp) continue;
          const axX = gp.axes[0] || 0;
          const axY = gp.axes[1] || 0;
          const b = gp.buttons;
          if (b[12]?.pressed || axY < -0.6) { moveSpatial('up'); lastGpTs = now; }
          else if (b[13]?.pressed || axY > 0.6) { moveSpatial('down'); lastGpTs = now; }
          else if (b[14]?.pressed || axX < -0.6) { moveSpatial('left'); lastGpTs = now; }
          else if (b[15]?.pressed || axX > 0.6) { moveSpatial('right'); lastGpTs = now; }
          else if (b[0]?.pressed) { triggerEnter(); lastGpTs = now + 80; }
          else if (b[1]?.pressed) { triggerBack(); lastGpTs = now + 80; }
        }
      }
    } catch (_) {}
    requestAnimationFrame(pollGamepad);
  }
  requestAnimationFrame(pollGamepad);
})();
