/**
 * Gabarit de Profil.gs, partagé par le site (générateur) et par le Profil.gs modèle du dépôt.
 * genererProfil(valeurs) renvoie le texte complet d'un fichier Profil.gs.
 * Pour régénérer le modèle du dépôt :  node assets/profil-modele.js > Profil.gs
 */
(function (racine) {
  'use strict';

  // Champs du profil, dans l'ordre du fichier : [clé, type, commentaire]
  const CHAMPS = [
    ['#', 'Identité et contact (signature des mails de candidature)'],
    ['nom', 'texte', "obligatoire. Ex. : 'Camille Martin'"],
    ['telephone', 'texte', "ex. : '06 12 34 56 78'"],
    ['email', 'texte', 'ajouté à la signature si rempli'],
    ['genre', 'texte', "'homme' ou 'femme' : rôles masculins ou féminins, plus ceux sans genre précisé"],
    ['rolesGenre', 'texte', "facultatif, remplace la règle précédente. Ex. : 'tous les rôles', 'masculins ou non binaires'"],
    ['#', 'Âge et physique (servent à écarter les rôles incompatibles)'],
    ['naissance', 'texte', "'AAAA-MM-JJ' : l'âge se met à jour tout seul. Vide : on utilise « age »."],
    ['age', 'nombre', ''],
    ['margeAge', 'nombre', 'âge jouable = âge ± marge'],
    ['tailleCm', 'nombre', '0 = taille ignorée'],
    ['margeTailleCm', 'nombre', 'écarté si la taille exigée sort de taille ± marge'],
    ['origine', 'texte', "ex. : 'métisse', 'caucasien', 'maghrébine'…"],
    ['physique', 'texte', "ex. : 'yeux verts, cheveux bruns courts'"],
    ['corpulence', 'texte', "ex. : 'mince', 'sportive'"],
    ['#', 'Lieu'],
    ['ville', 'texte', ''],
    ['precisionVille', 'texte', "facultatif, ex. : '11e'"],
    ['zone', 'texte', "zone où les projets bénévoles sont acceptés, ex. : 'Paris / Île-de-France'"],
    ['#', "Parcours (le modèle n'en cite que ce qui sert le rôle, et n'invente jamais rien)"],
    ['formation', 'texte', ''],
    ['experience', 'texte', "rôles et crédits réels, cités tels quels. Ex. : 'Rôle principal dans « X » (court-métrage, 2025)'"],
    ['pratiques', 'texte', "ex. : 'danse contemporaine, escrime, chant lyrique'"],
    ['langues', 'texte', "ex. : 'français (natif), anglais (courant)'"],
    ['etudes', 'texte', ''],
    ['portfolio', 'texte', 'lien inséré dans chaque mail (Drive, site, bande démo…)'],
    ['#', 'Préférences de sélection'],
    ['benevole', 'booleen', 'false : les projets bénévoles sont écartés'],
    ['benevoleHorsZone', 'booleen', 'true : bénévole accepté même hors de la zone'],
    ['figuration', 'booleen', 'true : la petite figuration et les silhouettes sans texte sont acceptées'],
    ['exclusions', 'texte', "projets refusés, ex. : 'nu, films d’horreur, publicité pour l’alcool'"],
    ['bonus', 'texte', "ce qui fait monter une annonce, ex. : 'rôle en anglais, rôle chanté'"],
    ['#', 'Mails de candidature'],
    ['styleMails', 'texte', "ex. : 'sobre et précis', 'chaleureux et plein d’humour'"]
  ];

  // Valeurs du modèle vierge (fichier du dépôt).
  const VIERGE = {
    nom: '', telephone: '', email: '', genre: '', rolesGenre: '',
    naissance: '', age: 0, margeAge: 3, tailleCm: 0, margeTailleCm: 5,
    origine: '', physique: '', corpulence: '',
    ville: '', precisionVille: '', zone: '',
    formation: '', experience: '', pratiques: '', langues: '', etudes: '', portfolio: '',
    benevole: true, benevoleHorsZone: false, figuration: false, exclusions: '', bonus: '',
    styleMails: 'professionnel, chaleureux et enjoué',
    PHOTO: '', CV: '', MODE_PJ: 'pieces_jointes',
    DIGEST_EMAIL: '', EXPEDITEUR_NEWSLETTER: 'contact@cineaste.org',
    JOURS_ACTIFS: [1, 3, 5], FENETRE_DEBUT: '14:30', FENETRE_FIN: '21:30', INTERVALLE_MIN: 15,
    MODEL: 'mimo-v2.6-pro', BASE_URL: 'https://api.xiaomimimo.com/v1', SEUIL_SCORE: 1
  };

  // Profil d'exemple (fictif) affiché par le générateur du site.
  const EXEMPLE = Object.assign({}, VIERGE, {
    nom: 'Camille Martin', telephone: '06 12 34 56 78', email: 'camille.martin@exemple.fr', genre: 'femme',
    naissance: '1998-05-14', age: 28, tailleCm: 168,
    origine: 'métisse', physique: 'yeux noisette, cheveux bouclés mi-longs', corpulence: 'sportive',
    ville: 'Paris', precisionVille: '11e', zone: 'Paris / Île-de-France',
    formation: 'Cours Florent, cycle 2', experience: 'Rôle principal dans « Les heures creuses » (court-métrage, 2025)',
    pratiques: 'danse contemporaine, escrime, chant', langues: 'français (natif), anglais et portugais (courants)',
    portfolio: 'https://exemple.fr/camille-martin', exclusions: 'nu',
    bonus: 'rôle en anglais ou en portugais, rôle demandant danse ou escrime',
    styleMails: 'chaleureux, direct, une pointe d’humour'
  });

  function txt(v) {
    // chaîne JavaScript entre apostrophes, échappée
    return "'" + String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ') + "'";
  }
  function nb(v) { const n = parseInt(v, 10); return isNaN(n) ? '0' : String(n); }
  function bool(v) { return v === true || v === 'true' ? 'true' : 'false'; }
  function jours(v) {
    const l = (Array.isArray(v) ? v : []).map(function (j) { return parseInt(j, 10); })
      .filter(function (j) { return j >= 1 && j <= 7; });
    l.sort(); return '[' + l.filter(function (j, i) { return l.indexOf(j) === i; }).join(', ') + ']';
  }
  function ligne(code, commentaire, largeur) {
    if (!commentaire) return code;
    const pad = Math.max(1, largeur - code.length);
    return code + ' '.repeat(pad) + '// ' + commentaire;
  }

  function genererProfil(entree) {
    const v = Object.assign({}, VIERGE, entree || {});
    const out = [];
    out.push(
      '/**',
      ' * PROFIL — le seul fichier à modifier pour adapter le script à un autre comédien ou une autre comédienne.',
      ' * ---------------------------------------------------------------',
      ' * Le moteur (CINEASTE.gs) ne contient rien de personnel : pour passer à une nouvelle version,',
      ' * remplace CINEASTE.gs et garde ce fichier tel quel.',
      ' *',
      ' * Règles :',
      " *  - Un champ texte vide ('') est simplement ignoré.",
      ' *  - Écris en français, comme tu te décrirais à un directeur de casting : ces textes sont lus',
      ' *    par le modèle pour trier les annonces et rédiger les mails.',
      ' *  - Après une modification, lance verifierProfil() : il signale les erreurs et affiche ce que',
      ' *    le modèle va recevoir.',
      ' *',
      ' * Ce fichier contient des données personnelles : ne le publie pas dans un dépôt public.',
      ' * Générateur en ligne : https://aemanuelli.github.io/CINEASTE_digest/#generateur',
      ' */',
      '',
      'const PROFIL = {'
    );
    const champs = CHAMPS.filter(function (c) { return c[0] !== '#'; });
    CHAMPS.forEach(function (c, i) {
      if (c[0] === '#') { out.push((i ? '\n' : '') + '  // --- ' + c[1]); return; }
      const val = c[1] === 'nombre' ? nb(v[c[0]]) : c[1] === 'booleen' ? bool(v[c[0]]) : txt(v[c[0]]);
      const dernier = c[0] === champs[champs.length - 1][0];
      out.push(ligne('  ' + c[0] + ': ' + val + (dernier ? '' : ','), c[2], 30));
    });
    out.push('};', '');
    out.push(
      '// --- Photo et CV artistique joints à chaque candidature',
      "// Colle le lien de partage Google Drive (ou l'identifiant du fichier). Vide = rien de joint.",
      ligne('const PHOTO = ' + txt(v.PHOTO) + ';', 'JPG, quelques Mo au plus', 37),
      ligne('const CV = ' + txt(v.CV) + ';', 'PDF', 37),
      '// Un lien mailto ne peut pas transporter de fichier. Deux façons de les joindre :',
      "//  'pieces_jointes' : vrais fichiers joints → le script prépare un brouillon Gmail par annonce",
      "//                     (le bouton du digest l'ouvre ; seul cas où des brouillons sont créés)",
      "//  'liens'          : aucun brouillon ; liens vers la photo et le CV ajoutés au texte du mail",
      '//                     (règle les deux fichiers sur « Tous les utilisateurs disposant du lien »)',
      'const MODE_PJ = ' + (v.MODE_PJ === 'liens' ? "'liens'" : "'pieces_jointes'") + ';',
      '',
      '// --- Boîte mail',
      ligne('const DIGEST_EMAIL = ' + txt(v.DIGEST_EMAIL) + ';', 'destinataire du digest ; vide = le compte Google qui fait tourner le script', 37),
      "// Adresse d'expéditeur de la newsletter telle qu'elle apparaît dans ta boîte Gmail",
      '// (si tu la reçois par une adresse de transfert, mets l\'adresse affichée dans Gmail).',
      'const EXPEDITEUR_NEWSLETTER = ' + txt(v.EXPEDITEUR_NEWSLETTER) + ';',
      '',
      '// --- Horaires (heure de Paris) : quand la newsletter arrive. Relance installerDeclencheur() après un changement.',
      ligne('const JOURS_ACTIFS = ' + jours(v.JOURS_ACTIFS) + ';', '1 = lundi … 7 = dimanche', 37),
      'const FENETRE_DEBUT = ' + txt(v.FENETRE_DEBUT) + ';',
      ligne('const FENETRE_FIN = ' + txt(v.FENETRE_FIN) + ';', 'un peu après la dernière arrivée possible', 37),
      ligne('const INTERVALLE_MIN = ' + nb(v.INTERVALLE_MIN) + ';', 'vérification toutes les N minutes dans la fenêtre', 37),
      '',
      '// --- API MiMo (la clé se met dans Propriétés du script → MIMO_API_KEY, jamais ici)',
      'const MODEL = ' + txt(v.MODEL) + ';',
      ligne('const BASE_URL = ' + txt(v.BASE_URL) + ';', 'clé « Token Plan » : https://token-plan-sgp.xiaomimimo.com/v1 (ou -cn / -ams)', 37),
      ligne('const SEUIL_SCORE = ' + nb(v.SEUIL_SCORE) + ';', 'score minimal au tri pour rédiger un mail (monte-le pour dépenser moins)', 37),
      ''
    );
    return out.join('\n');
  }

  const api = { CHAMPS: CHAMPS, VIERGE: VIERGE, EXEMPLE: EXEMPLE, genererProfil: genererProfil };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
    if (typeof require !== 'undefined' && require.main === module) process.stdout.write(genererProfil(VIERGE));
  } else {
    racine.ProfilModele = api;
  }
})(this);
