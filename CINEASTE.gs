/**
 * CINEASTE → DIGEST CASTING (v9) — MOTEUR
 * ---------------------------------------------------------------
 * Ce fichier ne contient rien de personnel : tout ce qui décrit le comédien ou la comédienne
 * (profil, préférences, photo, CV, adresses, horaires, modèle) est dans Profil.gs.
 * Pour mettre à jour le script, remplace ce fichier et garde Profil.gs.
 *
 * - Lit la newsletter cineaste.org dans Gmail
 * - Découpe le mail annonce par annonce (sommaire + rubriques), à partir du HTML
 *   quand il se découpe au moins aussi bien que le texte brut
 * - Passe 1 « tri »       : un score 0-100 par annonce, lots envoyés en parallèle,
 *                           réponse minuscule ({"12":0,"13":75})
 * - Passe 2 « rédaction » : fiche + mail de candidature, uniquement pour les annonces
 *                           retenues au tri (avec relecture des critères)
 * - Envoie le digest : un bouton par annonce qui ouvre le mail de candidature déjà rédigé
 *   (lien mailto ; brouillon Gmail seulement si photo et CV doivent partir en pièces jointes)
 *
 * Le script ne tourne qu'aux jours et heures choisis dans Profil.gs. Une newsletter reçue en
 * dehors est traitée à l'ouverture suivante.
 *
 * Le digest part toujours : quand une analyse n'a pas fini avant la limite des 6 minutes,
 * le script se relance tout seul une minute plus tard et reprend où il s'était arrêté
 * (chaque résultat est en cache : rien n'est repayé). Si l'API est en panne, il réessaie
 * toutes les 5 minutes ; après MAX_TRIES échecs, le digest part avec ce qui a pu être fait.
 *
 * INSTALLATION
 *   1. Crée deux fichiers dans le projet Apps Script : CINEASTE.gs (ce fichier) et Profil.gs.
 *   2. Remplis Profil.gs, et mets ta clé API dans Propriétés du script → MIMO_API_KEY.
 *   3. Lance verifierProfil() : il signale les erreurs et montre ce que le modèle va recevoir.
 *   4. Lance installerDeclencheur() une fois, et accepte les autorisations demandées.
 *   5. Lance testAvecDerniermailCineaste() : le digest du dernier mail arrive par mail, même
 *      si l'analyse demande plusieurs passages (aucune relance à la main).
 *
 * Autres fonctions :
 *   testDecoupage()                  → diagnostic HTML / texte brut, aucun appel API
 */

// ====================== RÉGLAGES DU MOTEUR ======================
// Tout ce qui est personnel (profil, photo, CV, adresses, horaires, modèle) est dans Profil.gs.
// Les réglages ci-dessous sont techniques : il n'y a normalement pas besoin d'y toucher.

const GMAIL_LABEL = 'cineaste-traite';
const PURGE_BROUILLONS_JOURS = 14;   // brouillons créés par le script et jamais modifiés : supprimés après N jours ; 0 = jamais
const SUITE_MIN = 1;                 // relance quand l'analyse n'a pas fini (limite des 6 min)
const REESSAI_API_MIN = 5;           // relance après une panne de l'API

// --- Découpage
const UTILISER_HTML = true;          // false : toujours le texte brut, comme en v7
const CHUNK_FALLBACK_CHARS = 5000;   // taille des blocs si la structure n'est pas reconnue
const ORPHELIN_MIN_CHARS = 200;      // texte d'une rubrique « comédiens » rattaché à aucune annonce : analysé comme bloc au-delà

// --- Passe 1 : tri (peu de tokens : texte abrégé, réponse = un score par annonce)
const TRI_MAX_ANNONCES = 12;         // annonces par appel
const TRI_MAX_CHARS = 16000;         // caractères par appel
const TRI_ANNONCE_CHARS = 2500;      // une annonce plus longue est abrégée (début + fin)
const TRI_MAX_TOKENS = 600;
const TRI_TEMPERATURE = 0.2;
const PARALLELE_MAX = 5;             // appels API envoyés en même temps (tri comme rédaction)

// --- Passe 2 : rédaction (uniquement les annonces retenues)
const REDAC_MAX_ANNONCES = 2;        // annonces par appel : petits appels en parallèle = beaucoup plus rapide
const REDAC_MAX_CHARS = 8000;
const MAX_ANNONCE_CHARS = 3500;      // une annonce plus longue est abrégée (début + fin, le contact est conservé)
const REDAC_MAX_TOKENS = 3000;
const REDAC_TEMPERATURE = 0.8;       // 0.9 = mails plus audacieux
const DESCRIPTION_MAX_MOTS = 40;

// --- API
const JSON_MODE = true;              // response_format json_object ; abandonné tout seul si l'API le refuse (HTTP 400)
const DISABLE_THINKING = true;       // abandonné tout seul si l'API le refuse (HTTP 400), avec un avertissement dans le digest
const TOKENS_SI_THINKING = 16000;    // plafond de sortie quand le raisonnement ne peut pas être coupé

// --- Temps et reprises
const TIME_BUDGET_MS = 4.5 * 60 * 1000;   // Apps Script coupe à 6 min : on s'arrête avant et on reprend au passage suivant
const MARGE_APPEL_MS = 80 * 1000;         // pas de nouvel appel API s'il reste moins que ça
const MAX_TRIES = 6;                      // passages ratés avant d'envoyer un digest partiel
const MAX_SPLIT_DEPTH = 3;

const EMAIL_RE = /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g;
const CLE_BLOC = 9001;               // numéros fictifs donnés aux blocs de texte sans numéro d'annonce

// --- Structure du mail ---
// Ligne de sommaire / d'annonce : "12. Titre ..."
const NUM_LINE = /^\s*(\d{1,3})\s*[.)]\s+(\S.*)$/;

