// Tests du « Cahier GoodNotes » (ticket #11) : demande déposée dans academie.cahiers, données FICTIVES.
// L'appli dépose la demande ; la routine de Margaux (simulée ici par mock.external) fabrique le PDF et renvoie le lien.
// Usage : node tests/cahiers-tests.js [dossier-des-captures]
"use strict";
const http = require("http"), fs = require("fs"), os = require("os"), path = require("path");
const { chromium } = require("playwright");
const { MockGitHub, TOKEN, DEFAULT_REPO } = require("./mock-github");
const APP = path.join(__dirname, ".."), DATA = path.join(__dirname, "fixtures");
const SHOTS = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "cahiers-"));
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webmanifest": "application/manifest+json", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
function serve() { return new Promise((resolve) => { const srv = http.createServer((req, res) => { let p = decodeURIComponent(new URL(req.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html"; const file = path.join(APP, p); if (!file.startsWith(APP) || file.includes(path.sep + "tests" + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("404"); } res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" }); fs.createReadStream(file).pipe(res); }).listen(0, "127.0.0.1", () => resolve(srv)); }); }
let failed = 0; const out = [];
function check(n, c, d) { console.error((c ? "ok " : "KO ") + n); out.push((c ? "ok    · " : "ÉCHEC · ") + n + (d ? " · " + d : "")); if (!c) failed++; }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 10000)) { try { if (await fn()) return true; } catch (e) {} await new Promise((r) => setTimeout(r, 100)); } return false; }
const noH = (p) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
// cibles visibles trop petites (< 44 px de haut) dans la zone des cahiers
const petites = (p, sel) => p.evaluate((s) => Array.from(document.querySelectorAll(s + " button, " + s + " a.btn, " + s + " .pill")).filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43.5).map((b) => b.textContent.trim()), sel);

