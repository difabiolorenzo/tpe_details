"use strict";

/* Répartition des ventes : on encaisse, on note à qui revient chaque montant.
   Montants stockés en centimes (entiers) pour éviter les erreurs d'arrondi. */

const CLE = "repartition.v1";
const CLE_PRECEDENT = "repartition.v1.precedent"; // état avant la dernière écriture
const CLE_CORBEILLE = "repartition.v1.corbeille"; // état juste avant une réinitialisation
const CLE_CORROMPU = "repartition.v1.corrompu";
const CLE_GUIDE = "repartition.v1.guide"; // guide de démarrage déjà affiché

const MOYENS = [
    { id: "cb", nom: "CB" },
    { id: "especes", nom: "Espèces" },
    { id: "autre", nom: "Autre" },
];
const COULEURS = ["#1f5c9c", "#ee7d1e", "#2f9a35", "#8e44ad", "#c0392b", "#16a085", "#b7950b", "#4ea6dc", "#d35400", "#7f8c8d"];
const MAX_CHIFFRES = 7; // 99 999,99 €
const RAPPEL_SAUVEGARDE = 20; // ventes non sauvegardées avant alerte

const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const formater = centimes => euros.format(centimes / 100);
const $ = id => document.getElementById(id);

let reparer = false; // données abîmées au chargement : réécrire tout de suite
let etat = charger();
let saisie = ""; // chiffres tapés, lus comme des centimes
let selection = etat.beneficiaires.find(b => !b.retire)?.id ?? null;
let moyen = "cb";
let page = "saisie";
let erreurStockage = false;

// Sauvegarde automatique dans un fichier choisi une fois (Chrome / Edge sur ordinateur).
const AUTO_POSSIBLE = "showSaveFilePicker" in window;
const auto = { fichier: null, etat: "aucun", derniere: null }; // etat : aucun | actif | pause | erreur

/* ---------- Stockage ---------- */

function etatVide() {
    return {
        version: 1,
        evenement: "Vente",
        beneficiaires: [],
        ventes: [],
        derniereSauvegarde: null,
        ventesDepuisSauvegarde: 0,
    };
}

function valider(donnees) {
    if (!donnees || donnees.version !== 1) return null;
    if (!Array.isArray(donnees.beneficiaires) || !Array.isArray(donnees.ventes)) return null;
    const ok = donnees.ventes.every(v => v && typeof v.id === "string" && Number.isInteger(v.m) && typeof v.b === "string"
        && (v.h === undefined || Array.isArray(v.h)));
    return ok ? { ...etatVide(), ...donnees } : null;
}

function lire(cle) {
    try {
        const brut = localStorage.getItem(cle);
        return brut ? valider(JSON.parse(brut)) : null;
    } catch {
        return null;
    }
}

function charger() {
    let brut = null;
    try { brut = localStorage.getItem(CLE); } catch { /* stockage bloqué */ }
    const principal = lire(CLE);
    if (principal) return principal;
    if (brut) {
        // Données illisibles : on les met de côté et on repart de la copie précédente.
        try { localStorage.setItem(CLE_CORROMPU, brut); } catch { /* rien */ }
        const precedent = lire(CLE_PRECEDENT);
        setTimeout(() => toast(precedent ? "Données abîmées : copie précédente restaurée" : "Données illisibles, mises de côté"), 300);
        reparer = true;
        if (precedent) return precedent;
    }
    const vide = etatVide();
    vide.beneficiaires = ["Stand 1", "Stand 2", "Stand 3"].map((nom, i) => ({ id: nouvelId(), nom, couleur: COULEURS[i], retire: false }));
    return vide;
}

function ecrireLocal() {
    try {
        // On ne garde comme copie précédente qu'un état lisible.
        const ancien = localStorage.getItem(CLE);
        if (ancien && lire(CLE)) localStorage.setItem(CLE_PRECEDENT, ancien);
        localStorage.setItem(CLE, JSON.stringify(etat));
        erreurStockage = false;
    } catch {
        erreurStockage = true;
        toast("Enregistrement impossible : exportez une sauvegarde !");
    }
}

function sauvegarder() {
    ecrireLocal();
    afficher();
    planifierFichierAuto();
}

// Un autre onglet a modifié les données : on recharge pour ne pas les écraser.
window.addEventListener("storage", e => {
    if (e.key !== CLE) return;
    etat = lire(CLE) ?? etat;
    if (!etat.beneficiaires.some(b => b.id === selection && !b.retire)) selection = null;
    afficher();
});

// Demande au navigateur de ne pas effacer les données en cas de manque de place.
async function demanderPersistance() {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return navigator.storage.persist();
}

function nouvelId() {
    return crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
}

/* ---------- Calculs ---------- */

function beneficiaire(id) {
    return etat.beneficiaires.find(b => b.id === id) ?? { id, nom: "Inconnu", couleur: "#7f8c8d", retire: true };
}

function totaux(ventes = etat.ventes) {
    const parBeneficiaire = new Map();
    const parMoyen = new Map();
    let total = 0;
    for (const v of ventes) {
        if (v.s) continue; // vente supprimée : gardée pour l'historique, hors des totaux
        total += v.m;
        const t = parBeneficiaire.get(v.b) ?? { somme: 0, nombre: 0 };
        t.somme += v.m;
        t.nombre += 1;
        parBeneficiaire.set(v.b, t);
        parMoyen.set(v.p, (parMoyen.get(v.p) ?? 0) + v.m);
    }
    return { total, parBeneficiaire, parMoyen };
}

const heure = iso => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const jour = iso => new Date(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const horodatage = iso => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).replace(" ", " · ");
const actives = (ventes = etat.ventes) => ventes.filter(v => !v.s);
const nomMoyen = id => MOYENS.find(m => m.id === id)?.nom ?? id;

/* ---------- Affichage ---------- */

function element(balise, classe, texte) {
    const el = document.createElement(balise);
    if (classe) el.className = classe;
    if (texte !== undefined) el.textContent = texte;
    return el;
}

function afficher() {
    const t = totaux();
    document.title = `${etat.evenement} · Répartition`;
    $("titre-evenement").textContent = etat.evenement;
    afficherPastille();
    afficherBeneficiaires();
    afficherEcran();
    afficherMoyens();
    afficherRepartition(t);
    afficherDernieres();
    if ($("dialog-detail").open) afficherDetail();
    if ($("dialog-modifier").open) afficherModification();
    if (page === "journal") afficherJournal();
    if (page === "reglages") afficherReglages();
}

function afficherPastille() {
    const p = $("etat-sauvegarde");
    const n = etat.ventesDepuisSauvegarde;
    p.className = "pastille";
    if (erreurStockage) {
        p.textContent = "⚠ Non enregistré";
        p.classList.add("erreur");
    } else if (auto.etat === "pause") {
        p.textContent = "Sauvegarde auto en pause · toucher";
        p.classList.add("alerte");
    } else if (auto.etat === "erreur") {
        p.textContent = "⚠ Sauvegarde auto en échec";
        p.classList.add("erreur");
    } else if (auto.etat === "actif") {
        p.textContent = auto.derniere ? `Enregistré à ${heure(auto.derniere)} (auto)` : "Sauvegarde auto active";
    } else if (n === 0) {
        p.textContent = etat.derniereSauvegarde ? `Sauvegardé à ${heure(etat.derniereSauvegarde)}` : "Aucune vente";
    } else {
        p.textContent = `${n} vente${n > 1 ? "s" : ""} non sauvegardée${n > 1 ? "s" : ""}`;
        if (n >= RAPPEL_SAUVEGARDE) p.classList.add("alerte");
    }
    p.title = auto.etat === "pause" ? "Réactiver la sauvegarde automatique" : "Télécharger une sauvegarde";
}

