/* Shared script for the track and artist pages: language and glitch, as on the main page. */

/* Language: ?lang=, then the saved choice, then the device. Russian is in the markup;
   the header switch flips it and saves the choice, as on the main page. */
/* Search robots index what they see: they get the Russian markup, and the glitch never scrambles their text */
const CRAWLER = /Googlebot|Google-InspectionTool|bingbot|YandexBot|bot\/|crawler|spider/i.test(navigator.userAgent);

(() => {
  const en = {
    homeAria: "Solwoker home",
    navAria: "Primary navigation",
    navSocials: "Socials",
    navMusic: "Tracks",
    navArtists: "Artists",
    back: "Back",
    goHome: "Home",
    tracks: "Tracks",
    lyrics: "Lyrics",
    dateDistanceFalling: "January 5, 2026",
    dateHeartcore: "February 14, 2025",
    dateSilence: "March 14, 2025",
    lyricsSoon: "Soon",
    playerSoon: "Lyrics soon",
    partChorus: "Chorus",
    partVerse1: "Verse 1",
    partVerse2: "Verse 2",
    partVerse3: "Verse 3",
    listen: "Listen on",
    listenTrack: "Listen",
    playAria: "Play or pause",
    previousAria: "Previous track",
    nextAria: "Next track",
    repeatOff: "Repeat is off",
    repeatList: "Repeat the list",
    repeatOne: "Repeat the track",
    playerAria: "Player",
    playerToggleAria: "Lyrics on the full screen",
    playerCloseAria: "Turn the player off",
    seekAria: "Position in the track",
    socials: "Socials",
    about: "Enter text",
    aboutMrazb: "YouTube's top mrazb, according to the artist",
    aboutAvoke: "Not Andrey",
    formerlyApostol: "Formerly Apostol",
    aboutSolwoker: "Independent alternative hip-hop/rap artist",
    verified: "Verified artist",
    copyright: "© 2026 Solwoker. All rights reserved.",
    footerNavAria: "Footer navigation",
    socialsTitle: "Socials",
    youtubeAria: "Solwoker official YouTube channel",
    instagramAria: "Solwoker official Instagram profile",
    twitchAria: "Solwoker official Twitch channel",
    tiktokAria: "Solwoker official TikTok profile",
    telegramAria: "Solwoker official Telegram channel"
  };
  const root = document.documentElement;
  const button = document.getElementById("lang-switch");
  const labels = [...document.querySelectorAll("[data-i18n-aria]")].map((el) => [el, el.getAttribute("aria-label")]);
  const ruTitle = document.title;

  function translate(lang) {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.dataset.ru ??= el.textContent;
      el.textContent = lang === "en" && en[el.dataset.i18n] != null ? en[el.dataset.i18n] : el.dataset.ru;
    });
  }

  function setLanguage(lang, persist) {
    root.lang = lang;
    document.title = lang === "en" && root.dataset.titleEn ? root.dataset.titleEn : ruTitle;
    translate(lang);
    for (const [el, ru] of labels) el.setAttribute("aria-label", lang === "en" && en[el.dataset.i18nAria] != null ? en[el.dataset.i18nAria] : ru);
    if (button) {
      button.dataset.lang = lang;
      button.querySelectorAll(".lang-code").forEach((code) => {
        if (code.textContent.toLowerCase() === lang) code.setAttribute("aria-current", "true");
        else code.removeAttribute("aria-current");
      });
      button.setAttribute("aria-label", lang === "ru" ? "Switch to English" : "Переключить на русский");
    }
    if (persist) {
      try { localStorage.setItem("solwoker-lang", lang); } catch (error) { /* storage blocked: the choice lasts for this page only */ }
    }
  }

  const requested = new URLSearchParams(location.search).get("lang");
  let saved = null;
  try { saved = localStorage.getItem("solwoker-lang"); } catch (error) { /* storage blocked: use the device language */ }
  const deviceLanguages = Array.isArray(navigator.languages) && navigator.languages.length
    ? navigator.languages
    : [navigator.language || "en"];
  const deviceLang = CRAWLER || deviceLanguages.some((lang) => /^ru(?:-|$)/i.test(lang)) ? "ru" : "en";
  setLanguage(requested === "en" || requested === "ru"
    ? requested
    : (saved === "en" || saved === "ru" ? saved : deviceLang), false);

  document.addEventListener("textsadded", () => translate(root.lang)); // the player adds the lyrics of its track

  if (button) {
    button.addEventListener("click", () => {
      setLanguage(root.lang === "ru" ? "en" : "ru", true);
      document.dispatchEvent(new CustomEvent("langchange"));
      // The white block jerks, as on the main page
      button.classList.remove("is-glitching");
      void button.offsetWidth;
      button.classList.add("is-glitching");
    });
    button.addEventListener("animationend", () => button.classList.remove("is-glitching"));
  }
})();

