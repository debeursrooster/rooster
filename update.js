// Updatemelding: zolang er een nieuwere versie klaarstaat dan de goedgekeurde,
// verschijnt bij elke keer openen een balk met "Bijwerken" en "Later".
(function () {
  "use strict";
  if (!("serviceWorker" in navigator)) return;

  const CHECK_ELK = 30 * 60 * 1000; // elk half uur kijken
  let herladen = false, geklikt = false;

  const css = `
    #update-balk{position:fixed;left:12px;right:12px;top:calc(12px + env(safe-area-inset-top));z-index:99999;
      display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:16px;background:#1f1b16;color:#fff;
      box-shadow:0 8px 28px rgba(0,0,0,.3);transform:translateY(-180%);transition:transform .35s ease;max-width:560px;margin:0 auto;
      font-family:inherit}
    #update-balk.zichtbaar{transform:translateY(0)}
    #update-balk .vis{width:40px;height:40px;border-radius:10px;flex:none}
    #update-balk .tekst{flex:1;min-width:0}
    #update-balk .titel{font-weight:700}
    #update-balk .nieuw{opacity:.85;font-size:13px;margin-top:2px}
    #update-balk button{border:0;border-radius:99px;padding:9px 14px;font:inherit;font-weight:700;cursor:pointer}
    #update-balk .bijwerken{background:#d9622b;color:#fff}
    #update-balk .later{background:transparent;color:inherit;opacity:.75;padding:9px 4px}`;

  function vraag(worker, bericht) {
    return new Promise(klaar => {
      const k = new MessageChannel(); let af = false;
      k.port1.onmessage = e => { af = true; klaar(e.data); };
      setTimeout(() => { if (!af) klaar(null); }, 3000);
      try { worker.postMessage(bericht, [k.port2]); } catch (x) { klaar(null); }
    });
  }

  let gewenst = null; // worker waarvoor de balk zichtbaar hoort te zijn
  const lees = (k) => { try { return localStorage.getItem(k); } catch (x) { return null; } };
  const zet = (k, v) => { try { localStorage.setItem(k, v); } catch (x) { } };
  // Net op "Bijwerken" getikt, maar de telefoon heeft het nog niet doorgekregen? Dan stil opnieuw proberen
  // in plaats van de vraag nóg een keer te stellen (sommige telefoons missen het eerste bericht).
  function stilBijwerken(worker) {
    try { worker.postMessage({ type: "BIJWERKEN" }); } catch (x) { }
    vraag(worker, { type: "BIJWERKEN" }).then(() => {
      let n = 0; try { n = +sessionStorage.getItem("rooster_update_poging") || 0; } catch (x) { }
      if (n >= 2 || herladen) return;                 // niet eindeloos herladen
      try { sessionStorage.setItem("rooster_update_poging", String(n + 1)); } catch (x) { }
      setTimeout(() => { if (!herladen) { herladen = true; location.reload(); } }, 1200);
    });
  }
  function toonBalk(worker) {
    if (Date.now() - (+lees("rooster_update_geklikt") || 0) < 3 * 60 * 1000) return stilBijwerken(worker);
    gewenst = worker;
    let balk = document.getElementById("update-balk");
    if (balk) { balk._worker = worker; balk.classList.add("zichtbaar"); return; }
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    balk = document.createElement("div");
    balk.id = "update-balk"; balk.setAttribute("role", "status"); balk._worker = worker;
    balk.innerHTML = '<img class="vis" src="icon-192.png" alt=""><div class="tekst"><div class="titel">Nieuwe versie beschikbaar</div><div class="nieuw"></div></div>' +
      '<button class="later" type="button">Later</button><button class="bijwerken" type="button">Bijwerken</button>';
    document.body.appendChild(balk);

    fetch("versie.json", { cache: "no-store" }).then(r => r.ok ? r.json() : null).then(info => {
      if (!info) return;
      if (info.versie) balk.querySelector(".titel").textContent = "Nieuwe versie beschikbaar (" + info.versie + ")";
      if (info.nieuw) balk.querySelector(".nieuw").textContent = info.nieuw;
      // Verplichte update (bv. na een wijziging in de database): geen "Later"
      if (info.verplicht) { const l = balk.querySelector(".later"); if (l) l.remove(); balk.querySelector(".titel").textContent = "Nieuwe versie – even bijwerken" + (info.versie ? " (" + info.versie + ")" : ""); }
    }).catch(() => {});

    balk.querySelector(".bijwerken").addEventListener("click", async () => {
      geklikt = true;
      zet("rooster_update_geklikt", String(Date.now()));
      balk.querySelector(".bijwerken").textContent = "Bezig…";
      const w = balk._worker;
      try { w.postMessage({ type: "BIJWERKEN" }); } catch (x) { }
      await vraag(w, { type: "BIJWERKEN" });
      // Was het de actieve versie, dan meteen herladen; anders wacht op de wissel (met vangnet)
      if (w === navigator.serviceWorker.controller) { herladen = true; location.reload(); }
      else setTimeout(() => { if (!herladen) { herladen = true; location.reload(); } }, 3000);
    });
    balk.querySelector(".later").addEventListener("click", () => { gewenst = null; balk.classList.remove("zichtbaar"); });
    requestAnimationFrame(() => requestAnimationFrame(() => balk.classList.add("zichtbaar")));
  }

  function volg(worker) {
    if (!worker) return;
    const kijk = () => { if (worker.state === "installed" && navigator.serviceWorker.controller) toonBalk(worker); };
    kijk(); worker.addEventListener("statechange", kijk);
  }

  // Draait er al een nieuwere versie dan goedgekeurd (bijv. na app sluiten)? Dan ook de vraag tonen.
  async function controleerActief() {
    const c = navigator.serviceWorker.controller;
    if (!c) return;
    const s = await vraag(c, { type: "STATUS" });
    if (s && s.akkoord && s.versie && s.akkoord !== s.versie) toonBalk(c);
  }

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!geklikt || herladen) return; herladen = true; location.reload();
  });

  // Versienummer tonen in elk element met id="app-versie" of class="app-versie"
  let versie = "";
  function vulVersie() {
    if (!versie) return;
    document.querySelectorAll("#app-versie, .app-versie").forEach(el => {
      const t = "Versie " + versie; if (el.textContent !== t) el.textContent = t;
    });
  }
  async function toonVersie() {
    const c = navigator.serviceWorker.controller;
    if (!c) return;
    const v = await vraag(c, { type: "GET_VERSION" });
    if (v) { versie = v; vulVersie(); }
  }
  // Tekent de pagina zichzelf opnieuw en is de balk daardoor weg? Dan terugzetten.
  function bewaak() { if (gewenst && document.body && !document.getElementById("update-balk")) toonBalk(gewenst); }
  new MutationObserver(() => { vulVersie(); bewaak(); }).observe(document.documentElement, { childList: true, subtree: true });

  // Zelf ook registreren (zelfde bestand, dus geen dubbele service worker)
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});

  navigator.serviceWorker.ready.then(reg => {
    if (reg.waiting) volg(reg.waiting);
    volg(reg.installing);
    reg.addEventListener("updatefound", () => volg(reg.installing));
    controleerActief();
    toonVersie();
    reg.update().catch(() => {});
    setInterval(() => reg.update().catch(() => {}), CHECK_ELK);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") { reg.update().catch(() => {}); controleerActief(); }
    });
  });
  navigator.serviceWorker.addEventListener("controllerchange", toonVersie);
})();
