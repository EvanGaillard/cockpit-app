// Tests de l'appli Alimentation (cuisine/) : menu, recettes, courses, sur 390 px et ordinateur, données FICTIVES, faux GitHub, horloge simulée.
"use strict";
const http = require("http"), fs = require("fs"), os = require("os"), path = require("path");
const { chromium } = require("playwright");
const { MockGitHub, TOKEN, DEFAULT_REPO } = require("./mock-github");
const APP = path.join(__dirname, ".."), DATA = path.join(__dirname, "fixtures");
const SHOTS = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "cuisine-"));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webmanifest": "application/manifest+json", ".png": "image/png", ".woff2": "font/woff2" };
function serve() { return new Promise((resolve) => { const srv = http.createServer((req, res) => { let p = decodeURIComponent(new URL(req.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html"; const file = path.join(APP, p); if (!file.startsWith(APP) || file.includes(path.sep + "tests" + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("404"); } res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" }); fs.createReadStream(file).pipe(res); }).listen(0, "127.0.0.1", () => resolve(srv)); }); }
let failed = 0; const out = [];
function check(n, c, d) { console.error((c ? "ok " : "KO ") + n); out.push((c ? "ok    · " : "ÉCHEC · ") + n + (d ? " · " + d : "")); if (!c) failed++; }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 10000)) { try { if (await fn()) return true; } catch (e) {} await new Promise((r) => setTimeout(r, 100)); } return false; }
(async () => {
  const srv = await serve(), BASE = "http://127.0.0.1:" + srv.address().port + "/";
  const browser = await chromium.launch(); const errors = [];
  for (const [label, opts] of [["téléphone 390 px", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ["ordinateur 1280 px", { viewport: { width: 1280, height: 800 } }]]) {
    const slug = label.split(" ")[0];
    const mock = new MockGitHub(DATA);
    const ctx = await browser.newContext(Object.assign({ deviceScaleFactor: 1, serviceWorkers: "block", locale: "fr-FR", timezoneId: "Europe/Paris" }, opts));
    await ctx.route("https://api.github.com/**", (r) => mock.handle(r));
    const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::/.test(m.text())) errors.push("console : " + m.text()); });
    await page.clock.install({ time: new Date("2026-12-01T18:30:00+01:00") }); // mardi 1er décembre
    await page.goto(BASE + "#reglages");
    await page.fill("#set-owner", DEFAULT_REPO.owner); await page.fill("#set-repo", DEFAULT_REPO.repo); await page.fill("#set-dir", DEFAULT_REPO.dir);
    await page.fill("#set-token", TOKEN); await page.click("#set-form button[type=submit]");
    await until(async () => (await page.textContent("#sync-t")) === "À jour");
    await page.goto(BASE + "#aujourdhui");
    if (opts.isMobile) { await page.click(".cuisinelink"); check(label + " · Cockpit : « Repas → » ouvre l'Alimentation", await until(async () => (await page.title()) === "Alimentation")); }
    else { await page.click('.rail .apps a[href="cuisine/"]'); check(label + " · Cockpit : « Alimentation » du panneau Applis ouvre l'appli", await until(async () => (await page.title()) === "Alimentation")); }
    check(label + " · lien « ← Cockpit »", (await page.getAttribute(".back", "href")) === "../");
    await page.goto(BASE + "cuisine/");
    check(label + " · réglages du Cockpit repris, « À jour »", await until(async () => (await page.textContent("#sync-t")) === "À jour"));
    const noH = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    const cui = () => mock.json("perso.json").cuisine;
    // ----- semaine -----
    check(label + " · mardi : « Ce soir » = la recette du mardi", await until(async () => /Ce soir[\s\S]*Poulet riz/.test(await page.textContent("#semaine"))));
    check(label + " · 7 jours affichés, mardi mis en avant", (await page.locator("#semaine .jour").count()) === 7 && /mardi/.test(await page.textContent("#semaine .jour.auj")));
    check(label + " · jour sans repas : « Rien de prévu »", /Rien de prévu/.test(await page.textContent("#semaine")));
    check(label + " · raccourci courses : 2 articles à acheter", /2 articles à acheter/.test(await page.textContent("#semaine")));
    check(label + " · titre piégé affiché comme du texte", (await page.locator("#semaine img").count()) === 0);
    check(label + " · pas de défilement horizontal · semaine", await noH());
    await page.screenshot({ path: path.join(SHOTS, slug + "-1-semaine.png"), fullPage: true });
    await page.selectOption("#sel-mercredi", "rc000002");
    check(label + " · changer le repas du mercredi : écrit dans le dépôt", await until(() => (cui().semaine.repas.find((r) => r.jour === "mercredi") || {}).recette === "rc000002"));
    await page.selectOption("#sel-jeudi", "rc000001");
    check(label + " · jour absent de la liste : ajouté", await until(() => (cui().semaine.repas.find((r) => r.jour === "jeudi") || {}).recette === "rc000001"));
    check(label + " · une entrée par jour, avec id = jour ; menu de Paul (debut) intact", (() => { const sm = cui().semaine, r = sm.repas; return sm.debut === "2026-11-30" && new Set(r.map((x) => x.jour)).size === r.length && r.every((x) => x.id === x.jour) && r.find((x) => x.jour === "lundi").recette === "rc000002"; })());
    check(label + " · le reste de perso est intact (style, xp, recettes)", (() => { const p = mock.json("perso.json"); return p.xp.total === 120 && p.style.pieces.length === 1 && p.cuisine.recettes.length === 3; })());
    // ----- recettes -----
    await page.evaluate(() => (location.hash = "recettes"));
    check(label + " · 3 recettes, filtres par étiquette", await until(async () => (await page.locator("#recettes .rec").count()) === 3 && (await page.locator("#recettes [data-tag]").count()) === 4));
    await page.click('#recettes [data-tag="rapide"]');
    check(label + " · filtre « rapide » : 2 recettes", (await page.locator("#recettes .rec").count()) === 2);
    await page.click('#recettes [data-tag=""]');
    await page.click('#recettes a[href="#recette/rc000001"]');
    check(label + " · fiche : ingrédients et étapes cochables", await until(async () => (await page.locator("#recette [data-ck]").count()) === 4));
    const c0 = mock.commits.length;
    await page.check('#recette [data-ck="i0"]');
    await page.reload(); await until(async () => (await page.locator("#recette [data-ck]").count()) === 4);
    check(label + " · case cochée gardée sur l'appareil, rien d'écrit dans le dépôt", (await page.isChecked('#recette [data-ck="i0"]')) && mock.commits.length === c0);
    check(label + " · pas de défilement horizontal · recette", await noH());
    await page.screenshot({ path: path.join(SHOTS, slug + "-2-recette.png"), fullPage: true });
    // ----- courses -----
    await page.evaluate(() => (location.hash = "courses"));
    check(label + " · courses groupées par rayon, article pris barré", await until(async () => (await page.locator("#c-list .card").count()) === 3 && (await page.locator("#c-list .item.fait").count()) === 1));
    await page.check('[data-c="cs000001"]');
    check(label + " · cocher : écrit dans le dépôt", await until(() => cui().courses.find((c) => c.id === "cs000001").done === true));
    await page.fill("#c-item", "Yaourts (test)"); await page.fill("#c-qte", "8"); await page.selectOption("#c-rayon", "frais"); await page.click("#c-form button[type=submit]");
    check(label + " · ajouter un article", await until(() => cui().courses.some((c) => c.item === "Yaourts (test)" && c.rayon === "frais" && c.qte === "8" && /^[a-z0-9]{8}$/.test(c.id))));
    await page.click("#c-cacher");
    check(label + " · cacher les articles pris", (await page.locator("#c-list .item.fait").count()) === 0 && (await page.locator("#c-list .item").count()) === 2);
    await page.click("#c-cacher");
    await page.click("#c-vider");
    check(label + " · retirer : demande confirmation", cui().courses.length === 4);
    await page.click("#c-vider");
    check(label + " · confirmé : seuls les articles pris sont retirés", await until(() => { const c = cui().courses; return c.length === 2 && c.every((x) => !x.done); }));
    // écriture concurrente de Paul (routine) : rien n'est perdu
    mock.beforePut = () => mock.external("perso.json", (d) => { d.cuisine.courses.push({ id: "paul0001", item: "Ajouté par Paul", qte: "1", rayon: "épicerie", done: false }); d.boutique = { semaine: "2026-11-30", offres: [] }; });
    await page.check('[data-c="cs000003"]');
    check(label + " · conflit : coche gardée ET article de Paul gardé ET autre partie de perso gardée", await until(() => { const p = mock.json("perso.json"); return p.cuisine.courses.some((c) => c.id === "paul0001") && p.cuisine.courses.find((c) => c.id === "cs000003").done === true && p.boutique && p.boutique.semaine === "2026-11-30"; }));
    mock.beforePut = null;
    check(label + " · l'appli affiche l'article de Paul", await until(async () => /Ajouté par Paul/.test(await page.textContent("#c-list"))));
    check(label + " · pas de défilement horizontal · courses", await noH());
    await page.screenshot({ path: path.join(SHOTS, slug + "-3-courses.png"), fullPage: true });
    check(label + " · seul perso est écrit", mock.commits.filter((c) => /^app : /.test(c.message)).every((c) => c.message === "app : perso"));
    const tok = await page.evaluate(() => new Promise((res) => { const rq = indexedDB.open("cuisine-app"); rq.onsuccess = () => { const d = rq.result; try { const r = d.transaction("kv", "readonly").objectStore("kv").get("token"); r.onsuccess = () => res(r.result || null); r.onerror = () => res("err"); } catch (e) { res(null); } }; }));
    check(label + " · jeton absent de la base de l'appli (relu dans le Cockpit)", tok === null);
    // hors ligne puis retour
    await ctx.setOffline(true);
    await page.fill("#c-item", "Hors ligne (test)"); await page.click("#c-form button[type=submit]");
    check(label + " · hors ligne : état « Hors ligne »", await until(async () => /Hors ligne/.test(await page.textContent("#sync-t"))));
    await ctx.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event("online")));
    check(label + " · retour du réseau : article envoyé", await until(() => cui().courses.some((c) => c.item === "Hors ligne (test)"), 15000));
    await ctx.close();
  }
  { // premier lancement HORS LIGNE (perso pas encore lu) : rien ne doit écraser le menu, les recettes ni le reste de perso
    const mock = new MockGitHub(DATA);
    const ctx = await browser.newContext({ deviceScaleFactor: 1, serviceWorkers: "block", locale: "fr-FR", timezoneId: "Europe/Paris", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await ctx.route("https://api.github.com/**", (r) => mock.handle(r));
    const page = await ctx.newPage(); page.setDefaultTimeout(8000); page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(BASE + "#reglages");
    await page.fill("#set-owner", DEFAULT_REPO.owner); await page.fill("#set-repo", DEFAULT_REPO.repo); await page.fill("#set-dir", DEFAULT_REPO.dir);
    await page.fill("#set-token", TOKEN); await page.click("#set-form button[type=submit]");
    await until(async () => (await page.textContent("#sync-t")) === "À jour");
    mock.failNext = 100000; // GitHub injoignable : l'appli démarre sans avoir lu perso
    await page.goto(BASE + "cuisine/#semaine");
    check("GitHub injoignable, perso pas encore lu : aucun menu de choix proposé", await until(async () => (await page.locator("#semaine .jour").count()) === 7) && (await page.locator("#semaine select").count()) === 0);
    await page.evaluate(() => (location.hash = "courses"));
    await page.fill("#c-item", "Ajouté hors ligne"); await page.click("#c-form button[type=submit]");
    mock.failNext = 0; await page.evaluate(() => window.dispatchEvent(new Event("online")));
    check("retour du réseau : article ajouté, menu (debut), recettes et reste de perso intacts", await until(() => { const p = mock.json("perso.json"); return p.cuisine.courses.some((c) => c.item === "Ajouté hors ligne") && p.cuisine.semaine.debut === "2026-11-30" && p.cuisine.recettes.length === 3 && p.xp.total === 120 && p.style.pieces.length === 1; }, 15000));
    // ancien doublon pour un même jour (données d'avant les id) : l'entrée la plus récente l'emporte
    mock.external("perso.json", (d) => { d.cuisine.semaine.repas.push({ jour: "lundi", recette: "rc000001", maj: "2026-11-29T10:00:00Z" }); });
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.evaluate(() => (location.hash = "semaine"));
    check("doublon pour lundi : l'entrée la plus récente est affichée", await until(async () => /Poulet riz/.test(await page.textContent("#semaine .jour:first-of-type")), 10000));
    await ctx.close();
  }
  check("aucune erreur JavaScript", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close(); srv.close();
  console.log(out.join("\n")); console.log("\n" + (out.length - failed) + " réussi(s), " + failed + " échec(s) · captures : " + SHOTS);
  process.exit(failed ? 1 : 0);
})();