(async () => {
  const srv = await serve(), BASE = "http://127.0.0.1:" + srv.address().port + "/";
  const browser = await chromium.launch(); const errors = [];
  for (const [label, opts] of [["téléphone 390 px", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ["ordinateur 1280 px", { viewport: { width: 1280, height: 800 } }]]) {
    const slug = label.split(" ")[0];
    const mock = new MockGitHub(DATA);
    const ctx = await browser.newContext(Object.assign({ deviceScaleFactor: 2, serviceWorkers: "block", locale: "fr-FR", timezoneId: "Europe/Paris" }, opts));
    await ctx.route("https://api.github.com/**", (r) => mock.handle(r));
    const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::/.test(m.text())) errors.push("console : " + m.text()); });
    await page.goto(BASE + "#reglages");
    await page.fill("#set-owner", DEFAULT_REPO.owner); await page.fill("#set-repo", DEFAULT_REPO.repo); await page.fill("#set-dir", DEFAULT_REPO.dir);
    await page.fill("#set-token", TOKEN); await page.click("#set-form button[type=submit]");
    await until(async () => (await page.textContent("#sync-t")) === "À jour");
    const cah = () => mock.json("academie.json").cahiers || [];
    const resync = () => page.evaluate(() => window.dispatchEvent(new Event("online")));

    // ---------- IUT : depuis la fiche d'un devoir ----------
    await page.goto(BASE + "iut/#devoir/dvsim506");
    await until(async () => (await page.textContent("#sync-t")) === "À jour");
    await page.waitForSelector("#dv-detail [data-cahier]");
    check(label + " · IUT : bouton « Cahier GoodNotes » sur la fiche", (await page.textContent("#dv-detail [data-cahier]")).trim() === "Cahier GoodNotes");
    await page.click("#dv-detail [data-cahier]");
    await page.waitForSelector("#dv-cahier #ca-form");
    check(label + " · formulaire prérempli avec le titre du devoir", (await page.inputValue("#dv-cahier #ca-titre")) === "Projet tutoré VBA (simulation)");
    check(label + " · matière du devoir affichée, sans liste de matières", /Matière : IUT/.test(await page.textContent("#dv-cahier")) && (await page.locator("#dv-cahier #ca-mat").count()) === 0);
    check(label + " · par défaut : Exercices, corrigés après chaque exercice", (await page.getAttribute('#dv-cahier [data-ca-type="exercices"]', "aria-pressed")) === "true" && (await page.getAttribute('#dv-cahier [data-ca-corriges="alterne"]', "aria-pressed")) === "true");
    check(label + " · pas de défilement horizontal (formulaire)", await noH(page));
    check(label + " · cibles du formulaire ≥ 44 px", (await petites(page, "#dv-cahier")).length === 0, (await petites(page, "#dv-cahier")).join(", "));
    await page.screenshot({ path: path.join(SHOTS, slug + "-1-iut-fiche-formulaire.png"), fullPage: true });
    // choix Cours + examen blanc + précision (300 caractères au plus) ; le brouillon survit à une synchro
    await page.click('#dv-cahier [data-ca-type="cours"]'); await page.click('#dv-cahier [data-ca-corriges="fin"]');
    await page.fill("#dv-cahier #ca-note", "Boucles et tableaux. " + "x".repeat(400));
    mock.external("academie.json", (d) => { d.devoirs.find((x) => x.id === "dv000001").manque = "rien (simulation)"; });
    await resync(); await page.waitForTimeout(800);
    check(label + " · brouillon gardé après une synchro (type, corrigés, précision)", (await page.getAttribute('#dv-cahier [data-ca-type="cours"]', "aria-pressed")) === "true" && (await page.getAttribute('#dv-cahier [data-ca-corriges="fin"]', "aria-pressed")) === "true" && /^Boucles et tableaux/.test(await page.inputValue("#dv-cahier #ca-note")));
    await page.click('#dv-cahier button[type="submit"]');
    check(label + " · demande déposée dans academie.cahiers", await until(() => { const c = cah()[0]; return c && c.statut === "demande" && c.type === "cours" && c.corriges === "fin" && c.devoir === "dvsim506" && c.matiere === "iut" && c.app === "iut" && c.titre === "Projet tutoré VBA (simulation)" && /^[a-z0-9]{8}$/.test(c.id) && c.created && c.maj && c.lien === null; }), JSON.stringify(cah()[0] || null));
    check(label + " · précision coupée à 300 caractères", cah()[0] && cah()[0].note.length === 300);
    check(label + " · commit « app : academie »", mock.commits.some((c) => c.message === "app : academie"));
    check(label + " · la fiche montre « Demandé » et « Annuler la demande »", await until(async () => /Demandé/.test(await page.textContent("#dv-cahier")) && (await page.locator("#dv-cahier [data-ca-annule]").count()) === 1));
    await page.screenshot({ path: path.join(SHOTS, slug + "-2-iut-fiche-demande.png"), fullPage: true });
    // annuler
    await page.click("#dv-cahier [data-ca-annule]");
    check(label + " · annuler : statut « annule » dans le dépôt, la ligne disparaît", await until(() => cah()[0].statut === "annule") && await until(async () => (await page.locator("#dv-cahier").count()) === 0));
    // nouvelle demande avec les choix par défaut
    await page.click("#dv-detail [data-cahier]"); await page.click('#dv-cahier button[type="submit"]');
    check(label + " · deuxième demande : exercices, corrigés en alternance, précision vide", await until(() => cah().length === 2 && cah()[1].type === "exercices" && cah()[1].corriges === "alterne" && cah()[1].note === null));

    // ---------- IUT : demande libre et liste, onglet Séances ----------
    await page.evaluate(() => (location.hash = "seances"));
    await page.waitForSelector("#ca-zone [data-ca-libre]");
    check(label + " · Séances : la liste « Cahiers » montre la demande en cours", (await page.locator("#ca-zone .ca").count()) === 1 && /Projet tutoré VBA/.test(await page.textContent("#ca-zone")));
    await page.click("#ca-zone [data-ca-libre]");
    const n0 = mock.commits.length;
    await page.click('#ca-zone button[type="submit"]');
    await page.waitForTimeout(300);
    check(label + " · sujet vide : rien n'est écrit", mock.commits.length === n0 && (await page.locator("#ca-zone #ca-form").count()) === 1);
    check(label + " · IUT : seule la matière IUT est proposée", (await page.locator("#ca-zone #ca-mat option").count()) === 1 && (await page.inputValue("#ca-zone #ca-mat")) === "iut");
    await page.fill("#ca-zone #ca-titre", "Révisions métrologie (exemple)");
    await page.screenshot({ path: path.join(SHOTS, slug + "-3-iut-seances-formulaire.png"), fullPage: true });
    await page.click('#ca-zone button[type="submit"]');
    check(label + " · demande libre : sans devoir, matière iut, app iut", await until(() => { const c = cah().find((x) => x.titre === "Révisions métrologie (exemple)"); return c && c.devoir === null && c.matiere === "iut" && c.app === "iut" && c.statut === "demande"; }));

    // ---------- la routine (simulée) répond ----------
    const ids = cah().map((x) => x.id); // [annulé, devoir, libre]
    const ilya = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();
    mock.external("academie.json", (d) => {
      Object.assign(d.cahiers.find((x) => x.id === ids[1]), { statut: "pret", pages: 12, lien: "https://drive.google.com/file/d/exemple/view", resume: "12 pages : 6 exercices et 6 corrigés (simulation). <img src=x onerror=alert(1)>", maj: new Date().toISOString() });
      Object.assign(d.cahiers.find((x) => x.id === ids[2]), { statut: "en_cours", maj: new Date().toISOString() });
      d.cahiers.push({ id: "piege001", titre: "Lien piégé (exemple)", matiere: "iut", devoir: null, type: "exercices", corriges: "alterne", note: null, statut: "pret", created: ilya(5), maj: ilya(1), app: "iut", pages: 4, lien: "javascript:alert(1)", resume: null, erreur: null });
      d.cahiers.push({ id: "bloque01", titre: "Cahier bloqué (exemple)", matiere: "iut", devoir: null, type: "cours", corriges: "alterne", note: null, statut: "en_cours", created: ilya(6), maj: ilya(4), app: "iut", pages: null, lien: null, resume: null, erreur: null });
      d.cahiers.push({ id: "erreur01", titre: "Cahier en erreur (exemple)", matiere: "iut", devoir: null, type: "exercices", corriges: "fin", note: null, statut: "erreur", created: ilya(7), maj: ilya(2), app: "iut", pages: null, lien: null, resume: null, erreur: "Sujet trop vague (simulation)." });
      // répartition : un cahier de l'Académie, un cahier IUT par la matière seulement
      d.cahiers.push({ id: "acad0001", titre: "Cahier de philo (exemple)", matiere: "philo", devoir: null, type: "cours", corriges: "alterne", note: null, statut: "demande", created: ilya(1), maj: ilya(1) });
      d.cahiers.push({ id: "iutmat01", titre: "Cahier par matière IUT (exemple)", matiere: "iut", devoir: null, type: "exercices", corriges: "alterne", note: null, statut: "demande", created: ilya(1), maj: ilya(1) });
    });
    await resync();
    check(label + " · prêt : lien « Ouvrir dans Drive » sûr (https, nouvel onglet, noopener)", await until(async () => { const a = page.locator('#ca-zone a.btn:has-text("Ouvrir dans Drive")'); return (await a.count()) === 1 && (await a.getAttribute("href")) === "https://drive.google.com/file/d/exemple/view" && (await a.getAttribute("target")) === "_blank" && (await a.getAttribute("rel")) === "noopener"; }, 12000));
    check(label + " · prêt : nombre de pages et résumé affichés comme du texte", /12 pages/.test(await page.textContent("#ca-zone")) && (await page.locator("#ca-zone img").count()) === 0 && (await page.textContent("#ca-zone")).includes("<img src=x onerror=alert(1)>"));
    check(label + " · lien non https : pas de bouton", (await page.locator("#ca-zone a[href^='javascript']").count()) === 0 && /Lien Drive à vérifier/.test(await page.textContent("#ca-zone")));
    check(label + " · en cours : « En fabrication », pas d'annulation possible", /En fabrication/.test(await page.textContent("#ca-zone")) && (await page.locator(`#ca-zone [data-ca-annule="${ids[2]}"]`).count()) === 0);
    check(label + " · répartition : l'IUT montre app iut ou matière iut, pas la philo", /Cahier par matière IUT/.test(await page.textContent("#ca-zone")) && !/Cahier de philo/.test(await page.textContent("#ca-zone")));
    check(label + " · erreur : message et « Redemander »", /Sujet trop vague/.test(await page.textContent("#ca-zone")) && (await page.locator('#ca-zone [data-ca-relance="erreur01"]').count()) === 1);
    check(label + " · en cours depuis plus de 3 h : « Relancer »", /Pas de nouvelles depuis plus de 3 h/.test(await page.textContent("#ca-zone")) && (await page.locator('#ca-zone [data-ca-relance="bloque01"]').count()) === 1);
    check(label + " · pas de défilement horizontal (liste)", await noH(page));
    check(label + " · cibles de la liste ≥ 44 px", (await petites(page, "#ca-zone")).length === 0, (await petites(page, "#ca-zone")).join(", "));
    await page.screenshot({ path: path.join(SHOTS, slug + "-4-iut-seances-liste.png"), fullPage: true });
    await page.click('#ca-zone [data-ca-relance="bloque01"]');
    check(label + " · relancer : le cahier bloqué repasse en « demande »", await until(() => cah().find((x) => x.id === "bloque01").statut === "demande"));
    await page.click('#ca-zone [data-ca-relance="erreur01"]');
    check(label + " · redemander : le cahier en erreur repasse en « demande »", await until(() => cah().find((x) => x.id === "erreur01").statut === "demande"));
    check(label + " · l'appli n'écrit jamais en_cours, pret ni erreur à la place de la routine", cah().find((x) => x.id === ids[1]).statut === "pret" && cah().find((x) => x.id === "piege001").statut === "pret");
    // la fiche du devoir montre aussi le cahier prêt
    await page.evaluate(() => (location.hash = "devoir/dvsim506"));
    check(label + " · fiche : le cahier prêt du devoir et son lien", await until(async () => (await page.locator('#dv-cahier a:has-text("Ouvrir dans Drive")').count()) === 1));

    // ---------- Académie : même emplacement, autre répartition ----------
    await page.goto(BASE + "academie/#seances");
    await until(async () => (await page.textContent("#sync-t")) === "À jour");
    await page.waitForSelector("#ca-zone [data-ca-libre]");
    check(label + " · Académie : montre le cahier de philo, pas ceux de l'IUT", await until(async () => /Cahier de philo/.test(await page.textContent("#ca-zone"))) && !/Projet tutoré|matière IUT|Révisions métrologie/.test(await page.textContent("#ca-zone")));
    await page.click("#ca-zone [data-ca-libre]");
    check(label + " · Académie : matières perso proposées, pas l'IUT", (await page.locator('#ca-zone #ca-mat option[value="iut"]').count()) === 0 && (await page.locator("#ca-zone #ca-mat option").count()) > 3);
    await page.fill("#ca-zone #ca-titre", "Darija : les salutations (exemple)");
    await page.selectOption("#ca-zone #ca-mat", "darija");
    await page.click('#ca-zone [data-ca-type="cours"]');
    check(label + " · Académie : pas de défilement horizontal, cibles ≥ 44 px", await noH(page) && (await petites(page, "#ca-zone")).length === 0, (await petites(page, "#ca-zone")).join(", "));
    await page.screenshot({ path: path.join(SHOTS, slug + "-5-academie-formulaire.png"), fullPage: true });
    await page.click('#ca-zone button[type="submit"]');
    check(label + " · Académie : demande libre sans « app », matière darija", await until(() => { const c = cah().find((x) => x.titre === "Darija : les salutations (exemple)"); return c && c.matiere === "darija" && !("app" in c) && c.type === "cours" && c.devoir === null; }));
    check(label + " · Académie : le nouveau cahier apparaît en tête", await until(async () => /Darija : les salutations/.test(await page.textContent("#ca-zone .ca"))));
    await page.screenshot({ path: path.join(SHOTS, slug + "-6-academie-liste.png"), fullPage: true });
    await ctx.close();
  }
  // contrôle visuel complémentaire (skill design) : iPad et grand écran, sans défilement horizontal
  for (const w of [820, 1180, 1440]) {
    const mock = new MockGitHub(DATA);
    mock.external("academie.json", (d) => { d.cahiers = [{ id: "vis00001", titre: "Cahier d'exemple", matiere: "iut", devoir: "dvsim506", type: "exercices", corriges: "alterne", note: "Exemple", statut: "pret", created: new Date().toISOString(), maj: new Date().toISOString(), app: "iut", pages: 8, lien: "https://drive.google.com/file/d/exemple/view", resume: "8 pages (exemple).", erreur: null }]; });
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 2, serviceWorkers: "block", locale: "fr-FR", timezoneId: "Europe/Paris" });
    await ctx.route("https://api.github.com/**", (r) => mock.handle(r));
    const page = await ctx.newPage(); page.setDefaultTimeout(8000); page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(BASE + "#reglages");
    await page.fill("#set-owner", DEFAULT_REPO.owner); await page.fill("#set-repo", DEFAULT_REPO.repo); await page.fill("#set-dir", DEFAULT_REPO.dir);
    await page.fill("#set-token", TOKEN); await page.click("#set-form button[type=submit]");
    await until(async () => (await page.textContent("#sync-t")) === "À jour");
    await page.goto(BASE + "iut/#devoir/dvsim506"); await until(async () => (await page.locator("#dv-cahier .ca").count()) === 1);
    await page.click("#dv-detail [data-cahier]"); await page.waitForSelector("#dv-cahier #ca-form");
    check(w + " px · fiche avec formulaire : pas de défilement horizontal", await noH(page));
    await page.screenshot({ path: path.join(SHOTS, "w" + w + "-iut-fiche.png"), fullPage: true });
    await ctx.close();
  }
  check("aucune erreur JavaScript", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close(); srv.close();
  console.log(out.join("\n")); console.log("\n" + (out.length - failed) + " réussi(s), " + failed + " échec(s) · captures : " + SHOTS);
  process.exit(failed ? 1 : 0);
})();