function afficherBeneficiaires() {
    const zone = $("beneficiaires");
    zone.replaceChildren();
    const actifs = etat.beneficiaires.filter(b => !b.retire);
    if (!actifs.length) {
        const vide = element("p", "vide", "Ajoutez des bénéficiaires dans Réglages.");
        vide.style.gridColumn = "1 / -1";
        zone.append(vide);
        return;
    }
    for (const b of actifs) {
        const bouton = element("button", "bouton beneficiaire" + (b.id === selection ? " actif" : ""));
        bouton.style.setProperty("--couleur", b.couleur);
        bouton.setAttribute("aria-pressed", b.id === selection);
        bouton.textContent = b.nom;
        bouton.addEventListener("click", () => { selection = b.id; afficher(); });
        zone.append(bouton);
    }
}

function afficherEcran() {
    const cible = $("ecran-cible");
    const b = selection && beneficiaire(selection);
    cible.textContent = b ? `→ ${b.nom} · ${nomMoyen(moyen)}` : "Choisir un bénéficiaire";
    cible.classList.toggle("choisi", Boolean(b));
    $("ecran-montant").textContent = formater(Number(saisie || 0));
    $("valider").disabled = !b || !Number(saisie);
}

function afficherMoyens() {
    const zone = $("moyens");
    if (!zone.children.length) {
        for (const m of MOYENS) {
            const bouton = element("button", "", m.nom);
            bouton.dataset.moyen = m.id;
            bouton.addEventListener("click", () => { moyen = m.id; afficher(); });
            zone.append(bouton);
        }
    }
    for (const bouton of zone.children) {
        bouton.classList.toggle("actif", bouton.dataset.moyen === moyen);
        bouton.setAttribute("aria-pressed", bouton.dataset.moyen === moyen);
    }
}

function afficherRepartition(t) {
    $("total").textContent = formater(t.total);
    $("total-moyens").textContent = MOYENS.filter(m => t.parMoyen.get(m.id))
        .map(m => `${m.nom} ${formater(t.parMoyen.get(m.id))}`).join(" · ");

    const liste = $("liste-repartition");
    liste.replaceChildren();
    // Bénéficiaires actifs, puis retirés ayant encore des ventes ; triés par montant.
    const lignes = etat.beneficiaires
        .filter(b => !b.retire || t.parBeneficiaire.has(b.id))
        .map(b => ({ b, ...(t.parBeneficiaire.get(b.id) ?? { somme: 0, nombre: 0 }) }))
        .sort((x, y) => y.somme - x.somme);
    if (!lignes.length) {
        liste.append(element("li", "vide", "Aucun bénéficiaire"));
        return;
    }
    const max = Math.max(1, ...lignes.map(l => l.somme));
    for (const l of lignes) {
        const li = element("li");
        li.dataset.id = l.b.id;
        li.style.setProperty("--couleur", l.b.couleur);
        const bouton = element("button", "ligne-repartition");
        bouton.setAttribute("aria-label", `Détail des ventes de ${l.b.nom}`);
        bouton.addEventListener("click", () => ouvrirDetail(l.b.id));
        bouton.append(
            element("span", "nom" + (l.b.retire ? " retire" : ""), l.b.nom + (l.b.retire ? " (retiré)" : "")),
            element("span", "nombre", `${l.nombre} vente${l.nombre > 1 ? "s" : ""}`),
            element("span", "somme", formater(l.somme)),
        );
        const jauge = element("div", "jauge");
        const barre = element("span");
        barre.style.width = `${(l.somme / max) * 100}%`;
        jauge.append(barre);
        bouton.append(jauge);
        li.append(bouton);
        liste.append(li);
    }
}

// options.date : date + heure ; options.sansNom : moyen seul (fenêtre de détail).
function ligneVente(v, options = {}) {
    const b = beneficiaire(v.b);
    const li = element("li", "vente" + (v.s ? " supprimee" : ""));
    li.style.setProperty("--couleur", b.couleur);
    const nom = element("span", "vente-nom", options.sansNom ? "" : b.nom + " ");
    const etiquette = v.s ? ` · supprimée le ${horodatage(v.s)}` : v.h?.length ? " · modifiée" : "";
    nom.append(element("small", "", nomMoyen(v.p) + etiquette));
    const modifier = element("button", "supprimer", v.s ? "ⓘ" : "✎");
    modifier.setAttribute("aria-label", `${v.s ? "Historique" : "Modifier"} de la vente de ${formater(v.m)} pour ${b.nom}`);
    modifier.addEventListener("click", () => ouvrirModification(v.id));
    const supprimer = element("button", "supprimer", v.s ? "↺" : "✕");
    supprimer.setAttribute("aria-label", `${v.s ? "Restaurer" : "Supprimer"} la vente de ${formater(v.m)} pour ${b.nom}`);
    supprimer.addEventListener("click", () => (v.s ? restaurerVente(v.id) : supprimerVente(v.id)));
    if (options.cocher) {
        const coche = element("input", "coche");
        coche.type = "checkbox";
        coche.checked = cochees.has(v.id);
        coche.setAttribute("aria-label", `Additionner la vente de ${formater(v.m)} pour ${b.nom}`);
        coche.addEventListener("change", () => {
            if (coche.checked) cochees.add(v.id);
            else cochees.delete(v.id);
            li.classList.toggle("cochee", coche.checked);
            afficherSommeCochees();
        });
        li.classList.add("cochable");
        li.classList.toggle("cochee", coche.checked);
        li.append(coche);
    }
    li.append(element("span", "vente-heure", options.date ? horodatage(v.t) : heure(v.t)), nom, element("strong", "chiffres", formater(v.m)), modifier, supprimer);
    return li;
}

// Ventes cochées dans « Dernières ventes » : leur somme est le montant à encaisser en une fois
// (ex. un client achète sur 3 stands et paie une seule fois par CB). Non enregistré.
const cochees = new Set();

function afficherDernieres() {
    const liste = $("dernieres-ventes");
    liste.replaceChildren();
    const dernieres = actives().slice(-30).reverse();
    for (const id of cochees) if (!dernieres.some(v => v.id === id)) cochees.delete(id); // supprimée ou trop ancienne
    if (!dernieres.length) liste.append(element("li", "vide", "Aucune vente pour l'instant"));
    for (const v of dernieres) liste.append(ligneVente(v, { cocher: true }));
    afficherSommeCochees();
}

function afficherSommeCochees() {
    // Bandeau toujours présent (hauteur fixe) : cocher une case ne décale pas la liste.
    const ventes = actives().filter(v => cochees.has(v.id));
    $("somme-cochees").classList.toggle("vide", !ventes.length);
    $("somme-vider").style.visibility = ventes.length ? "" : "hidden";
    if (!ventes.length) {
        $("somme-nombre").textContent = "☑ Cochez des ventes pour les additionner";
        $("somme-total").textContent = "";
        return;
    }
    const n = ventes.length;
    const moyens = [...new Set(ventes.map(v => nomMoyen(v.p)))].join(" + ");
    $("somme-nombre").textContent = `${n} vente${n > 1 ? "s" : ""} cochée${n > 1 ? "s" : ""} · ${moyens}`;
    $("somme-total").textContent = formater(ventes.reduce((somme, v) => somme + v.m, 0));
}

