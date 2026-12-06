(function () {
  "use strict";
  /* ==========================================================================
     TUTORIAL VISUAL DE BIENVENIDA (se muestra una sola vez en el primer inicio)
     ========================================================================== */

  var DONE_KEY = "super_tv_onboarding_v25";

  var STEPS = [
    {
      badge: "Paso 1 de 5 · Bienvenida",
      icon: "✨",
      title: "Bienvenido a Super TV PC v2.5",
      lead: "Todo tu contenido organizado en una interfaz rápida, fluida y lista para mouse, teclado o pantalla táctil.",
      cards: [
        { ico: "🧭", h: "Menú superior", p: "Cambia entre Inicio, TV en vivo, Películas, Series, Anime, Kids, Novelas e Historial. Puedes hacer clic o arrastrar con el dedo/mouse." },
        { ico: "←", h: "Botón Volver siempre a mano", p: "En Detalle, Buscador, Ajustes y TV en vivo tienes el botón ← Volver arriba a la izquierda, sin depender de la tecla ESC." },
        { ico: "🔞", h: "Control parental", p: "Las secciones +18 / Adultos vienen ocultas por defecto. Puedes activarlas o desactivarlas cuando quieras en Ajustes." }
      ]
    },
    {
      badge: "Paso 2 de 5 · Tus listas y servidores",
      icon: "📡",
      title: "Carga tus servidores por Páginas",
      lead: "Agrega varios servidores Xtream, listas M3U o APIs / JSON sin borrar los anteriores.",
      cards: [
        { ico: "➕", h: "+ Agregar servidor", p: "Toca '+ Agregar servidor' en la barra de Servidores y elige entre Xtream (URL + usuario + clave), Lista M3U o API / JSON." },
        { ico: "📄", h: "Página 1, Página 2, Página 3…", p: "Cada servidor que agregas se guarda en su propia página. Cambia entre ellos con 1 clic y tus títulos en Latino/Español aparecen primero." },
        { ico: "✕", h: "Quitar cuando quieras", p: "Pulsa la ✕ en cualquier página o el botón '🗑 Quitar servidor' para eliminar una fuente sin afectar las demás." }
      ]
    },
    {
      badge: "Paso 3 de 5 · Visor independiente",
      icon: "🎬",
      title: "Videoteca · IPTV · Radio",
      lead: "Usa el botón superior '🎬 Videoteca · 📺 IPTV · 📻 Radio' para explorar y reproducir sin modificar tu catálogo principal.",
      cards: [
        { ico: "🎞️", h: "Videoteca gratuita", p: "Explora y reproduce películas clásicas de dominio público directamente desde el panel." },
        { ico: "📺", h: "IPTV Mundial y Visor M3U/Xtream", p: "Pega listas M3U o abre canales mundiales ahí mismo para verlos al instante sin cargar miles de entradas en Inicio." },
        { ico: "📻", h: "Radio en vivo", p: "Escucha estaciones de radio por país mientras navegas en tu PC." }
      ]
    },
    {
      badge: "Paso 4 de 5 · Nuevo Google Player",
      icon: "▶️",
      title: "Reproductor nuevo con auto-avance y sonido 200%",
      lead: "Diseñado para ver series y animes sin cortes, incluso en conexiones lentas.",
      cards: [
        { ico: "⏭️", h: "Capítulos automáticos", p: "Al terminar cada episodio pasa automáticamente al siguiente desde 00:00:00 (y tienes botón ⏭ Siguiente)." },
        { ico: "🎧", h: "Volumen hasta 200% + Perfiles", p: "Amplifica el volumen y elige entre Normal, 🗣 Voces claras, 🎬 Cine o 🌙 Nocturno desde el botón '🎧 Sonido'." },
        { ico: "⚙️", h: "Calidad para internet lento", p: "En '⚙ Calidad' elige desde 1080p HD hasta 480p Ahorro o 360p Ligero. En pantalla táctil: doble toque izquierda/derecha para -10s / +10s." }
      ]
    },
    {
      badge: "Paso 5 de 5 · Míralo en tu televisor",
      icon: "📺",
      title: "Dos formas de verlo en tu Smart TV",
      lead: "Conecta tu PC y tu televisor al mismo Wi-Fi y elige cómo prefieres disfrutarlo:",
      cards: [
        { ico: "📲", h: "Botón '📺 Transmitir'", p: "Dentro del reproductor (películas, series o canales en vivo), envía el video actual directo a tu TV por DLNA en segundos." },
        { ico: "🎮", h: "Botón '📺 Ver en mi TV'", p: "Arriba a la derecha te da un enlace local (ej. http://192.168.1.X:8920). Ábrelo en el navegador de tu Smart TV." },
        { ico: "✅", h: "Control remoto de tu TV", p: "Al abrir ese enlace en tu televisor, manejas todo Super TV directamente con las flechas, OK y Volver de tu control remoto." }
      ]
    }
  ];

  function markDone() {
    try { localStorage.setItem(DONE_KEY, "1"); } catch (_) {}
  }

  function closeTutorial() {
    markDone();
    var old = document.getElementById("stv-onboarding-bg");
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }

  function openTutorial() {
    var existing = document.getElementById("stv-onboarding-bg");
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

    var stepIdx = 0;
    var bg = document.createElement("div");
    bg.id = "stv-onboarding-bg";
    bg.className = "stv-ob-bg";

    var box = document.createElement("div");
    box.className = "stv-ob-box";
    bg.appendChild(box);
    document.body.appendChild(bg);

    function render() {
      var st = STEPS[stepIdx];
      var isLast = stepIdx === STEPS.length - 1;
      var dots = "";
      for (var d = 0; d < STEPS.length; d++) {
        dots += '<span class="stv-ob-dot' + (d === stepIdx ? ' is-active' : '') + '" data-ob-dot="' + d + '"></span>';
      }
      var cardsHtml = st.cards.map(function (c) {
        return '<div class="stv-ob-card">' +
          '<div class="stv-ob-card-ico">' + c.ico + '</div>' +
          '<div class="stv-ob-card-h">' + c.h + '</div>' +
          '<div class="stv-ob-card-p">' + c.p + '</div>' +
        '</div>';
      }).join("");

      box.innerHTML =
        '<div class="stv-ob-head">' +
          '<span class="stv-ob-badge">' + st.badge + '</span>' +
          '<button type="button" class="stv-ob-skip" id="stv-ob-skip">Omitir guía ✕</button>' +
        '</div>' +
        '<div class="stv-ob-hero">' +
          '<div class="stv-ob-icon">' + st.icon + '</div>' +
          '<div>' +
            '<h2 class="stv-ob-title">' + st.title + '</h2>' +
            '<p class="stv-ob-lead">' + st.lead + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="stv-ob-grid">' + cardsHtml + '</div>' +
        '<div class="stv-ob-foot">' +
          '<div class="stv-ob-dots" id="stv-ob-dots">' + dots + '</div>' +
          '<div class="stv-ob-nav">' +
            (stepIdx > 0 ? '<button type="button" class="stv-ob-btn-sec" id="stv-ob-prev">← Anterior</button>' : '') +
            '<button type="button" class="stv-ob-btn-pri" id="stv-ob-next">' + (isLast ? '¡Empezar a ver! ▶' : 'Siguiente →') + '</button>' +
          '</div>' +
        '</div>';

      document.getElementById("stv-ob-skip").addEventListener("click", closeTutorial);
      var prev = document.getElementById("stv-ob-prev");
      if (prev) prev.addEventListener("click", function () { stepIdx = Math.max(0, stepIdx - 1); render(); });
      document.getElementById("stv-ob-next").addEventListener("click", function () {
        if (isLast) closeTutorial();
        else { stepIdx++; render(); }
      });
      var dotsEl = document.getElementById("stv-ob-dots");
      dotsEl.addEventListener("click", function (ev) {
        var dot = ev.target && ev.target.getAttribute && ev.target.getAttribute("data-ob-dot");
        if (dot !== null) { stepIdx = Number(dot) || 0; render(); }
      });
    }

    render();
  }

  function maybeAutoStart() {
    var already = false;
    try { already = localStorage.getItem(DONE_KEY) === "1"; } catch (_) {}
    if (already) return;
    /* Esperar a que la pantalla de bienvenida (gato) termine y #screen-home esté activo */
    var wait = setInterval(function () {
      var home = document.getElementById("screen-home");
      if (home && home.classList.contains("is-active")) {
        clearInterval(wait);
        setTimeout(openTutorial, 450);
      }
    }, 400);
  }

  window.XuperOnboarding = {
    open: openTutorial
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", maybeAutoStart);
  } else {
    maybeAutoStart();
  }
})();