// Rubriques recherchées n'importe où dans le texte (même collées au texte voisin).
// keep = true : rubriques "comédiens" analysées ; false : rubriques qui terminent la précédente.
const SECTION_DEFS = [
  { re: /OFFRES\s+d['’]emplois?\s*[-–—]\s*COM[ÉE]DIENS/, keep: true, nom: "OFFRES d'emplois - COMEDIENS" },
  { re: /OFFRES\s+d['’]emplois?\s*[-–—]\s*TECHNICIENS/, keep: false, nom: "OFFRES d'emplois - TECHNICIENS" },
  { re: /RECHERCHES?\s+pour\s+projets?[^\n]{0,80}?[-–—]\s*COM[ÉE]DIENS/, keep: true, nom: 'RECHERCHES pour projets bénévoles - COMEDIENS' },
  { re: /RECHERCHES?\s+pour\s+projets?[^\n]{0,80}?[-–—]\s*TECHNICIENS/, keep: false, nom: 'RECHERCHES pour projets bénévoles - TECHNICIENS' },
  { re: /RECHERCHES?\s+d['’]emplois?\s*:/, keep: false, nom: "RECHERCHES d'emploi" },
  { re: /RECHERCHES?\s+de\s+financements?/, keep: false, nom: 'RECHERCHE de financements' },
  { re: /RECHERCHES?\s+de\s+mat[ée]riel/, keep: false, nom: 'RECHERCHES de matériel' },
  { re: /LOCATION\s*:\s*mat[ée]riel/, keep: false, nom: 'LOCATION matériel' },
  { re: /STAGES?\s*(?:ET|&)\s*FORMATIONS?/, keep: false, nom: 'STAGES et FORMATIONS' },
  { re: /LA\s+COMMUNAUT[ÉE]/, keep: false, nom: 'LA COMMUNAUTE' },
  { re: /LES\s+PUCES/, keep: false, nom: 'LES PUCES' },
  { re: /LES\s+[ÉE]V[ÉE]NEMENTS\s+DU\s+MOMENT/, keep: false, nom: 'LES EVENEMENTS DU MOMENT' }
];

// État d'une exécution (remis à zéro à chaque lancement du script).
const ETAT = { appels: 0, tokensIn: 0, tokensOut: 0, sansJson: false, sansThinking: false, reglagesLus: false, prompts: {}, sig: '', pj: null, pf: null, compte: undefined };

// ====================== PROFIL & PROMPTS ======================
/** Valeurs par défaut : un champ absent de PROFIL ne fait pas planter le script. */
const PROFIL_DEFAUT = {
  nom: '', telephone: '', email: '', genre: 'homme', rolesGenre: '',
  naissance: '', age: 0, margeAge: 3, tailleCm: 0, margeTailleCm: 5,
  origine: '', physique: '', corpulence: '',
  ville: '', precisionVille: '', zone: '',
  formation: '', experience: '', pratiques: '', langues: '', etudes: '', portfolio: '',
  benevole: true, benevoleHorsZone: false, figuration: false, exclusions: '', bonus: '',
  styleMails: 'professionnel, chaleureux et enjoué'
};

/** Profil complété par les valeurs par défaut (textes nettoyés, nombres convertis). */
function pf() {
  if (ETAT.pf) return ETAT.pf;
  const src = (typeof PROFIL !== 'undefined' && PROFIL) ? PROFIL : {};
  const p = {};
  Object.keys(PROFIL_DEFAUT).forEach(function (k) {
    const v = src[k] !== undefined && src[k] !== null ? src[k] : PROFIL_DEFAUT[k];
    const d = PROFIL_DEFAUT[k];
    if (typeof d === 'string') p[k] = String(v).trim();
    else if (typeof d === 'number') p[k] = parseInt(v, 10) || 0;
    else p[k] = !!v;
  });
  ETAT.pf = p;
  return p;
}

/** Mots qui dépendent du genre. */
function genreInfo() {
  const g = pf().genre.toLowerCase();
  const femme = /^(f|femme|female|woman)/.test(g);
  const homme = /^(h|m|homme|male|man)/.test(g);
  return {
    titre: femme ? 'Femme' : homme ? 'Homme' : cap(pf().genre),
    metier: femme ? 'comédienne' : 'comédien',
    unMetier: femme ? 'une comédienne' : 'un comédien',
    roles: pf().rolesGenre ||
      (femme ? 'rôle féminin (ou sans genre précisé)' : homme ? 'rôle masculin (ou sans genre précisé)' : 'rôle compatible avec le genre du profil')
  };
}

/** « de Camille », « d'Ariane » */
function de(mot) {
  return /^[aeiouyàâéèêëîïôûüh]/i.test(String(mot)) ? "d'" + mot : 'de ' + mot;
}

function prenom() {
  return pf().nom.split(' ')[0] || genreInfo().metier;
}

function ageActuel() {
  const m = String(pf().naissance || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return pf().age;
  const now = new Date();
  let a = now.getFullYear() - parseInt(m[1], 10);
  const mois = now.getMonth() + 1 - parseInt(m[2], 10);
  if (mois < 0 || (mois === 0 && now.getDate() < parseInt(m[3], 10))) a--;
  return a;
}

function tailleTxt(cm) {
  return Math.floor(cm / 100) + 'm' + ('0' + (cm % 100)).slice(-2);
}

function cap(s) {
  s = String(s || '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Assemble des morceaux de texte en ignorant les vides. */
function joindre(morceaux, sep) {
  return morceaux.filter(function (x) { return x !== '' && x !== null && x !== undefined; }).join(sep);
}

/** Types de projets acceptés, en clair. */
function typesAcceptes() {
  const p = pf();
  if (!p.benevole) return 'Accepte les projets rémunérés et à frais couverts, pas les projets bénévoles.';
  return 'Accepte les projets rémunérés, à frais couverts et bénévoles' +
    (p.benevoleHorsZone || !p.zone ? '' : ' (bénévoles seulement en ' + p.zone + ')') + '.';
}

/** Motifs d'exclusion, communs aux deux passes. */
function criteres() {
  const p = pf(), a = ageActuel(), g = genreInfo();
  const out = [];
  out.push('aucun ' + g.roles + (a ? ' jouable entre ' + (a - p.margeAge) + ' et ' + (a + p.margeAge) + ' ans' : '') + '.');
  out.push('ethnie, genre, âge ou physique exigés explicitement incompatibles avec le profil' +
    (p.tailleCm ? ', ou taille exigée supérieure à ' + tailleTxt(p.tailleCm + p.margeTailleCm) + ' ou inférieure à ' + tailleTxt(p.tailleCm - p.margeTailleCm) : '') +
    ". Une information absente n'écarte jamais.");
  if (!p.benevole) out.push('projet bénévole : ni rémunération, ni frais pris en charge.');
  else if (!p.benevoleHorsZone && p.zone) out.push('lieu hors ' + p.zone + ' ET projet bénévole (ni rémunération, ni frais pris en charge).');
  out.push('date limite de candidature, ou date de tournage / de représentation, déjà passée à la « Date du mail ».');
  out.push((p.figuration ? '' : 'uniquement de la petite figuration ou des silhouettes sans texte (il faut un premier rôle, un second rôle ou une figuration avec texte) ; ou ') +
    'annonce qui ne cherche pas de ' + g.metier + ' (technique, vente, matériel, stage, formation).');
  if (p.exclusions) out.push('projet que le profil refuse : ' + p.exclusions + '.');
  return out.map(function (t, i) { return (i + 1) + '. ' + cap(t); }).join('\n');
}

const FORMAT_ANNONCES = "Chaque annonce commence par « ### n (rubrique) » ; n est son numéro. La rubrique (« offre » : a priori rémunérée ; " +
  "« projet » : a priori bénévole) n'est qu'un indice, le texte fait foi.";

/** Assemble un prompt : '' = ligne blanche de mise en page, null = ligne absente. */
function lignesPrompt(lignes) {
  return lignes.filter(function (l) { return l !== null && l !== undefined; }).join('\n');
}

/** Passe 1 : prompt court, aucune rédaction. */
function promptTri() {
  if (ETAT.prompts.tri) return ETAT.prompts.tri;
  const p = pf(), g = genreInfo(), a = ageActuel();
  ETAT.prompts.tri = lignesPrompt([
    'Tu tries des annonces de casting (newsletter cineaste.org) pour ' + g.unMetier + '. Tu ne rédiges rien : tu donnes un score à chaque annonce.',
    '',
    'PROFIL',
    joindre([
      joindre([g.titre, a ? a + ' ans' : '', p.origine, p.tailleCm ? tailleTxt(p.tailleCm) : '', p.physique, p.corpulence], ', ') + '.',
      p.ville ? 'Vit à ' + p.ville + '.' : '',
      p.langues ? 'Langues : ' + p.langues + '.' : '',
      p.pratiques ? 'Pratique : ' + p.pratiques + '.' : '',
      typesAcceptes()
    ], ' '),
    '',
    'DONNÉES',
    FORMAT_ANNONCES + ' « […] » signale une coupe.',
    '',
    "SCORE 0 = annonce écartée, dès qu'UN de ces points est vrai :",
    criteres(),
    '',
    "SCORE 1 à 100 pour les autres = intérêt pour ce profil : importance du rôle, adéquation de l'âge et du physique, " +
      'rémunéré > frais couverts > bénévole.' + (p.bonus ? ' Bonus : ' + p.bonus + '.' : ''),
    "Si un point est douteux ou non précisé, n'écarte pas : donne un score bas, une relecture tranchera.",
    '',
    'SORTIE',
    'Uniquement un objet JSON sur une ligne, sans texte autour, contenant TOUTES les annonces reçues : {"<numéro>":<score>}. ' +
      'Exemple pour trois annonces : {"12":0,"13":75,"14":0}'
  ]);
  return ETAT.prompts.tri;
}

/** Passe 2 : fiche + mail. blocs = true quand le texte n'a pas pu être découpé annonce par annonce. */
function promptRedac(blocs) {
  const k = blocs ? 'redacBloc' : 'redac';
  if (ETAT.prompts[k]) return ETAT.prompts[k];
  const p = pf(), g = genreInfo(), a = ageActuel(), pre = prenom();

  const fiche = '{"numero":' + (blocs ? "<numéro de l'annonce, ou null si elle n'en a pas>,\"titre\":\"<titre de l'annonce>\"" : '<numéro>') +
    ',"niveau":"haute"|"normale"|"basse","score":<intérêt pour ' + pre + ', 1 à 100>' +
    ',"raison":"<pourquoi ça lui correspond, 1 phrase>","details":"<dates, lieu, rémunération, date limite>"' +
    ',"description":"<le projet et le rôle, ' + DESCRIPTION_MAX_MOTS + ' mots maximum>","contact":"<nom du contact, ou vide>"' +
    ',"email":"<email de candidature copié tel quel, ou vide>","lien":"<repère [lienN] ou adresse du site / formulaire de candidature, ou vide>"' +
    ',"objet":"<objet du mail>","corps":"<corps du mail, \\n pour les retours à la ligne>"}';
  const infos = joindre([a ? a + ' ans' : '', p.tailleCm ? tailleTxt(p.tailleCm) : '', p.ville], ', ');
  const ligne = function (t) { return t ? '- ' + cap(t) + '.' : null; };
  const piecesJointesTxt = PHOTO && CV ? 'Sa photo et son CV artistique accompagnent' : PHOTO ? 'Sa photo accompagne' : 'Son CV artistique accompagne';

  ETAT.prompts[k] = lignesPrompt([
    "Tu es l'agent de casting personnel " + de(p.nom || 'ce profil') + ', ' + g.metier + '. ' + (blocs
      ? "Tu reçois un extrait de la newsletter cineaste.org : tu repères les annonces qui lui conviennent et, pour chacune, tu prépares une fiche et un mail de candidature."
      : 'Tu reçois des annonces de la newsletter cineaste.org déjà présélectionnées : pour chacune, tu prépares une fiche et un mail de candidature.'),
    '',
    'PROFIL',
    ligne(joindre([g.titre, a ? a + ' ans' : '', p.origine, p.ville ? 'vit à ' + p.ville + (p.precisionVille ? ' (' + p.precisionVille + ')' : '') : ''], ', ')),
    ligne(joindre([p.physique, p.tailleCm ? tailleTxt(p.tailleCm) : '', p.corpulence], ', ')),
    ligne(p.formation),
    p.experience ? '- Expérience (à citer telle quelle, rien d’autre) : ' + p.experience + '.' : null,
    ligne(p.pratiques),
    p.langues ? '- Langues : ' + p.langues + '.' : null,
    ligne(p.etudes),
    '- ' + typesAcceptes(),
    '',
    'DONNÉES',
    (blocs
      ? 'Le texte suit « ### BLOC » et contient plusieurs annonces à la suite, en général numérotées « N. Titre ».'
      : FORMAT_ANNONCES) + ' « [lienN site] » remplace une adresse web ; « […] » signale une coupe.',
    '',
    blocs ? 'SÉLECTION' : 'VÉRIFICATION',
    blocs
      ? "Ne traite que les annonces pour lesquelles AUCUN des points suivants n'est vrai ; ignore complètement les autres."
      : 'Relis chaque annonce. Si UN des points suivants est clairement vrai, ne rédige rien pour elle et renvoie seulement ' +
        '{"numero":n,"exclue":"<motif, 6 mots maximum>"}.',
    criteres(),
    '',
    'NIVEAU',
    '- "haute" = rémunéré (cachet, salaire, rémunération).',
    '- "normale" = frais couverts (défraiement, transport, repas, hébergement pris en charge).',
    '- "basse" = bénévole, participation aux bénéfices, ou aucun frais mentionné.',
    'Score : importance du rôle et adéquation au profil' + (p.bonus ? ' ; bonus : ' + p.bonus : '') + '.',
    '',
    'SORTIE',
    'Uniquement un objet JSON valide et compact (une seule ligne, sans indentation, sans texte autour ni balises de code) : {"annonces":[…]} avec ' +
      (blocs ? 'un élément par annonce retenue ({"annonces":[]} si aucune)' : 'un élément par annonce reçue') + ', de la forme :',
    fiche,
    "Dans les textes, n'emploie jamais de guillemets droits : utilise « » ou des apostrophes.",
    '',
    'RÈGLES POUR LE MAIL DE CANDIDATURE (objet + corps)',
    "- Chaque mail est UNIQUE : structure, accroche, rythme et fermeture différents d'une annonce à l'autre. Sois créatif.",
    (blocs
      ? "- L'en-tête du bloc propose un angle d'accroche : pars de lui pour le premier mail, puis varie."
      : "- L'en-tête de chaque annonce impose l'angle d'accroche du mail (« accroche : … ») : ouvre le mail selon cet angle."),
    "- INTERDIT : « Je me permets de vous contacter », « Suite à votre annonce », et toute formule d'ouverture ou de clôture réutilisée d'un mail à l'autre.",
    '- Ton ' + (p.styleMails || PROFIL_DEFAUT.styleMails) + " ; il s'adapte au projet (drôle pour une comédie, sobre pour un drame...).",
    "- 80 à 150 mots. Appuie-toi sur des détails précis de l'annonce (personnage, univers, réalisateur, lieu, genre).",
    '- Ne mentionne que les atouts ' + de(pre) + ' utiles pour CE rôle (pas tout le CV).',
    "- Rédige dans la langue de l'annonce quand le profil la parle et que c'est pertinent.",
    "- N'invente JAMAIS de crédits, de rôles passés ou de diplômes" + (p.experience ? ' : seule l’expérience listée ci-dessus existe.' : '.'),
    "- Si l'annonce impose un objet de mail, utilise-le exactement." + (infos ? ' Si elle demande des infos (âge, taille, ville...), donne-les : ' + infos + '.' : ''),
    p.portfolio ? "- Place le marqueur [PORTFOLIO] à l'endroit où le lien du portfolio doit apparaître (le code le remplacera)." : null,
    PHOTO || CV ? '- ' + piecesJointesTxt + " le mail (le code s'en charge) : tu peux y faire allusion en une courte phrase, sans en inventer le contenu." : null,
    '- Termine par ta formule de politesse, SANS nom ni coordonnées : la signature est ajoutée automatiquement.',
    "- Si l'annonce demande de candidater via un site ou un formulaire, indique-le dans \"lien\" et dans \"details\" ; " +
      "laisse \"email\" vide s'il n'y a pas d'adresse."
  ]);
  return ETAT.prompts[k];
}

/** Empreinte des prompts et réglages : un changement de prompt invalide le cache tout seul. */
function signature() {
  if (!ETAT.sig) {
    ETAT.sig = md5([MODEL, promptTri(), promptRedac(false), promptRedac(true), TRI_ANNONCE_CHARS, MAX_ANNONCE_CHARS].join('|')).slice(0, 6);
  }
  return ETAT.sig;
}

// ====================== POINT D'ENTRÉE ======================
function checkCineasteMails() { executer(null); }
function ouvertureCineaste() { executer(null); }   // déclencheur hebdomadaire (ouverture de la fenêtre)
function suiteCineaste() { executer(null); }       // déclencheur ponctuel (passage suivant, relance)

/** Traite les newsletters non traitées (plus « forces », des fils à traiter même s'ils portent le label), puis planifie le passage suivant. */
function executer(forces) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) { Logger.log('Exécution déjà en cours.'); return; }
  let delai = 0;   // > 0 : il reste du travail, relance dans N minutes quelle que soit l'heure
  try {
    const controle = controlerProfil();
    if (controle.erreurs.length) {
      if (destinataire()) alerteConfig(controle.erreurs.join('\n- '), true);
      Logger.log('Profil.gs invalide : ' + controle.erreurs.join(' | '));
      return;
    }
    // Filet de sécurité : si Apps Script coupe l'exécution à 6 min, ce déclencheur relance quand même la suite.
    try { planifier(7); } catch (e) { Logger.log('Planification impossible : ' + e.message); }
    const deadline = Date.now() + TIME_BUDGET_MS;
    const props = PropertiesService.getScriptProperties();
    try { purgerBrouillons(); } catch (e) { Logger.log('Purge des brouillons ignorée : ' + e.message); }
    const label = getOrCreateLabel();
    let threads = GmailApp.search('from:' + EXPEDITEUR_NEWSLETTER + ' -label:' + GMAIL_LABEL, 0, 5).reverse();
    if (threads.length === 5) delai = SUITE_MIN;          // peut-être d'autres en attente
    if (forces) {
      const ids = forces.map(function (th) { return th.getId(); });
      threads = forces.concat(threads.filter(function (th) { return ids.indexOf(th.getId()) < 0; }));
    }

    for (let t = 0; t < threads.length; t++) {
      if (deadline - Date.now() < MARGE_APPEL_MS) {
        Logger.log('Temps presque écoulé : reprise automatique dans ' + SUITE_MIN + ' min.');
        delai = SUITE_MIN;
        break;
      }
      const thread = threads[t];
      const id = thread.getId();
      const kTries = 'tries_' + id, kErr = 'lasterr_' + id, kEnvoye = 'envoye_' + id;
      const oublier = function () { [kTries, kErr, kEnvoye].forEach(function (k) { props.deleteProperty(k); }); };
      const msgs = thread.getMessages();
      const message = msgs[msgs.length - 1];
      const subject = message.getSubject();

      if (props.getProperty(kEnvoye)) {           // digest déjà parti : il ne manquait que le label
        thread.addLabel(label); thread.markRead(); oublier();
        continue;
      }
      const tries = parseInt(props.getProperty(kTries) || '0', 10);

      if (tries >= MAX_TRIES) {
        // Le script a planté ou a été coupé MAX_TRIES fois : on envoie ce qui est en cache, sans nouvel appel API.
        try {
          const partiel = analyseMail(message, deadline, { sansApi: true });
          partiel.derniereErreur = props.getProperty(kErr) || '';
          sendDigest(partiel, message);
          Logger.log('Digest partiel envoyé après ' + MAX_TRIES + ' tentatives : ' + subject);
        } catch (e) {
          sendAlert(message, props.getProperty(kErr) || e.message);
        }
        thread.addLabel(label); oublier();
        continue;
      }

      props.setProperty(kTries, String(tries + 1));
      let res;
      try {
        res = analyseMail(message, deadline, {});
      } catch (e) {
        const msg = String((e && e.message) || e);
        if (msg === 'BUDGET') {
          props.setProperty(kTries, String(tries));   // pas une vraie tentative : le cache permet de reprendre
          Logger.log('Temps presque écoulé : reprise automatique dans ' + SUITE_MIN + ' min (résultats déjà en cache).');
          delai = SUITE_MIN;
          break;
        }
        if (msg.indexOf('CONFIG') === 0) {
          props.setProperty(kTries, String(tries));   // clé ou compte à réparer : la newsletter reste en attente
          alerteConfig(msg);
          Logger.log('Accès API refusé, newsletters laissées en attente : ' + msg);
          break;
        }
        props.setProperty(kErr, msg.slice(0, 500));
        Logger.log('Erreur (tentative ' + (tries + 1) + '/' + MAX_TRIES + ') : ' + msg);
        delai = delai || REESSAI_API_MIN;
        continue;
      }

      const derniereErreur = String(res.erreurs[res.erreurs.length - 1] || '').slice(0, 500);
      if (res.incomplet && tries + 1 < MAX_TRIES) {
        props.setProperty(kErr, derniereErreur || 'appels API en échec');
        Logger.log('Analyse incomplète (' + res.enAttente + " annonce(s) en échec d'API) : nouvelle tentative dans " + REESSAI_API_MIN +
          ' min (' + (tries + 1) + '/' + MAX_TRIES + ').');
        delai = delai || REESSAI_API_MIN;
        continue;
      }
      try {
        if (res.incomplet) res.derniereErreur = derniereErreur;
        sendDigest(res, message);
        props.setProperty(kEnvoye, '1');
        thread.addLabel(label); thread.markRead(); oublier();
        props.deleteProperty('alerte_config');
        Logger.log('Mail traité : ' + subject + ' → ' + res.items.length + ' annonce(s) retenue(s).');
      } catch (e) {
        props.setProperty(kErr, ('Envoi du digest : ' + e.message).slice(0, 500));
        Logger.log('Envoi du digest impossible (tentative ' + (tries + 1) + '/' + MAX_TRIES + ') : ' + e.message);
        delai = delai || REESSAI_API_MIN;
      }
    }
  } finally {
    try {
      const m = prochainPassage(delai);
      planifier(m);
      Logger.log(m ? 'Prochain passage dans ' + m + ' min.' : 'Fenêtre terminée : prochain passage à la prochaine ouverture (lun/mer/ven ' + FENETRE_DEBUT + ').');
    } catch (e) { Logger.log('Planification impossible : ' + e.message); }
    lock.releaseLock();
  }
}

// ====================== HORAIRES ======================
function hm(s) {
  const p = String(s).split(':');
  return parseInt(p[0], 10) * 60 + parseInt(p[1] || '0', 10);
}

/** Jour (1 = lundi … 7 = dimanche) et minute de la journée, heure de Paris. */
function maintenantParis() {
  const p = Utilities.formatDate(new Date(), 'Europe/Paris', 'u H m').split(' ');
  return { jour: parseInt(p[0], 10), min: parseInt(p[1], 10) * 60 + parseInt(p[2], 10) };
}

/** Minutes avant le prochain passage ; 0 = aucun (le déclencheur hebdomadaire rouvrira la fenêtre). */
function prochainPassage(delaiTravail) {
  if (delaiTravail > 0) return delaiTravail;
  const p = maintenantParis();
  if (JOURS_ACTIFS.indexOf(p.jour) < 0) return 0;
  if (p.min < hm(FENETRE_DEBUT) - 20 || p.min + INTERVALLE_MIN > hm(FENETRE_FIN)) return 0;
  return INTERVALLE_MIN;
}

/** Remplace le déclencheur ponctuel « suiteCineaste » (un seul à la fois). 0 = le supprimer. */
function planifier(minutes) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'suiteCineaste') ScriptApp.deleteTrigger(t);
  });
  if (minutes > 0) ScriptApp.newTrigger('suiteCineaste').timeBased().after(minutes * 60 * 1000).create();
}

// ====================== ANALYSE ======================
function verifierBudget(deadline) {
  if (deadline - Date.now() < MARGE_APPEL_MS) throw new Error('BUDGET');
}

/**
 * Analyse un mail. Lève 'BUDGET' (temps) ou 'CONFIG …' (clé / compte API) ; sinon renvoie toujours un résultat,
 * avec incomplet = true s'il reste des annonces en échec d'API à retenter.
 * opts.sansApi : n'utilise que le cache (digest de dernier recours).
 */
function analyseMail(message, deadline, opts) {
  opts = opts || {};
  const ctx = preparer(message);
  Logger.log('Source : ' + ctx.source + ' | annonces détectées : ' + ctx.nbDetectees + ' | à analyser : ' + ctx.units.length +
    ' (mode ' + ctx.mode + ')' + (ctx.manquantes.length ? ' | non retrouvées : ' + ctx.manquantes.length : ''));

  const depart = { a: ETAT.appels, i: ETAT.tokensIn, o: ETAT.tokensOut };
  let tri = null, red = null, retenues = [];
  try {
    tri = trier(ctx.units, ctx, deadline, opts.sansApi);
    retenues = ctx.units.filter(function (u) { return tri.scores[u.cle] >= SEUIL_SCORE; });
    retenues.forEach(function (u) { u.score = tri.scores[u.cle]; });
    Logger.log('Tri : ' + retenues.length + ' retenue(s) sur ' + ctx.units.length +
      (tri.transitoires.length ? ' | ' + tri.transitoires.length + ' en échec' : ''));
    red = rediger(retenues, ctx, deadline, opts.sansApi);
  } finally {
    ctx.conso = cumulerConso(ctx.msgId, ETAT.appels - depart.a, ETAT.tokensIn - depart.i, ETAT.tokensOut - depart.o);
  }

  // Annonces retenues au tri mais non rédigées (API en panne) : fiche de secours, pour qu'elles apparaissent quand même.
  const items = red.items.slice();
  const nonAnalysees = ctx.units.filter(function (u) { return tri.scores[u.cle] === -1; }).concat(tri.transitoires).concat(red.perdus);
  red.transitoires.forEach(function (u) {
    if (u.raw) nonAnalysees.push(u); else items.push(itemSecours(u, 'api', ctx));
  });

  return {
    items: dedupe(items),
    nbDetectees: ctx.nbDetectees, nbAnalysees: ctx.units.length, nbTri: retenues.length,
    mode: ctx.mode, source: ctx.source, liens: ctx.liens, msgId: ctx.msgId, threadId: ctx.threadId,
    manquantes: ctx.manquantes, nonAnalysees: nonAnalysees,
    incomplet: tri.transitoires.length + red.transitoires.length > 0,
    enAttente: tri.transitoires.length + red.transitoires.length,
    erreurs: ctx.erreurs, conso: ctx.conso, derniereErreur: ''
  };
}

/** Additionne la consommation d'un mail sur plusieurs passages (affichée en bas du digest). */
function cumulerConso(msgId, appels, tin, tout) {
  const cache = CacheService.getScriptCache();
  const k = 'conso8_' + msgId;
  let c = { appels: 0, tin: 0, tout: 0 };
  try { c = JSON.parse(cache.get(k)) || c; } catch (e) { /* première fois */ }
  c.appels += appels; c.tin += tin; c.tout += tout;
  try { cache.put(k, JSON.stringify(c), 21600); } catch (e) { /* tant pis */ }
  return c;
}

function cleCache(passe, ctx, u) {
  return 'c8' + signature() + '_' + passe + '_' + ctx.msgId + '_' + u.cle + '_' + md5(u.texte).slice(0, 8);
}

// ---------------------- Passe 1 : tri ----------------------
/** Renvoie { scores: {clé → score ; -1 = illisible}, transitoires: [annonces en échec d'API] }. */
function trier(units, ctx, deadline, sansApi) {
  const cache = CacheService.getScriptCache();
  const scores = {}, transitoires = [];
  const cles = units.map(function (u) { return cleCache('t1', ctx, u); });
  const connus = cles.length ? cache.getAll(cles) : {};
  const aFaire = [];
  units.forEach(function (u, i) {
    const v = connus[cles[i]];
    if (v != null && v !== '') scores[u.cle] = parseInt(v, 10); else aFaire.push(u);
  });
  if (units.length > aFaire.length) Logger.log('Tri : ' + (units.length - aFaire.length) + ' score(s) repris du cache.');
  if (sansApi) return { scores: scores, transitoires: aFaire };

  const file = makeBatches(aFaire, blocTri, TRI_MAX_ANNONCES, TRI_MAX_CHARS).map(function (b) { return { units: b, depth: 0, essais: 0 }; });
  let config = null;
  while (file.length && !config) {
    verifierBudget(deadline);
    const vague = file.splice(0, PARALLELE_MAX);
    const reps = appeler(vague.map(function (j) { return requeteTri(j.units, ctx); }));
    const aSauver = {};
    const noter = function (u, s) { scores[u.cle] = s; aSauver[cleCache('t1', ctx, u)] = String(s); };

    vague.forEach(function (job, i) {
      const r = reps[i];
      if (!r.ok) {
        if (r.config) config = r.erreur;
        ctx.erreurs.push(r.erreur);
        job.units.forEach(function (u) { transitoires.push(u); });
        return;
      }
      const lu = lireScores(r.content);
      const manquants = [];
      job.units.forEach(function (u) {
        if (Object.prototype.hasOwnProperty.call(lu.scores, u.cle)) noter(u, lu.scores[u.cle]); else manquants.push(u);
      });
      if (!manquants.length) return;

      const tronque = r.finish === 'length';
      const scinder = function () {
        const mid = Math.ceil(job.units.length / 2);
        file.push({ units: job.units.slice(0, mid), depth: job.depth + 1, essais: 0 });
        file.push({ units: job.units.slice(mid), depth: job.depth + 1, essais: 0 });
      };
      if (manquants.length === job.units.length) {                       // aucun score exploitable
        if (lu.vide && job.essais >= 1) { manquants.forEach(function (u) { noter(u, 0); }); return; }   // {} deux fois = rien à retenir
        if (job.essais < 1 && !tronque) { file.push({ units: job.units, depth: job.depth, essais: 1 }); return; }
        if (job.units.length > 1 && job.depth < MAX_SPLIT_DEPTH) { scinder(); return; }
        if (job.essais < 1) { file.push({ units: job.units, depth: job.depth, essais: 1 }); return; }
        manquants.forEach(function (u) { noter(u, -1); });
        ctx.erreurs.push('Tri illisible pour ' + manquants.length + ' annonce(s) : ' + String(r.content).slice(0, 120));
        return;
      }
      // Réponse partielle. Coupée, ou des zéros explicites (le modèle liste donc tout) : on redemande les oubliées une fois.
      if (tronque) { file.push({ units: manquants, depth: job.depth, essais: job.essais }); return; }
      if (lu.aDesZeros && job.essais < 1) { file.push({ units: manquants, depth: job.depth, essais: 1 }); return; }
      manquants.forEach(function (u) { noter(u, 0); });                   // le modèle n'a listé que les retenues
    });
    if (Object.keys(aSauver).length) { try { cache.putAll(aSauver, 21600); } catch (e) { /* cache indisponible */ } }
  }
  if (config) throw new Error('CONFIG ' + config);
  return { scores: scores, transitoires: transitoires };
}

function requeteTri(units, ctx) {
  const aBloc = units.some(function (u) { return u.raw; });
  return {
    systeme: promptTri(),
    user: 'Date du mail : ' + fmtDate(ctx.mailDate) +
      (aBloc ? '\nUn texte marqué « bloc » contient plusieurs annonces : donne-lui le score de la meilleure.' : '') +
      '\n\n' + units.map(blocTri).join('\n\n'),
    temperature: TRI_TEMPERATURE,
    maxTokens: TRI_MAX_TOKENS
  };
}

/** Lit {"12":0,"13":75} (ou des variantes : tableau d'objets, de paires, JSON tronqué). */
function lireScores(content) {
  const s = String(content || '').replace(/```(?:json)?/gi, '').trim();
  const out = { scores: {}, aDesZeros: false, vide: false };
  const poser = function (n, v) {
    n = parseInt(n, 10); v = Math.round(Number(v));
    if (isNaN(n) || isNaN(v)) return;
    v = Math.max(0, Math.min(100, v));
    out.scores[n] = v;
    if (v === 0) out.aDesZeros = true;
  };
  let json = analyserJson(s);
  if (json === undefined) {
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) json = analyserJson(s.slice(a, b + 1));
  }
  if (json && typeof json === 'object') {
    (function lire(v, prof) {
      if (Array.isArray(v)) {
        v.forEach(function (el) {
          if (typeof el === 'number') poser(el, 50);
          else if (Array.isArray(el) && el.length >= 2 && typeof el[0] !== 'object') poser(el[0], el[1]);
          else if (el && typeof el === 'object') {
            const n = el.n != null ? el.n : (el.numero != null ? el.numero : el.id);
            const sc = el.s != null ? el.s : el.score;
            if (n != null) poser(n, sc != null ? sc : 50); else if (prof < 2) lire(el, prof + 1);
          }
        });
      } else {
        Object.keys(v).forEach(function (k) {
          const val = v[k];
          if (/^\d+$/.test(k) && (typeof val === 'number' || typeof val === 'string')) poser(k, val);
          else if (/^\d+$/.test(k) && val && typeof val === 'object') poser(k, val.score != null ? val.score : val.s);
          else if (val && typeof val === 'object' && prof < 2) lire(val, prof + 1);
        });
      }
    })(json, 0);
    out.vide = !Object.keys(out.scores).length && estVideJson(json);
    return out;
  }
  // Secours : paires "12": 80 dans un JSON abîmé ou tronqué.
  const re = /"?(\d{1,4})"?\s*:\s*"?(\d{1,3})(?![\d.])/g;
  let m;
  while ((m = re.exec(s)) !== null) poser(m[1], m[2]);
  return out;
}

function estVideJson(v) {
  if (v == null || typeof v !== 'object') return false;
  const vals = Array.isArray(v) ? v : Object.keys(v).map(function (k) { return v[k]; });
  return vals.every(function (x) { return x && typeof x === 'object' && estVideJson(x); });
}

// ---------------------- Passe 2 : rédaction ----------------------
/** Angles d'accroche répartis par le code : les mails restent tous différents même rédigés en parallèle. */
const ANGLES = [
  'une question sur le personnage ou son parcours',
  'un détail précis du projet qui a donné envie',
  'ce que le profil apporterait au rôle, en une phrase directe',
  'une touche d’humour légère liée au projet',
  'le lien entre le rôle et une de ses pratiques ou langues',
  "l'univers ou l'atmosphère du projet",
  "l'énergie et l'envie de rejoindre l'équipe"
];

/** Renvoie { items, transitoires: [annonces en échec d'API], perdus: [blocs illisibles] }. Appels envoyés en parallèle par vagues. */
function rediger(units, ctx, deadline, sansApi) {
  const cache = CacheService.getScriptCache();
  const items = [], transitoires = [], perdus = [];
  const garder = function (u, valeur) {
    try { cache.put(cleCache('t2', ctx, u), JSON.stringify(valeur), 21600); } catch (e) { /* trop gros ou cache indisponible */ }
  };
  const decalage = parseInt(md5(String(ctx.msgId)).slice(0, 2), 16);
  units.forEach(function (u, i) { u.angle = ANGLES[(decalage + i) % ANGLES.length]; });

  const cles = units.map(function (u) { return cleCache('t2', ctx, u); });
  const connus = cles.length ? cache.getAll(cles) : {};
  const aFaire = [];
  units.forEach(function (u, i) {
    let o = null;
    try { o = connus[cles[i]] ? JSON.parse(connus[cles[i]]) : null; } catch (e) { o = null; }
    if (!o) { aFaire.push(u); return; }
    (o.items || []).forEach(function (it) { items.push(it); });
    if (o.perdu) perdus.push(u);
  });
  if (units.length > aFaire.length) Logger.log('Rédaction : ' + (units.length - aFaire.length) + ' fiche(s) reprise(s) du cache.');
  if (sansApi) return { items: items, transitoires: aFaire, perdus: perdus };

  const stricts = aFaire.filter(function (u) { return !u.raw; });
  const bruts = aFaire.filter(function (u) { return u.raw; });
  const file = makeBatches(stricts, blocRedac, REDAC_MAX_ANNONCES, REDAC_MAX_CHARS)
    .map(function (b) { return { units: b, depth: 0, essais: 0 }; })
    .concat(bruts.map(function (u) { return { units: [u], depth: 0, essais: 0 }; }));

  let config = null;
  while (file.length && !config) {
    verifierBudget(deadline);
    const vague = file.splice(0, PARALLELE_MAX);
    const reps = appeler(vague.map(function (j) { return requeteRedac(j.units, ctx); }));

    vague.forEach(function (job, i) {
      const r = reps[i];
      if (!r.ok) {
        if (r.config) config = r.erreur;
        ctx.erreurs.push(r.erreur);
        job.units.forEach(function (u) { transitoires.push(u); });
        return;
      }
      const lu = lireObjets(r.content);
      const tronque = r.finish === 'length';

      if (job.units[0].raw) {
        // --- Bloc non découpé : le modèle choisit lui-même les annonces
        const u = job.units[0];
        if (tronque && job.depth < MAX_SPLIT_DEPTH && u.texte.length > 1200) {
          Logger.log('Réponse tronquée sur un bloc : recoupé en deux.');
          chunkText(u.texte, Math.ceil(u.texte.length / 2) + 100).forEach(function (c) {
            file.push({ units: [{ cle: u.cle, numero: u.numero, titre: u.titre, section: u.section, texte: c, raw: true, score: u.score, angle: u.angle }], depth: job.depth + 1, essais: 0 });
          });
          return;
        }
        if (!lu.objets.length && !lu.vide) {
          if (job.essais < 1) { file.push({ units: job.units, depth: job.depth, essais: 1 }); return; }
          perdus.push(u);
          garder(u, { items: [], perdu: true });
          ctx.erreurs.push('Bloc illisible : ' + String(r.content).slice(0, 120));
          return;
        }
        const its = lu.objets.filter(function (o) { return !o.exclue; }).map(function (o) { return enrichir(o, u, ctx); });
        its.forEach(function (it) { items.push(it); });
        garder(u, { items: its });
        return;
      }

      // --- Annonces présélectionnées : une réponse attendue par annonce
      const parNum = {};
      lu.objets.forEach(function (o) {
        const n = parseInt(o.numero != null ? o.numero : o.n, 10);
        if (!isNaN(n) && !parNum[n]) parNum[n] = o;
      });
      const manquants = [];
      job.units.forEach(function (u) {
        const o = parNum[u.numero];
        if (!o) { manquants.push(u); return; }
        if (o.exclue && !o.corps && !o.mail_corps) {
          Logger.log('Relecture : #' + u.numero + ' écartée (' + String(o.exclue).slice(0, 80) + ').');
          garder(u, { items: [] });
          return;
        }
        const it = enrichir(o, u, ctx);
        items.push(it);
        garder(u, { items: [it] });
      });
      if (!manquants.length) return;
      if (manquants.length < job.units.length) {                        // une partie est faite : on redemande le reste
        file.push({ units: manquants, depth: job.depth, essais: job.essais });
      } else if (job.essais < 1) {
        file.push({ units: manquants, depth: job.depth, essais: 1 });
      } else if (manquants.length > 1 && job.depth < MAX_SPLIT_DEPTH) {
        const mid = Math.ceil(manquants.length / 2);
        file.push({ units: manquants.slice(0, mid), depth: job.depth + 1, essais: 0 });
        file.push({ units: manquants.slice(mid), depth: job.depth + 1, essais: 0 });
      } else {
        manquants.forEach(function (u) {                                 // réponse inexploitable deux fois : fiche de secours, définitive
          const it = itemSecours(u, 'modele', ctx);
          items.push(it);
          garder(u, { items: [it] });
        });
        ctx.erreurs.push('Rédaction inexploitable pour #' + manquants.map(function (u) { return u.numero; }).join(', #'));
      }
    });
  }
  if (config) throw new Error('CONFIG ' + config);
  return { items: items, transitoires: transitoires, perdus: perdus };
}

function requeteRedac(units, ctx) {
  return {
    systeme: promptRedac(!!units[0].raw),
    user: 'Date du mail : ' + fmtDate(ctx.mailDate) + '\n\n' + units.map(blocRedac).join('\n\n'),
    temperature: REDAC_TEMPERATURE,
    maxTokens: REDAC_MAX_TOKENS
  };
}

/** Récupère les fiches d'une réponse, même si le JSON est enveloppé, abîmé ou tronqué. */
function lireObjets(content) {
  const s = String(content || '').replace(/```(?:json)?/gi, '').trim();
  const estFiche = function (v) {
    return !!v && typeof v === 'object' && !Array.isArray(v) &&
      (v.numero !== undefined || v.n !== undefined || v.corps !== undefined || v.mail_corps !== undefined);
  };
  const json = analyserJson(s);
  if (json !== undefined) {
    const out = [];
    (function parcourir(v, prof) {
      if (estFiche(v)) { out.push(v); return; }
      if (prof > 3 || !v || typeof v !== 'object') return;
      (Array.isArray(v) ? v : Object.keys(v).map(function (k) { return v[k]; })).forEach(function (x) { parcourir(x, prof + 1); });
    })(json, 0);
    return { objets: out, vide: !out.length };
  }
  // JSON incomplet : on prend chaque objet { … } qui se referme correctement.
  const out = [], pile = [];
  let inStr = false, echap = false, dernierPris = -1;
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    if (inStr) {
      if (echap) echap = false;
      else if (c === '\\') echap = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') pile.push(i);
    else if (c === '}' && pile.length) {
      const st = pile.pop();
      if (st < dernierPris) continue;                 // enveloppe d'objets déjà pris
      const v = analyserJson(s.slice(st, i + 1));
      if (estFiche(v)) { out.push(v); dernierPris = i; }
    }
  }
  return { objets: out, vide: false };
}

/** JSON.parse tolérant aux retours à la ligne bruts dans les chaînes. Renvoie undefined si illisible. */
function analyserJson(s) {
  try { return JSON.parse(s); } catch (e) { /* on tente une réparation */ }
  let out = '', inStr = false, echap = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    if (inStr) {
      if (echap) { echap = false; out += c; continue; }
      if (c === '\\') { echap = true; out += c; continue; }
      if (c === '"') { inStr = false; out += c; continue; }
      if (c === '\n') { out += '\\n'; continue; }
      if (c === '\r') continue;
      if (c === '\t') { out += '\\t'; continue; }
      out += c;
    } else {
      if (c === '"') inStr = true;
      out += c;
    }
  }
  try { return JSON.parse(out); } catch (e) { return undefined; }
}

/** Transforme une fiche du modèle en entrée de digest, en ne gardant que ce qui est vérifiable dans le texte source. */
function enrichir(o, u, ctx) {
  const bloc = !!u.raw;
  const src = u.texte;
  let numero = u.numero, titre = u.titre;
  if (bloc) {
    numero = parseInt(o.numero != null ? o.numero : o.n, 10);
    if (isNaN(numero) || !new RegExp('(^|\\n)\\s*' + numero + '\\s*[.)\\-–—:]\\s').test(src)) numero = null;
    titre = cleanTitle(o.titre) || (u.numero != null && numero === u.numero ? u.titre : 'Annonce');
    if (u.numero != null && numero === u.numero) titre = u.titre;       // titre toujours issu du mail quand on le connaît
  }

  const pool = emailsDe(src);
  const lien = resoudreLien(o.lien, src, ctx.liens);
  let email = choisirEmail(o.email != null ? o.email : o.contact_email, pool, !bloc);
  if (!email && !bloc && !lien && pool.length === 1) email = pool[0];   // une seule adresse dans l'annonce : c'est le contact

  let niveau = String(o.niveau || '').toLowerCase();
  niveau = { h: 'haute', n: 'normale', b: 'basse' }[niveau] || niveau;
  if (!NIVEAUX[niveau]) niveau = niveauParDefaut(u.section);

  let score = parseInt(o.score, 10);
  if (isNaN(score) || score < 1 || score > 100) score = u.score > 0 ? u.score : 50;

  return {
    ref: u.cle + '_' + (numero != null ? numero : md5(titre).slice(0, 6)),
    numero: numero,
    titre: titre || 'Annonce',
    niveau: niveau,
    score: score,
    raison: String(o.raison || ''),
    details: String(o.details || ''),
    description: String(o.description || ''),
    contact_nom: String(o.contact || o.contact_nom || ''),
    contact_email: email,
    autres_emails: email ? [] : pool.slice(0, 3),
    lien: lien,
    autres_liens: email || lien ? [] : liensDe(src, ctx.liens).slice(0, 3),
    mail_objet: String(o.objet || o.mail_objet || ''),
    mail_corps: String(o.corps || o.mail_corps || ''),
    secours: ''
  };
}

/** Fiche minimale quand la rédaction n'a pas abouti : l'annonce apparaît quand même, avec le mail type. */
function itemSecours(u, cause, ctx) {
  const pool = emailsDe(u.texte);
  return {
    ref: u.cle + '_s',
    numero: u.numero,
    titre: u.titre || 'Annonce',
    niveau: niveauParDefaut(u.section),
    score: u.score > 0 ? u.score : 50,
    raison: '', details: '', description: '', contact_nom: '',
    contact_email: pool.length === 1 ? pool[0] : '',
    autres_emails: pool.length === 1 ? [] : pool.slice(0, 3),
    lien: '',
    autres_liens: pool.length === 1 ? [] : liensDe(u.texte, ctx.liens).slice(0, 3),
    mail_objet: '', mail_corps: '',
    secours: cause
  };
}

function niveauParDefaut(section) {
  return /^OFFRES/i.test(section || '') ? 'haute' : 'basse';
}

function emailsDe(t) {
  const vus = {}, out = [];
  (String(t || '').match(EMAIL_RE) || []).forEach(function (e) {
    e = e.replace(/(\.[a-z]{2,})[A-ZÀ-Ý].*$/, '$1');     // "contact@prod.frMerci" → "contact@prod.fr"
    const k = e.toLowerCase();
    if (!vus[k]) { vus[k] = true; out.push(e); }
  });
  return out;
}

/** N'accepte qu'une adresse présente dans le texte source. tolerant : corrige une faute de frappe, ou prend l'unique adresse. */
function choisirEmail(donne, pool, tolerant) {
  donne = String(donne || '').trim().toLowerCase().replace(/^mailto:/, '');
  if (!donne) return '';
  for (let i = 0; i < pool.length; i++) { if (pool[i].toLowerCase() === donne) return pool[i]; }
  if (!tolerant) return '';                               // bloc non découpé : mieux vaut aucun contact qu'un mauvais
  const proches = pool.filter(function (p) { return distance(p.toLowerCase(), donne) <= 2; });
  if (proches.length === 1) return proches[0];
  return pool.length === 1 ? pool[0] : '';
}

function distance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 99;
  let prev = [];
  for (let j = 0; j <= b.length; j++) prev.push(j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1)));
    }
    prev = cur;
  }
  return prev[b.length];
}