let detailId = null;

function ouvrirDetail(id) {
    detailId = id;
    afficherDetail();
    $("dialog-detail").showModal();
}

function afficherDetail() {
    const b = beneficiaire(detailId);
    const ventes = actives().filter(v => v.b === detailId);
    const t = totaux(ventes);
    $("dialog-detail").style.setProperty("--couleur", b.couleur);
    $("detail-nom").textContent = b.nom + (b.retire ? " (retiré)" : "");
    $("detail-total").textContent = formater(t.total);
    const resume = [`${ventes.length} vente${ventes.length > 1 ? "s" : ""}`];
    for (const m of MOYENS) if (t.parMoyen.get(m.id)) resume.push(`${m.nom} ${formater(t.parMoyen.get(m.id))}`);
    if (ventes.length) resume.push(`du ${horodatage(ventes[0].t)} au ${horodatage(ventes.at(-1).t)}`);
    $("detail-resume").textContent = resume.join(" · ");

    const liste = $("detail-ventes");
    liste.replaceChildren();
    if (!ventes.length) liste.append(element("li", "vide", "Aucune vente"));
    for (const v of [...ventes].reverse()) liste.append(ligneVente(v, { date: true, sansNom: true }));
}

function afficherJournal() {
    const filtre = $("filtre");
    const valeur = filtre.value;
    filtre.replaceChildren(new Option("Tous les bénéficiaires", ""));
    for (const b of etat.beneficiaires) filtre.append(new Option(b.nom + (b.retire ? " (retiré)" : ""), b.id));
    filtre.value = etat.beneficiaires.some(b => b.id === valeur) ? valeur : "";

    const avecSupprimees = $("voir-supprimees").checked;
    const nbSupprimees = etat.ventes.length - actives().length;
    $("libelle-supprimees").textContent = `Afficher les ventes supprimées (${nbSupprimees})`;
    const ventes = (avecSupprimees ? etat.ventes : actives()).filter(v => !filtre.value || v.b === filtre.value);
    const zone = $("journal");
    zone.replaceChildren();
    if (!ventes.length) {
        zone.append(element("p", "vide", "Aucune vente"));
        return;
    }
    // Regroupement par jour, du plus récent au plus ancien.
    const jours = new Map();
    for (const v of [...ventes].reverse()) {
        const cle = v.t.slice(0, 10);
        if (!jours.has(cle)) jours.set(cle, []);
        jours.get(cle).push(v);
    }
    for (const liste of jours.values()) {
        const titre = element("div", "journal-titre");
        titre.append(element("span", "", jour(liste[0].t)), element("span", "chiffres", `${actives(liste).length} · ${formater(totaux(liste).total)}`));
        const ul = element("ul", "journal-jour liste-ventes");
        for (const v of liste) ul.append(ligneVente(v));
        zone.append(titre, ul);
    }
}

function afficherReglages() {
    const champNom = $("nom-evenement");
    if (document.activeElement !== champNom) champNom.value = etat.evenement;

    const liste = $("liste-beneficiaires");
    liste.replaceChildren();
    for (const b of etat.beneficiaires) {
        const li = element("li", b.retire ? "retire" : "");
        const couleur = element("button", "pastille-couleur");
        couleur.style.setProperty("--couleur", b.couleur);
        couleur.setAttribute("aria-label", `Changer la couleur de ${b.nom}`);
        couleur.addEventListener("click", () => {
            b.couleur = COULEURS[(COULEURS.indexOf(b.couleur) + 1) % COULEURS.length];
            sauvegarder();
        });

        const champ = element("input", "champ");
        champ.value = b.nom;
        champ.maxLength = 40;
        champ.setAttribute("aria-label", "Nom du bénéficiaire");
        champ.addEventListener("change", () => {
            const nom = champ.value.trim();
            if (!nom || nomPris(nom, b.id)) {
                toast(nom ? "Ce nom existe déjà" : "Le nom ne peut pas être vide");
                champ.value = b.nom;
                return;
            }
            b.nom = nom;
            sauvegarder();
        });

        const nombre = etat.ventes.filter(v => v.b === b.id).length; // supprimées comprises
        const action = element("button", "bouton " + (b.retire ? "vert" : "sombre"), b.retire ? "Remettre" : "Retirer");
        action.addEventListener("click", () => retirerBeneficiaire(b, nombre));
        li.append(couleur, champ, action);
        liste.append(li);
    }
    if (!etat.beneficiaires.length) liste.append(element("li", "vide", "Aucun bénéficiaire"));

    afficherAuto();
    afficherInfoStockage();
    let corbeille = false;
    try { corbeille = Boolean(localStorage.getItem(CLE_CORBEILLE)); } catch { /* rien */ }
    $("restaurer-corbeille").hidden = !corbeille;
}

async function afficherInfoStockage() {
    const info = $("info-stockage");
    const morceaux = [];
    morceaux.push(etat.derniereSauvegarde
        ? `Dernière sauvegarde : ${jour(etat.derniereSauvegarde)} à ${heure(etat.derniereSauvegarde)}.`
        : "Aucune sauvegarde téléchargée pour l'instant.");
    if (navigator.storage?.persisted) {
        const persistant = await navigator.storage.persisted();
        morceaux.push(persistant
            ? "Stockage protégé : le navigateur ne l'effacera pas de lui-même."
            : "Stockage non protégé : installez l'application (écran d'accueil) pour le protéger.");
    }
    info.textContent = morceaux.join(" ");
}

/* ---------- Actions ---------- */

function taper(touche) {
    if (touche === "effacer") saisie = saisie.slice(0, -1);
    else if (touche === "vider") saisie = "";
    else if (touche === "valider") return enregistrerVente();
    else if (/^\d+$/.test(touche)) {
        const suite = (saisie + touche).replace(/^0+/, "");
        if (suite.length <= MAX_CHIFFRES) saisie = suite;
    }
    afficherEcran();
}

function enregistrerVente() {
    const montant = Number(saisie);
    if (!selection || !montant) return;
    const vente = { id: nouvelId(), t: new Date().toISOString(), b: selection, m: montant, p: moyen };
    etat.ventes.push(vente);
    etat.ventesDepuisSauvegarde += 1;
    saisie = "";
    sauvegarder();
    if (etat.ventes.length === 1) demanderPersistance();

    const ligne = document.querySelector(`#liste-repartition li[data-id="${CSS.escape(vente.b)}"]`);
    ligne?.classList.add("flash");
    toast(`${formater(montant)} → ${beneficiaire(vente.b).nom}`, "Annuler", () => {
        marquerSupprimee(vente);
        sauvegarder();
        toast("Vente annulée (visible dans le Journal)");
    });
}

async function supprimerVente(id) {
    const v = etat.ventes.find(x => x.id === id);
    if (!v) return;
    const ok = await confirmer("Supprimer la vente", `${formater(v.m)} pour ${beneficiaire(v.b).nom} (${heure(v.t)}, ${nomMoyen(v.p)}) ?`);
    if (!ok) return;
    marquerSupprimee(v);
    sauvegarder();
    toast("Vente supprimée (visible dans le Journal)", "Annuler", () => restaurerVente(id));
}

