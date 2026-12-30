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
  const stage = player.querySelector(".player-stage"); // wide screens: the cover, the record and the names beside the lyrics
  const sheet = view.appendChild(document.createElement("div")); // the text, it glides inside the scrolled view
  sheet.className = "player-sheet";
  const count = document.createElement("p"); // 3, 2, 1 before the first line
  count.className = "player-count";
  count.setAttribute("aria-hidden", "true");
  const page = document.querySelectorAll("body > header, body > main, body > footer");
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const MANUAL_PAUSE = 3000; // ms the lyrics stay where the listener scrolled them
  const RESTART_AFTER = 3; // s into the track, "previous" starts it over instead
  const REPEAT = ["off", "list", "one"]; // the button goes through them in turn
  const LEAVE = 180; // ms the old track slides away
  const OPENING = 460; // ms
  const CLOSING = 340;
  const EASE = "cubic-bezier(.23,1,.32,1)";
  const LEAD = 0.4; // s a line starts to light up before it is sung: by then it is almost bright
  const WORD_LEAD = 0.2; // the same for a word
  const HOLD = 0.15; // s a line stays bright after the next one has begun
  const COUNT = 3; // s of the countdown before the first line
  const GLIDE = 900; // ms the text moves to the next line, the same as .player-line in the CSS

  let lines = [];
  let active = -1;
  let manualUntil = 0;
  let seeking = false;
  let track = "";
  let trackPage = "";
  let neighbours = {}; // pages of the previous and the next track
  let switching = false;

  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  let opened = false; // while closing, the "is-open" class stays until the animation ends
  const isOpen = () => opened;

  /* ---- Lyrics ---- */

  // A copy of the page's text, one button per line. Seconds: data-t is the start of the line,
  // data-words are the starts of its words, counted from there
  function buildLyrics(doc) {
    lines = [];
    active = -1;
    sheet.replaceChildren(count);
    sheet.getAnimations().forEach((animation) => animation.cancel());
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
        const starts = source.dataset.words.split(" ");
        const words = source.textContent.split(" ").map((text, i) => {
          const word = document.createElement("span");
          word.className = "player-word";
          word.textContent = text;
          return { el: word, time: time + Number(starts[i]) };
        });
        el.replaceChildren(...words.flatMap((word, i) => (i ? [" ", word.el] : [word.el])));
        el.type = "button";
        el.addEventListener("click", () => {
          manualUntil = 0;
          audio.currentTime = time;
          audio.play();
        });
        lines.push({ el, time, words });
      }
      sheet.append(el);
    });
    if (!lines.length) {
      const soon = document.createElement("p");
      soon.className = "player-soon";
      soon.dataset.i18n = "playerSoon";
      soon.textContent = "Текст скоро";
      sheet.append(soon);
    }
    document.dispatchEvent(new CustomEvent("textsadded"));
    view.scrollTop = 0;
  }

  // The scroll that puts the line in the middle of the view
  const centered = ({ el }) => sheet.offsetTop + el.offsetTop + (el.offsetHeight - view.clientHeight) / 2;

  // What stays in the middle before the first line: the countdown, or the note that there are no lyrics yet
  const resting = () => ({ el: lines.length ? count : sheet.lastElementChild });

  function center(smooth, opening = false) {
    if (!(isOpen() || opening) || Date.now() < manualUntil) return;
    const line = lines[active] || resting();
    const before = view.scrollTop;
    view.scrollTop = centered(line);
    const way = view.scrollTop - before;
    if (!way || !smooth || calm.matches || document.hidden) return;
    // Scrolled at once, the text then glides from its old place: smoother than a scroll, which moves by whole pixels.
    // "add": a glide begun before the last one has ended goes on from the same speed
    sheet.animate({ transform: [`translateY(${way}px)`, "translateY(0)"] },
      { duration: GLIDE, easing: "cubic-bezier(.4,0,.1,1)", composite: "add" });
  }

  function countDown(time) {
    const left = lines.length ? Math.ceil(lines[0].time - time) : 0;
    const on = left > 0 && left <= COUNT;
    count.classList.toggle("is-on", on);
    if (!on || count.textContent === String(left)) return; // the last number fades out as it is
    count.textContent = left;
    if (!calm.matches) count.animate({ opacity: [0, 1], transform: ["scale(.8)", "none"] }, { duration: 400, easing: EASE });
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
    countDown(time);
    let next = -1;
    while (next + 1 < lines.length && lines[next + 1].time <= time + LEAD) next++;
    if (next !== active) setActive(next);
    // The next line comes to the middle while the last word of this one is still sung: it dims only after that
    lines.forEach(({ el, words }, i) => {
      const over = i < active && time >= lines[i + 1].time + HOLD;
      el.classList.toggle("is-past", over);
      words.forEach((word) => word.el.classList.toggle("is-sung", !over && word.time <= time + WORD_LEAD));
    });
  }

  function setActive(next) {
    active = next;
    lines.forEach(({ el }, i) => {
      el.classList.toggle("is-active", i === active);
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
    const { title, artist, page: pagePath, previous, next, cover, src } = doc.getElementById("player").dataset;
    if (track === src) return;
    track = src;
    neighbours = { previous, next };
    audio.src = src;
    paintBackdrop(cover);
    trackPage = pagePath;
    player.querySelector(".player-info").href = trackPage;
    player.querySelector(".player-cover").src = cover;
    player.querySelector(".player-title").textContent = title;
    player.querySelector(".player-artist").textContent = artist;
    stage.querySelector(".stage-cover").src = cover;
    stage.querySelector(".stage-disc").style.setProperty("--label", `url(${cover})`);
    stage.querySelector(".stage-title").textContent = title;
    stage.querySelector(".stage-artist").textContent = artist;
    buildLyrics(doc);
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title, artist, artwork: [{ src: cover, sizes: "600x600", type: "image/webp" }]
      });
    }
    sync();
  }

  const part = (name) => player.querySelector(`.player-${name}`);
  const movable = ["info", "names", "previous", "play", "next", "repeat", "now", "seek", "total", "toggle", "close"].map(part);
  let morph = []; // running animations of opening or closing
  let pulled = false; // they follow the finger, or finish what it has begun

  // The bar rises into the full screen (or back): the sheet slides, its parts travel between their two places
  // easing is "linear" when the finger leads. Returns the way of the sheet, px
  function animateOpen(open, easing = EASE) {
    // the pressed button is still growing back (CSS): with that it would lag behind the sheet and fall from above
    movable.forEach((el) => el.getAnimations().forEach((animation) => {
      if (animation.transitionProperty === "transform") animation.cancel();
    }));
    const scroll = view.scrollTop;
    const measure = (on) => {
      player.classList.toggle("is-open", on);
      return new Map([player, ...movable].map((el) => [el, el.getBoundingClientRect()]));
    };
    const bar = measure(false);
    const full = measure(true);
    view.scrollTop = scroll; // hidden for a moment by the measuring, it lost its place
    if (open) {
      manualUntil = 0;
      center(false, true);
    }

    const drop = full.get(player).height - bar.get(player).height;
    const run = (el, closedPose, openPose) => {
      const keyframes = open ? [closedPose, openPose] : [openPose, closedPose];
      morph.push(el.animate(keyframes, { duration: open ? OPENING : CLOSING, easing, fill: "both" }));
    };
    run(player, { transform: `translateY(${drop}px)` }, { transform: "none" });
    run(player.querySelector(".player-backdrop:not(:has(~ .player-backdrop))"), { transform: `translateY(${-drop / 2}px)` }, { transform: "none" });
    // the lyrics show only near the open end: the moving bar must not cross them
    const hidden = { opacity: 0 };
    const shown = { opacity: 1 };
    [view, stage].forEach((el) => morph.push(el.animate(open ? [hidden, { ...hidden, offset: 0.6 }, shown] : [shown, { ...hidden, offset: 0.4 }, hidden],
      { duration: open ? OPENING : CLOSING, easing, fill: "both" })));
    run(toggle.firstElementChild, { transform: "rotate(0deg)" }, { transform: "rotate(180deg)" });

    const info = part("info");
    const shift = (el) => [bar.get(el).x - full.get(el).x, bar.get(el).y - full.get(el).y];
    movable.forEach((el) => {
      const from = bar.get(el);
      const to = full.get(el);
      if (!from.width) { // only the open player has it
        const inside = el.parentElement === playButton.parentElement; // the other buttons come out of "play" and go back into it
        const play = bar.get(playButton);
        const pose = inside && `translate(${play.x + play.width / 2 - to.x - to.width / 2}px, ${play.y - to.y - drop}px)`;
        return run(el, { opacity: 0, ...(pose && { transform: pose }) }, { opacity: 1, ...(pose && { transform: "none" }) });
      }
      let [x, y] = shift(el);
      let extra = "";
      if (el === part("names")) { // moves inside the moving info
        const [infoX, infoY] = shift(info);
        x -= infoX;
        y -= infoY;
      } else {
        y -= drop;
        if (el !== info) {
          x += (from.width - to.width) / 2;
          y += (from.height - to.height) / 2;
        }
        if (el === seek) extra = ` scaleX(${from.width / to.width})`;
      }
      // the wide "play" grows out of the square one, the names never run under the arrow
      const cut = Math.max(to.width - from.width, 0);
      const clip = el === playButton ? (px) => `inset(0 ${px / 2}px)` : el === info && ((px) => `inset(0 ${px}px 0 0)`);
      run(el,
        { transform: `translate(${x}px, ${y}px)${extra}`, ...(clip && { clipPath: clip(cut) }) },
        { transform: "none", ...(clip && { clipPath: clip(0) }) });
    });
    morph[0].onfinish = settle;
    return drop;
  }

  function settle() {
    morph.forEach((animation) => animation.cancel());
    morph = [];
    pulled = false;
    player.classList.toggle("is-open", opened);
  }

  function markOpen(open) {
    opened = open;
    root.classList.toggle("player-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    updateInert();
    manualUntil = 0;
  }

  function setOpen(open, instantly = false) {
    if (open === isOpen()) return;
    markOpen(open);
    if (pulled) settle();
    if (instantly || calm.matches || document.hidden) {
      settle();
      center(false);
    } else if (morph.length) morph.forEach((animation) => animation.reverse()); // changed their mind halfway
    else animateOpen(open);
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

  let leaving = null; // the animation after the cross

  function endLeaving() {
    if (!leaving) return;
    leaving.cancel();
    leaving = null;
    player.classList.remove("is-leaving", "is-open");
    audio.currentTime = 0;
  }

  function play() {
    if (player.hidden) {
      endLeaving();
      player.hidden = false;
      root.classList.add("has-player");
      addBackEntry();
    }
    audio.play().catch(showState); // blocked or failed to load: the buttons stay on "play"
  }

  async function fetchTrack(url) {
    const response = await fetch(url, { cache: "no-cache" }); // a page saved before an update may not suit this script
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const doc = new DOMParser().parseFromString(await response.text(), "text/html");
    const cover = new Image();
    cover.src = doc.getElementById("player").dataset.cover;
    if (!document.hidden) await cover.decode(); // ready before it slides in
    return doc;
  }

  // The cover, the names and the lyrics move sideways. Plain styles, not element.animate(): on a phone
  // a replaced animation may leave its layer transparent, and the new track plays unseen
  const sliding = [player.querySelector(".player-cover"), player.querySelector(".player-names"), view, stage];
  const HERE = { x: 0, opacity: 1 };
  const AWAY = 48; // px
  const dragged = (x) => ({ x, opacity: 1 - Math.min(Math.abs(x) / 300, 0.6) });
  let slideRun = 0; // a new move stops the one before it

  function put({ x, opacity }) {
    const rest = !x && opacity === 1;
    sliding.forEach((el) => {
      el.style.opacity = rest ? "" : opacity;
      el.style.transform = rest ? "" : `translateX(${x}px)`;
    });
  }

  function slide(from, to, duration) {
    const run = ++slideRun;
    if (calm.matches || document.hidden) return put(HERE);
    const start = performance.now();
    const step = (time) => {
      if (run !== slideRun) return;
      const done = Math.min(Math.max(time - start, 0) / duration, 1);
      const eased = 1 - (1 - done) ** 4;
      put(done === 1 ? to : { x: from.x + (to.x - from.x) * eased, opacity: from.opacity + (to.opacity - from.opacity) * eased });
      if (done < 1) requestAnimationFrame(step);
    };
    put(from);
    requestAnimationFrame(step);
  }

  // The other track's name, sound and lyrics come from its page; the page on screen stays.
  // direction: 1 is the next track, the old one leaves to the left; -1 is the previous one
  async function change(url, direction, dragOffset = 0) {
    if (switching) return;
    switching = true;
    const from = track;
    swipe = null; // the line under the finger is about to go, and its "pointerup" with it
    slide(dragged(dragOffset), { x: dragOffset - direction * AWAY, opacity: 0 }, LEAVE);
    let side = -direction; // if the track does not load, the old one comes back from where it left
    try {
      const [doc] = await Promise.all([fetchTrack(url), !calm.matches && !document.hidden && new Promise((done) => setTimeout(done, LEAVE))]);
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
      slide({ x: side * AWAY, opacity: 0 }, HERE, 420);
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

  const togglePlay = () => (audio.paused ? play() : audio.pause());
  playButton.addEventListener("click", togglePlay);

  // Space is play and pause while the player is on the screen, also with a button in focus (after a click it keeps
  // the focus); Enter still presses the buttons. The left and right arrows move the song by SEEK_STEP seconds
  const SEEK_STEP = 5;
  function bindKeys(doc) {
    const onKey = (event) => {
      const step = { ArrowLeft: -SEEK_STEP, ArrowRight: SEEK_STEP }[event.code];
      if ((event.code !== "Space" && !step) || player.hidden || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault(); // no scrolling; on keyup, no click on the focused button
      if (event.type !== "keydown") return;
      if (!step) { if (!event.repeat) togglePlay(); }
      else if (Number.isFinite(audio.duration)) audio.currentTime = Math.min(Math.max(audio.currentTime + step, 0), audio.duration);
    };
    doc.addEventListener("keydown", onKey);
    doc.addEventListener("keyup", onKey);
  }
  bindKeys(document);
  const goBack = () => {
    if (audio.currentTime > RESTART_AFTER) audio.currentTime = 0;
    else change(neighbours.previous, -1);
  };
  const goNext = () => change(neighbours.next, 1);
  player.querySelector(".player-previous").addEventListener("click", goBack);
  player.querySelector(".player-next").addEventListener("click", goNext);

  // Headphones, speakers, a car, the lock screen and keyboard media keys press the same buttons.
  // No seekbackward and seekforward: an iPhone would show them instead of the track buttons
  if ("mediaSession" in navigator) {
    const actions = {
      play,
      pause: () => audio.pause(),
      previoustrack: goBack,
      nexttrack: goNext,
      seekto: ({ seekTime }) => { audio.currentTime = seekTime; }
    };
    for (const [action, handler] of Object.entries(actions)) {
      try { navigator.mediaSession.setActionHandler(action, handler); } catch (error) { /* an older browser does not know this action */ }
    }
    // The time line on the lock screen
    const tellPosition = () => {
      if (navigator.mediaSession.setPositionState && Number.isFinite(audio.duration)) {
        navigator.mediaSession.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: 1 });
      }
    };
    ["loadedmetadata", "play", "pause", "seeked"].forEach((type) => audio.addEventListener(type, tellPosition));
  }
  repeat.addEventListener("click", () => {
    const mode = REPEAT[(REPEAT.indexOf(repeat.dataset.mode) + 1) % REPEAT.length];
    repeat.dataset.mode = mode;
    audio.loop = mode === "one";
  });
  toggle.addEventListener("click", () => setOpen(!isOpen()));
  player.querySelector(".player-close").addEventListener("click", () => {
    const full = player.classList.contains("is-open");
    const { top } = player.getBoundingClientRect();
    const scroll = view.scrollTop;
    if (isOpen()) markOpen(false);
    settle();
    audio.pause();
    player.hidden = true;
    root.classList.remove("has-player");
    if (calm.matches || document.hidden) { audio.currentTime = 0; return; }

    // Stopped already; what was on the screen slides down
    player.classList.add("is-leaving");
    player.classList.toggle("is-open", full);
    view.scrollTop = scroll;
    const rest = player.getBoundingClientRect();
    leaving = player.animate(
      { transform: [`translateY(${top - rest.top}px)`, `translateY(${rest.height}px)`] },
      { duration: full ? CLOSING : 240, easing: EASE, fill: "forwards" });
    leaving.onfinish = endLeaving;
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
    manualUntil = 0;
    const flick = Math.abs(dx) > 24 && Math.abs(dx) / (event.timeStamp - start) > 0.2; // px per ms
    if (event.type === "pointerup" && !switching && (Math.abs(dx) > 80 || flick)) {
      if (dx < 0) change(neighbours.next, 1, dx);
      else change(neighbours.previous, -1, dx);
    } else slide(dragged(dx), HERE, 250);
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
      slideRun++;
      put(dragged(swipe.dx));
    });
    area.addEventListener("pointerup", endSwipe);
    area.addEventListener("pointercancel", endSwipe);
  });

  // A pull down closes the player: from the track's name, from the top of the screen,
  // or from anywhere on the lyrics while they are at their beginning. A pull up on the closed bar opens it.
  // The sheet follows the finger
  const TOP_EDGE = 96; // px
  let pull = null;

  const pose = (progress) => morph.forEach((animation) => { animation.currentTime = progress * animation.effect.getTiming().duration; });

  function glide(from, to) {
    if (calm.matches) return settle();
    const start = performance.now();
    const step = (time) => {
      if (!pulled) return;
      const done = Math.min(Math.max(time - start, 0) / 300, 1);
      pose(from + (to - from) * (1 - (1 - done) ** 3));
      if (done < 1) requestAnimationFrame(step);
      else settle();
    };
    requestAnimationFrame(step);
  }

  function endPull(event) {
    if (!pull) return;
    const { distance, way, start, opening } = pull;
    pull = null;
    if (!way || !pulled) return;
    const flick = distance > 24 && distance / (event.timeStamp - start) > 0.2; // px per ms
    const enough = event.type === "touchend" && (distance > 120 || flick);
    if (enough) markOpen(opening);
    glide(Math.min(distance / way, 1), enough ? 1 : 0);
  }

  [view, part("bar")].forEach((area) => {
    area.addEventListener("touchstart", (event) => {
      const { clientX, clientY } = event.touches[0];
      const allowed = area !== view || view.scrollTop <= centered(resting()) + 1 || clientY < TOP_EDGE;
      if (event.touches.length > 1 || morph.length || !allowed || event.target === seek) return;
      pull = { x: clientX, y: clientY, start: event.timeStamp, distance: 0, way: 0, opening: !isOpen() };
    }, { passive: true });
    area.addEventListener("touchmove", (event) => {
      if (!pull) return;
      const { clientX, clientY } = event.touches[0];
      const distance = (clientY - pull.y) * (pull.opening ? -1 : 1);
      if (!pull.way) {
        const dx = Math.abs(clientX - pull.x);
        if (!dx && !distance) return;
        if (distance <= dx || !event.cancelable || switching || (swipe && swipe.moving)) { pull = null; return; } // a scroll or a sideways swipe
        swipe = null;
        pull.way = animateOpen(pull.opening, "linear");
        pulled = true;
        morph.forEach((animation) => animation.pause());
      }
      event.preventDefault(); // the lyrics stay
      if (!pulled) return; // opened or closed meanwhile in another way
      pull.distance = Math.max(distance, 0);
      pose(Math.min(pull.distance / pull.way, 1));
    }, { passive: false });
    area.addEventListener("touchend", endPull);
    area.addEventListener("touchcancel", endPull);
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

  // During the intro the bar is a plain black strip; the music goes on
  function setIntro(on) {
    player.classList.toggle("is-intro", on);
    player.inert = on;
  }

  function setFramed(on) {
    root.classList.remove("is-resuming");
    if (!on) setIntro(false);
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
      frame.addEventListener("intro", () => { // the main page: its intro has begun
        setFramed(true);
        setIntro(true);
      });
      frame.addEventListener("introend", () => setIntro(false));
      frame.addEventListener("load", () => {
        const doc = frame.contentDocument;
        if (!doc || doc.URL === "about:blank") return;
        if (!doc.querySelector(".intro")) setIntro(false); // left the main page before its intro ended
        matchLanguage(document, doc.documentElement.lang);
        doc.addEventListener("langchange", () => matchLanguage(document, doc.documentElement.lang));
        frame.title = document.title = doc.title;
        bindCover(doc);
        bindKeys(doc);
        doc.addEventListener("click", followLink, true);
        doc.addEventListener("keydown", (event) => { if (event.key === "Escape") setOpen(false); });
        setFramed(true);
        showState();
      });
      frame.src = url.href;
      player.before(frame);
    } else if (frame.contentWindow.location.href === url.href) {
      if (!framed && url.pathname === "/") return frame.contentWindow.location.reload(); // back on the main page: the intro again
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

  /* ---- A page refresh: the bar comes back with the same track at the same place ---- */

  const SAVED = "solwoker-player";
  const SAVED_URL = "solwoker-player-url"; // the refreshed page, when it was not this one (js/resume.js)

  window.addEventListener("pagehide", () => {
    try {
      if (player.hidden) sessionStorage.removeItem(SAVED);
      else sessionStorage.setItem(SAVED, JSON.stringify({ page: trackPage, time: audio.currentTime, playing: !audio.paused, repeat: repeat.dataset.mode }));
    } catch (error) { /* storage blocked: a refresh turns the player off */ }
  });

  function restore(saved, doc) {
    audio.preload = "auto";
    load(doc);
    audio.addEventListener("loadedmetadata", () => { audio.currentTime = saved.time; }, { once: true });
    repeat.dataset.mode = saved.repeat;
    audio.loop = saved.repeat === "one";
    player.hidden = false;
    root.classList.add("has-player");
    if (saved.playing) audio.play().catch(showState); // a browser may want a tap first: then the bar waits on "play"
  }

  let saved = null;
  let refreshed = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(SAVED));
    refreshed = sessionStorage.getItem(SAVED_URL);
    sessionStorage.removeItem(SAVED_URL);
  } catch (error) { /* storage blocked: nothing to bring back */ }

  if (refreshed) {
    history.replaceState({ player: true }, "", refreshed);
    show(new URL(refreshed));
  }
  if (saved) {
    if (saved.page === home.pathname) restore(saved, document);
    else fetchTrack(saved.page).then((doc) => { if (player.hidden) restore(saved, doc); })
      .catch((error) => console.error("Player: the track did not come back", error));
  }
})();