// ====================== APPELS API ======================
/**
 * Envoie une ou plusieurs requêtes (en parallèle au-delà d'une) et renvoie, dans le même ordre,
 * { ok, content, finish } ou { ok: false, erreur, config?, transitoire? }.
 * Gère seul : 429 / 5xx / réseau (2 nouvelles tentatives), HTTP 400 (retrait du mode JSON puis du paramètre thinking).
 */
function appeler(charges) {
  const cle = PropertiesService.getScriptProperties().getProperty('MIMO_API_KEY');
  if (!cle) {
    return charges.map(function () { return { ok: false, config: true, erreur: 'Propriété de script MIMO_API_KEY manquante.' }; });
  }
  lireReglagesApi();
  const res = [];
  const opts = charges.map(function () { return { json: JSON_MODE && !ETAT.sansJson, sansThinking: !DISABLE_THINKING || ETAT.sansThinking }; });
  let enCours = charges.map(function (c, i) { return i; });
  let pause = 0;
  const t0 = Date.now();

  for (let tour = 0; tour < 5 && enCours.length; tour++) {
    if (pause) Utilities.sleep(pause);
    pause = 0;
    const reps = envoyer(enCours.map(function (i) { return requeteHttp(charges[i], opts[i], cle); }));
    const suite = [];
    enCours.forEach(function (i, k) {
      const r = lireReponse(reps[k]);
      res[i] = r;
      if (r.ok) { noterReglagesApi(opts[i]); return; }
      if (r.code === 400 && opts[i].json) { opts[i].json = false; suite.push(i); return; }                    // repli 1 : sans mode JSON
      if (r.code === 400 && !opts[i].sansThinking) { opts[i].sansThinking = true; suite.push(i); return; }    // repli 2 : sans « thinking »
      if (r.transitoire && tour < 2) { suite.push(i); pause = Math.max(pause, r.attente || (tour ? 6000 : 2000)); }
    });
    enCours = suite;
  }
  const ok = res.filter(function (r) { return r.ok; }).length;
  Logger.log('API ' + (Date.now() - t0) + ' ms | ' + ok + '/' + charges.length + ' réponse(s) | cumul tokens : ' +
    ETAT.tokensIn + ' entrée, ' + ETAT.tokensOut + ' sortie');
  return res;
}

