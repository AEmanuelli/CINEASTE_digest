/**
 * PROFIL — le seul fichier à modifier pour adapter le script à un autre comédien ou une autre comédienne.
 * ---------------------------------------------------------------
 * Le moteur (CINEASTE.gs) ne contient rien de personnel : pour passer à une nouvelle version,
 * remplace CINEASTE.gs et garde ce fichier tel quel.
 *
 * Règles :
 *  - Un champ texte vide ('') est simplement ignoré.
 *  - Écris en français, comme tu te décrirais à un directeur de casting : ces textes sont lus
 *    par le modèle pour trier les annonces et rédiger les mails.
 *  - Après une modification, lance verifierProfil() : il signale les erreurs et affiche ce que
 *    le modèle va recevoir.
 *
 * Ce fichier contient des données personnelles : ne le publie pas dans un dépôt public.
 * Générateur en ligne : https://aemanuelli.github.io/CINEASTE_digest/#generateur
 */

const PROFIL = {
  // --- Identité et contact (signature des mails de candidature)
  nom: '',                    // obligatoire. Ex. : 'Camille Martin'
  telephone: '',              // ex. : '06 12 34 56 78'
  email: '',                  // ajouté à la signature si rempli
  genre: '',                  // 'homme' ou 'femme' : rôles masculins ou féminins, plus ceux sans genre précisé
  rolesGenre: '',             // facultatif, remplace la règle précédente. Ex. : 'tous les rôles', 'masculins ou non binaires'

  // --- Âge et physique (servent à écarter les rôles incompatibles)
  naissance: '',              // 'AAAA-MM-JJ' : l'âge se met à jour tout seul. Vide : on utilise « age ».
  age: 0,
  margeAge: 3,                // âge jouable = âge ± marge
  tailleCm: 0,                // 0 = taille ignorée
  margeTailleCm: 5,           // écarté si la taille exigée sort de taille ± marge
  origine: '',                // ex. : 'métisse', 'caucasien', 'maghrébine'…
  physique: '',               // ex. : 'yeux verts, cheveux bruns courts'
  corpulence: '',             // ex. : 'mince', 'sportive'

  // --- Lieu
  ville: '',
  precisionVille: '',         // facultatif, ex. : '11e'
  zone: '',                   // zone où les projets bénévoles sont acceptés, ex. : 'Paris / Île-de-France'

  // --- Parcours (le modèle n'en cite que ce qui sert le rôle, et n'invente jamais rien)
  formation: '',
  experience: '',             // rôles et crédits réels, cités tels quels. Ex. : 'Rôle principal dans « X » (court-métrage, 2025)'
  pratiques: '',              // ex. : 'danse contemporaine, escrime, chant lyrique'
  langues: '',                // ex. : 'français (natif), anglais (courant)'
  etudes: '',
  portfolio: '',              // lien inséré dans chaque mail (Drive, site, bande démo…)

  // --- Préférences de sélection
  benevole: true,             // false : les projets bénévoles sont écartés
  benevoleHorsZone: false,    // true : bénévole accepté même hors de la zone
  figuration: false,          // true : la petite figuration et les silhouettes sans texte sont acceptées
  exclusions: '',             // projets refusés, ex. : 'nu, films d’horreur, publicité pour l’alcool'
  bonus: '',                  // ce qui fait monter une annonce, ex. : 'rôle en anglais, rôle chanté'

  // --- Mails de candidature
  styleMails: 'professionnel, chaleureux et enjoué' // ex. : 'sobre et précis', 'chaleureux et plein d’humour'
};

// --- Photo et CV artistique joints à chaque candidature
// Colle le lien de partage Google Drive (ou l'identifiant du fichier). Vide = rien de joint.
const PHOTO = '';                    // JPG, quelques Mo au plus
const CV = '';                       // PDF
// Un lien mailto ne peut pas transporter de fichier. Deux façons de les joindre :
//  'pieces_jointes' : vrais fichiers joints → le script prépare un brouillon Gmail par annonce
//                     (le bouton du digest l'ouvre ; seul cas où des brouillons sont créés)
//  'liens'          : aucun brouillon ; liens vers la photo et le CV ajoutés au texte du mail
//                     (règle les deux fichiers sur « Tous les utilisateurs disposant du lien »)
const MODE_PJ = 'pieces_jointes';

// --- Boîte mail
const DIGEST_EMAIL = '';             // destinataire du digest ; vide = le compte Google qui fait tourner le script
// Adresse d'expéditeur de la newsletter telle qu'elle apparaît dans ta boîte Gmail
// (si tu la reçois par une adresse de transfert, mets l'adresse affichée dans Gmail).
const EXPEDITEUR_NEWSLETTER = 'contact@cineaste.org';

// --- Horaires (heure de Paris) : quand la newsletter arrive. Relance installerDeclencheur() après un changement.
const JOURS_ACTIFS = [1, 3, 5];      // 1 = lundi … 7 = dimanche
const FENETRE_DEBUT = '14:30';
const FENETRE_FIN = '21:30';         // un peu après la dernière arrivée possible
const INTERVALLE_MIN = 15;           // vérification toutes les N minutes dans la fenêtre

// --- API MiMo (la clé se met dans Propriétés du script → MIMO_API_KEY, jamais ici)
const MODEL = 'mimo-v2.6-pro';
const BASE_URL = 'https://api.xiaomimimo.com/v1'; // clé « Token Plan » : https://token-plan-sgp.xiaomimimo.com/v1 (ou -cn / -ams)
const SEUIL_SCORE = 1;               // score minimal au tri pour rédiger un mail (monte-le pour dépenser moins)
