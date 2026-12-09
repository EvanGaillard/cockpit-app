// Tests de l'app dans Chromium (Playwright), avec un faux GitHub.
// Usage, depuis la racine du coffre :  node Systeme/Cockpit/app/tests/run-tests.js [dossier-des-captures]
// Les captures d'écran vont dans le dossier donné (par défaut : le dossier temporaire du système), jamais dans le dépôt.
"use strict";
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");
const { MockGitHub, TOKEN, DEFAULT_REPO } = require("./mock-github");

const APP = path.join(__dirname, "..");
const DATA = path.join(__dirname, "fixtures"); // données FICTIVES uniquement
const SHOTS = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-app-"));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webmanifest": "application/manifest+json", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json" };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
      if (p.endsWith("/")) p += "index.html";
      const file = path.join(APP, p);
      if (!file.startsWith(APP) || file.includes(path.sep + "tests" + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("404"); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
      fs.createReadStream(file).pipe(res);
    }).listen(0, "127.0.0.1", () => resolve(srv));
  });
}

const results = [];
let failed = 0;
function check(name, cond, detail) { console.error((cond ? "ok " : "KO ") + name); results.push((cond ? "ok    · " : "ÉCHEC · ") + name + (detail ? " · " + detail : "")); if (!cond) failed++; }
async function until(fn, ms, label) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 10000)) { try { if (await fn()) return true; } catch (e) { /* on réessaie */ } await new Promise((r) => setTimeout(r, 100)); } if (label) console.warn("délai dépassé :", label); return false; }

const VIEWS = ["aujourdhui", "taches", "projets", "notes", "semaine", "equipe", "reglages"];