function requeteHttp(charge, opt, cle) {
  const payload = {
    model: MODEL,
    messages: [
      { role: 'system', content: charge.systeme },
      { role: 'user', content: charge.user }
    ],
    temperature: charge.temperature,
    max_completion_tokens: opt.sansThinking ? Math.max(charge.maxTokens, TOKENS_SI_THINKING) : charge.maxTokens
  };
  if (opt.json) payload.response_format = { type: 'json_object' };
  if (!opt.sansThinking) payload.thinking = { type: 'disabled' };
  return {
    url: BASE_URL + '/chat/completions',
    method: 'post',
    contentType: 'application/json',
    headers: { 'api-key': cle },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };
}

function envoyer(reqs) {
  if (reqs.length > 1) {
    try { return UrlFetchApp.fetchAll(reqs); }
    catch (e) { Logger.log('Envoi groupé impossible (' + e.message + ') : envoi un par un.'); }
  }
  return reqs.map(function (rq) {
    try {
      return UrlFetchApp.fetch(rq.url, {
        method: rq.method, contentType: rq.contentType, headers: rq.headers, payload: rq.payload, muteHttpExceptions: true
      });
    } catch (e) {
      return { exception: String((e && e.message) || e) };
    }
  });
}

function lireReponse(rep) {
  if (!rep || rep.exception) return { ok: false, transitoire: true, erreur: 'Réseau : ' + (rep ? rep.exception : 'pas de réponse') };
  const code = rep.getResponseCode();
  const body = rep.getContentText();
  if (code !== 200) {
    const out = { ok: false, code: code, erreur: 'HTTP ' + code + ' : ' + body.slice(0, 300) };
    if (code === 401 || code === 402 || code === 403) out.config = true;
    else if (code === 429 || code === 408 || code >= 500) {
      out.transitoire = true;
      const h = rep.getHeaders() || {};
      const ra = parseInt(h['Retry-After'] || h['retry-after'] || '', 10);
      if (ra > 0) out.attente = Math.min(ra, 20) * 1000;
    }
    return out;
  }
  let json;
  try { json = JSON.parse(body); } catch (e) { return { ok: false, transitoire: true, erreur: 'Réponse non JSON : ' + body.slice(0, 200) }; }
  const choice = json.choices && json.choices[0];
  if (!choice) return { ok: false, transitoire: true, erreur: 'Réponse sans choices : ' + body.slice(0, 200) };
  let content = choice.message ? choice.message.content : '';
  if (Array.isArray(content)) content = content.map(function (p) { return (p && p.text) || ''; }).join('');
  const u = json.usage || {};
  ETAT.appels++;
  ETAT.tokensIn += u.prompt_tokens || 0;
  ETAT.tokensOut += u.completion_tokens || 0;
  return { ok: true, content: String(content || ''), finish: choice.finish_reason || '' };
}

/** Options que l'API a refusées récemment (mémorisées 6 h pour ne pas retenter à chaque passage). */
function lireReglagesApi() {
  if (ETAT.reglagesLus) return;
  ETAT.reglagesLus = true;
  try {
    const c = CacheService.getScriptCache().getAll(['mimo_sans_json', 'mimo_sans_thinking']);
    if (c.mimo_sans_json) ETAT.sansJson = true;
    if (c.mimo_sans_thinking) ETAT.sansThinking = true;
  } catch (e) { /* cache indisponible */ }
}

function noterReglagesApi(opt) {
  const cache = CacheService.getScriptCache();
  if (JSON_MODE && !opt.json && !ETAT.sansJson) {
    ETAT.sansJson = true;
    try { cache.put('mimo_sans_json', '1', 21600); } catch (e) { /* tant pis */ }
    Logger.log("L'API refuse response_format : mode JSON abandonné (passe JSON_MODE à false pour éviter l'essai).");
  }
  if (DISABLE_THINKING && opt.sansThinking && !ETAT.sansThinking) {
    ETAT.sansThinking = true;
    try { cache.put('mimo_sans_thinking', '1', 21600); } catch (e) { /* tant pis */ }
    Logger.log("⚠ L'API refuse thinking: disabled : les appels consomment des tokens de raisonnement.");
  }
}

// ====================== TEXTE DU MAIL ======================
/** Mail → texte nettoyé + annonces. Essaie le HTML et le texte brut, garde la version qui se découpe le mieux. */
function preparer(message) {
  const v = choisirVariante(message);
  const d = v.d;
  let units = d.units, mode = 'annonces';
  if (d.annonces.length < 3) {
    Logger.log('Structure du mail non reconnue : repli sur le découpage par blocs.');
    mode = 'blocs';
    units = chunkText(v.texte, CHUNK_FALLBACK_CHARS).map(function (c, i) {
      return { cle: CLE_BLOC + i, numero: null, titre: 'Bloc ' + (i + 1), section: '', keep: true, texte: c, raw: true, absorbe: [] };
    });
  }
  return {
    msgId: message.getId(),
    threadId: message.getThread().getId(),
    mailDate: message.getDate(),
    source: v.source,
    liens: v.liens,
    mode: mode,
    units: units,
    nbDetectees: d.annonces.length,
    manquantes: mode === 'annonces' ? d.manquantes : [],
    erreurs: []
  };
}