// Suppression historisée : la vente reste dans les données avec v.s = date de suppression.
function marquerSupprimee(v) {
    const maintenant = new Date().toISOString();
    v.h = [...(v.h ?? []), { t: maintenant, m: v.m, b: v.b, p: v.p, type: "suppression" }];
    v.s = maintenant;
    etat.ventesDepuisSauvegarde += 1;
}

function restaurerVente(id) {
    const v = etat.ventes.find(x => x.id === id);
    if (!v?.s) return;
    v.h = [...(v.h ?? []), { t: new Date().toISOString(), m: v.m, b: v.b, p: v.p, type: "restauration" }];
    delete v.s;
    etat.ventesDepuisSauvegarde += 1;
    sauvegarder();
    toast(`Vente restaurée : ${formater(v.m)} → ${beneficiaire(v.b).nom}`);
}

/* ---------- Modification d'une vente ---------- */
// Chaque modification ajoute dans v.h les valeurs d'AVANT : { t: date du changement, m, b, p }.

let modif = null; // { id, saisie, b, p }

function ouvrirModification(id) {
    const v = etat.ventes.find(x => x.id === id);
    if (!v) return;
    modif = { id, saisie: String(v.m), b: v.b, p: v.p };
    afficherModification();
    $("dialog-modifier").showModal();
}

function afficherModification() {
    const v = etat.ventes.find(x => x.id === modif?.id);
    if (!v) return $("dialog-modifier").close();
    $("modif-titre").textContent = v.s ? "Vente supprimée" : "Modifier la vente";
    $("modif-date").textContent = `Vente du ${horodatage(v.t)}` + (v.s ? ` · supprimée le ${horodatage(v.s)}` : "");
    for (const el of document.querySelectorAll("#dialog-modifier .edition")) el.hidden = Boolean(v.s);
    $("modif-restaurer").hidden = !v.s;
    $("modif-montant").textContent = formater(Number(modif.saisie || 0));

    const choix = $("modif-beneficiaire");
    choix.replaceChildren();
    for (const b of etat.beneficiaires) {
        if (b.retire && b.id !== modif.b) continue;
        choix.append(new Option(b.nom + (b.retire ? " (retiré)" : ""), b.id));
    }
    choix.value = modif.b;

    const moyens = $("modif-moyens");
    moyens.replaceChildren();
    for (const m of MOYENS) {
        const bouton = element("button", m.id === modif.p ? "actif" : "", m.nom);
        bouton.type = "button";
        bouton.setAttribute("aria-pressed", m.id === modif.p);
        bouton.addEventListener("click", () => { modif.p = m.id; afficherModification(); });
        moyens.append(bouton);
    }

    const change = Number(modif.saisie) !== v.m || modif.b !== v.b || modif.p !== v.p;
    $("modif-enregistrer").disabled = !change || !Number(modif.saisie);

    const historique = $("modif-historique");
    historique.replaceChildren();
    $("modif-titre-historique").hidden = !v.h?.length;
    // Du plus récent au plus ancien : chaque ligne dit « avant → après », ou supprimée / restaurée.
    const etats = [...(v.h ?? []), { m: v.m, b: v.b, p: v.p }];
    for (let i = etats.length - 1; i > 0; i--) {
        const avant = etats[i - 1];
        const apres = etats[i];
        if (avant.type) {
            const li = element("li", "evenement-" + avant.type);
            const texte = avant.type === "suppression" ? `Supprimée (${formater(avant.m)})` : "Restaurée";
            li.append(element("span", "vente-heure", horodatage(avant.t)), element("span", "", texte));
            historique.append(li);
            continue;
        }
        const changements = [];
        if (avant.m !== apres.m) changements.push(`${formater(avant.m)} → ${formater(apres.m)}`);
        if (avant.b !== apres.b) changements.push(`${beneficiaire(avant.b).nom} → ${beneficiaire(apres.b).nom}`);
        if (avant.p !== apres.p) changements.push(`${nomMoyen(avant.p)} → ${nomMoyen(apres.p)}`);
        const li = element("li");
        li.append(element("span", "vente-heure", horodatage(avant.t)), element("span", "", changements.join(" · ")));
        historique.append(li);
    }
}

function taperModification(touche) {
    if (touche === "effacer") modif.saisie = modif.saisie.slice(0, -1);
    else if (touche === "vider") modif.saisie = "";
    else if (/^\d+$/.test(touche)) {
        const suite = (modif.saisie + touche).replace(/^0+/, "");
        if (suite.length <= MAX_CHIFFRES) modif.saisie = suite;
    }
    afficherModification();
}

function enregistrerModification() {
    const v = etat.ventes.find(x => x.id === modif?.id);
    const montant = Number(modif?.saisie);
    if (!v || v.s || !montant) return;
    if (montant === v.m && modif.b === v.b && modif.p === v.p) return;
    v.h = [...(v.h ?? []), { t: new Date().toISOString(), m: v.m, b: v.b, p: v.p }];
    v.m = montant;
    v.b = modif.b;
    v.p = modif.p;
    etat.ventesDepuisSauvegarde += 1;
    $("dialog-modifier").close();
    sauvegarder();
    toast(`Vente modifiée : ${formater(montant)} → ${beneficiaire(v.b).nom}`);
}

function nomPris(nom, sauf) {
    return etat.beneficiaires.some(b => b.id !== sauf && b.nom.toLocaleLowerCase("fr") === nom.toLocaleLowerCase("fr"));
}

function ajouterBeneficiaire(nom) {
    nom = nom.trim();
    if (!nom) return;
    if (nomPris(nom)) return toast("Ce nom existe déjà");
    const couleur = COULEURS[etat.beneficiaires.length % COULEURS.length];
    const b = { id: nouvelId(), nom, couleur, retire: false };
    etat.beneficiaires.push(b);
    selection ??= b.id;
    sauvegarder();
}

async function retirerBeneficiaire(b, nombre) {
    if (b.retire) {
        b.retire = false;
    } else if (nombre === 0) {
        const ok = await confirmer("Supprimer le bénéficiaire", `Supprimer « ${b.nom} » ? Il n'a aucune vente.`);
        if (!ok) return;
        etat.beneficiaires = etat.beneficiaires.filter(x => x.id !== b.id);
    } else {
        const ok = await confirmer("Retirer le bénéficiaire", `« ${b.nom} » disparaît du pavé. Ses ${nombre} ventes restent comptées dans la répartition.`);
        if (!ok) return;
        b.retire = true;
    }
    if (selection === b.id) selection = etat.beneficiaires.find(x => !x.retire)?.id ?? null;
    sauvegarder();
}

/* ---------- Fichiers ---------- */

function nomFichier(extension, suffixe = "") {
    const slug = etat.evenement.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "vente";
    const date = new Date().toISOString().slice(0, 16).replace("T", "_").replace(":", "h");
    return `${slug}${suffixe}_${date}.${extension}`;
}

/* Fichier .json : noms de champs lisibles (version 2).
   Le stockage interne du navigateur reste au format compact (version 1). */

