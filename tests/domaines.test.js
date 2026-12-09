// Tests du filtre par domaine (domaines.js) : node tests/domaines.test.js
// Données fictives uniquement.
"use strict";
const D = require("../domaines.js");
let ok = 0, ko = 0;
function eq(name, got, want) { if (got === want) { ok++; console.log("ok  · " + name); } else { ko++; console.log("KO  · " + name + " · attendu " + want + ", obtenu " + got); } }

const goals = [
  { id: "g1", title: "Lecture-Philo", area: "Lecture et philo" },
  { id: "g2", title: "Programme", area: "Santé et sport" },
  { id: "g3", title: "Semestre", area: "Études" },
  { id: "g4", title: "Emménagement", area: "Projets perso et IA" },
  { id: "g5", title: "Sans domaine" },
];
const T = (title, goal, tags) => D.domaineTache({ title, goal: goal || null, tags: tags || [] }, goals);

// 1. le domaine du projet lié l'emporte
eq("projet « Lecture et philo » → philo", T("Acheter un carnet", "g1"), "philo");
eq("projet « Santé et sport » → sport", T("Laver le sac", "g2"), "sport");
eq("projet « Études » → école", T("Imprimer le planning", "g3"), "ecole");
eq("projet perso, titre neutre → Cockpit", T("Monter l'étagère", "g4"), null);
// 2. sinon, mot-clé du titre
eq("philo dans le titre", T("Fiche philo chapitre 2"), "philo");
eq("faute de frappe « phylo »", T("Relire la phylo"), "philo");
eq("fiche de lecture", T("Faire la fiche de lecture"), "philo");
eq("Walden", T("Lire Walden, chapitre 3"), "philo");
eq("muscu", T("Muscu jambes"), "sport");
eq("séance (avec accent)", T("Préparer la séance de jeudi"), "sport");
eq("course à pied", T("Course 5 km"), "sport");
eq("IUT", T("Mail à l'IUT"), "ecole");
eq("TP en majuscules", T("Préparer le TP 3"), "ecole");
eq("TD", T("Finir le TD de maths"), "ecole");
eq("Métrologie (accent)", T("Réviser métrologie"), "ecole");
eq("VBA", T("Macro VBA"), "ecole");
eq("devoir au pluriel", T("Devoirs pour lundi"), "ecole");
eq("Moodle", T("Déposer sur Moodle"), "ecole");
eq("rendu", T("Rendu du rapport"), "ecole");
eq("tag #iut", T("Imprimer", null, ["iut"]), "ecole");
// pièges : pas de faux positifs
eq("« faire les courses » reste dans le Cockpit", T("Faire les courses"), null);
eq("« discours » n'est pas « cours »", T("Écrire un discours"), null);
eq("« TDAH » n'est pas « TD »", T("Article sur le TDAH"), null);
eq("« sportive » n'est pas « sport »", T("Voiture sportive"), null);
eq("tâche administrative → Cockpit", T("Envoyer l'attestation MAIF"), null);
eq("projet sans domaine, titre neutre → Cockpit", T("Appeler la banque", "g5"), null);
eq("projet inconnu → titre", T("Muscu", "zzz"), "sport");
// étapes de projet
eq("étape d'un projet philo", D.domaineEtape(goals[0], { title: "Chapitre 1" }), "philo");
eq("étape « séance » d'un projet perso", D.domaineEtape(goals[3], { title: "Première séance" }), "sport");
eq("étape neutre d'un projet perso", D.domaineEtape(goals[3], { title: "Choisir le canapé" }), null);
// rien n'est modifié
const t0 = { title: "Muscu", goal: "g2", tags: ["x"] }, avant = JSON.stringify(t0);
D.domaineTache(t0, goals);
eq("la tâche n'est pas modifiée", JSON.stringify(t0), avant);

console.log("\n" + ok + " tests du filtre par domaine réussis" + (ko ? ", " + ko + " en échec" : ""));
process.exitCode = ko ? 1 : 0;
