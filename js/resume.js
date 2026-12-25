/* In the <head> of every page: the player survives a page refresh. js/player.js saves the track on leaving;
   the player lives only on track pages, so another page sends the visitor to the track's page, which opens
   this page in its frame and puts this address back. */
(() => {
  if (window.parent !== window) return; // inside the frame: the player is already around it
  const hasPlayer = document.currentScript.hasAttribute("data-player");

  function resume() {
    try {
      if (hasPlayer) {
        if (sessionStorage.getItem("solwoker-player-url")) document.documentElement.classList.add("is-resuming");
        return;
      }
      const saved = JSON.parse(sessionStorage.getItem("solwoker-player"));
      if (!saved) return;
      sessionStorage.setItem("solwoker-player-url", location.href);
      location.replace(saved.page);
    } catch (error) { /* storage blocked: the page simply opens without the player */ }
  }

  resume();
  if (!hasPlayer) window.addEventListener("pageshow", (event) => { if (event.persisted) resume(); });
})();
