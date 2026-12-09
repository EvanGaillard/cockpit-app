/* Cockpit · domaine d'une tâche ou d'une étape de projet (demande d'Evan du 09/12/2026).
 * Les tâches de philo, de sport et d'école vivent dans leur appli (Académie, Sport, IUT) : le Cockpit ne les montre plus
 * dans ses listes de tâches ni dans ses priorités, mais le planning les croise toutes.
 * C'est un FILTRE D'AFFICHAGE : aucune donnée n'est modifiée, aucun champ n'est ajouté.
 *
 * Règles, dans cet ordre (la première qui répond gagne) :
 *   1. le domaine (`area`) du projet lié ;
 *   2. un mot-clé dans le titre (ou dans les tags) de la tâche ou de l'étape.
 * Résultat : "philo", "sport", "ecole", ou null (= la tâche reste dans le Cockpit).
 * Les mots sont comparés sans accents ni majuscules, en mots entiers : « cours » ne prend pas « courses »,
 * « course » ne prend pas « faire les courses ». */
(function (root) {
  "use strict";
  const plat = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  // mot entier : ni lettre ni chiffre juste avant ou juste après
  const mots = (liste) => new RegExp("(^|[^a-z0-9])(" + liste.join("|") + ")(?![a-z0-9])");

  // 1. domaine du projet lié (champ `area` de goals)
  const AREA = [
    ["philo", mots(["philo", "philosophie", "lecture et philo"])],
    ["sport", mots(["sport", "sante et sport", "muscu", "course"])],
    ["ecole", mots(["etudes?", "ecole", "iut", "cours", "academie"])],
  ];
  // 2. mots-clés du titre
  const TITRE = [
    ["philo", mots(["philo", "phylo", "philosophie", "fiche de lecture", "fiches de lecture", "walden"])],
    ["sport", mots(["sport", "muscu", "musculation", "course", "seances?"])],
    ["ecole", mots(["iut", "cours", "tp", "td", "rendu", "moodle", "metrologie", "vba", "devoirs?", "academie"])],
  ];
  const LIBELLE = { philo: "Philo", sport: "Sport", ecole: "IUT" };
  const APPLI = { philo: "academie/#prof/nour", sport: "sport/", ecole: "iut/" };

  function parMots(table, texte) { const t = plat(texte); for (const [d, re] of table) if (re.test(t)) return d; return null; }
  function domaineProjet(g) { return g && g.area ? parMots(AREA, g.area) : null; }
  // t : tâche ({title, goal, tags}) ; goals : liste des projets
  function domaineTache(t, goals) {
    if (!t) return null;
    const g = t.goal && (goals || []).find((x) => x && x.id === t.goal);
    return domaineProjet(g) || parMots(TITRE, t.title) || parMots(TITRE, (t.tags || []).join(" "));
  }
  // étape d'un projet : le domaine du projet, sinon le titre de l'étape
  function domaineEtape(g, st) { return domaineProjet(g) || parMots(TITRE, st && st.title); }

  const api = { domaineTache, domaineEtape, domaineProjet, LIBELLE, APPLI };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.CockpitDomaines = api;
})(typeof window !== "undefined" ? window : this);