/* "Back": return to the previous page of this site; otherwise the link's own target */
document.querySelectorAll("a.back").forEach((link) => {
  link.addEventListener("click", (event) => {
    if (!document.referrer || history.length < 2) return;
    if (new URL(document.referrer).origin !== location.origin) return;
    event.preventDefault();
    history.back();
  });
});

/* Glitch: the same engine and behaviour as on the main page (see docs/design-system/MASTER.md) */
(() => {
  if (CRAWLER || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const NOISE = "█▓▒░#/\\<>*+=01";
  const rand = (min, max) => min + Math.random() * (max - min);
  const pick = (chars) => chars[Math.floor(Math.random() * chars.length)];
  const LAYER_VARS = ["t", "b", "x", "o"];
  const GLITCH_LINGER = 300; // ms a hover glitch keeps running after the pointer leaves

  // soft: thin, faint, short-throw tears for cover art
  function tearBand(el, layer, maxShift, soft = false) {
    const top = rand(0, 90);
    const height = soft ? rand(2, 9) : rand(3, 28);
    el.style.setProperty(`--${layer}-t`, `${top}%`);
    el.style.setProperty(`--${layer}-b`, `${Math.max(0, 100 - top - height)}%`);
    el.style.setProperty(`--${layer}-x`, `${rand(-1, 1) * maxShift}px`);
    el.style.setProperty(`--${layer}-o`, Math.random() < (soft ? 0.55 : 0.85) ? (soft ? "0.35" : "1") : "0");
  }

  function resetBands(el) {
    for (const layer of ["a", "b"]) for (const v of LAYER_VARS) el.style.removeProperty(`--${layer}-${v}`);
    el.style.removeProperty("--jx");
    el.style.removeProperty("--sk");
  }

  // Writes text frames into a node; stops quietly if something else (the language switch) changed it.
  function textWriter(node) {
    const target = node.textContent;
    let written = target;
    return {
      target,
      write(value) {
        if (node.textContent !== written) return false;
        node.textContent = written = value;
        return true;
      }
    };
  }

  const scrambled = (text, amount) => [...text].map((c) => (c.trim() && Math.random() < amount ? pick(NOISE) : c)).join("");

  function burst(el, textNode, frames, maxShift, done, soft = false) {
    const writer = textNode && textWriter(textNode);
    // Noise characters are wider or narrower than letters: hold the width while the text is scrambled,
    // so whatever sits next to it (the verified badge) does not jump.
    if (writer) el.style.width = `${el.getBoundingClientRect().width}px`;
    let frame = 0;
    const id = setInterval(() => {
      if (frame++ >= frames) {
        clearInterval(id);
        resetBands(el);
        if (writer) writer.write(writer.target);
        if (writer) el.style.removeProperty("width");
        if (done) done();
        return;
      }
      tearBand(el, "a", maxShift, soft);
      tearBand(el, "b", maxShift, soft);
      el.style.setProperty("--jx", `${rand(-1, 1) * maxShift * 0.35}px`);
      el.style.setProperty("--sk", `${rand(-1, 1) * 5}deg`);
      if (writer) writer.write(Math.random() < 0.55 ? scrambled(writer.target, 0.3) : writer.target);
    }, 45);
  }

  // Text resolves from noise, left to right. The noise shuffles each word's own letters, so
  // word widths (and line wraps) stay the same; the height is also held while decoding.
  const shuffleWords = (text) => text.split(/(\s+)/).map((part) => {
    if (!part.trim()) return part;
    const chars = [...part];
    for (let i = chars.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.join("");
  }).join("");
  function decode(node) {
    if (!node || node.dataset.decoding) return;
    const writer = textWriter(node);
    const steps = 12;
    let step = 0;
    node.dataset.decoding = "1";
    node.style.height = `${node.offsetHeight}px`;
    const id = setInterval(() => {
      step++;
      // Resolve whole-word prefixes only, so a word is never split between solved and shuffled parts.
      const words = writer.target.split(/(\s+)/);
      const solvedWords = Math.floor((words.length * step) / steps);
      const ok = writer.write(words.slice(0, solvedWords).join("") + shuffleWords(words.slice(solvedWords).join("")));
      if (!ok || step >= steps) {
        clearInterval(id);
        if (ok) writer.write(writer.target);
        node.style.removeProperty("height");
        delete node.dataset.decoding;
      }
    }, 38);
  }

  // Page title: a burst on load, then random ones, only while it is on screen
  // the big name: in the profile scene on artist pages, the h1 on track pages
  const title = document.querySelector(".scene-name .glitch-title, h1.glitch-title");
  if (title) {
    const word = title.querySelector("span");
    let titleVisible = true;
    new IntersectionObserver(([entry]) => { titleVisible = entry.isIntersecting; }).observe(title);
    const schedule = () => setTimeout(() => {
      if (document.hidden || !titleVisible) return schedule();
      burst(title, word, Math.round(rand(4, 12)), 22, schedule);
    }, rand(1400, 4600));
    // Start once the web fonts are in: the held width must be the real one, not the fallback font's.
    document.fonts.ready.then(() => burst(title, word, 7, 18, schedule));
  }

  // Section titles: one burst the first time each title scrolls into view, then never again.
  const titleReveal = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      titleReveal.unobserve(entry.target);
      entry.target.dataset.text = entry.target.textContent;
      burst(entry.target, entry.target, 7, 16);
    }
  }, { threshold: 0.6 });
  document.querySelectorAll("h2, .page-title").forEach((h2) => titleReveal.observe(h2));

  // Language switch: texts in view decode into the new language.
  document.addEventListener("langchange", () => {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const box = el.getBoundingClientRect();
      if (box.bottom > 0 && box.top < window.innerHeight && el.children.length === 0) decode(el);
    });
  });

  // Cards (covers, tiles, logo): a burst on first view, then glitch on hover/focus, lingering after leaving.
  const reveal = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      reveal.unobserve(entry.target);
      const card = entry.target;
      const surface = card.querySelector("[data-glitch-surface]") || card;
      burst(surface, null, 5, 5, null, card.matches(".release, .release-cover"));
      decode(card.querySelector("[data-glitch-text]"));
    }
  }, { threshold: 0.5 });

  document.querySelectorAll("[data-glitch-card]").forEach((card) => {
    const surface = card.querySelector("[data-glitch-surface]") || card;
    const text = card.querySelector("[data-glitch-text]");
    const soft = card.matches(".release, .release-cover");
    let timer = 0;
    let lingerTimer = 0;
    const start = () => {
      clearTimeout(lingerTimer);
      lingerTimer = 0;
      if (timer) return;
      decode(text);
      const shift = Number(card.dataset.glitchShift) || (soft ? 5 : 16);
      timer = setInterval(() => {
        tearBand(surface, "a", shift, soft);
        tearBand(surface, "b", shift, soft);
      }, soft ? 120 : 70);
    };
    const stopNow = () => {
      clearInterval(timer);
      timer = 0;
      resetBands(surface);
    };
    // Keep glitching for a moment after the pointer or focus leaves.
    const stop = () => {
      clearTimeout(lingerTimer);
      lingerTimer = setTimeout(stopNow, GLITCH_LINGER);
    };
    card.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") start(); });
    card.addEventListener("pointerleave", stop);
    card.addEventListener("focusin", start);
    card.addEventListener("focusout", (e) => { if (!card.contains(e.relatedTarget)) stop(); });
    if (!card.hasAttribute("data-glitch-hover-only")) reveal.observe(card);
  });

  // CSS-only hover glitch on the language codes lingers via a class after leaving.
  document.querySelectorAll(".lang-switch").forEach((el) => {
    let lingerTimer = 0;
    el.addEventListener("pointerenter", () => {
      clearTimeout(lingerTimer);
      el.classList.remove("glitch-linger");
    });
    el.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "mouse") return;
      el.classList.add("glitch-linger");
      clearTimeout(lingerTimer);
      lingerTimer = setTimeout(() => el.classList.remove("glitch-linger"), GLITCH_LINGER);
    });
  });
})();
