/* Alimentation · appli séparée (lot 1 : menu de la semaine, recettes, courses).
 * Données : document « perso » du dépôt privé, partie `cuisine` SEULEMENT (le reste de perso n'est jamais modifié) :
 *   recettes:[{id,titre,kcal,prot,ingredients:[texte],etapes:[texte],tags:[texte]}]
 *   semaine:{debut:"AAAA-MM-JJ" (un lundi), repas:[{id: jour, jour:"lundi"…"dimanche", recette:id|null ("Rien de prévu"), maj}]}
 *   (id = le jour : la fusion se fait par id, donc un même jour changé par Paul et par Evan ne fait pas de doublon ;
 *    s'il en reste un dans d'anciennes données, l'entrée la plus récente (maj) l'emporte)
 *   courses:[{id,item,qte,rayon,done,maj}]
 * Paul (Agent) prépare le menu et la liste chaque dimanche (routine « Mise à jour du Personnage ») ; Evan coche, ajoute, change un repas.
 * Les cases des ingrédients et des étapes d'une recette sont un confort de l'appareil (navigateur), jamais écrit dans le dépôt. */
(function () {
  "use strict";
  const APP_VERSION = "0.3.0";
  const S = self.CockpitStore;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => { const a = "abcdefghijklmnopqrstuvwxyz0123456789"; let s = ""; for (const x of crypto.getRandomValues(new Uint8Array(8))) s += a[x % 36]; return s; };
  const pad = (n) => String(n).padStart(2, "0");
  const keyOf = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const today = () => keyOf(new Date());
  const parseKey = (k) => { const [y, m, d] = String(k).split("-").map(Number); return new Date(y, m - 1, d, 12); };
  const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return keyOf(d); };
  const fshort = (k) => parseKey(k).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
  const now = () => new Date().toISOString();
  const local = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sans stockage */ } } };
  const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
  const RAYONS = ["fruits et légumes", "frais", "viande/poisson", "épicerie", "surgelés", "boissons", "hygiène et maison", "autre"];

  let P = {}, view = "semaine", current = null, tagF = local.get("cuisine-tag", ""), cacher = local.get("cuisine-cacher", false);
  const C = () => (P && P.cuisine) || {};
  const recettes = () => (Array.isArray(C().recettes) ? C().recettes : []).filter((r) => r && r.id);
  const recette = (id) => recettes().find((r) => r.id === id) || null;
  const courses = () => (Array.isArray(C().courses) ? C().courses : []).filter((c) => c && c.id);
  // écrire : on relit le document courant et on ne touche qu'à `cuisine`
  function saveCuisine(mut) {
    const d = S.get("perso") || {}; if (!d.cuisine || typeof d.cuisine !== "object") d.cuisine = {};
    const c = d.cuisine; if (!Array.isArray(c.courses)) c.courses = []; if (!Array.isArray(c.recettes)) c.recettes = [];
    mut(c); d.maj = now(); P = d; S.set("perso", d); render();
  }
  function toast(t) { const el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (el.hidden = true), 2600); }
  function armConfirm(btn, fn) { if (btn.dataset.arm) { delete btn.dataset.arm; fn(); return; } const was = btn.textContent; btn.dataset.arm = "1"; btn.textContent = "Confirmer ?"; setTimeout(() => { if (btn.dataset.arm) { delete btn.dataset.arm; btn.textContent = was; } }, 3000); }

  // ---------- semaine ----------
  function repasDu(repas, j) { return repas.filter((r) => r && r.jour === j).sort((a, b) => String(b.maj || "").localeCompare(String(a.maj || "")))[0] || null; }
  function semaineJours() {
    const s = C().semaine || {}, debut = /^\d{4}-\d{2}-\d{2}$/.test(s.debut || "") ? s.debut : null;
    const repas = Array.isArray(s.repas) ? s.repas : [];
    return JOURS.map((j, i) => ({ jour: j, date: debut ? addDays(debut, i) : null, recette: (repasDu(repas, j) || {}).recette || null }));
  }
  const kpi = (r) => (r.kcal || r.prot ? '<span class="meta">' + [r.kcal ? esc(r.kcal) + " kcal" : "", r.prot ? esc(r.prot) + " g de protéines" : ""].filter(Boolean).join(" · ") + " (recette entière)</span>" : "");
  function rSemaine() {
    const js = semaineJours(), t = today(), s = C().semaine || {};
    const auj = js.find((j) => j.date === t), r = auj && recette(auj.recette);
    let h = "";
    if (r) h += '<a class="card hero" href="#recette/' + esc(encodeURIComponent(r.id)) + '"><span class="eyebrow">Ce soir</span><h2>' + esc(r.titre) + "</h2>" + kpi(r) + '<span class="go">Voir la recette →</span></a>';
    else if (auj) h += '<div class="card hero"><span class="eyebrow">Ce soir</span><h2>Rien de prévu</h2><p class="hint">Choisis une recette ci-dessous.</p></div>';
    else h += '<div class="card hero"><span class="eyebrow">Semaine</span><h2>' + (s.debut ? "Menu du " + esc(fshort(s.debut)) + " au " + esc(fshort(addDays(s.debut, 6))) : "Pas encore de menu") + '</h2><p class="hint">Paul prépare le menu et la liste de courses chaque dimanche.</p></div>';
    const left = courses().filter((c) => !c.done).length;
    h += '<a class="card row-link" href="#courses"><span><span class="eyebrow">Courses</span><b>' + (left ? left + " article" + (left > 1 ? "s" : "") + " à acheter" : "Liste faite") + '</b></span><span class="go">→</span></a>';
    h += '<div class="card"><h2>La semaine</h2>' + js.map((j) => {
      const rr = recette(j.recette);
      return '<div class="jour' + (j.date === t ? " auj" : "") + '"><div class="j"><b>' + esc(j.jour) + "</b>" + (j.date ? '<span class="meta">' + esc(fshort(j.date).replace(/^\S+\s/, "")) + "</span>" : "") + '</div><div class="r">' +
        (rr ? '<a href="#recette/' + esc(encodeURIComponent(rr.id)) + '">' + esc(rr.titre) + "</a>" : '<span class="empty">Rien de prévu</span>') +
        (!recettes().length ? "" : '<label class="sr" for="sel-' + j.jour + '">Changer le repas du ' + j.jour + '</label><select id="sel-' + j.jour + '" data-jour="' + j.jour + '"><option value="">Changer…</option>' + recettes().map((x) => '<option value="' + esc(x.id) + '"' + (x.id === j.recette ? " selected" : "") + ">" + esc(x.titre) + "</option>").join("") + '<option value="-">Rien de prévu</option></select>') + "</div></div>";
    }).join("") + "</div>";
    $("#semaine").innerHTML = h;
    $$("#semaine select[data-jour]").forEach((sel) => sel.addEventListener("change", () => {
      const v = sel.value; if (!v) return; const jour = sel.dataset.jour;
      if (!C().semaine || !recettes().length) { toast("Menu pas encore chargé : réessaie après la synchronisation"); return; }
      saveCuisine((c) => {
        if (!c.semaine || typeof c.semaine !== "object") return; // jamais de semaine créée à vide (garderait debut: null)
        const old = Array.isArray(c.semaine.repas) ? c.semaine.repas : [], t = now(), rec = v === "-" ? null : v;
        // une entrée par jour, avec id = jour (fusion par id) ; les autres jours gardent leur recette
        c.semaine.repas = JOURS.map((j) => { const e = repasDu(old, j); return j === jour ? { id: j, jour: j, recette: rec, maj: t } : e ? Object.assign({}, e, { id: j }) : null; }).filter(Boolean);
      });
      toast("Repas du " + jour + " changé");
    }));
  }

  // ---------- recettes ----------
  function rRecettes() {
    const tags = [...new Set(recettes().flatMap((r) => (Array.isArray(r.tags) ? r.tags : [])))].sort();
    if (tagF && !tags.includes(tagF)) tagF = "";
    const list = recettes().filter((r) => !tagF || (Array.isArray(r.tags) && r.tags.includes(tagF)));
    $("#recettes").innerHTML = (tags.length ? '<div class="chips"><button type="button" class="chip" data-tag="" aria-pressed="' + !tagF + '">Toutes</button>' + tags.map((t) => '<button type="button" class="chip" data-tag="' + esc(t) + '" aria-pressed="' + (t === tagF) + '">' + esc(t) + "</button>").join("") + "</div>" : "") +
      (list.length ? list.map((r) => '<a class="card rec" href="#recette/' + esc(encodeURIComponent(r.id)) + '"><b>' + esc(r.titre) + "</b>" + kpi(r) + (Array.isArray(r.tags) && r.tags.length ? '<span class="tags">' + r.tags.map((t) => "<span>" + esc(t) + "</span>").join("") + "</span>" : "") + "</a>").join("") : '<p class="empty">Aucune recette pour l\'instant. Paul en ajoute chaque dimanche.</p>');
    $$("#recettes [data-tag]").forEach((b) => b.addEventListener("click", () => { tagF = b.dataset.tag; local.set("cuisine-tag", tagF); rRecettes(); }));
  }
  function rRecette() {
    const r = recette(current); if (!r) { $("#recette").innerHTML = '<p class="empty">Recette introuvable.</p><a class="btn" href="#recettes">← Recettes</a>'; return; }
    const ck = local.get("cuisine-ck:" + r.id, {}), ing = Array.isArray(r.ingredients) ? r.ingredients : [], et = Array.isArray(r.etapes) ? r.etapes : [];
    const box = (k, txt) => '<label class="ck"><input type="checkbox" data-ck="' + k + '"' + (ck[k] ? " checked" : "") + "><span>" + esc(txt) + "</span></label>";
    $("#recette").innerHTML = '<a class="back" href="#recettes">← Recettes</a><h1>' + esc(r.titre) + "</h1>" + kpi(r) +
      '<div class="card"><h2>Ingrédients</h2>' + (ing.length ? ing.map((x, i) => box("i" + i, x)).join("") : '<p class="empty">Non renseignés.</p>') + "</div>" +
      '<div class="card"><h2>Étapes</h2>' + (et.length ? et.map((x, i) => box("e" + i, (i + 1) + ". " + x)).join("") : '<p class="empty">Non renseignées.</p>') + "</div>" +
      '<div class="row"><button class="btn ghost" type="button" id="ck-reset">Tout décocher</button></div><p class="hint">Les cases restent sur cet appareil : elles servent pendant que tu cuisines.</p>';
    $$("#recette [data-ck]").forEach((c) => c.addEventListener("change", () => { const o = local.get("cuisine-ck:" + r.id, {}); o[c.dataset.ck] = c.checked; local.set("cuisine-ck:" + r.id, o); }));
    $("#ck-reset").addEventListener("click", () => { local.set("cuisine-ck:" + r.id, {}); rRecette(); });
  }

  // ---------- courses ----------
  function rCourses() {
    const all = courses(), left = all.filter((c) => !c.done).length, done = all.length - left;
    const groups = {}; all.filter((c) => !cacher || !c.done).forEach((c) => { const r = RAYONS.includes(c.rayon) ? c.rayon : (c.rayon || "autre"); (groups[r] = groups[r] || []).push(c); });
    const order = Object.keys(groups).sort((a, b) => (RAYONS.indexOf(a) + 99 * (RAYONS.indexOf(a) < 0)) - (RAYONS.indexOf(b) + 99 * (RAYONS.indexOf(b) < 0)));
    $("#c-count").textContent = all.length ? left + " à acheter · " + done + " dans le panier" : "";
    $("#c-list").innerHTML = (order.length ? order.map((r) => '<div class="card"><h2>' + esc(r.charAt(0).toUpperCase() + r.slice(1)) + "</h2>" + groups[r].map((c) => '<label class="item' + (c.done ? " fait" : "") + '"><input type="checkbox" data-c="' + esc(c.id) + '"' + (c.done ? " checked" : "") + '><span><b>' + esc(c.item) + "</b>" + (c.qte ? '<span class="meta">' + esc(c.qte) + "</span>" : "") + "</span></label>").join("") + "</div>").join("") : '<p class="empty">' + (all.length ? "Tout est dans le panier." : "Liste vide. Paul la prépare chaque dimanche ; tu peux aussi ajouter un article.") + "</p>");
    $("#c-cacher").setAttribute("aria-pressed", String(!!cacher)); $("#c-cacher").textContent = cacher ? "Montrer les articles pris" : "Cacher les articles pris";
    $("#c-vider").hidden = !done;
    $$("#c-list [data-c]").forEach((b) => b.addEventListener("change", () => { const id = b.dataset.c, v = b.checked; saveCuisine((c) => { const x = c.courses.find((y) => y.id === id); if (x) { x.done = v; x.maj = now(); } }); }));
  }

  // ---------- réglages, navigation ----------
  function rReglages() {
    const st = S.status(), s = S.getSettings();
    $("#set-dot").className = "dot " + st.level; $("#set-status").textContent = st.text;
    $("#set-repo").textContent = s.configured ? "Dépôt : " + s.owner + "/" + s.repo + " · branche " + s.branch + " · dossier " + s.dir + (s.hasToken ? " · jeton présent" : " · jeton manquant") : "Aucun dépôt réglé.";
    $("#ver").textContent = "Alimentation " + APP_VERSION + " · lot 1 (menu, recettes, courses)";
  }
  function render() {
    $$(".view").forEach((v) => (v.hidden = v.dataset.view !== view));
    $$(".tabs a").forEach((a) => a.classList.toggle("on", a.dataset.v === view || (view === "recette" && a.dataset.v === "recettes")));
    ({ semaine: rSemaine, recettes: rRecettes, recette: rRecette, courses: rCourses, reglages: rReglages })[view]();
  }
  function route() {
    let v = (location.hash || "#semaine").slice(1); try { v = decodeURIComponent(v); } catch (e) { v = "semaine"; }
    current = null; if (v.startsWith("recette/")) { current = v.slice(8); v = "recette"; }
    view = $('.view[data-view="' + v + '"]') ? v : "semaine"; render(); window.scrollTo(0, 0);
  }

  (async function start() {
    window.addEventListener("hashchange", route);
    $("#c-form").addEventListener("submit", (e) => {
      e.preventDefault(); const item = $("#c-item").value.trim(); if (!item) return;
      const val = { item: item.slice(0, 120), qte: $("#c-qte").value.trim().slice(0, 40), rayon: $("#c-rayon").value };
      saveCuisine((c) => c.courses.push(Object.assign({ id: uid(), done: false, maj: now() }, val)));
      $("#c-item").value = ""; $("#c-qte").value = ""; $("#c-item").focus(); toast("Ajouté : " + val.item);
    });
    $("#c-rayon").innerHTML = RAYONS.map((r) => '<option value="' + esc(r) + '">' + esc(r) + "</option>").join("");
    $("#c-cacher").addEventListener("click", () => { cacher = !cacher; local.set("cuisine-cacher", cacher); rCourses(); });
    $("#c-vider").addEventListener("click", (e) => armConfirm(e.currentTarget, () => { const n = courses().filter((c) => c.done).length; saveCuisine((c) => { c.courses = c.courses.filter((x) => !x.done); }); toast(n + " article" + (n > 1 ? "s" : "") + " retiré" + (n > 1 ? "s" : "") + " de la liste"); }));
    $("#set-import").addEventListener("click", async () => { $("#set-msg").textContent = "…"; const r = await S.useSettingsFrom("cockpit-app"); $("#set-msg").textContent = r.ok ? "Réglages repris du Cockpit." : r.text; rReglages(); });
    $("#set-sync").addEventListener("click", async () => { await S.sync(); rReglages(); });
    S.on("change", (n, data) => { if (n === "perso") { P = data || {}; if (view !== "recette") render(); } });
    S.on("status", (st) => { $("#sync-dot").className = "dot " + st.level; $("#sync-t").textContent = st.text; if (view === "reglages") rReglages(); });
    const snap = await S.init(); P = snap.perso || {};
    route(); S.sync();
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  })();
})();