function choisirVariante(message) {
  const cands = variantes(message);
  let best = cands[0];
  if (cands.length === 2) {
    const h = cands[0], p = cands[1];
    if (p.note > h.note || (p.note === h.note && h.lignes < p.lignes * 0.5)) best = p;
    Logger.log('Découpage — html : ' + h.d.annonces.length + ' annonce(s), texte brut : ' + p.d.annonces.length + ' → version « ' + best.source + ' ».');
  }
  return best;
}

function variantes(message) {
  const cands = [];
  const html = String(message.getBody() || '');
  if (UTILISER_HTML && /<(?:br|p|div|table|td|li|a)\b/i.test(html)) {
    const lh = [];
    cands.push(variante('html', htmlVersTexte(html, lh), lh));
  }
  let plain = '';
  try { plain = String(message.getPlainBody() || ''); } catch (e) { plain = ''; }
  if (plain.length > 200 || !cands.length) {
    const lp = [];
    cands.push(variante('texte', plain.length > 200 ? plain : texteSimple(html), lp));
  }
  return cands;
}

function variante(source, brut, liens) {
  const texte = cleanMail(brut, liens);
  const d = decouper(texte);
  const gardees = d.annonces.filter(function (a) { return a.keep; }).length;
  return { source: source, texte: texte, liens: liens, d: d, note: gardees * 1000 + d.annonces.length, lignes: texte.split('\n').length };
}

/** Dernier recours quand il n'y a ni vrai HTML ni texte brut : on retire simplement les balises. */
function texteSimple(html) {
  return decoderEntites(String(html || '')
    .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ''));
}

const ENTITES = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  hellip: '…', ndash: '–', mdash: '—', euro: '€', deg: '°', copy: '©', reg: '®', trade: '™', bull: '•', middot: '·', times: '×',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', acirc: 'â', auml: 'ä', ccedil: 'ç', icirc: 'î', iuml: 'ï',
  ocirc: 'ô', ouml: 'ö', ugrave: 'ù', ucirc: 'û', uuml: 'ü', yuml: 'ÿ', oelig: 'œ', aelig: 'æ', ntilde: 'ñ',
  Eacute: 'É', Egrave: 'È', Ecirc: 'Ê', Euml: 'Ë', Agrave: 'À', Acirc: 'Â', Ccedil: 'Ç', Icirc: 'Î', Iuml: 'Ï',
  Ocirc: 'Ô', Ugrave: 'Ù', Ucirc: 'Û', OElig: 'Œ', AElig: 'Æ', Ntilde: 'Ñ'
};

function decoderEntites(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, function (m, e) {
    if (e.charAt(0) === '#') {
      const code = e.charAt(1).toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!code || code > 0x10ffff) return m;
      try { return String.fromCodePoint(code); } catch (err) { return m; }
    }
    if (Object.prototype.hasOwnProperty.call(ENTITES, e)) return ENTITES[e];
    const bas = e.toLowerCase();
    return Object.prototype.hasOwnProperty.call(ENTITES, bas) ? ENTITES[bas] : m;
  });
}

/**
 * HTML → texte en gardant la structure : retours à la ligne des blocs, numéros des listes <ol>,
 * adresses des liens (mailto en clair, http en repères [lienN site]).
 */