(async () => {
  const srv = await serve();
  const BASE = "http://127.0.0.1:" + srv.address().port + "/";
  const browser = await chromium.launch();
  const errors = [];

  async function setup(ctxOpts, mock, sw) {
    const ctx = await browser.newContext(Object.assign({ deviceScaleFactor: 1, serviceWorkers: sw ? "allow" : "block", locale: "fr-FR", timezoneId: "Europe/Paris" }, ctxOpts));
    const mocks = Array.isArray(mock) ? mock : [mock];
    await ctx.route("https://api.github.com/**", (route) => (mocks.find((m) => m.matches(route)) || mocks[0]).handle(route));
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::/.test(m.text())) errors.push("console : " + m.text()); });
    return { ctx, page };
  }
  async function fillRepo(page, r) {
    await page.fill("#set-owner", r.owner); await page.fill("#set-repo", r.repo); await page.fill("#set-dir", r.dir);
  }
  async function connectToken(page, r) {
    await page.goto(BASE + "#reglages");
    await fillRepo(page, r || DEFAULT_REPO);
    await page.fill("#set-token", TOKEN);
    await page.click("#set-form button[type=submit]");
    return until(async () => (await page.textContent("#sync-t")) === "À jour", 10000, "synchro initiale");
  }
  async function noHScroll(page) { return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1); }

  // ---------- 1. Affichage téléphone (390 px) et ordinateur (1280 px) ----------
  for (const [label, opts] of [["téléphone 390 px", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }], ["ordinateur 1280 px", { viewport: { width: 1280, height: 800 } }]]) {
    const mock = new MockGitHub(DATA);
    const { ctx, page } = await setup(opts, mock);
    await page.goto(BASE);
    if (opts.viewport.width <= 860) {
      check(label + " : barre du bas basse (moins de 120 px)", await page.evaluate(() => document.querySelector(".rail").getBoundingClientRect().height < 120));
      const bar = await page.evaluate(() => [...document.querySelectorAll(".rail .nav > a, .rail .nav > button")].filter((e) => e.getBoundingClientRect().width > 0).map((e) => (e.querySelector(".lbl") || {}).textContent));
      check(label + " : barre du bas à 5 boutons libellés (Accueil, Tâches, Capturer, Planning, Plus)", bar.join(",") === "Accueil,Tâches,Capturer,Planning,Plus", bar.join(","));
    } else check(label + " : colonne de navigation dans le même ordre, avec le contenu de « Plus »", (await page.evaluate(() => [...document.querySelectorAll(".rail .nav a")].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.querySelector(".lbl").textContent).join(","))) === "Accueil,Tâches,Planning,Projets,Idées,Équipe,Réglages");
    check(label + " : accès aux applis en haut de l'accueil (IUT, Académie, Philo, Sport, Repas)", (await page.evaluate(() => [...document.querySelectorAll("#hero .appl")].map((a) => a.textContent.trim()).join(","))) === "IUT,Académie,Philo,Sport,Repas");
    check(label + " : bannière « jeton à saisir » au premier lancement", await page.isVisible("#setup-banner"));
    check(label + " : synchro initiale avec le dépôt", await connectToken(page));
    const nHab = mock.json("habits.json").items.length;
    await page.goto(BASE + "#aujourdhui");
    check(label + " : données chargées (habitudes)", await until(async () => (await page.locator("#hab-today .hab").count()) === nHab), nHab + " habitudes");
    const slug = label.startsWith("t") ? "tel" : "pc";
    for (const v of VIEWS) {
      await page.evaluate((h) => (location.hash = h), v);
      await page.waitForTimeout(150);
      check(label + " : pas de défilement horizontal · " + v, await noHScroll(page));
      await page.screenshot({ path: path.join(SHOTS, slug + "-" + v + ".png"), fullPage: v === "aujourdhui" });
    }
    await page.evaluate(() => (location.hash = "projets"));
    const nGoals = mock.json("goals.json").items.length;
    check(label + " : projets affichés", (await page.locator("#pcards .pcard").count()) === nGoals, nGoals + " projets");
    await ctx.close();
  }

  // ---------- 1 bis. Frise du jour (accueil) : programme, repas, IUT, proposition de Léon ----------
  for (const [label, opts, avecCours] of [["frise · ordinateur 1280 px", { viewport: { width: 1280, height: 800 } }, false], ["frise · téléphone 390 px", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, false], ["frise · jour de cours", { viewport: { width: 1280, height: 800 } }, true]]) {
    const mock = new MockGitHub(DATA);
    if (avecCours) mock.external("iut.json", (d) => { d.edt = { url: "https://exemple.invalid/edt.ics", events: [{ debut: "2026-12-01T07:00:00.000Z", fin: "2026-12-01T09:00:00.000Z", titre: "TD fictif", lieu: "Salle 1" }] }; });
    const { ctx, page } = await setup(opts, mock);
    await page.clock.setFixedTime(new Date(avecCours ? "2026-12-01T09:00:00+01:00" : "2026-12-01T14:20:00+01:00")); // mardi : muscu 18 h 45 au programme (le matin pour voir le cours)
    await page.goto(BASE);
    await connectToken(page);
    await page.goto(BASE + "#aujourdhui");
    const ok = await until(async () => (await page.locator("#planj .fblk").count()) > 0, 8000);
    check(label + " : la frise s'affiche", ok);
    const txt = await page.locator("#planj").innerText();
    check(label + " : séance de muscu du programme", /Muscu/.test(txt));
    const recette = (mock.json("perso.json").cuisine.recettes || []).find((r) => r.id === "rc000001");
    if (recette) check(label + " : repas du jour tiré du menu", txt.includes(recette.titre), recette.titre);
    if (avecCours) {
      check(label + " : cours IUT affiché, pas d'horaire de travail", /TD fictif/.test(txt) && !/Travail/.test(txt));
      check(label + " : bandeau « emploi du temps relié »", /Emploi du temps IUT relié/.test(txt));
    } else {
      check(label + " : horaire de travail et bandeau « pas encore relié »", /Travail/.test(txt) && /pas encore relié/.test(txt));
    }
    check(label + " : Léon propose un créneau à la tâche haute", /Léon propose/.test(txt) && /Préparer la démo/.test(txt));
    check(label + " : pas de défilement horizontal", await noHScroll(page));
    const petites = await page.evaluate(() => [...document.querySelectorAll("#planj button, #planj .fprop a")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height < 44; }).length);
    check(label + " : boutons d'au moins 44 px", petites === 0, petites + " trop petits");
    await page.screenshot({ path: path.join(SHOTS, "frise-" + label.replace(/\W+/g, "-") + ".png"), fullPage: true });
    if (!avecCours && opts.viewport.width > 800) {
      await page.click("#planj .fprop button:has-text('Décaler')");
      check(label + " : « Décaler » propose un autre créneau", await until(async () => /Léon propose/.test(await page.locator("#planj").innerText())));
      await page.click("#planj .fprop button:has-text('Accepter')");
      check(label + " : accepté, le créneau entre dans la journée", await until(async () => !(await page.isVisible("#planj .fprop")) && /Préparer la démo/.test(await page.locator("#planj .frise").innerText())));
      await page.reload(); await until(async () => (await page.locator("#planj .fblk").count()) > 0);
      check(label + " : le créneau accepté reste après rechargement", /Préparer la démo/.test(await page.locator("#planj .frise").innerText()));
      await page.evaluate(() => window.CockpitStore.flushNow && window.CockpitStore.flushNow());
      await page.waitForTimeout(400);
    }
    const ecrits = mock.requests.filter((r) => r.method === "PUT" && /\/(perso|iut)\.json$/.test(r.path)).length;
    check(label + " : le Cockpit n'écrit jamais perso ni iut", ecrits === 0, ecrits + " écritures");
    await ctx.close();
  }

  // ---------- 1 ter. Accueil simple et filtre par domaine (demande d'Evan du 09/12) ----------
  for (const [label, opts, slug] of [["accueil · téléphone 390 px", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, "390"], ["accueil · ordinateur 1280 px", { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 }, "1280"]]) {
    const mock = new MockGitHub(DATA);
    // tâches fictives de chaque domaine, datées du jour du test (jeudi 3 décembre : muscu 18 h 45, philo 20 h 30)
    mock.external("tasks.json", (d) => d.items.push(
      { id: "dphilo01", title: "Fiche de lecture philo", prio: "haute", due: "2026-12-03", done: false, doneAt: null, created: "2026-12-01", when: "today" },
      { id: "dsport01", title: "Préparer le sac de muscu", prio: "moyenne", due: "2026-12-03", done: false, doneAt: null, created: "2026-12-01", when: "today" },
      { id: "decole01", title: "Rendre le TP de Métrologie", prio: "haute", due: "2026-12-04", done: false, doneAt: null, created: "2026-12-01", when: "anytime" },
      { id: "decole02", title: "Relire le cours de VBA", prio: "basse", due: null, done: false, doneAt: null, created: "2026-12-01", when: "anytime" },
      { id: "dperso01", title: "Faire les courses", prio: "moyenne", due: "2026-12-03", done: false, doneAt: null, created: "2026-12-01", when: "today" }));
    mock.external("iut.json", (d) => { d.edt = { url: "https://exemple.invalid/edt.ics", events: [{ debut: "2026-12-03T08:00:00.000Z", fin: "2026-12-03T10:00:00.000Z", titre: "Cours fictif", lieu: "Salle 2" }] }; });
    const avant = JSON.stringify(mock.json("tasks.json"));
    const { ctx, page } = await setup(opts, mock);
    await page.clock.setFixedTime(new Date("2026-12-03T08:00:00+01:00"));
    await page.goto(BASE); await connectToken(page);
    await page.goto(BASE + "#aujourdhui");
    await until(async () => (await page.locator("#ritual .pick").count()) > 0, 8000);
    const humeurs = async () => page.locator("#v-aujourdhui [aria-label='Humeur 1 sur 5']").count();
    check(label + " : une seule saisie humeur/énergie le matin", (await humeurs()) === 1 && (await page.locator("#v-aujourdhui [aria-label='Énergie 1 sur 5']").count()) === 1);
    const order = await page.evaluate(() => [...document.querySelectorAll("#v-aujourdhui .bento > section")].filter((e) => !e.hidden).map((e) => e.id));
    check(label + " : ordre de l'accueil (haut, objectif, rituel, planning, habitudes et humeur)", order.join(",") === "hero,obj,ritual,planj,habmood", order.join(","));
    check(label + " : plus de carte « Maintenant » ni de liste « Ensuite » ni de phrase d'accueil", !(await page.locator("#focus, #next-list, #greet").count()) && !/Une seule chose compte/.test(await page.locator("#v-aujourdhui").innerText()));
    check(label + " : l'heure s'affiche en haut", /^\d{2}:\d{2}$/.test((await page.textContent("#clock")).trim()));
    check(label + " : « Philo » ouvre l'Académie chez Nour", (await page.getAttribute("#hero .a-philo", "href")) === "academie/#prof/nour");
    const prio = await page.locator("#ritual .pick").allInnerTexts();
    check(label + " : priorités sans philo, sport ni école", !prio.some((t) => /Fiche de lecture|sac de muscu|Métrologie|VBA/.test(t)) && prio.some((t) => /Faire les courses/.test(t)), prio.length + " proposées");
    const planj = await page.locator("#planj").innerText();
    check(label + " : planning du jour croisé (cours IUT, muscu, philo, échéances de toutes les applis)", /Cours fictif/.test(planj) && /Muscu/.test(planj) && /Philo/.test(planj) && /Fiche de lecture philo/.test(planj) && /sac de muscu/.test(planj));
    check(label + " : pas de défilement horizontal (matin)", await noHScroll(page));
    const petites = await page.evaluate(() => [...document.querySelectorAll("#v-aujourdhui button, #v-aujourdhui a, #v-aujourdhui select, .rail .nav > a, .rail .nav > button")].filter((e) => { if (e.closest(".brief")) return false; const r = e.getBoundingClientRect(); return r.width && r.height < 44; }).map((e) => e.className || e.tagName));
    check(label + " : cibles d'au moins 44 px (accueil et barre)", petites.length === 0, petites.slice(0, 6).join(" | "));
    await page.screenshot({ path: path.join(SHOTS, "accueil-matin-" + slug + ".png"), fullPage: true });
    // onglet Tâches : aucune tâche de philo, sport ou école, dans aucune liste
    await page.evaluate(() => (location.hash = "taches"));
    let vues = "";
    for (const tab of ["Boîte de réception", "Aujourd'hui", "Bientôt", "À tout moment", "Un jour"]) { await page.click("#tk-tabs button:has-text(\"" + tab + "\")"); vues += await page.locator("#tk-body").innerText(); }
    check(label + " : Tâches sans philo, sport ni école", !/Fiche de lecture|sac de muscu|Métrologie|cours de VBA/.test(vues) && /Faire les courses/.test(vues));
    check(label + " : Tâches signale les tâches rangées dans leur appli", /rangées dans leur appli/.test(vues));
    // planning de la semaine : tout est croisé, les tâches sans date restent visibles
    await page.evaluate(() => (location.hash = "semaine"));
    const sem = await page.locator("#v-semaine").innerText();
    check(label + " : Planning croise cours IUT, séances, échéances (dont Métrologie)", /Cours fictif/.test(sem) && /Muscu/.test(sem) && /Métrologie/.test(sem) && /Fiche de lecture philo/.test(sem));
    check(label + " : Planning garde les tâches d'école sans date", /Relire le cours de VBA/.test(await page.locator("#ailleurs").innerText()));
    check(label + " : pas de défilement horizontal (planning)", await noHScroll(page));
    // le soir : toujours une seule saisie humeur/énergie
    await page.clock.setFixedTime(new Date("2026-12-03T20:30:00+01:00"));
    await page.evaluate(() => (location.hash = "aujourdhui")); await page.reload();
    await until(async () => /Fermer ta journée/.test(await page.locator("#ritual").innerText()), 8000);
    check(label + " : une seule saisie humeur/énergie le soir", (await humeurs()) === 1);
    check(label + " : pas de défilement horizontal (soir)", await noHScroll(page));
    await page.screenshot({ path: path.join(SHOTS, "accueil-soir-" + slug + ".png"), fullPage: true });
    // menu « Plus »
    if (opts.viewport.width <= 860) {
      await page.click("#more-btn");
      const items = await page.locator("#more a:visible .lbl").allInnerTexts();
      check(label + " : « Plus » ouvre Projets, Idées, Équipe, Réglages", items.map((t) => t.trim()).join(",") === "Projets,Idées,Équipe,Réglages", items.join(","));
      await page.screenshot({ path: path.join(SHOTS, "plus-ouvert-" + slug + ".png") });
      await page.click("#more a:has-text('Équipe')");
      check(label + " : « Plus » mène à l'Équipe et se referme", (await page.evaluate(() => location.hash)) === "#equipe" && !(await page.isVisible("#more a")));
    } else await page.screenshot({ path: path.join(SHOTS, "plus-ouvert-" + slug + ".png") });
    await page.waitForTimeout(300);
    check(label + " : filtre d'affichage seulement, tâches du dépôt intactes", JSON.stringify(mock.json("tasks.json")) === avant);
    await ctx.close();
  }

  // ---------- 2. Cocher, ajouter, hors ligne, conflit, ticket (ordinateur) ----------
  {
    const mock = new MockGitHub(DATA);
    const { ctx, page } = await setup({ viewport: { width: 1280, height: 800 } }, mock);
    await page.goto(BASE);
    await connectToken(page);
    const firstToday = async () => { await page.evaluate(() => (location.hash = "taches")); await page.click("#tk-tabs button:has-text(\"Aujourd'hui\")"); await page.waitForSelector("#tk-body .row:not(.done) .t"); return (await page.locator("#tk-body .row:not(.done) .t").first().textContent()).trim(); };
    const doneFirst = async () => page.locator("#tk-body .row:not(.done) .box").first().click();

    // cocher une tâche (onglet Tâches · Aujourd'hui)
    const t1 = await firstToday();
    await doneFirst();
    const done1 = await until(() => { const t = mock.json("tasks.json").items.find((x) => x.title === t1); return t && t.done === true && /^\d{4}-\d{2}-\d{2}$/.test(t.doneAt || ""); }, 8000, "cocher");
    check("cocher une tâche : écrite dans le dépôt (done + doneAt)", done1, t1);
    check("message de commit « app : tasks »", mock.commits.some((c) => c.message === "app : tasks"));

    // ajouter une tâche (saisie express, depuis l'accueil)
    await page.evaluate(() => (location.hash = "aujourdhui"));
    await page.click(".qa-open");
    await page.fill("#qa-title", "Tâche de test #essai");
    await page.click("#qa-when button:has-text(\"Aujourd'hui\")");
    await page.click("#qa-form button[type=submit]");
    const added = await until(() => mock.json("tasks.json").items.some((x) => x.title === "Tâche de test" && x.when === "today" && (x.tags || []).includes("essai") && x.done === false), 8000, "ajout");
    check("ajouter une tâche : écrite dans le dépôt (when, tags)", added);
    check("ajouter une tâche : visible dans Tâches · Aujourd'hui", await until(async () => (await firstToday(), await page.locator("#tk-body .row .t:text-is('Tâche de test')").count()) > 0, 5000));
    await page.evaluate(() => (location.hash = "aujourdhui"));

    // hors ligne : on continue à travailler, rien n'est perdu
    const putsBefore = mock.requests.filter((r) => r.method === "PUT").length;
    await ctx.setOffline(true);
    await page.waitForTimeout(200);
    check("hors ligne : état affiché", /Hors ligne/.test(await page.textContent("#sync-t")), await page.textContent("#sync-t"));
    await page.click(".qa-open");
    await page.fill("#qa-title", "Tâche hors ligne");
    await page.click("#qa-form button[type=submit]");
    const hab = mock.json("habits.json").items[0];
    await page.click("#hab-today .hab >> nth=0");
    await page.click("#sc-m .lv >> nth=3"); // humeur 4
    await page.waitForTimeout(1800);
    check("hors ligne : aucune écriture tentée", mock.requests.filter((r) => r.method === "PUT").length === putsBefore);
    check("hors ligne : modifications en attente signalées", /à envoyer/.test(await page.textContent("#sync-t")), await page.textContent("#sync-t"));
    await ctx.setOffline(false);
    const today = await page.evaluate(() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); });
    const resync = await until(() => mock.json("tasks.json").items.some((x) => x.title === "Tâche hors ligne" && x.when === "inbox") && ((mock.json("habits.json").log || {})[today] || []).length > 0 && (mock.json("mood.json").log[today] || {}).m === 4, 10000, "resynchro");
    check("retour du réseau : tâche, habitude et humeur envoyées", resync);
    check("retour du réseau : état « À jour »", await until(async () => (await page.textContent("#sync-t")) === "À jour", 5000));
    void hab;

    // conflit : Léon écrit dans le dépôt pendant que l'appareil modifie le même document
    const t2 = await firstToday();
    mock.external("tasks.json", (d) => {
      d.items.push({ id: "leon0001", title: "Ajoutée par Léon", prio: "moyenne", due: null, done: false, doneAt: null, created: today, byClaude: true, when: "inbox" });
      const x = d.items.find((y) => y.title === t2); if (x) x.prio = "basse"; // autre champ de la même tâche
    });
    mock.external("equipe.json", (d) => { d.tickets.push({ id: "leon0002", n: 99, demande: "Ticket créé par Léon pendant ce temps", statut: "nouveau", created: new Date().toISOString(), source: "bureau", journal: [] }); });
    await doneFirst();                                                            // modifie la tâche t2 (done)
    await page.click(".qa-open"); await page.fill("#qa-title", "Ajoutée sur l'appareil"); await page.click("#qa-form button[type=submit]");
    const merged = await until(() => { const it = mock.json("tasks.json").items; const x = it.find((y) => y.title === t2); return it.some((y) => y.id === "leon0001") && it.some((y) => y.title === "Ajoutée sur l'appareil") && x && x.done === true && x.prio === "basse"; }, 10000, "conflit");
    check("conflit (dépôt modifié avant l'envoi) : tâche de Léon + tâche de l'appareil + les deux champs de la tâche modifiée gardés", merged);
    // course : Léon écrit entre la lecture et l'écriture de l'appareil → le PUT reçoit 409, l'app relit, fusionne, réécrit
    await until(async () => (await page.textContent("#sync-t")) === "À jour", 5000);
    const conflictsBefore = mock.requests.filter((r) => r.status === 409).length;
    mock.beforePut = (name) => { if (name === "tasks.json") mock.external("tasks.json", (d) => d.items.push({ id: "leon0003", title: "Ajoutée par Léon pendant l'envoi", prio: "haute", due: null, done: false, doneAt: null, created: today, byClaude: true, when: "today" })); };
    await page.click(".qa-open"); await page.fill("#qa-title", "Envoyée pendant la course"); await page.click("#qa-form button[type=submit]");
    const raced = await until(() => { const it = mock.json("tasks.json").items; return it.some((y) => y.id === "leon0003") && it.some((y) => y.title === "Envoyée pendant la course") && it.some((y) => y.id === "leon0001"); }, 10000, "course");
    check("conflit de version (409) : relu, fusionné, réécrit sans perte", raced && mock.requests.filter((r) => r.status === 409).length > conflictsBefore);
    check("conflit : la tâche de Léon apparaît dans l'app", await until(async () => (await page.evaluate(() => (location.hash = "taches"), null), await page.click("#tk-tabs button:has-text('Boîte de réception')"), await page.locator("text=Ajoutée par Léon").count()) > 0, 5000));

    // ticket pour Léon (remplace le copilote)
    await firstToday();
    await page.locator("#tk-body .row:not(.done) button[title^='Quand je la fais']").first().click();
    await page.click("#tk-body .tdetail button:has-text('Demander à Léon')");
    await page.waitForTimeout(150);
    check("« Demander à Léon » prépare une demande dans l'onglet Équipe", (await page.inputValue("#eq-text")).startsWith("Aide-moi sur la tâche"));
    await page.fill("#eq-text", "Test : compare deux mutuelles");
    await page.click("#eq-send");
    const tk = await until(() => mock.json("equipe.json").tickets.some((t) => t.demande === "Test : compare deux mutuelles" && t.statut === "nouveau" && t.source === "app" && t.n === 100), 8000, "ticket");
    check("ticket créé dans equipe (nouveau, source app, numéro suivant) sans perdre celui de Léon", tk && mock.json("equipe.json").tickets.some((t) => t.id === "leon0002"));
    // les champs que l'app ne connaît pas sont conservés
    check("champs inconnus des documents conservés (equipe.budget, equipe.maj)", !!mock.json("equipe.json").budget && !!mock.json("equipe.json").maj);
    await page.screenshot({ path: path.join(SHOTS, "pc-equipe-ticket.png") });
    await ctx.close();
  }

  // ---------- 3. App hors ligne grâce au service worker (téléphone) ----------
  {
    const mock = new MockGitHub(DATA);
    const { ctx, page } = await setup({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, mock, true);
    await page.goto(BASE);
    await connectToken(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.goto(BASE + "#aujourdhui"); await page.waitForSelector("#hab-today .hab");
    check("service worker actif", await page.evaluate(() => !!navigator.serviceWorker.controller));
    await ctx.setOffline(true);
    await page.reload();
    const shown = await until(async () => (await page.locator("#hab-today .hab").count()) > 0, 5000, "ouverture hors ligne");
    check("hors ligne : l'app s'ouvre et affiche les données locales", shown);
    check("hors ligne : thème noir fumé chargé depuis le cache", await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor === "rgb(7, 7, 8)" && getComputedStyle(document.documentElement).getPropertyValue("--ld-glass").trim() !== ""));
    await page.click("#hab-today .hab >> nth=1");
    await page.screenshot({ path: path.join(SHOTS, "tel-hors-ligne.png") });
    await ctx.setOffline(false);
    const today = await page.evaluate(() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); });
    const id2 = mock.json("habits.json").items[1].id;
    check("après le retour du réseau (page sous service worker) : envoyé", await until(() => ((mock.json("habits.json").log || {})[today] || []).includes(id2), 10000, "resynchro sw"));
    await ctx.close();
  }


  // ---------- 3 bis. Ancien dépôt injoignable (nom faux) + documents non envoyés : « Changer quand même » ----------
  {
    const A = { owner: "demo-owner", repo: "nom-faux", dir: "data" };
    const B = { owner: "demo-owner", repo: "leon-data-demo", dir: "data" };
    const mockA = new MockGitHub(DATA, A), mockB = new MockGitHub(DATA, B);
    mockB.commits.length = 0;
    const { ctx, page } = await setup({ viewport: { width: 1280, height: 800 } }, [mockA, mockB]);
    await page.goto(BASE);
    check("ancien dépôt : connexion", await connectToken(page, A));
    await ctx.setOffline(true);
    await page.goto(BASE + "#aujourdhui");
    await page.click(".qa-open"); await page.fill("#qa-title", "Saisie coincée"); await page.click("#qa-form button[type=submit]");
    await page.waitForTimeout(300);
    await ctx.setOffline(false); mockA.failNext = 1000; // l'ancien dépôt ne répond plus
    await page.goto(BASE + "#reglages");
    await fillRepo(page, B); await page.click("#set-form button[type=submit]");
    check("dépôt injoignable : refus expliqué et bouton « Changer quand même » proposé", await until(async () => /refusé/.test(await page.textContent("#set-res")) && (await page.locator("#set-res button").count()) === 1, 5000));
    await page.click("#set-res button");
    check("un premier appui demande confirmation (rien ne change)", (await page.evaluate(() => CockpitStore.getSettings().repo)) === A.repo);
    await page.click("#set-res button");
    check("confirmé : nouveau dépôt réglé et « À jour »", await until(async () => (await page.evaluate(() => CockpitStore.getSettings().repo)) === B.repo && (await page.textContent("#sync-t")) === "À jour", 8000));
    check("rien de l'ancien appareil poussé vers le nouveau dépôt", mockB.commits.length === 0 && !mockB.json("tasks.json").items.some((t) => t.title === "Saisie coincée"));
    const arch = await page.evaluate(async () => { const ks = await CockpitStore.archives(); return ks; });
    check("la saisie coincée est gardée dans l'archive de l'appareil", arch.some((k) => k.includes(A.repo)));
    await ctx.close();
  }

  // ---------- 4. Changement de dépôt (migration vers le dépôt de données) ----------
  {
    const A = { owner: "demo-owner", repo: "ancien-depot", dir: "Systeme/Cockpit/data" };
    const B = { owner: "demo-owner", repo: "leon-data-demo", dir: "data" };
    const mockA = new MockGitHub(DATA, A), mockB = new MockGitHub(DATA, B);
    mockB.external("habits.json", (d) => d.items.push({ id: "hdemoB01", name: "Habitude du nouveau dépôt" }));
    mockB.commits.length = 0;
    const { ctx, page } = await setup({ viewport: { width: 1280, height: 800 } }, [mockA, mockB]);
    await page.goto(BASE);
    check("changement de dépôt : connexion à l'ancien dépôt", await connectToken(page, A));
    // écriture non envoyée (hors ligne) → le changement doit être refusé, rien n'est vidé
    await ctx.setOffline(true);
    await page.goto(BASE + "#aujourdhui");
    await page.click(".qa-open"); await page.fill("#qa-title", "Saisie non envoyée"); await page.click("#qa-form button[type=submit]");
    await page.waitForTimeout(300);
    await page.goto(BASE + "#reglages");
    await fillRepo(page, B); await page.click("#set-form button[type=submit]");
    await page.waitForTimeout(300);
    const res = await page.textContent("#set-res");
    const st = await page.evaluate(() => CockpitStore.getSettings());
    check("changement refusé tant qu'une saisie n'est pas envoyée", /refusé/.test(res) && st.repo === A.repo, res);
    check("la saisie non envoyée est toujours sur l'appareil", await page.evaluate(() => CockpitStore.get("tasks").items.some((t) => t.title === "Saisie non envoyée")));
    const forget = await page.evaluate(() => CockpitStore.forgetDevice());
    check("« Oublier cet appareil » refusé tant qu'une saisie n'est pas envoyée", forget.ok === false && await page.evaluate(() => CockpitStore.get("tasks").items.some((t) => t.title === "Saisie non envoyée")));
    check("aucune requête vers le nouveau dépôt pendant le refus", !mockB.requests.length);
    await ctx.setOffline(false);
    check("retour du réseau : la saisie part vers l'ANCIEN dépôt", await until(() => mockA.json("tasks.json").items.some((t) => t.title === "Saisie non envoyée"), 8000));
    await until(async () => (await page.textContent("#sync-t")) === "À jour", 5000);
    // changement propre
    await page.goto(BASE + "#reglages");
    await fillRepo(page, B); await page.click("#set-form button[type=submit]");
    check("changement accepté une fois « À jour »", await until(async () => (await page.textContent("#sync-t")) === "À jour" && (await page.evaluate(() => CockpitStore.getSettings().repo)) === B.repo, 8000));
    const nB = mockB.json("habits.json").items.length;
    await page.goto(BASE + "#aujourdhui");
    check("données du nouveau dépôt affichées", await until(async () => (await page.locator("#hab-today .hab").count()) === nB, 5000), nB + " habitudes");
    check("aucune donnée de l'ancien dépôt poussée vers le nouveau (aucun commit)", mockB.commits.length === 0 && !mockB.json("tasks.json").items.some((t) => t.title === "Saisie non envoyée"));
    check("copie locale de l'ancien dépôt archivée sur l'appareil", (await page.evaluate(() => CockpitStore.archives())).some((k) => k.includes(A.repo)));
    // écriture normale dans le nouveau dépôt
    await page.click(".qa-open"); await page.fill("#qa-title", "Première tâche du nouveau dépôt"); await page.click("#qa-form button[type=submit]");
    check("écriture dans le nouveau dépôt", await until(() => mockB.json("tasks.json").items.some((t) => t.title === "Première tâche du nouveau dépôt") && mockB.commits.some((c) => c.message === "app : tasks"), 8000));
    // migration « v1 » : oublier l'appareil (à jour) puis se reconnecter → rien de local n'est poussé
    const mockC = new MockGitHub(DATA, { owner: "demo-owner", repo: "autre-depot", dir: "data" });
    const f2 = await page.evaluate(() => CockpitStore.forgetDevice());
    check("« Oublier cet appareil » accepté quand tout est envoyé", f2.ok === true);
    await ctx.unroute("https://api.github.com/**");
    await ctx.route("https://api.github.com/**", (route) => ([mockA, mockB, mockC].find((m) => m.matches(route)) || mockC).handle(route));
    check("reconnexion après oubli : synchro", await connectToken(page, { owner: "demo-owner", repo: "autre-depot", dir: "data" }));
    check("reconnexion après oubli : aucun commit (rien de local poussé)", mockC.commits.length === 0);
    await ctx.close();
  }
  {
    const { ctx, page } = await setup({ viewport: { width: 390, height: 844 } }, new MockGitHub(DATA));
    await page.goto(BASE + "#reglages");
    check("premier lancement : propriétaire et dépôt vides, dossier « data »", (await page.inputValue("#set-owner")) === "" && (await page.inputValue("#set-repo")) === "" && (await page.inputValue("#set-dir")) === "data");
    check("premier lancement : état « Dépôt à configurer »", /Dépôt à configurer/.test(await page.textContent("#sync-t")));
    await ctx.close();
  }

  check("aucune erreur JavaScript", errors.length === 0, errors.slice(0, 5).join(" | "));
  await browser.close(); srv.close();
  results.filter((r) => r.startsWith("ÉCHEC")).forEach((r) => console.log(r));
  console.log("\n" + (results.length - failed) + "/" + results.length + " vérifications réussies · captures : " + SHOTS);
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