function contenuSauvegarde() {
    const historique = h => ({
        date: h.t,
        montantCentimes: h.m,
        beneficiaire: beneficiaire(h.b).nom,
        beneficiaireId: h.b,
        moyenDePaiement: nomMoyen(h.p),
        type: h.type, // « suppression », « restauration », ou absent pour une modification
    });
    return JSON.stringify({
        application: "Répartition des ventes",
        version: 2,
        nomDeLaVente: etat.evenement,
        exporteeLe: new Date().toISOString(),
        derniereSauvegarde: etat.derniereSauvegarde,
        ventesDepuisSauvegarde: etat.ventesDepuisSauvegarde,
        beneficiaires: etat.beneficiaires.map(b => ({ id: b.id, nom: b.nom, couleur: b.couleur, retire: b.retire })),
        ventes: etat.ventes.map(v => ({
            id: v.id,
            date: v.t,
            dateLisible: new Date(v.t).toLocaleString("fr-FR"),
            beneficiaire: beneficiaire(v.b).nom,
            beneficiaireId: v.b,
            montant: v.m / 100,
            montantCentimes: v.m,
            moyenDePaiement: nomMoyen(v.p),
            supprimeeLe: v.s,
            historique: v.h?.length ? v.h.map(historique) : undefined,
        })),
    }, null, 2);
}

// Fichier version 2 (lisible) vers le format interne. Un fichier version 1 passe tel quel.
function versInterne(d) {
    if (d?.version !== 2) return d;
    const moyen = p => MOYENS.find(m => m.nom === p || m.id === p)?.id ?? "autre";
    const historique = h => ({ t: h.date, m: h.montantCentimes, b: h.beneficiaireId, p: moyen(h.moyenDePaiement), ...(h.type && { type: h.type }) });
    return {
        version: 1,
        evenement: d.nomDeLaVente || "Vente",
        beneficiaires: d.beneficiaires,
        derniereSauvegarde: d.derniereSauvegarde ?? null,
        ventesDepuisSauvegarde: d.ventesDepuisSauvegarde ?? 0,
        ventes: Array.isArray(d.ventes) ? d.ventes.map(v => ({
            id: v.id,
            t: v.date,
            b: v.beneficiaireId,
            m: v.montantCentimes,
            p: moyen(v.moyenDePaiement),
            ...(v.supprimeeLe && { s: v.supprimeeLe }),
            ...(v.historique?.length && { h: v.historique.map(historique) }),
        })) : null,
    };
}

function fichierSauvegarde() {
    return new File([contenuSauvegarde()], nomFichier("json"), { type: "application/json" });
}