function htmlVersTexte(html, liens) {
  const s = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1\s*>/gi, '');
  const out = [];
  const listes = [];      // listes ouvertes : { ol, n }
  const ancres = [];      // liens ouverts : { href, debut }
  const BLOC = /^(p|div|tr|table|tbody|thead|ul|ol|h[1-6]|blockquote|section|article|header|footer|pre|hr|dl|dt|dd|center)$/;
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  const texte = function (brut) { if (brut) out.push(decoderEntites(brut).replace(/\s+/g, ' ')); };
  let last = 0, m;

  while ((m = re.exec(s)) !== null) {
    texte(s.slice(last, m.index));
    last = re.lastIndex;
    const ferme = m[1] === '/', tag = m[2].toLowerCase(), attrs = m[3];
    if (tag === 'br') out.push('\n');
    else if (tag === 'li') {
      if (ferme) out.push('\n');
      else {
        const l = listes[listes.length - 1];
        if (l && l.ol) {
          const v = attrs.match(/\bvalue\s*=\s*["']?(\d+)/i);
          if (v) l.n = parseInt(v[1], 10);
          out.push('\n' + l.n + '. ');
          l.n++;
        } else out.push('\n- ');
      }
    } else if (tag === 'ol' || tag === 'ul') {
      if (ferme) listes.pop();
      else {
        const st = attrs.match(/\bstart\s*=\s*["']?(\d+)/i);
        listes.push({ ol: tag === 'ol', n: st ? parseInt(st[1], 10) : 1 });
      }
      out.push('\n');
    } else if (tag === 'td' || tag === 'th') {
      if (ferme) out.push(' ');
    } else if (tag === 'a') {
      if (!ferme) {
        const h = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        ancres.push({ href: h ? decoderEntites(h[1] || h[2] || h[3] || '') : '', debut: out.length });
      } else {
        const a = ancres.pop();
        if (a && a.href) out.push(suffixeLien(a.href, out.slice(a.debut).join(''), liens));
      }
    } else if (BLOC.test(tag)) out.push('\n');
  }
  texte(s.slice(last));
  return out.join('');
}

function suffixeLien(href, texteAncre, liens) {
  href = String(href || '').trim();
  if (/^mailto:/i.test(href)) {
    let adr = href.slice(7).split('?')[0];
    try { adr = decodeURIComponent(adr); } catch (e) { /* on garde tel quel */ }
    return adr && texteAncre.toLowerCase().indexOf(adr.toLowerCase()) < 0 ? ' ' + adr + ' ' : '';
  }
  if (/^https?:\/\//i.test(href) && texteAncre.replace(/\s+/g, '')) return ' ' + refLien(href, liens) + ' ';   // lien sans texte = image, ignoré
  return '';
}

function domaine(url) {
  return String(url || '').replace(/^https?:\/\//i, '').split(/[\/?#]/)[0].replace(/^www\./i, '').slice(0, 30);
}

/** Enregistre une adresse web et renvoie son repère court « [lien3 site.fr] » (moins de tokens, et retrouvable pour le digest). */
function refLien(url, liens) {
  let k = liens.indexOf(url);
  if (k < 0) { liens.push(url); k = liens.length - 1; }
  return '[lien' + (k + 1) + ' ' + domaine(url) + ']';
}

function cleanMail(t, liens) {
  t = String(t || '')
    .replace(/\r/g, '')
    .replace(/[   ]/g, ' ')
    .replace(/[​‌‍﻿­]/g, '');
  if (liens) {
    t = t.replace(/<?(https?:\/\/[^\s<>"]+)>?/gi, function (m, url) {
      const fin = (url.match(/[)\].,;:!?»'"]+$/) || [''])[0];
      const propre = fin ? url.slice(0, url.length - fin.length) : url;
      return ' ' + refLien(propre, liens) + fin + ' ';
    }).replace(/(\[lien\d+ [^\]]*\])(\s*\1)+/g, '$1');
  }
  return t
    .replace(/^[ \t]*[-=_*~#•·.]{4,}[ \t]*$/gm, '')      // lignes de séparation décoratives
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ====================== DÉCOUPAGE EN ANNONCES ======================
function extractAnnonces(text) {
  return decouper(text).annonces;
}

/**
 * Découpe le mail en annonces.
 * 1) Lit le sommaire (suite "1. … 2. … 3. …" de lignes courtes) → numéros + titres fiables.
 * 2) Retrouve chaque "N. Titre" dans le corps, après "Les Annonces", sans tenir compte des retours à la ligne,
 *    des accents ni de la ponctuation qui suit le numéro ; puis, pour celles qui manquent, cherche le numéro
 *    en début de ligne ou le titre seul, entre les deux annonces voisines déjà trouvées.
 * 3) Repère les rubriques n'importe où dans le texte, même collées.
 * 4) Ne perd rien : une annonce du sommaire non retrouvée est signalée, et son texte est analysé avec
 *    l'annonce précédente ou comme bloc de la rubrique.
 */
function decouper(text) {
  text = String(text || '');

  // --- Fin du mail : dernière occurrence de "Fin du Mail"
  let endIdx = -1, me;
  const reEnd = /Fin\s+du\s+Mail/g;
  while ((me = reEnd.exec(text)) !== null) endIdx = me.index;
  const body = endIdx > 0 ? text.slice(0, endIdx) : text;

  // --- Sommaire : première suite croissante de lignes "N. titre"
  let chain = [], off = 0;
  body.split('\n').forEach(function (ln) {
    const m = ln.match(NUM_LINE);
    if (m) {
      const n = parseInt(m[1], 10);
      const last = chain.length ? chain[chain.length - 1].n : 0;
      if (n === 1 && chain.length < 5) chain = [{ n: n, titre: m[2], off: off, len: ln.length }];
      else if (n > last && n <= last + 3) chain.push({ n: n, titre: m[2], off: off, len: ln.length });
    }
    off += ln.length + 1;
  });
  const aSommaire = chain.length >= 3;
  const info = { sommaire: aSommaire ? chain.length : 0, startTrouve: false, nbRubriques: 0, parTitre: 0, parRepli: 0 };

  // --- Début de la zone des annonces
  let start = 0, list;
  const reStart = /Les\s+Annonces/g;
  if (aSommaire) {
    list = chain.map(function (c) {
      const t = titreSommaire(c.titre);
      return { n: c.n, titre: t, pli: plier(t).s };
    });
    const der = chain[chain.length - 1];
    reStart.lastIndex = der.off;
    let m = reStart.exec(body);
    if (!m) { reStart.lastIndex = chain[0].off; m = reStart.exec(body); }
    if (m) { start = m.index + m[0].length; info.startTrouve = true; }
    else {
      // Lignes rapprochées = vrai sommaire : les annonces sont après. Lignes espacées = ce sont déjà les annonces.
      const pas = (der.off - chain[0].off) / (chain.length - 1);
      start = pas < 200 ? der.off + der.len : chain[0].off;
    }
  } else {
    list = [];
    for (let n = 1; n <= 300; n++) list.push({ n: n, titre: '', pli: '' });
    let m, last = -1;
    while ((m = reStart.exec(body)) !== null) last = m.index + m[0].length;
    if (last >= 0) { start = last; info.startTrouve = true; }
  }

  const zone = body.slice(start);

  // --- Rubriques (positions dans la zone)
  const heads = [];
  SECTION_DEFS.forEach(function (def) {
    const re = new RegExp(def.re.source, 'g');
    let m;
    while ((m = re.exec(zone)) !== null) {
      heads.push({ pos: m.index, len: m[0].length, keep: def.keep, nom: def.nom });
      if (m[0].length === 0) re.lastIndex++;
    }
  });
  heads.sort(function (a, b) { return a.pos - b.pos; });
  info.nbRubriques = heads.length;

  // --- Position de chaque annonce
  const pos = [];
  for (let i = 0; i < list.length; i++) pos.push(-1);
  if (aSommaire) {
    const vue = plier(zone);
    let from = 0;
    list.forEach(function (it, i) {                       // a) numéro + début du titre, dans l'ordre
      const j = locateTitre(vue, it.n, it.pli, from);
      if (j >= 0) { pos[i] = vue.map[j]; from = j + 1; info.parTitre++; }
    });
    for (let i = 0; i < list.length; i++) {                // b) les autres, entre leurs voisines
      if (pos[i] >= 0) continue;
      let deb = 0, fin = zone.length;
      for (let a = i - 1; a >= 0; a--) { if (pos[a] >= 0) { deb = pos[a] + 1; break; } }
      for (let b = i + 1; b < list.length; b++) { if (pos[b] >= 0) { fin = pos[b]; break; } }
      pos[i] = locateRepli(zone, vue, list[i], deb, fin);
      if (pos[i] >= 0) info.parRepli++;
    }
  } else {
    let from = 0, miss = 0;                               // pas de sommaire : numéros en début de ligne, dans l'ordre
    for (let i = 0; i < list.length; i++) {
      const p = locateRepli(zone, null, list[i], from, zone.length);
      if (p < 0) { if (++miss > 10) break; continue; }
      miss = 0;
      pos[i] = p;
      from = p + 1;
    }
  }

  // --- Construction des annonces
  const found = [];
  list.forEach(function (it, i) { if (pos[i] >= 0) found.push({ n: it.n, titre: it.titre, pos: pos[i], idx: i }); });
  const parIdx = {};
  const annonces = found.map(function (f, i) {
    let end = i + 1 < found.length ? found[i + 1].pos : zone.length;
    for (let h = 0; h < heads.length; h++) {          // on coupe à la rubrique suivante (souvent collée à la fin)
      if (heads[h].pos > f.pos) { if (heads[h].pos < end) end = heads[h].pos; break; }
    }
    let sec = null;
    for (let h = 0; h < heads.length; h++) { if (heads[h].pos < f.pos) sec = heads[h]; else break; }

    const texte = zone.slice(f.pos, end).trim();
    const titre = cleanTitle(f.titre || texte.split('\n')[0].replace(/^\s*\d{1,3}\s*[.)]\s*/, '')) || 'Annonce ' + f.n;
    const a = {
      cle: f.n,
      numero: f.n,
      titre: titre,
      section: sec ? sec.nom : '',
      keep: sec ? sec.keep : heads.length === 0,
      texte: texte,
      pos: f.pos,
      raw: false,
      absorbe: []
    };
    parIdx[f.idx] = a;
    return a;
  });

  // --- Annonces attendues mais non retrouvées : signalées, et rattachées à l'annonce qui contient sans doute leur texte
  const manquantes = [];
  list.forEach(function (it, i) {
    if (pos[i] >= 0) return;
    let P = null, N = null;
    for (let a = i - 1; a >= 0; a--) { if (parIdx[a]) { P = parIdx[a]; break; } }
    for (let b = i + 1; b < list.length; b++) { if (parIdx[b]) { N = parIdx[b]; break; } }
    if (!aSommaire && !N) return;                      // sans sommaire, seuls les trous dans la numérotation comptent
    if (!((P && P.keep) || (N && N.keep) || (!P && !N))) return;   // entourée de rubriques non suivies : sans intérêt
    manquantes.push({ numero: it.n, titre: cleanTitle(it.titre), avec: P && P.keep ? P.numero : null });
    if (P && P.keep) { P.absorbe.push(it.n); P.raw = true; }       // analysée comme bloc : le modèle séparera les annonces
  });

  // --- Texte d'une rubrique « comédiens » rattaché à aucune annonce (avant la première retrouvée) : analysé comme bloc
  const orphelins = [];
  heads.forEach(function (h, k) {
    if (!h.keep) return;
    const debut = h.pos + h.len;
    let fin = k + 1 < heads.length ? heads[k + 1].pos : zone.length;
    for (let i = 0; i < annonces.length; i++) {
      if (annonces[i].pos >= h.pos) { if (annonces[i].pos < fin) fin = annonces[i].pos; break; }
    }
    const t = zone.slice(debut, fin).trim();
    if (t.length < ORPHELIN_MIN_CHARS) return;
    chunkText(t, CHUNK_FALLBACK_CHARS).forEach(function (c) { orphelins.push({ section: h.nom, texte: c, pos: debut }); });
  });

  const units = annonces.filter(function (a) { return a.keep; });
  orphelins.forEach(function (o, i) {
    units.push({ cle: CLE_BLOC + i, numero: null, titre: 'Texte non découpé (' + o.section + ')', section: o.section, keep: true,
      texte: o.texte, pos: o.pos, raw: true, absorbe: [] });
  });
  units.sort(function (a, b) { return a.pos - b.pos; });

  return { annonces: annonces, units: units, heads: heads, info: info, manquantes: manquantes, nbOrphelins: orphelins.length };
}

/** Titre d'une ligne de sommaire, sans repère de lien ni points de suite. */
function titreSommaire(t) {
  return String(t || '').replace(/\[lien\d+[^\]]*\]/g, ' ').replace(/\s*(\.{3,}|…).*$/, '').replace(/\s+/g, ' ').trim();
}

const PLI_SPECIAUX = { '’': "'", '‘': "'", '`': "'", '´': "'", '–': '-', '—': '-', '«': '"', '»': '"', '“': '"', '”': '"' };

/**
 * Vue « pliée » d'un texte pour la recherche : minuscules, sans accents, espaces et retours à la ligne réduits à un espace.
 * map[i] donne la position, dans le texte d'origine, du caractère i de la vue.
 */
function plier(s) {
  s = String(s || '');
  const out = [], map = [];
  let espace = true;
  for (let i = 0; i < s.length; i++) {
    let c = s.charAt(i);
    if (c === ' ' || c === '\n' || c === '\t' || c === '\r') {
      if (!espace) { out.push(' '); map.push(i); espace = true; }
      continue;
    }
    espace = false;
    if (c.charCodeAt(0) > 127) {
      if (PLI_SPECIAUX[c]) c = PLI_SPECIAUX[c];
      else {
        const d = c.normalize('NFD');
        if (d.length > 1 && d.charCodeAt(1) >= 0x300 && d.charCodeAt(1) <= 0x36f) c = d.charAt(0);
      }
    }
    const bas = c.toLowerCase();
    out.push(bas.length === 1 ? bas : c);
    map.push(i);
  }
  if (out.length && out[out.length - 1] === ' ') { out.pop(); map.pop(); }
  return { s: out.join(''), map: map };
}

function echapper(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Cherche « N. début du titre » dans la vue pliée, à partir de from. Renvoie l'index dans la vue, ou -1. */
function locateTitre(vue, n, pli, from) {
  const lens = [40, 24, 14];
  for (let k = 0; k < lens.length; k++) {
    const p = pli.slice(0, lens[k]).trim();
    if (p.length < 8) continue;
    const re = new RegExp('(^|[^0-9])' + n + ' ?[.)\\-:] ?' + echapper(p), 'g');
    re.lastIndex = from;
    const m = re.exec(vue.s);
    if (m) return m.index + m[1].length;
  }
  return -1;
}

/** Replis, limités à [deb, fin[ : numéro en début de ligne, puis titre seul. Renvoie la position dans la zone, ou -1. */
function locateRepli(zone, vue, it, deb, fin) {
  const re = new RegExp('(?:^|\\n)[ \\t]*' + it.n + '[ \\t]*[.)][ \\t]', 'g');
  re.lastIndex = deb;
  const m = re.exec(zone);
  if (m && m.index < fin) return m.index + m[0].search(/\d/);

  if (vue && it.pli && it.pli.length >= 12) {
    const a = indexVue(vue, deb), b = indexVue(vue, fin);
    const lens = [40, 24, 14];
    for (let k = 0; k < lens.length; k++) {
      const p = it.pli.slice(0, lens[k]).trim();
      if (p.length < 12) continue;
      const j = vue.s.indexOf(p, a);
      if (j >= 0 && j + p.length <= b) {
        let p0 = vue.map[j];
        const avant = zone.slice(Math.max(0, p0 - 10), p0).match(/(\d{1,3})\s*[.)\-–—:]?\s*$/);
        if (avant && parseInt(avant[1], 10) === it.n) p0 -= avant[0].length;
        return p0;
      }
    }
  }
  return -1;
}

/** Premier index de la vue dont la position d'origine est ≥ pos. */
function indexVue(vue, pos) {
  let lo = 0, hi = vue.map.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (vue.map[mid] < pos) lo = mid + 1; else hi = mid;
  }
  return lo;
}

function cleanTitle(t) {
  t = String(t || '').replace(/\[lien\d+[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  // enlève un intitulé de rubrique collé à la fin du titre ("étudiantLOCATION : ...")
  t = t.replace(/([a-zà-ÿ0-9)\]!?.])([A-ZÉ]{5,}.*)$/, '$1');
  return t.slice(0, 120).trim();
}

// ====================== MISE EN FORME POUR LE MODÈLE ======================
function rubriqueCourte(section) {
  if (/^OFFRES/i.test(section || '')) return 'offre';
  if (/^RECHERCHES?/i.test(section || '')) return 'projet';
  return '';
}

function enTete(u) {
  const r = (u.raw ? ['bloc'] : []).concat(rubriqueCourte(u.section) || []).join(', ');
  return '### ' + u.cle + (r ? ' (' + r + ')' : '');
}

/** Garde le début et la fin (là où se trouve en général le contact) d'un texte trop long. */
function tronquer(t, max) {
  t = String(t || '');
  if (t.length <= max) return t;
  const queue = Math.floor(max * 0.3);
  return t.slice(0, max - queue).replace(/\s+$/, '') + '\n[…]\n' + t.slice(t.length - queue).replace(/^\s+/, '');
}

/** Passe 1 : texte abrégé, repères de liens réduits à « [lien] ». */
function blocTri(u) {
  const max = u.raw ? CHUNK_FALLBACK_CHARS : TRI_ANNONCE_CHARS;
  return enTete(u) + '\n' + tronquer(u.texte, max).replace(/\[lien\d+[^\]]*\]/g, '[lien]');
}

/** Passe 2 : texte plus complet ; si la coupe masque un email, il est rappelé en dernière ligne. */
function blocRedac(u) {
  const max = u.raw ? Math.max(CHUNK_FALLBACK_CHARS, 2 * MAX_ANNONCE_CHARS) : MAX_ANNONCE_CHARS;
  let t = tronquer(u.texte, max);
  if (t.length < u.texte.length) {
    const caches = emailsDe(u.texte).filter(function (e) { return t.indexOf(e) < 0; });
    if (caches.length) t += "\nEmails de l'annonce : " + caches.join(', ');
  }
  const r = rubriqueCourte(u.section);
  const accroche = u.angle ? ' — accroche : ' + u.angle : '';
  return (u.raw ? '### BLOC' + (r ? ' (' + r + ')' : '') : enTete(u)) + accroche + '\n' + t;
}

function makeBatches(units, bloc, maxAnnonces, maxChars) {
  const batches = [];
  let cur = [], chars = 0;
  units.forEach(function (u) {
    const len = bloc(u).length;
    if (cur.length && (cur.length >= maxAnnonces || chars + len > maxChars)) {
      batches.push(cur); cur = []; chars = 0;
    }
    cur.push(u);
    chars += len;
  });
  if (cur.length) batches.push(cur);
  return batches;
}

function chunkText(text, size) {
  const chunks = [];
  let cur = '';
  String(text).split('\n').forEach(function (line) {
    while (line.length > size) {
      if (cur) { chunks.push(cur); cur = ''; }
      chunks.push(line.slice(0, size));
      line = line.slice(size);
    }
    if (cur.length + line.length + 1 > size) { chunks.push(cur); cur = ''; }
    cur += (cur ? '\n' : '') + line;
  });
  if (cur) chunks.push(cur);
  return chunks;
}

// ====================== LIENS ======================
/** Lien de candidature donné par le modèle → vraie adresse, seulement si elle figure dans le texte de l'annonce. */
function resoudreLien(v, src, liens) {
  v = String(v || '').trim();
  if (!v) return '';
  const m = v.match(/lien\s*(\d+)/i);
  if (m) {
    const k = parseInt(m[1], 10);
    return liens[k - 1] && new RegExp('\\[lien' + k + '[ \\]]').test(src) ? liens[k - 1] : '';
  }
  const brut = v.replace(/^https?:\/\//i, '').replace(/[)\].,;]+$/, '');
  if (brut.length >= 6 && /\.[a-z]{2,}/i.test(brut) && src.toLowerCase().indexOf(brut.toLowerCase()) >= 0) return 'https://' + brut;
  return '';
}

function liensDe(src, liens) {
  const out = [];
  const re = /\[lien(\d+)[^\]]*\]/g;
  let m;
  while ((m = re.exec(String(src || ''))) !== null) {
    const url = liens[parseInt(m[1], 10) - 1];
    if (url && out.indexOf(url) < 0) out.push(url);
  }
  return out;
}

/** Texte déjà échappé : remplace les repères « [lien3 site.fr] » par de vrais liens cliquables. */
function avecLiens(html, liens) {
  return String(html).replace(/\[lien(\d+)[^\]]*\]/g, function (m, k) {
    const url = liens[parseInt(k, 10) - 1];
    return url ? '<a href="' + esc(url) + '">' + esc(domaine(url)) + '</a>' : '';
  });
}

/** Adresse du compte Google qui fait tourner le script. */
function compteScript() {
  if (ETAT.compte === undefined) {
    try { ETAT.compte = Session.getEffectiveUser().getEmail() || ''; } catch (e) { ETAT.compte = ''; }
  }
  return ETAT.compte;
}

/** Destinataire du digest et des alertes : DIGEST_EMAIL, ou à défaut le compte du script. */
function destinataire() {
  const d = (typeof DIGEST_EMAIL !== 'undefined' && DIGEST_EMAIL) ? String(DIGEST_EMAIL).trim() : '';
  return d || compteScript();
}

function lienGmail(ancre) {
  const c = compteScript();
  return 'https://mail.google.com/mail/' + (c ? '?authuser=' + encodeURIComponent(c) : 'u/0/') + '#' + ancre;
}

// ====================== MAIL DE CANDIDATURE ======================
function fallbackMail(a) {
  const p = pf(), age = ageActuel();
  const details = joindre([p.tailleCm ? tailleTxt(p.tailleCm) : '', p.physique], ', ');
  return 'Bonjour,\n\n' +
    'Le projet « ' + a.titre + " » m'a donné envie de me présenter : " + genreInfo().metier +
    (age ? ' de ' + age + ' ans' : '') + (details ? ' (' + details + ')' : '') +
    (p.formation ? ', ' + p.formation : '') + (p.ville ? ', je vis à ' + p.ville + ' et' : ', je') + ' suis très disponible.\n\n' +
    (p.portfolio ? 'Vous trouverez mon portfolio ici : [PORTFOLIO]\n\n' : '') +
    "Au plaisir d'échanger avec vous,";
}

/** Bloc de signature ajouté à chaque mail. */
function signatureMail() {
  const p = pf();
  return joindre([p.nom, p.telephone, p.email], '\n');
}

/** Retire une signature déjà écrite par le modèle (nom, prénom, téléphone en fin de mail). */
function sansSignature(corps) {
  const nom = norm(pf().nom), prenom = nom.split(' ')[0];
  const email = pf().email.toLowerCase();
  const lignes = String(corps || '').replace(/\s+$/, '').split('\n');
  while (lignes.length > 1) {
    let derniere = lignes[lignes.length - 1];
    if (email) derniere = derniere.toLowerCase().split(email).join(' ');
    const reste = (' ' + norm(derniere) + ' ')
      .replace(' ' + nom + ' ', ' ').replace(' ' + (prenom || '\u0000') + ' ', ' ')
      .replace(/ (e ?mail|mail|courriel) /g, ' ')
      .replace(/ (tel|telephone|phone|mobile|portable|telefono|cell) /g, ' ')
      .replace(/[\d\s]/g, '');
    if (reste) break;
    lignes.pop();
  }
  return lignes.join('\n').replace(/\s+$/, '');
}

/**
 * Objet et corps définitifs : portfolio inséré, signature unique (nom + téléphone).
 * liensPj : ajoute les liens vers la photo et le CV (quand ils ne partent pas en pièces jointes).
 */
function contenuMail(a, liensPj) {
  const objet = String(a.mail_objet || '').trim() || ('Candidature – ' + a.titre);
  let corps = String(a.mail_corps || '').trim() || fallbackMail(a);
  const portfolio = pf().portfolio;
  corps = corps.replace(/\\n/g, '\n');
  corps = portfolio ? corps.replace(/\[PORTFOLIO\]/gi, portfolio) : corps.replace(/[ \t]*\[PORTFOLIO\]/gi, '');
  corps = sansSignature(corps);
  if (portfolio && corps.indexOf(portfolio) < 0) corps += '\n\nMon portfolio : ' + portfolio;
  if (liensPj && (PHOTO || CV)) {
    // juste sous la ligne du portfolio, avant la formule de politesse
    const ajout = (PHOTO ? '\nMa photo : ' + urlDrive(PHOTO) : '') + (CV ? '\nMon CV artistique : ' + urlDrive(CV) : '');
    if (portfolio) {
      let fin = corps.indexOf('\n', corps.indexOf(portfolio));
      if (fin < 0) fin = corps.length;
      corps = corps.slice(0, fin) + ajout + corps.slice(fin);
    } else {
      // pas de portfolio : avant la formule de politesse (dernière ligne)
      const lignes = corps.split('\n');
      const der = lignes.length > 1 ? lignes.pop() : '';
      corps = lignes.join('\n').replace(/\s+$/, '') + '\n' + ajout + (der ? '\n\n' + der : '');
    }
  }
  const sig = signatureMail();
  return { objet: objet, corps: corps + (sig ? '\n\n' + sig : '') };
}

function buildMailto(email, a) {
  const m = contenuMail(a, true);
  return 'mailto:' + email + '?subject=' + encodeURIComponent(m.objet) + '&body=' + encodeURIComponent(m.corps);
}

// ====================== PHOTO, CV & BROUILLONS ======================
/** Identifiant d'un fichier Drive à partir d'un lien de partage (ou de l'identifiant lui-même). */
function idDrive(v) {
  v = String(v || '').trim();
  const m = v.match(/\/d\/([-\w]{20,})/) || v.match(/[?&]id=([-\w]{20,})/) || v.match(/^([-\w]{20,})$/);
  return m ? m[1] : '';
}

function urlDrive(v) {
  const id = idDrive(v);
  return id ? 'https://drive.google.com/file/d/' + id + '/view' : String(v || '').trim();
}

/** Brouillons Gmail uniquement quand la photo ou le CV doivent partir en vraies pièces jointes. */
function avecBrouillons() {
  return MODE_PJ === 'pieces_jointes' && !!(PHOTO || CV);
}

function piecesJointes() {
  if (ETAT.pj) return ETAT.pj;
  const out = { blobs: [], erreurs: [] };
  [['photo', PHOTO], ['CV', CV]].forEach(function (f) {
    if (!f[1]) return;
    const id = idDrive(f[1]);
    try {
      if (!id) throw new Error('lien Drive non reconnu');
      out.blobs.push(DriveApp.getFileById(id).getBlob());
    } catch (e) { out.erreurs.push(f[0] + ' (' + e.message + ')'); }
  });
  ETAT.pj = out;
  return out;
}

function empreinte(objet, corps) {
  return md5(String(objet + '|' + corps).replace(/\s+/g, '')).slice(0, 8);
}

/** Crée un brouillon (avec photo et CV joints) par annonce qui a un email. Un brouillon déjà créé pour ce mail n'est pas refait. */
function creerBrouillons(res) {
  if (!avecBrouillons()) return;
  const cache = CacheService.getScriptCache();
  const pj = piecesJointes();
  res.nbPj = pj.blobs.length;
  res.pjErreurs = pj.erreurs;
  if (!pj.blobs.length) return;          // rien à joindre finalement : les liens mailto suffisent
  const nouveaux = [];
  res.items.forEach(function (a) {
    if (!a.contact_email) return;
    const k = 'br8_' + res.msgId + '_' + a.ref;
    let id = cache.get(k);
    if (!id) {
      try {
        const m = contenuMail(a);
        const opts = { attachments: pj.blobs };
        if (pf().nom) opts.name = pf().nom;
        const d = GmailApp.createDraft(a.contact_email, m.objet, m.corps, opts);
        id = d.getMessageId();
        cache.put(k, id, 21600);
        nouveaux.push([d.getId(), Math.floor(Date.now() / 1000), empreinte(m.objet, m.corps)]);
      } catch (e) {
        Logger.log('Brouillon impossible pour « ' + a.titre + ' » : ' + e.message);
        return;
      }
    }
    a.brouillon = lienGmail('drafts?compose=' + id);
  });
  if (nouveaux.length && PURGE_BROUILLONS_JOURS) {
    const props = PropertiesService.getScriptProperties();
    let liste = [];
    try { liste = JSON.parse(props.getProperty('brouillons') || '[]'); } catch (e) { liste = []; }
    props.setProperty('brouillons', JSON.stringify(liste.concat(nouveaux).slice(-120)));
  }
}

/**
 * Supprime les brouillons créés par le script il y a plus de PURGE_BROUILLONS_JOURS jours et restés tels quels.
 * Un brouillon dont l'objet ou le texte a été modifié, ou qui a été envoyé, n'est jamais touché.
 */
function purgerBrouillons() {
  if (!PURGE_BROUILLONS_JOURS) return;
  const props = PropertiesService.getScriptProperties();
  const brut = props.getProperty('brouillons');
  if (!brut) return;
  let liste;
  try { liste = JSON.parse(brut); } catch (e) { props.deleteProperty('brouillons'); return; }
  const limite = Math.floor(Date.now() / 1000) - PURGE_BROUILLONS_JOURS * 86400;
  const reste = [];
  let vus = 0, supprimes = 0;
  liste.forEach(function (e) {
    if (e[1] > limite || vus >= 20) { reste.push(e); return; }       // 20 vérifications au plus par passage
    vus++;
    try {
      const d = GmailApp.getDraft(e[0]);
      const m = d.getMessage();
      if (empreinte(m.getSubject(), m.getPlainBody()) === e[2]) { d.deleteDraft(); supprimes++; }
    } catch (err) { /* déjà envoyé ou supprimé à la main */ }
  });
  if (reste.length !== liste.length) props.setProperty('brouillons', JSON.stringify(reste));
  if (supprimes) Logger.log(supprimes + ' ancien(s) brouillon(s) non modifié(s) supprimé(s).');
}

// ====================== DIGEST ======================
const NIVEAUX = {
  haute: { label: '&#128176; R&eacute;mun&eacute;r&eacute;', cls: 'priorite-haute' },
  normale: { label: '&#129534; Frais couverts', cls: 'priorite-normale' },
  basse: { label: '&#129309; B&eacute;n&eacute;vole', cls: 'priorite-basse' }
};

function trierItems(items) {
  const ordre = { haute: 0, normale: 1, basse: 2 };
  return items.slice().sort(function (a, b) {
    return (ordre[a.niveau] - ordre[b.niveau]) || (b.score - a.score) || ((a.numero || 0) - (b.numero || 0));
  });
}

function dedupe(items) {
  const rang = function (it) { return (it.secours ? 1000 : 0) + { haute: 0, normale: 100, basse: 200 }[it.niveau] - it.score / 2; };
  const map = {}, ordre = [];
  items.forEach(function (it) {
    const k = it.numero != null ? 'n' + it.numero : 't' + norm(it.titre);
    if (!map[k]) ordre.push(k);
    if (!map[k] || rang(it) < rang(map[k])) map[k] = it;
  });
  return ordre.map(function (k) { return map[k]; });
}

function numeros(units) {
  return units.map(function (u) { return u.numero != null ? '#' + u.numero + ' ' + String(u.titre || '').slice(0, 50) : u.titre; }).join(' ; ');
}

/** Tout ce que le lecteur doit savoir pour ne pas croire que le digest est complet quand il ne l'est pas. */
function avertissements(res) {
  const out = [];
  if (res.mode === 'blocs') out.push('Structure de la newsletter non reconnue : analyse par blocs, moins précise.');
  if (res.manquantes.length) {
    out.push(res.manquantes.length + ' annonce(s) du sommaire non retrouvée(s) séparément dans le mail : ' +
      res.manquantes.map(function (m) {
        return '#' + m.numero + ' ' + m.titre.slice(0, 50) + (m.avec != null ? ' (analysée avec la #' + m.avec + ')' : '');
      }).join(' ; ') + '.');
  }
  if (res.nonAnalysees.length) {
    out.push(res.nonAnalysees.length + " annonce(s) ou bloc(s) n'ont pas pu être analysés, à lire dans la newsletter : " + numeros(res.nonAnalysees) + '.');
  }
  if (res.derniereErreur) out.push('Dernière erreur rencontrée : ' + res.derniereErreur);
  if (res.pjErreurs && res.pjErreurs.length) out.push('Pièce(s) jointe(s) introuvable(s) sur Drive : ' + res.pjErreurs.join(', ') + '.');
  if (ETAT.sansThinking && DISABLE_THINKING) {
    out.push("L'API a refusé « thinking: disabled » : les appels coûtent plus cher. Vérifie BASE_URL, ou passe DISABLE_THINKING à false.");
  }
  return out;
}

function buildHtml(res, titreMail) {
  const urlMail = lienGmail('all/' + res.threadId);
  const txt = function (s) { return avecLiens(esc(s), res.liens); };

  const cartes = trierItems(res.items).map(function (a) {
    const n = NIVEAUX[a.niveau];
    const num = a.numero != null ? '#' + a.numero + ' ' : '';
    let boutons = '', infos = '';
    if (a.contact_email) {
      const mailto = esc(buildMailto(a.contact_email, a));
      boutons += a.brouillon
        ? '<a class="btn" href="' + esc(a.brouillon) + '">&#9993; Ouvrir le mail (photo + CV joints)</a> <a class="alt" href="' + mailto + '">ou mailto, avec des liens</a>'
        : '<a class="btn" href="' + mailto + '">&#9993; Postuler par mail</a>';
      infos = esc((a.contact_nom ? a.contact_nom + ' — ' : '') + a.contact_email) +
        (a.brouillon ? ' &middot; brouillon enregistr&eacute; dans Gmail' + (res.nbPj ? ' avec ' + res.nbPj + ' pi&egrave;ce(s) jointe(s)' : '') : '');
    }
    if (a.lien) {
      boutons += ' <a class="btn btn2" href="' + esc(a.lien) + '">&#128279; Candidater en ligne</a>';
      if (!a.contact_email) infos = (a.contact_nom ? 'Contact : ' + esc(a.contact_nom) + ' &middot; ' : '') + 'candidature sur ' + esc(domaine(a.lien));
    }
    if (!a.contact_email && !a.lien) {
      infos = '&#9888; Pas de contact direct rep&eacute;r&eacute; : <a href="' + esc(urlMail) + '">voir l\'annonce dans la newsletter</a>.' +
        (a.contact_nom ? ' Contact : ' + esc(a.contact_nom) + '.' : '');
      if (a.autres_emails && a.autres_emails.length) infos += ' Emails cit&eacute;s : ' + a.autres_emails.map(esc).join(', ') + '.';
      if (a.autres_liens && a.autres_liens.length) {
        infos += ' Liens : ' + a.autres_liens.map(function (u) { return '<a href="' + esc(u) + '">' + esc(domaine(u)) + '</a>'; }).join(', ') + '.';
      }
    }
    const secours = a.secours
      ? '<p class="alerte">&#9888; Fiche non r&eacute;dig&eacute;e (' + (a.secours === 'api' ? 'API indisponible' : 'r&eacute;ponse du mod&egrave;le inexploitable') +
        ') : annonce retenue au tri, mail type &agrave; personnaliser.</p>'
      : '';
    return '<div class="carte ' + n.cls + '">' +
      '<div class="badge">' + n.label + ' &middot; ' + a.score + '/100</div>' +
      '<h3>' + esc(num + a.titre) + '</h3>' + secours +
      (a.raison ? '<p><b>Pourquoi toi :</b> ' + txt(a.raison) + '</p>' : '') +
      (a.details ? '<p><b>D&eacute;tails :</b> ' + txt(a.details) + '</p>' : '') +
      (a.description ? '<p>' + txt(a.description) + '</p>' : '') +
      boutons + '<div class="mini">' + infos + '</div></div>';
  }).join('');

  const alertes = avertissements(res);
  const blocAlertes = alertes.length
    ? '<div class="avert"><b>&#9888; &Agrave; savoir</b><ul>' + alertes.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>'
    : '';
  const c = res.conso || { appels: 0, tin: 0, tout: 0 };
  const resume = '<p class="mini">' + res.nbAnalysees + ' annonce(s) analys&eacute;e(s) sur ' + res.nbDetectees + ' d&eacute;tect&eacute;e(s) &middot; ' +
    res.nbTri + ' retenue(s) au tri &middot; ' + res.items.length + ' dans ce digest' +
    (c.appels ? ' &middot; ' + c.appels + ' appel(s) API, ' + c.tin + ' tokens lus + ' + c.tout + ' &eacute;crits' : '') + '</p>';

  return '<html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,Helvetica,sans-serif;background:#f4f4f6;color:#222;margin:0;padding:16px}' +
    'h2{margin:0 0 4px}' +
    '.carte{background:#fff;border-radius:8px;padding:14px 16px;margin:12px 0;border-left:6px solid #999}' +
    '.carte h3{margin:6px 0 8px;font-size:16px}' +
    '.carte p{margin:6px 0;font-size:14px;line-height:1.4}' +
    '.priorite-haute{border-left-color:#2e9e5b}.priorite-normale{border-left-color:#e0a21a}.priorite-basse{border-left-color:#8a8fa0}' +
    '.badge{font-size:12px;font-weight:bold;color:#555}' +
    '.btn{display:inline-block;background:#3b5bdb;color:#fff;text-decoration:none;padding:8px 14px;border-radius:6px;font-size:14px;margin-top:8px}' +
    '.btn2{background:#0b7285}' +
    '.alt{font-size:12px;color:#3b5bdb;margin-left:8px}' +
    '.mini{font-size:12px;color:#777;margin-top:6px}' +
    '.alerte{color:#a04a00;font-size:13px}' +
    '.avert{background:#fff4e5;border-left:6px solid #e8590c;border-radius:8px;padding:10px 16px;margin:12px 0;font-size:13px}' +
    '.avert ul{margin:6px 0 0;padding-left:18px}' +
    '</style></head><body>' +
    '<h2>Annonces cin&eacute;aste pour ' + esc(prenom()) + '</h2>' +
    '<div class="mini">' + esc(titreMail) + ' &middot; <a href="' + esc(urlMail) + '">ouvrir la newsletter</a></div>' + resume + blocAlertes +
    (cartes || '<p>Aucune annonce pertinente dans ce mail.</p>') +
    '<p class="mini">Relis chaque brouillon avant d\'envoyer : les mails sont g&eacute;n&eacute;r&eacute;s automatiquement.</p>' +
    '</body></html>';
}

function sendDigest(res, message) {
  const mailSubject = message.getSubject();
  try { creerBrouillons(res); } catch (e) { Logger.log('Brouillons ignorés : ' + e.message); }
  const subject = 'Cinéaste : ' + res.items.length + ' annonce(s) pour toi — ' + mailSubject;
  const lignes = trierItems(res.items).map(function (a) {
    return '- ' + (a.numero != null ? '#' + a.numero + ' ' : '') + a.titre + ' [' + a.niveau + ', ' + a.score + '/100] ' + (a.contact_email || a.lien || '');
  });
  const plain = (lignes.length ? lignes.join('\n') : 'Aucune annonce pertinente.') +
    avertissements(res).map(function (t) { return '\n\n⚠ ' + t; }).join('');
  GmailApp.sendEmail(destinataire(), subject, plain, {
    htmlBody: buildHtml(res, mailSubject),
    name: 'Cinéaste Casting'
  });
}

function sendAlert(message, err) {
  const mailSubject = message.getSubject();
  GmailApp.sendEmail(destinataire(), "⚠ Cinéaste : échec d'analyse — " + mailSubject,
    'Le mail "' + mailSubject + '" n\'a pas pu être analysé après ' + MAX_TRIES + ' tentatives.\n\nDernière erreur : ' + err +
    '\n\nIl a été marqué comme traité pour ne pas bloquer la suite. Consulte-le directement dans Gmail :\n' +
    lienGmail('all/' + message.getThread().getId()));
}

/** Clé refusée, solde épuisé… : un seul mail d'alerte par 24 h, et les newsletters attendent la réparation. */
function alerteConfig(err, profil) {
  const props = PropertiesService.getScriptProperties();
  const dernier = parseInt(props.getProperty('alerte_config') || '0', 10);
  if (Date.now() - dernier < 24 * 3600 * 1000) return;
  props.setProperty('alerte_config', String(Date.now()));
  if (profil) {
    GmailApp.sendEmail(destinataire(), '⚠ Cinéaste : Profil.gs à corriger',
      'Le script est en pause car Profil.gs contient une erreur :\n- ' + String(err).slice(0, 1500) + '\n\n' +
      'Corrige-la, puis lance verifierProfil(). Les newsletters ne sont pas perdues : elles seront analysées au passage suivant.');
    return;
  }
  GmailApp.sendEmail(destinataire(), '⚠ Cinéaste : accès à l\'API MiMo refusé',
    "Le script n'arrive pas à utiliser l'API (clé MIMO_API_KEY absente ou invalide, solde épuisé, ou mauvais BASE_URL).\n\n" +
    'Erreur : ' + String(err).slice(0, 500) + '\n\n' +
    'Les newsletters ne sont pas perdues : elles restent en attente et seront analysées automatiquement dès que ce sera réparé.');
}

// ====================== OUTILS ======================
function getOrCreateLabel() {
  return GmailApp.getUserLabelByName(GMAIL_LABEL) || GmailApp.createLabel(GMAIL_LABEL);
}

function fmtDate(d) {
  return Utilities.formatDate(d, 'Europe/Paris', 'dd/MM/yyyy');
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\W+/g, ' ').trim();
}

function md5(s) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b < 0 ? b + 256 : b).toString(16)).slice(-2); }).join('');
}

