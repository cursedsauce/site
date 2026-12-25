/* Track player: a bar at the bottom that opens to the full screen with time-synced lyrics.
   While it is on screen, the site's links open in a frame above the bar instead of reloading the page,
   so the music never stops; the address, the title and the Back button work as usual.
   A page inside that frame does not run its own player: the outer one serves its "play" button. */
(() => {
  const player = document.getElementById("player");
  if (!player || window.parent !== window) return;
  const root = document.documentElement;
  const audio = player.querySelector("audio");
  const playButton = player.querySelector(".player-play");
  const repeat = player.querySelector(".player-repeat");
  const toggle = player.querySelector(".player-toggle");
  const seek = player.querySelector(".player-seek");
  const now = player.querySelector(".player-now");
  const total = player.querySelector(".player-total");
  const view = player.querySelector(".player-lyrics");
  const page = document.querySelectorAll("body > header, body > main, body > footer");
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const MANUAL_PAUSE = 3000; // ms the lyrics stay where the listener scrolled them
  const RESTART_AFTER = 3; // s into the track, "previous" starts it over instead
  const REPEAT = ["off", "list", "one"]; // the button goes through them in turn
  const LEAVE = 180; // ms the old track slides away
  const EASE = "cubic-bezier(.23,1,.32,1)";
  const LEAD = 0.2; // s a line lights up before it is sung, so that the animation ends in time

  let lines = [];
  let active = -1;
  let manualUntil = 0;
  let seeking = false;
  let track = "";
  let neighbours = {}; // pages of the previous and the next track
  let switching = false;

  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const isOpen = () => player.classList.contains("is-open");

  /* ---- Lyrics ---- */

  // A copy of the page's text, one button per line; times come from .lyrics-line[data-t], seconds
  function buildLyrics(doc) {
    lines = [];
    active = -1;
    view.replaceChildren();
    doc.querySelectorAll(".lyrics .lyrics-part, .lyrics .lyrics-line").forEach((source) => {
      const isLine = source.matches(".lyrics-line");
      const el = document.createElement(isLine ? "button" : "p");
      el.textContent = source.textContent;
      el.className = isLine ? "player-line" : "player-part";
      if (source.dataset.i18n) {
        el.dataset.i18n = source.dataset.i18n;
        el.dataset.ru = source.dataset.ru || source.textContent;
      }
      if (isLine) {
        const time = Number(source.dataset.t);
        el.type = "button";
        el.addEventListener("click", () => {
          manualUntil = 0;
          audio.currentTime = time;
          audio.play();
        });
        lines.push({ el, time });
      }
      view.append(el);
    });
    document.dispatchEvent(new CustomEvent("textsadded"));
    view.scrollTop = 0;
  }

  function center(smooth) {
    if (!isOpen() || Date.now() < manualUntil) return;
    const line = lines[Math.max(active, 0)];
    if (!line) return;
    view.scrollTo({
      top: line.el.offsetTop - view.clientHeight * 0.4 + line.el.offsetHeight / 2,
      behavior: smooth && !calm.matches ? "smooth" : "instant"
    });
  }

  function sync() {
    const time = audio.currentTime;
    if (!seeking) {
      const length = audio.duration || Number(seek.max);
      seek.value = time;
      seek.style.setProperty("--done", `${(time / length) * 100}%`);
      seek.setAttribute("aria-valuetext", clock(time));
      now.textContent = clock(time);
    }
    let next = -1;
    while (next + 1 < lines.length && lines[next + 1].time <= time + LEAD) next++;
    if (next === active) return;
    active = next;
    lines.forEach(({ el }, i) => {
      el.classList.toggle("is-active", i === active);
      el.classList.toggle("is-past", i < active);
      if (i === active) el.setAttribute("aria-current", "true");
      else el.removeAttribute("aria-current");
    });
    center(true);
  }

  // timeupdate fires only about 4 times a second: too coarse for lyrics
  function tick() {
    sync();
    if (!audio.paused) requestAnimationFrame(tick);
  }

  /* ---- Player ---- */

  // The new blurred cover fades in over the old one
  function paintBackdrop(cover) {
    const old = [...player.querySelectorAll(".player-backdrop")].pop();
    const backdrop = document.createElement("div");
    backdrop.className = "player-backdrop";
    backdrop.style.backgroundImage = `url(${cover})`;
    if (!old) return player.prepend(backdrop);
    old.after(backdrop);
    if (calm.matches) return old.remove();
    backdrop.animate({ opacity: [0, 1] }, { duration: 500, easing: "ease" }).finished.then(() => old.remove());
  }

  // Takes the track from a track page: this one or one opened in the frame
  function load(doc) {
    const { title, artist, page: trackPage, previous, next, cover, src } = doc.getElementById("player").dataset;
    if (track === src) return;
    track = src;
    neighbours = { previous, next };
    audio.src = src;
    paintBackdrop(cover);
    player.querySelector(".player-info").href = trackPage;
    player.querySelector(".player-cover").src = cover;
    player.querySelector(".player-title").textContent = title;
    player.querySelector(".player-artist").textContent = artist;
    buildLyrics(doc);
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title, artist, artwork: [{ src: cover, sizes: "600x600", type: "image/webp" }]
      });
    }
    sync();
  }

  function setOpen(open) {
    if (open === isOpen()) return;
    player.classList.toggle("is-open", open);
    root.classList.toggle("player-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    updateInert();
    manualUntil = 0;
    if (open) center(false);
  }

  function showState() {
    const paint = (button, playing) => {
      button.classList.toggle("is-playing", playing);
      button.setAttribute("aria-pressed", String(playing));
    };
    const playing = !audio.paused || (switching && audio.ended); // no blink of "play" between two tracks
    paint(playButton, playing);
    for (const doc of [document, frame && frame.contentDocument]) {
      const button = doc && doc.querySelector(".cover-play");
      if (button) paint(button, !audio.paused && doc.getElementById("player").dataset.src === track);
    }
  }

  function play() {
    if (player.hidden) {
      player.hidden = false;
      root.classList.add("has-player");
      addBackEntry();
    }
    audio.play().catch(showState); // blocked or failed to load: the buttons stay on "play"
  }

  async function fetchTrack(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const doc = new DOMParser().parseFromString(await response.text(), "text/html");
    const cover = new Image();
    cover.src = doc.getElementById("player").dataset.cover;
    if (!document.hidden) await cover.decode(); // ready before it slides in
    return doc;
  }

  // The cover, the names and the lyrics move sideways: side -1 is the left, 1 the right
  // from: px, where the finger has let them go
  const sliding = [player.querySelector(".player-cover"), player.querySelector(".player-names"), view];
  const dragged = (dx) => ({ opacity: 1 - Math.min(Math.abs(dx) / 300, 0.6), transform: `translateX(${dx}px)` });

  function slide(side, leaving, from = 0) {
    if (calm.matches || document.hidden) return []; // in a background tab animations stand still
    const away = { opacity: 0, transform: `translateX(calc(${from}px + ${side * 3}rem))` };
    const here = leaving ? dragged(from) : { opacity: 1, transform: "none" };
    return sliding.map((el) =>
      el.animate(leaving ? [here, away] : [away, here], { duration: leaving ? LEAVE : 420, easing: EASE, fill: leaving ? "forwards" : "none" }));
  }

  // The other track's name, sound and lyrics come from its page; the page on screen stays.
  // direction: 1 is the next track, the old one leaves to the left; -1 is the previous one
  async function change(url, direction, dragOffset = 0) {
    if (switching) return;
    switching = true;
    const from = track;
    const leaving = slide(-direction, true, dragOffset);
    let side = -direction; // if the track does not load, the old one comes back from where it left
    try {
      const [doc] = await Promise.all([fetchTrack(url), leaving.length && new Promise((done) => setTimeout(done, LEAVE))]);
      if (track === from && !player.hidden) { // not closed or changed from a cover meanwhile
        load(doc);
        play();
        center(false);
        side = direction;
      }
    } catch (error) {
      console.error("Player: the track did not load", error); // the current one goes on
      if (audio.ended) audio.currentTime = 0;
    } finally {
      leaving.forEach((animation) => animation.cancel());
      slide(side, false);
      switching = false;
      showState();
    }
  }

  // "Play" on a cover, here or in the frame
  function bindCover(doc) {
    const button = doc.querySelector(".cover-play");
    if (!button) return;
    button.addEventListener("click", () => {
      if (!audio.paused && doc.getElementById("player").dataset.src === track) return audio.pause();
      load(doc);
      play();
      setOpen(true);
      toggle.focus({ preventScroll: true });
    });
  }

  playButton.addEventListener("click", () => (audio.paused ? play() : audio.pause()));
  player.querySelector(".player-previous").addEventListener("click", () => {
    if (audio.currentTime > RESTART_AFTER) audio.currentTime = 0;
    else change(neighbours.previous, -1);
  });
  player.querySelector(".player-next").addEventListener("click", () => change(neighbours.next, 1));
  repeat.addEventListener("click", () => {
    const mode = REPEAT[(REPEAT.indexOf(repeat.dataset.mode) + 1) % REPEAT.length];
    repeat.dataset.mode = mode;
    audio.loop = mode === "one";
  });
  toggle.addEventListener("click", () => setOpen(!isOpen()));
  player.querySelector(".player-close").addEventListener("click", () => {
    setOpen(false);
    audio.pause();
    audio.currentTime = 0;
    player.hidden = true;
    root.classList.remove("has-player");
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !isOpen()) return;
    setOpen(false);
    toggle.focus({ preventScroll: true });
  });

  audio.addEventListener("play", () => { showState(); tick(); });
  audio.addEventListener("pause", showState);
  audio.addEventListener("seeked", sync);
  audio.addEventListener("loadedmetadata", () => {
    seek.max = audio.duration;
    total.textContent = clock(audio.duration);
  });
  audio.addEventListener("ended", () => {
    if (repeat.dataset.mode === "list") {
      change(neighbours.next, 1);
      showState();
    } else audio.currentTime = 0;
  });

  seek.addEventListener("input", () => {
    seeking = true;
    now.textContent = clock(seek.value);
    seek.style.setProperty("--done", `${(seek.value / seek.max) * 100}%`);
  });
  seek.addEventListener("change", () => {
    seeking = false;
    manualUntil = 0;
    audio.currentTime = Number(seek.value);
  });

  // The listener scrolls the lyrics: leave them alone for a moment, then follow the song again
  const hold = () => { manualUntil = Date.now() + MANUAL_PAUSE; };
  view.addEventListener("wheel", hold, { passive: true });
  view.addEventListener("touchmove", hold, { passive: true });
  window.addEventListener("resize", () => center(false));

  // A sideways swipe over the lyrics or the track's name changes the track: they follow the finger.
  // Vertical moves stay with the browser (touch-action in the CSS): it scrolls and cancels the pointer
  let swipe = null;

  function endSwipe(event) {
    if (!swipe || event.pointerId !== swipe.id) return;
    const { dx, moving, start } = swipe;
    swipe = null;
    if (!moving) return;
    sliding.forEach((el) => { el.style.opacity = el.style.transform = ""; });
    manualUntil = 0;
    const flick = Math.abs(dx) > 24 && Math.abs(dx) / (event.timeStamp - start) > 0.2; // px per ms
    if (event.type === "pointerup" && !switching && (Math.abs(dx) > 80 || flick)) {
      if (dx < 0) change(neighbours.next, 1, dx);
      else change(neighbours.previous, -1, dx);
    } else if (!calm.matches) {
      sliding.forEach((el) => el.animate([dragged(dx), dragged(0)], { duration: 250, easing: EASE }));
    }
  }

  [view, player.querySelector(".player-info")].forEach((area) => {
    area.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" || !event.isPrimary || !isOpen() || switching) return;
      swipe = { id: event.pointerId, x: event.clientX, start: event.timeStamp, dx: 0, moving: false };
    });
    area.addEventListener("pointermove", (event) => {
      if (!swipe || event.pointerId !== swipe.id) return;
      swipe.dx = event.clientX - swipe.x;
      if (!swipe.moving && Math.abs(swipe.dx) < 10) return;
      swipe.moving = true;
      sliding.forEach((el) => Object.assign(el.style, dragged(swipe.dx)));
    });
    area.addEventListener("pointerup", endSwipe);
    area.addEventListener("pointercancel", endSwipe);
  });

  /* ---- The rest of the site while the player is on screen ---- */

  const home = new URL(location.href); // the page the player lives in
  let homeTitle = document.title;
  let frame = null;
  let framed = false; // the frame covers this page

  function updateInert() {
    page.forEach((el) => { el.inert = isOpen() || framed; });
    if (frame) frame.inert = isOpen();
  }

  // The page, the frame over it and the player speak one language
  function matchLanguage(doc, lang) {
    if (doc.documentElement.lang !== lang) doc.getElementById("lang-switch").click();
  }

  document.addEventListener("langchange", () => {
    homeTitle = document.title;
    if (framed) document.title = frame.contentDocument.title;
  });

  function setFramed(on) {
    framed = on;
    root.classList.toggle("page-framed", on);
    if (frame) frame.hidden = !on;
    if (!on) document.title = homeTitle;
    updateInert();
  }

  function show(url) {
    if (url.pathname === home.pathname) {
      setFramed(false);
      return;
    }
    if (!frame) {
      frame = document.createElement("iframe");
      frame.className = "page-frame";
      frame.hidden = true;
      frame.addEventListener("load", () => {
        const doc = frame.contentDocument;
        if (!doc || doc.URL === "about:blank") return;
        matchLanguage(document, doc.documentElement.lang);
        doc.addEventListener("langchange", () => matchLanguage(document, doc.documentElement.lang));
        frame.title = document.title = doc.title;
        bindCover(doc);
        doc.addEventListener("click", followLink, true);
        doc.addEventListener("keydown", (event) => { if (event.key === "Escape") setOpen(false); });
        setFramed(true);
        showState();
      });
      frame.src = url.href;
      player.before(frame);
    } else if (frame.contentWindow.location.href === url.href) {
      matchLanguage(frame.contentDocument, root.lang);
      setFramed(true);
      document.title = frame.contentDocument.title;
    } else {
      frame.contentWindow.location.replace(url.href); // no history entry of its own: the outer page keeps the history
    }
  }

  function followLink(event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest && event.target.closest("a[href]");
    if (!link || link.target === "_blank") return;
    let url = new URL(link.href);
    if (url.origin !== location.origin) return;
    if (player.hidden) { // stopped: an ordinary visit again
      if (framed) { event.preventDefault(); event.stopPropagation(); location.assign(url.href); }
      return;
    }
    const current = framed ? frame.contentWindow.location : location;
    if (url.pathname === current.pathname && url.hash) return; // a jump inside the same page
    event.preventDefault();
    event.stopPropagation();
    setOpen(false); // the track's name on the open player leads to its page too
    if (url.pathname === current.pathname) { // already there: just show the page from the top
      (framed ? frame.contentWindow : window).scrollTo(0, 0);
      return;
    }
    if (link.matches(".back") && history.state && history.state.player) return history.back();
    history.pushState({ player: true }, "", url.href);
    show(url);
  }

  // "Back" from the page the music was started on must not stop it: the previous page gets an entry
  // of its own under the current one, and opens in the frame.
  function addBackEntry() {
    if (history.state && history.state.player) return;
    const previous = document.referrer && new URL(document.referrer);
    if (!previous || previous.origin !== location.origin || previous.pathname === home.pathname) return;
    history.replaceState({ player: true }, "", previous.href);
    history.pushState({ player: true }, "", home.href);
  }

  document.addEventListener("click", followLink, true);
  window.addEventListener("popstate", () => {
    const url = new URL(location.href);
    if (player.hidden && url.pathname !== home.pathname) return location.reload();
    setOpen(false);
    show(url);
  });

  bindCover(document);
})();