function telecharger(fichier) {
    const url = URL.createObjectURL(fichier);
    const a = element("a");
    a.href = url;
    a.download = fichier.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function noterSauvegarde() {
    etat.derniereSauvegarde = new Date().toISOString();
    etat.ventesDepuisSauvegarde = 0;
    sauvegarder();
}

function exporterJSON() {
    telecharger(fichierSauvegarde());
    noterSauvegarde();
    toast("Sauvegarde téléchargée");
}

async function partagerJSON() {
    const fichier = fichierSauvegarde();
    try {
        await navigator.share({ files: [fichier], title: `Sauvegarde ${etat.evenement}` });
        noterSauvegarde();
    } catch (e) {
        if (e.name !== "AbortError") toast("Partage impossible");
    }
}

async function restaurerJSON(fichier) {
    let donnees = null;
    try { donnees = valider(versInterne(JSON.parse(await fichier.text()))); } catch { /* invalide */ }
    if (!donnees) return toast("Fichier de sauvegarde invalide");
    delete donnees.exporteLe;
    const ok = await confirmer("Restaurer la sauvegarde",
        `Remplacer les données actuelles (${etat.ventes.length} ventes) par celles du fichier (${donnees.ventes.length} ventes, ${formater(totaux(donnees.ventes).total)}) ?`);
    if (!ok) return;
    etat = donnees;
    selection = etat.beneficiaires.find(b => !b.retire)?.id ?? null;
    sauvegarder();
    toast("Sauvegarde restaurée");
}

/* ---------- Import de ventes (ajoutées aux ventes actuelles) ---------- */

// Repère une vente déjà présente : même seconde, même bénéficiaire, même montant, même moyen.
const cleVente = (t, b, m, p) => `${Math.floor(new Date(t).getTime() / 1000)}|${b}|${m}|${p}`;

// Retire le ' que l'export ajoute devant les textes commençant par = + - @.
const nettoyerCSV = texte => String(texte ?? "").trim().replace(/^'(?=[=+\-@\t\r])/, "");

// Découpe un CSV à « ; » avec guillemets doublés (même format que notre export).
function lignesCSV(texte) {
    const lignes = [];
    let ligne = [];
    let champ = "";
    let guillemets = false;
    for (let i = 0; i < texte.length; i++) {
        const c = texte[i];
        if (guillemets) {
            if (c === '"' && texte[i + 1] === '"') { champ += '"'; i++; }
            else if (c === '"') guillemets = false;
            else champ += c;
        } else if (c === '"') {
            guillemets = true;
        } else if (c === ";") {
            ligne.push(champ);
            champ = "";
        } else if (c === "\n" || c === "\r") {
            if (c === "\r" && texte[i + 1] === "\n") i++;
            ligne.push(champ);
            lignes.push(ligne);
            ligne = [];
            champ = "";
        } else {
            champ += c;
        }
    }
    ligne.push(champ);
    lignes.push(ligne);
    return lignes.filter(l => l.some(c => c.trim() !== ""));
}

// Date « 11/12/2026 » et heure « 11:42:03 » (format français de l'export) vers ISO.
function dateDepuisCSV(date, heure = "") {
    const d = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!d) return null;
    const h = heure.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    const dt = new Date(+d[3], +d[2] - 1, +d[1], h ? +h[1] : 0, h ? +h[2] : 0, h?.[3] ? +h[3] : 0);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

const centimesDepuisCSV = texte => Math.round(Number(texte.replace(/\s/g, "").replace(",", ".")) * 100);

// Sauvegarde .json : on prend les ventes actives, avec le nom de leur bénéficiaire.
function ventesDepuisJSON(texte) {
    const donnees = valider(versInterne(JSON.parse(texte)));
    if (!donnees) return null;
    const noms = new Map(donnees.beneficiaires.map(b => [b.id, b.nom]));
    const ventes = [];
    let ignorees = 0;
    for (const v of donnees.ventes) {
        if (v.s || Number.isNaN(Date.parse(v.t)) || !(v.m > 0)) { ignorees++; continue; }
        const p = MOYENS.some(m => m.id === v.p) ? v.p : "autre";
        ventes.push({ t: v.t, m: v.m, p, nom: noms.get(v.b) ?? "Inconnu" });
    }
    return { ventes, ignorees };
}

// Détail .csv exporté : une ligne par vente. Les lignes supprimées (montant vide) sont ignorées.
function ventesDepuisCSV(texte) {
    const [entete = [], ...corps] = lignesCSV(texte);
    const colonne = nom => entete.findIndex(c => c.trim().toLowerCase() === nom.toLowerCase());
    const [iDate, iHeure, iNom, iMoyen, iMontant] = ["Date", "Heure", "Bénéficiaire", "Moyen", "Montant"].map(colonne);
    if ([iDate, iNom, iMoyen, iMontant].some(i => i < 0)) return null;
    const ventes = [];
    let ignorees = 0;
    for (const l of corps) {
        const t = dateDepuisCSV(nettoyerCSV(l[iDate]), nettoyerCSV(l[iHeure]));
        const m = centimesDepuisCSV(nettoyerCSV(l[iMontant]));
        const nom = nettoyerCSV(l[iNom]);
        if (!t || !(m > 0) || !nom) { ignorees++; continue; }
        const moyen = nettoyerCSV(l[iMoyen]).toLowerCase();
        const p = MOYENS.find(x => x.nom.toLowerCase() === moyen)?.id ?? "autre";
        ventes.push({ t, m, p, nom });
    }
    return { ventes, ignorees };
}

async function importerVentes(fichier) {
    let lues = null;
    try {
        const texte = (await fichier.text()).replace(/^﻿/, "");
        lues = texte.trimStart().startsWith("{") ? ventesDepuisJSON(texte) : ventesDepuisCSV(texte);
    } catch {
        lues = null;
    }
    if (!lues) return toast("Fichier non reconnu : sauvegarde .json ou détail .csv attendu");

    // Doublons repérés sur toutes les ventes déjà présentes, supprimées comprises.
    const dejaLa = new Set(etat.ventes.map(v => cleVente(v.t, v.b, v.m, v.p)));
    const parNom = new Map(etat.beneficiaires.map(b => [b.nom.toLocaleLowerCase("fr"), b.id]));
    const nouveaux = []; // bénéficiaires absents : créés seulement s'ils ont au moins une vente
    const aAjouter = [];
    let doublons = 0;
    for (const v of lues.ventes) {
        const cle = v.nom.toLocaleLowerCase("fr");
        if (!parNom.has(cle)) {
            const id = nouvelId();
            parNom.set(cle, id);
            nouveaux.push({ id, nom: v.nom });
        }
        const b = parNom.get(cle);
        const empreinte = cleVente(v.t, b, v.m, v.p);
        if (dejaLa.has(empreinte)) { doublons++; continue; }
        dejaLa.add(empreinte);
        aAjouter.push({ id: nouvelId(), t: v.t, b, m: v.m, p: v.p });
    }

    const s = n => (n > 1 ? "s" : "");
    if (!aAjouter.length) return toast(`Rien à ajouter : ${doublons} vente${s(doublons)} déjà présente${s(doublons)}`);

    const total = aAjouter.reduce((somme, v) => somme + v.m, 0);
    const lignes = [`${aAjouter.length} vente${s(aAjouter.length)} pour ${formater(total)} seront ajoutées.`];
    if (nouveaux.length) lignes.push(`Bénéficiaires créés : ${nouveaux.map(b => b.nom).join(", ")}.`);
    if (doublons) lignes.push(`${doublons} vente${s(doublons)} déjà présente${s(doublons)} sera${s(doublons) ? "ont" : ""} ignorée${s(doublons)}.`);
    if (lues.ignorees) lignes.push(`${lues.ignorees} ligne${s(lues.ignorees)} supprimée${s(lues.ignorees)} ou illisible${s(lues.ignorees)} sera${s(lues.ignorees) ? "ont" : ""} ignorée${s(lues.ignorees)}.`);
    lignes.push("Vos ventes actuelles sont conservées.");
    const ok = await confirmer("Importer des ventes", lignes.join(" "));
    if (!ok) return;

    etat.beneficiaires.push(...nouveaux.map((b, i) => ({
        id: b.id,
        nom: b.nom,
        couleur: COULEURS[(etat.beneficiaires.length + i) % COULEURS.length],
        retire: false,
    })));
    etat.ventes.push(...aAjouter);
    etat.ventes.sort((x, y) => (x.t < y.t ? -1 : x.t > y.t ? 1 : 0)); // le journal suppose l'ordre chronologique
    etat.ventesDepuisSauvegarde += aAjouter.length;
    selection ??= etat.beneficiaires.find(b => !b.retire)?.id ?? null;
    sauvegarder();
    toast(`${aAjouter.length} vente${s(aAjouter.length)} importée${s(aAjouter.length)}`);
}

// Cellule CSV : guillemets doublés, et pas de formule Excel involontaire (=, +, -, @).
function cellule(texte) {
    let s = String(texte);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
}
const montantCSV = centimes => (centimes / 100).toFixed(2).replace(".", ",");

function telechargerCSV(lignes, suffixe) {
    const contenu = "﻿" + lignes.map(l => l.join(";")).join("\r\n") + "\r\n";
    telecharger(new File([contenu], nomFichier("csv", suffixe), { type: "text/csv;charset=utf-8" }));
}

function exporterCSV() {
    if (!etat.ventes.length) return toast("Aucune vente à exporter");
    const lignes = [["Date", "Heure", "Bénéficiaire", "Moyen", "Montant", "Modifications", "Montant initial", "Supprimée le"].map(cellule)];
    for (const v of etat.ventes) {
        const d = new Date(v.t);
        lignes.push([
            d.toLocaleDateString("fr-FR"),
            d.toLocaleTimeString("fr-FR"),
            cellule(beneficiaire(v.b).nom),
            cellule(nomMoyen(v.p)),
            v.s ? "" : montantCSV(v.m), // vide si supprimée : la somme de la colonne reste juste
            v.h?.filter(h => !h.type).length ?? 0,
            v.h?.length ? montantCSV(v.h[0].m) : "",
            v.s ? new Date(v.s).toLocaleString("fr-FR") : "",
        ]);
    }
    telechargerCSV(lignes, "_detail");
}

function exporterRecap() {
    if (!etat.ventes.length) return toast("Aucune vente à exporter");
    const t = totaux();
    const entete = ["Bénéficiaire", "Nombre", ...MOYENS.map(m => m.nom), "Total"];
    const lignes = [entete.map(cellule)];
    for (const b of etat.beneficiaires) {
        const ventes = actives().filter(v => v.b === b.id);
        if (!ventes.length) continue;
        const tb = totaux(ventes);
        lignes.push([cellule(b.nom), ventes.length, ...MOYENS.map(m => montantCSV(tb.parMoyen.get(m.id) ?? 0)), montantCSV(tb.total)]);
    }
    lignes.push([cellule("TOTAL"), actives().length, ...MOYENS.map(m => montantCSV(t.parMoyen.get(m.id) ?? 0)), montantCSV(t.total)]);
    telechargerCSV(lignes, "_recap");
}

/* ---------- Réinitialisation ---------- */

function phraseControle() {
    return `effacer ${etat.evenement.trim() || "vente"}`;
}

function ouvrirReinitialisation() {
    if (!etat.ventes.length) return toast("Aucune vente à effacer");
    const n = actives().length;
    $("reinit-nombre").textContent = `${n} vente${n > 1 ? "s" : ""}`;
    $("reinit-total").textContent = formater(totaux().total);
    $("reinit-phrase").textContent = phraseControle();
    $("reinit-saisie").value = "";
    $("reinit-oui").disabled = true;
    $("dialog-reinitialiser").showModal();
}

function reinitialiser() {
    // 1. Sauvegarde téléchargée, 2. copie locale dans la corbeille, 3. effacement.
    telecharger(fichierSauvegarde());
    try { localStorage.setItem(CLE_CORBEILLE, JSON.stringify(etat)); } catch { /* rien */ }
    etat.ventes = [];
    etat.derniereSauvegarde = new Date().toISOString();
    etat.ventesDepuisSauvegarde = 0;
    saisie = "";
    sauvegarder();
    toast("Ventes effacées (sauvegarde téléchargée)");
}

async function restaurerCorbeille() {
    const ancien = lire(CLE_CORBEILLE);
    if (!ancien) return toast("Rien à récupérer");
    const ok = await confirmer("Récupérer la vente effacée",
        `Remplacer les données actuelles (${etat.ventes.length} ventes) par la vente effacée (${ancien.ventes.length} ventes, ${formater(totaux(ancien.ventes).total)}) ?`);
    if (!ok) return;
    etat = ancien;
    etat.ventesDepuisSauvegarde = etat.ventes.length;
    try { localStorage.removeItem(CLE_CORBEILLE); } catch { /* rien */ }
    sauvegarder();
    toast("Vente récupérée");
}

/* ---------- Fenêtres et messages ---------- */

function confirmer(titre, texte) {
    const dialog = $("dialog-confirmer");
    $("confirmer-titre").textContent = titre;
    $("confirmer-texte").textContent = texte;
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise(resolve => {
        dialog.addEventListener("close", () => resolve(dialog.returnValue === "oui"), { once: true });
    });
}

let minuterieToast;
function toast(texte, libelleAction, action) {
    const t = $("toast");
    const bouton = $("toast-action");
    $("toast-texte").textContent = texte;
    bouton.hidden = !action;
    bouton.textContent = libelleAction ?? "";
    bouton.onclick = action ? () => { t.classList.remove("visible"); action(); } : null;
    t.classList.add("visible");
    clearTimeout(minuterieToast);
    minuterieToast = setTimeout(() => t.classList.remove("visible"), action ? 5000 : 2500);
}

function changerPage(nouvelle) {
    page = nouvelle;
    for (const nom of ["saisie", "journal", "reglages"]) $(`page-${nom}`).hidden = nom !== page;
    for (const o of document.querySelectorAll(".onglet")) o.classList.toggle("actif", o.dataset.page === page);
    document.querySelector("main").scrollTop = 0;
    afficher();
}

/* ---------- Événements ---------- */

document.querySelector(".pave").addEventListener("click", e => {
    const touche = e.target.closest("[data-touche]")?.dataset.touche;
    if (touche) taper(touche);
});

document.addEventListener("keydown", e => {
    if ($("dialog-modifier").open && !$("dialog-confirmer").open) {
        if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("select")) return;
        if (/^\d$/.test(e.key)) taperModification(e.key);
        else if (e.key === "Backspace") taperModification("effacer");
        else if (e.key === "Delete") taperModification("vider");
        else if (e.key === "Enter") enregistrerModification();
        else return;
        e.preventDefault();
        return;
    }
    if (page !== "saisie" || document.querySelector("dialog[open]") || e.target.closest?.("input:not([type=checkbox]), select, textarea")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^\d$/.test(e.key)) taper(e.key);
    else if (e.key === "Backspace") taper("effacer");
    else if (e.key === "Escape" || e.key === "Delete") taper("vider");
    else if (e.key === "Enter") taper("valider");
    else return;
    e.preventDefault();
});

for (const o of document.querySelectorAll(".onglet")) o.addEventListener("click", () => changerPage(o.dataset.page));

$("etat-sauvegarde").addEventListener("click", () => (auto.etat === "pause" ? reactiverAuto() : exporterJSON()));
$("modif-pave").addEventListener("click", e => {
    const touche = e.target.closest("[data-touche]")?.dataset.touche;
    if (touche) taperModification(touche);
});
$("modif-beneficiaire").addEventListener("change", e => { modif.b = e.target.value; afficherModification(); });
$("modif-enregistrer").addEventListener("click", enregistrerModification);
$("modif-restaurer").addEventListener("click", () => restaurerVente(modif.id));
$("voir-supprimees").addEventListener("change", afficherJournal);
$("filtre").addEventListener("change", afficherJournal);

$("nom-evenement").addEventListener("change", e => {
    etat.evenement = e.target.value.trim() || "Vente";
    sauvegarder();
});

$("form-beneficiaire").addEventListener("submit", e => {
    e.preventDefault();
    ajouterBeneficiaire($("nouveau-beneficiaire").value);
    $("nouveau-beneficiaire").value = "";
});

$("exporter-json").addEventListener("click", exporterJSON);
$("partager-json").addEventListener("click", partagerJSON);
$("partager-json").hidden = !navigator.canShare?.({ files: [new File(["{}"], "test.json", { type: "application/json" })] });
$("restaurer-json").addEventListener("click", () => $("fichier-restaurer").click());
$("fichier-restaurer").addEventListener("change", e => {
    const fichier = e.target.files[0];
    e.target.value = "";
    if (fichier) restaurerJSON(fichier);
});
$("importer-ventes").addEventListener("click", () => $("fichier-importer").click());
$("fichier-importer").addEventListener("change", e => {
    const fichier = e.target.files[0];
    e.target.value = "";
    if (fichier) importerVentes(fichier);
});
$("revoir-guide").addEventListener("click", ouvrirBienvenue);
$("somme-vider").addEventListener("click", () => { cochees.clear(); afficherDernieres(); });
$("auto-choisir").addEventListener("click", choisirFichierAuto);
$("auto-reactiver").addEventListener("click", reactiverAuto);
$("auto-arreter").addEventListener("click", arreterAuto);
$("exporter-csv").addEventListener("click", exporterCSV);
$("exporter-recap").addEventListener("click", exporterRecap);
$("restaurer-corbeille").addEventListener("click", restaurerCorbeille);

$("reinitialiser").addEventListener("click", ouvrirReinitialisation);
$("reinit-saisie").addEventListener("input", e => {
    $("reinit-oui").disabled = e.target.value !== phraseControle();
});
$("reinit-saisie").addEventListener("paste", e => e.preventDefault()); // il faut vraiment taper la phrase
$("dialog-reinitialiser").addEventListener("close", e => {
    if (e.target.returnValue === "oui" && $("reinit-saisie").value === phraseControle()) reinitialiser();
});

// Rappel avant de quitter si des ventes ne sont pas sauvegardées dans un fichier.
window.addEventListener("beforeunload", e => {
    if (etat.ventesDepuisSauvegarde >= RAPPEL_SAUVEGARDE) e.preventDefault();
});

/* ---------- Sauvegarde automatique dans un fichier ---------- */
// L'utilisateur choisit une fois un fichier .json ; l'application le réécrit après chaque changement.
// Le lien vers le fichier est gardé dans IndexedDB. Après un redémarrage du navigateur,
// celui-ci peut redemander l'autorisation : la sauvegarde passe alors « en pause ».

function base(mode, action) {
    return new Promise((resolve, reject) => {
        const ouverture = indexedDB.open("repartition", 1);
        ouverture.onupgradeneeded = () => ouverture.result.createObjectStore("kv");
        ouverture.onerror = () => reject(ouverture.error);
        ouverture.onsuccess = () => {
            const db = ouverture.result;
            const tx = db.transaction("kv", mode);
            const requete = action(tx.objectStore("kv"));
            tx.oncomplete = () => { db.close(); resolve(requete.result); };
            tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
        };
    });
}
const baseLire = cle => base("readonly", s => s.get(cle));
const baseEcrire = (cle, valeur) => base("readwrite", s => s.put(valeur, cle));

async function initialiserAuto() {
    if (!AUTO_POSSIBLE) return;
    try { auto.fichier = await baseLire("fichierAuto"); } catch { return; }
    if (!auto.fichier) return;
    try {
        auto.etat = (await auto.fichier.queryPermission({ mode: "readwrite" })) === "granted" ? "actif" : "pause";
    } catch {
        auto.etat = "pause";
    }
    if (auto.etat === "actif") await ecrireFichierAuto();
    else afficher();
}

async function choisirFichierAuto() {
    let fichier;
    try {
        fichier = await window.showSaveFilePicker({
            suggestedName: nomFichier("json", "_sauvegarde_auto").replace(/_\d{4}-\d{2}-\d{2}_\d{2}h\d{2}(?=\.json$)/, ""),
            types: [{ description: "Sauvegarde", accept: { "application/json": [".json"] } }],
        });
    } catch (e) {
        if (e.name !== "AbortError") toast("Choix du fichier impossible");
        return;
    }
    auto.fichier = fichier;
    auto.etat = "actif";
    try { await baseEcrire("fichierAuto", fichier); } catch { /* fonctionnera jusqu'à la fermeture seulement */ }
    await ecrireFichierAuto();
    if (auto.etat === "actif") toast(`Sauvegarde automatique activée : ${fichier.name}`);
}

async function reactiverAuto() {
    if (!auto.fichier) return;
    try {
        auto.etat = (await auto.fichier.requestPermission({ mode: "readwrite" })) === "granted" ? "actif" : "pause";
    } catch {
        auto.etat = "pause";
    }
    if (auto.etat !== "actif") return afficher();
    await ecrireFichierAuto();
    toast("Sauvegarde automatique réactivée");
}

async function arreterAuto() {
    clearTimeout(minuterieAuto);
    Object.assign(auto, { fichier: null, etat: "aucun", derniere: null });
    try { await baseEcrire("fichierAuto", null); } catch { /* rien */ }
    afficher();
    toast("Sauvegarde automatique arrêtée");
}

let minuterieAuto;
function planifierFichierAuto() {
    if (auto.etat !== "actif" && auto.etat !== "erreur") return; // en erreur : on retente
    clearTimeout(minuterieAuto);
    minuterieAuto = setTimeout(ecrireFichierAuto, 800); // regroupe les saisies rapprochées
}

let ecritureEnCours = Promise.resolve();
function ecrireFichierAuto() {
    // Écritures à la suite, jamais deux en même temps sur le même fichier.
    ecritureEnCours = ecritureEnCours.then(async () => {
        if (!auto.fichier) return;
        try {
            // createWritable écrit dans une copie et ne remplace le fichier qu'à close() :
            // une coupure en cours d'écriture laisse l'ancienne version intacte.
            const flux = await auto.fichier.createWritable();
            await flux.write(contenuSauvegarde());
            await flux.close();
            auto.etat = "actif";
            auto.derniere = new Date().toISOString();
            etat.derniereSauvegarde = auto.derniere;
            etat.ventesDepuisSauvegarde = 0;
            ecrireLocal(); // pas sauvegarder() : cela relancerait une écriture
        } catch (e) {
            const avant = auto.etat;
            auto.etat = e.name === "NotAllowedError" ? "pause" : "erreur";
            if (avant !== auto.etat) {
                toast(auto.etat === "pause"
                    ? "Sauvegarde auto en pause : touchez la pastille en haut"
                    : "Écriture du fichier de sauvegarde impossible");
            }
        }
        afficher();
    });
    return ecritureEnCours;
}

function afficherAuto() {
    const aide = $("auto-aide");
    const nom = auto.fichier ? `« ${auto.fichier.name} »` : "";
    $("auto-choisir").hidden = !AUTO_POSSIBLE || auto.etat === "pause";
    $("auto-choisir").textContent = auto.etat === "aucun" ? "Choisir le fichier" : "Changer de fichier";
    $("auto-reactiver").hidden = auto.etat !== "pause";
    $("auto-arreter").hidden = auto.etat === "aucun";
    if (!AUTO_POSSIBLE) {
        aide.textContent = "Non disponible dans ce navigateur (il faut Chrome ou Edge sur ordinateur). Téléchargez la sauvegarde régulièrement avec le bouton ci-dessous.";
    } else if (auto.etat === "aucun") {
        aide.textContent = "Choisissez une seule fois un fichier sur l'ordinateur : l'application le réécrit toute seule après chaque vente. Astuce : rangez-le dans un dossier synchronisé (OneDrive, Google Drive…) pour avoir une copie ailleurs.";
    } else if (auto.etat === "actif") {
        aide.textContent = `Active : chaque vente est écrite dans ${nom}` + (auto.derniere ? `, dernière écriture à ${heure(auto.derniere)}.` : ".");
    } else if (auto.etat === "pause") {
        aide.textContent = `En pause : après un redémarrage, le navigateur redemande l'accès à ${nom}. Touchez « Réactiver » (ou la pastille en haut). S'il propose « Autoriser à chaque visite », choisissez-le pour ne plus avoir à le faire.`;
    } else {
        aide.textContent = `Échec d'écriture dans ${nom} (fichier déplacé, supprimé ou disque plein ?). Choisissez un autre fichier.`;
    }
}

/* ---------- Installation ---------- */
// Chrome, Edge, Android : le navigateur fournit une invitation, utilisée par le bouton « Installer ».
// iPhone / iPad : aucune invitation possible, le bouton affiche la marche à suivre.

let invitationInstall = null;
const estInstallee = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const estIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function afficherInstall() {
    const possible = !estInstallee() && Boolean(invitationInstall || estIOS);
    $("installer").hidden = !possible;
    $("installer-reglages").hidden = !possible;
}

async function installer() {
    if (invitationInstall) {
        const invitation = invitationInstall;
        invitationInstall = null; // une invitation ne sert qu'une fois
        invitation.prompt();
        const { outcome } = await invitation.userChoice;
        afficherInstall();
        if (outcome === "accepted") demanderPersistance();
    } else if (estIOS) {
        $("dialog-install-ios").showModal();
    }
}

window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); // on remplace la bannière du navigateur par notre bouton
    invitationInstall = e;
    afficherInstall();
});
window.addEventListener("appinstalled", () => {
    invitationInstall = null;
    afficherInstall();
    toast("Application installée");
});
$("installer").addEventListener("click", installer);
$("installer-reglages").addEventListener("click", installer);

/* ---------- Guide de démarrage ---------- */

function guideVu() {
    try { return Boolean(localStorage.getItem(CLE_GUIDE)); } catch { return true; }
}

function ouvrirBienvenue() {
    if (!$("dialog-bienvenue").open) $("dialog-bienvenue").showModal();
}

// Le guide ne s'affiche automatiquement qu'une fois : sa fermeture le note.
$("dialog-bienvenue").addEventListener("close", () => {
    try { localStorage.setItem(CLE_GUIDE, "1"); } catch { /* rien */ }
});

if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch(() => { /* hors-ligne indisponible */ });
}

if (reparer) sauvegarder();
else afficher();

if (!guideVu()) ouvrirBienvenue();
initialiserAuto();
afficherInstall();
if (etat.ventes.length) demanderPersistance();