function dernierMessageCineaste() {
  const threads = GmailApp.search('from:' + EXPEDITEUR_NEWSLETTER, 0, 1);
  if (!threads.length) throw new Error('Aucun mail trouvé pour ' + EXPEDITEUR_NEWSLETTER);
  const msgs = threads[0].getMessages();
  return msgs[msgs.length - 1];
}

// ====================== VÉRIFICATION DU PROFIL ======================
const NOMS_JOURS = ['', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

/** Contrôle Profil.gs. Renvoie { erreurs, avertissements } ; rien n'est envoyé. */
function controlerProfil() {
  const err = [], avert = [];
  if (typeof PROFIL === 'undefined' || !PROFIL) {
    err.push('PROFIL introuvable : ajoute le fichier Profil.gs au projet.');
    return { erreurs: err, avertissements: avert };
  }
  const constantes = {
    PHOTO: typeof PHOTO, CV: typeof CV, MODE_PJ: typeof MODE_PJ, DIGEST_EMAIL: typeof DIGEST_EMAIL,
    EXPEDITEUR_NEWSLETTER: typeof EXPEDITEUR_NEWSLETTER, JOURS_ACTIFS: typeof JOURS_ACTIFS, FENETRE_DEBUT: typeof FENETRE_DEBUT,
    FENETRE_FIN: typeof FENETRE_FIN, INTERVALLE_MIN: typeof INTERVALLE_MIN, MODEL: typeof MODEL, BASE_URL: typeof BASE_URL,
    SEUIL_SCORE: typeof SEUIL_SCORE
  };
  const a = function (c) { return constantes[c] !== 'undefined'; };
  Object.keys(constantes).forEach(function (c) {
    if (!a(c)) err.push('Constante ' + c + ' absente de Profil.gs (reprends-la depuis le Profil.gs du dépôt).');
  });

  const inconnus = Object.keys(PROFIL).filter(function (k) { return !Object.prototype.hasOwnProperty.call(PROFIL_DEFAUT, k); });
  if (inconnus.length) avert.push('Champ(s) de PROFIL inconnu(s), donc ignoré(s) : ' + inconnus.join(', ') + ' (faute de frappe ?).');

  const p = pf();
  if (!p.nom) err.push('PROFIL.nom est vide : il sert à la signature des mails.');
  if (!/^(f|femme|female|woman|h|m|homme|male|man)/i.test(p.genre) && !p.rolesGenre) {
    err.push("PROFIL.genre doit valoir 'homme' ou 'femme' ; sinon, décris les rôles visés dans PROFIL.rolesGenre.");
  }
  if (p.naissance && !/^\d{4}-\d{2}-\d{2}$/.test(p.naissance)) err.push("PROFIL.naissance doit être au format 'AAAA-MM-JJ'.");
  const age = ageActuel();
  if (!age) avert.push("Ni âge ni date de naissance : l'âge des rôles ne sera pas vérifié.");
  else if (age < 5 || age > 100) err.push('Âge calculé improbable : ' + age + ' ans. Vérifie PROFIL.age / PROFIL.naissance.');
  if (p.tailleCm && (p.tailleCm < 50 || p.tailleCm > 250)) err.push('PROFIL.tailleCm doit être en centimètres (ex. 175).');
  if (!p.telephone && !p.email) avert.push('Ni téléphone ni email dans PROFIL : la signature ne contiendra que le nom.');
  if (!p.portfolio) avert.push('PROFIL.portfolio est vide : aucun lien de portfolio dans les mails.');
  if (!p.ville) avert.push('PROFIL.ville est vide.');
  if (p.benevole && !p.benevoleHorsZone && !p.zone) avert.push('PROFIL.zone est vide : les projets bénévoles seront acceptés partout.');
  if (p.email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(p.email)) err.push("PROFIL.email n'est pas une adresse valide.");

  if (a('EXPEDITEUR_NEWSLETTER') && !String(EXPEDITEUR_NEWSLETTER || '').trim()) err.push('EXPEDITEUR_NEWSLETTER est vide : le script ne saurait pas quels mails lire.');
  if (!destinataire()) err.push('DIGEST_EMAIL est vide et le compte du script est introuvable : à qui envoyer le digest ?');
  if (a('MODE_PJ') && MODE_PJ !== 'pieces_jointes' && MODE_PJ !== 'liens') err.push("MODE_PJ doit valoir 'pieces_jointes' ou 'liens'.");
  [['PHOTO', a('PHOTO') ? PHOTO : ''], ['CV', a('CV') ? CV : '']].forEach(function (f) {
    if (f[1] && !idDrive(f[1])) err.push(f[0] + " n'est pas un lien Google Drive reconnu : " + f[1]);
  });
  if (a('JOURS_ACTIFS') && (!Array.isArray(JOURS_ACTIFS) || !JOURS_ACTIFS.length ||
      JOURS_ACTIFS.some(function (j) { return !(j >= 1 && j <= 7 && j === Math.floor(j)); }))) {
    err.push('JOURS_ACTIFS doit être une liste de nombres de 1 (lundi) à 7 (dimanche), ex. [1, 3, 5].');
  }
  const heureOk = function (h) { return /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(h)); };
  if (a('FENETRE_DEBUT') && !heureOk(FENETRE_DEBUT)) err.push("FENETRE_DEBUT doit être une heure au format 'HH:MM'.");
  if (a('FENETRE_FIN') && !heureOk(FENETRE_FIN)) err.push("FENETRE_FIN doit être une heure au format 'HH:MM'.");
  if (a('FENETRE_DEBUT') && a('FENETRE_FIN') && heureOk(FENETRE_DEBUT) && heureOk(FENETRE_FIN) && hm(FENETRE_FIN) <= hm(FENETRE_DEBUT)) {
    err.push('FENETRE_FIN doit être après FENETRE_DEBUT.');
  }
  if (a('INTERVALLE_MIN') && !(INTERVALLE_MIN >= 5)) err.push('INTERVALLE_MIN doit être au moins 5 (minutes).');
  if (!PropertiesService.getScriptProperties().getProperty('MIMO_API_KEY')) {
    err.push('Clé API absente : Paramètres du projet → Propriétés du script → ajoute MIMO_API_KEY.');
  }
  return { erreurs: err, avertissements: avert };
}

/** Arrête l'installation ou le test si Profil.gs contient une erreur. */
function exigerProfilValide() {
  const c = controlerProfil();
  c.avertissements.forEach(function (a) { Logger.log('⚠ ' + a); });
  if (c.erreurs.length) throw new Error('Profil.gs à corriger :\n- ' + c.erreurs.join('\n- ') + '\n(lance verifierProfil() pour le détail)');
}

/**
 * À lancer après chaque modification de Profil.gs : signale les erreurs, vérifie l'accès à la photo
 * et au CV, et affiche les prompts et un exemple de mail tels que le modèle et les destinataires les verront.
 * Aucun appel API, aucun mail envoyé.
 */
function verifierProfil() {
  const c = controlerProfil();
  c.erreurs.forEach(function (e) { Logger.log('❌ ' + e); });
  c.avertissements.forEach(function (a) { Logger.log('⚠ ' + a); });
  if (c.erreurs.length) {
    Logger.log('→ ' + c.erreurs.length + ' erreur(s) à corriger dans Profil.gs.');
    return false;
  }
  if (PHOTO || CV) {
    const pj = piecesJointes();
    Logger.log(pj.erreurs.length ? '❌ Fichier(s) Drive inaccessible(s) : ' + pj.erreurs.join(', ')
      : '✓ Photo / CV trouvés sur Drive (' + pj.blobs.length + ' fichier(s)), envoyés ' + (avecBrouillons() ? 'en pièces jointes (brouillons Gmail).' : 'en liens.'));
  }
  Logger.log('✓ Profil valide : ' + pf().nom + ', ' + genreInfo().metier + (ageActuel() ? ', ' + ageActuel() + ' ans' : '') +
    ' | digest envoyé à ' + destinataire() + ' | actif le ' + JOURS_ACTIFS.map(function (j) { return NOMS_JOURS[j]; }).join(', ') +
    ' de ' + FENETRE_DEBUT + ' à ' + FENETRE_FIN + '.');
  Logger.log('===== Prompt de tri =====\n' + promptTri());
  Logger.log('===== Prompt de rédaction =====\n' + promptRedac(false));
  const exemple = contenuMail({ titre: 'Exemple de projet', mail_objet: '', mail_corps: '' }, !avecBrouillons());
  Logger.log('===== Mail type (utilisé si la rédaction échoue) =====\nObjet : ' + exemple.objet + '\n\n' + exemple.corps);
  return true;
}

// ====================== INSTALLATION & TESTS ======================
/** À lancer une fois (et après un changement d'horaires) : un déclencheur par jour actif à FENETRE_DEBUT ; le script enchaîne ensuite tout seul jusqu'à FENETRE_FIN. */
function installerDeclencheur() {
  exigerProfilValide();
  const noms = ['checkCineasteMails', 'ouvertureCineaste', 'suiteCineaste'];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (noms.indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  const jours = [null, ScriptApp.WeekDay.MONDAY, ScriptApp.WeekDay.TUESDAY, ScriptApp.WeekDay.WEDNESDAY, ScriptApp.WeekDay.THURSDAY,
    ScriptApp.WeekDay.FRIDAY, ScriptApp.WeekDay.SATURDAY, ScriptApp.WeekDay.SUNDAY];
  const debut = hm(FENETRE_DEBUT);
  JOURS_ACTIFS.forEach(function (j) {
    ScriptApp.newTrigger('ouvertureCineaste').timeBased().onWeekDay(jours[j])
      .atHour(Math.floor(debut / 60)).nearMinute(debut % 60).inTimezone('Europe/Paris').create();
  });
  if (PHOTO || CV) {
    const pj = piecesJointes();          // vérifie l'accès aux fichiers (et demande l'autorisation Drive)
    Logger.log(pj.erreurs.length ? '⚠ Fichier(s) inaccessible(s) : ' + pj.erreurs.join(', ') : 'Photo / CV trouvés sur Drive : ' + pj.blobs.length + ' fichier(s).');
  }
  Logger.log('Déclencheurs installés : le ' + JOURS_ACTIFS.map(function (j) { return NOMS_JOURS[j]; }).join(', ') + ' à ' + FENETRE_DEBUT +
    ' (à ±15 min), puis un passage toutes les ' + INTERVALLE_MIN + ' min jusqu\'à ' + FENETRE_FIN + '.');
  // Si on est déjà dans la fenêtre, on démarre tout de suite la boucle.
  if (prochainPassage(0)) { planifier(1); Logger.log('Fenêtre ouverte : premier passage dans 1 min.'); }
}

/**
 * Test complet sur le dernier mail, même déjà traité : le digest arrive par mail.
 * Si l'analyse dépasse le temps d'une exécution, la suite repart toute seule une minute plus tard (pas besoin de relancer).
 */
function testAvecDerniermailCineaste() {
  exigerProfilValide();
  const message = dernierMessageCineaste();
  const thread = message.getThread();
  const id = thread.getId();
  Logger.log('Mail : ' + message.getSubject() + ' (' + fmtDate(message.getDate()) + ')');
  const label = GmailApp.getUserLabelByName(GMAIL_LABEL);
  if (label) thread.removeLabel(label);
  const props = PropertiesService.getScriptProperties();
  ['tries_', 'lasterr_', 'envoye_'].forEach(function (p) { props.deleteProperty(p + id); });
  executer([thread]);
  Logger.log('Le digest arrive par mail ; si le journal indique « reprise automatique », il arrivera après le ou les passages suivants.');
}

/** Diagnostic du découpage : AUCUN appel API. Compare la version HTML et la version texte brut. */
function testDecoupage() {
  const message = dernierMessageCineaste();
  Logger.log('Mail : ' + message.getSubject());
  const cands = variantes(message);
  cands.forEach(function (v) {
    const d = v.d;
    Logger.log('=== Version « ' + v.source + ' » : ' + v.texte.length + ' car., ' + v.lignes + ' lignes | sommaire : ' + d.info.sommaire +
      ' entrée(s) | "Les Annonces" trouvé : ' + d.info.startTrouve + ' | rubriques : ' + d.info.nbRubriques +
      ' | annonces : ' + d.annonces.length + ' (par titre ' + d.info.parTitre + ', par repli ' + d.info.parRepli + ')' +
      ' | gardées : ' + d.annonces.filter(function (a) { return a.keep; }).length + ' | non retrouvées : ' + d.manquantes.length);
  });
  const best = choisirVariante(message);
  const d = best.d;
  Logger.log('>>> Version utilisée : ' + best.source + ' | liens repérés : ' + best.liens.length);
  d.heads.forEach(function (h) {
    Logger.log('  rubrique @' + h.pos + ' : ' + h.nom + (h.keep ? '  (ANALYSÉE)' : ''));
  });

  const parSection = {};
  d.annonces.forEach(function (a) {
    const s = a.section || '(avant toute rubrique)';
    parSection[s] = (parSection[s] || 0) + 1;
  });
  let chars = 0, longues = 0;
  d.units.forEach(function (u) {
    const b = blocTri(u);
    chars += b.length;
    if (u.texte.length > MAX_ANNONCE_CHARS) longues++;
    Logger.log('[GARDÉE] ' + (u.numero != null ? '#' + u.numero + ' ' : '') + u.titre.slice(0, 60) + ' | ' + u.texte.length + ' car.' +
      (u.raw ? ' | BLOC' + (u.absorbe.length ? ' (contient sans doute #' + u.absorbe.join(', #') + ')' : '') : '') +
      ' | emails : ' + (emailsDe(u.texte).join(', ') || 'aucun'));
  });
  Logger.log('--- Annonces détectées : ' + d.annonces.length + ' ---');
  Object.keys(parSection).forEach(function (s) { Logger.log('  ' + parSection[s] + ' × ' + s); });
  d.manquantes.forEach(function (m) {
    Logger.log('⚠ Non retrouvée : #' + m.numero + ' ' + m.titre + (m.avec != null ? ' → analysée avec la #' + m.avec : ''));
  });
  const lots = makeBatches(d.units, blocTri, TRI_MAX_ANNONCES, TRI_MAX_CHARS).length;
  Logger.log('À analyser : ' + d.units.length + ' → ' + lots + ' appel(s) de tri en ' + Math.ceil(lots / PARALLELE_MAX) + ' vague(s), environ ' +
    Math.round((chars + lots * promptTri().length) / 3.5) + ' tokens lus. Annonces abrégées en rédaction (> ' + MAX_ANNONCE_CHARS + ' car.) : ' + longues);

  if (d.annonces.length < 3) {
    Logger.log('⚠ Structure non reconnue. Envoie-moi : les 600 premiers caractères du sommaire et le texte autour de « Les Annonces ».');
    const i = best.texte.search(/Les\s+Annonces/);
    if (i >= 0) Logger.log('Autour de "Les Annonces" : ' + JSON.stringify(best.texte.slice(Math.max(0, i - 200), i + 500)));
  } else if (!d.units.length) {
    Logger.log('⚠ Aucune annonce dans une rubrique « comédiens ». Vérifie les rubriques repérées ci-dessus.');
  } else {
    Logger.log('Exemple de ce que reçoit le modèle au tri :\n' + blocTri(d.units[0]).slice(0, 700));
  }
}
