# CINEASTE_digest

[![Licence MIT](https://img.shields.io/badge/licence-MIT-b3122e.svg)](LICENSE) [![Site](https://img.shields.io/badge/site-aemanuelli.github.io-ffd23f.svg)](https://aemanuelli.github.io/CINEASTE_digest/)

**Site du projet et générateur de profil : https://aemanuelli.github.io/CINEASTE_digest/**

Script Google Apps Script qui lit la newsletter [cineaste.org](https://www.cineaste.org) reçue dans Gmail, repère les annonces de casting qui correspondent à **ton profil** de comédien ou de comédienne, et t'envoie un **digest** par mail. Chaque annonce retenue a un bouton qui ouvre un mail de candidature déjà rédigé, avec ta photo et ton CV artistique.

## Les deux fichiers

| Fichier | Contenu | À modifier ? |
|---|---|---|
| `Profil.gs` | Tout ce qui te concerne : profil, préférences, photo, CV, adresses, horaires, modèle d'IA. Le dépôt n'en contient qu'un modèle vierge. | **Oui**, c'est le seul. Le plus simple : le [générateur en ligne](https://aemanuelli.github.io/CINEASTE_digest/#generateur). |
| `CINEASTE.gs` | Le moteur : découpage, tri, rédaction, digest. Il ne contient rien de personnel. | Non. Pour passer à une nouvelle version, remplace ce fichier et garde ton `Profil.gs`. |

## Installation

1. Crée un projet sur [script.google.com](https://script.google.com) avec le compte Gmail qui reçoit la newsletter.
2. Crée deux fichiers de script, `CINEASTE.gs` et `Profil.gs`, et colle le contenu de chacun.
3. Remplis `Profil.gs` : avec le [générateur en ligne](https://aemanuelli.github.io/CINEASTE_digest/#generateur) (rien n'est envoyé, tout reste dans ton navigateur), ou à la main (voir ci-dessous).
4. Dans **Paramètres du projet → Propriétés du script**, ajoute `MIMO_API_KEY` avec ta clé API MiMo.
5. Lance `verifierProfil()`. Il signale les erreurs, vérifie l'accès à ta photo et à ton CV, et affiche dans le journal les consignes exactes que le modèle recevra, ainsi qu'un exemple de mail.
6. Lance `installerDeclencheur()` une fois, et accepte les autorisations demandées (Gmail, Drive, déclencheurs).
7. Lance `testAvecDerniermailCineaste()` : le digest du dernier mail reçu arrive par mail. Si l'analyse demande plusieurs passages, ils s'enchaînent tout seuls.

Après une modification du code qui demande une nouvelle autorisation, relance une fonction à la main pour l'accepter. Sinon, le déclencheur échoue en silence.

## Adapter à un autre profil

Tout se passe dans `Profil.gs`. Un champ texte laissé vide (`''`) est simplement ignoré. Écris en français, comme tu te décrirais à un directeur de casting : ces textes sont lus par le modèle pour trier les annonces et rédiger les mails.

### `PROFIL`

| Champ | Rôle |
|---|---|
| `nom`, `telephone`, `email` | Signature ajoutée à chaque mail (nom obligatoire). |
| `genre` | `'homme'` ou `'femme'` : rôles masculins ou féminins, plus ceux sans genre précisé. Accorde aussi « comédien » / « comédienne ». |
| `rolesGenre` | Facultatif, remplace la règle précédente. Exemples : `'tous les rôles'`, `'masculins ou non binaires'`. |
| `naissance` ou `age`, `margeAge` | Âge jouable = âge ± marge. Avec `naissance` (`'AAAA-MM-JJ'`), l'âge se met à jour tout seul. |
| `tailleCm`, `margeTailleCm` | Écarte les annonces dont la taille exigée sort de taille ± marge. `0` = taille ignorée. |
| `origine`, `physique`, `corpulence` | Pour écarter les rôles explicitement incompatibles. Une information absente d'une annonce n'écarte jamais. |
| `ville`, `precisionVille`, `zone` | Où tu vis ; `zone` = où les projets bénévoles sont acceptés. |
| `formation`, `experience`, `pratiques`, `langues`, `etudes` | Ton parcours. Le modèle n'en cite que ce qui sert le rôle. Il n'invente jamais de crédit : seuls ceux de `experience` existent pour lui. |
| `portfolio` | Lien inséré dans chaque mail. |
| `benevole` | `false` : les projets bénévoles sont écartés. |
| `benevoleHorsZone` | `true` : bénévole accepté même hors de la zone. |
| `figuration` | `true` : la petite figuration et les silhouettes sans texte sont acceptées. |
| `exclusions` | Projets que tu refuses. Exemple : `'nu, films d’horreur'`. |
| `bonus` | Ce qui fait monter une annonce dans le classement (langues, danse, chant…). |
| `styleMails` | Ton des mails de candidature. Exemple : `'sobre et précis'`. |

### Autres réglages

| Constante | Rôle |
|---|---|
| `PHOTO`, `CV` | Liens de partage Google Drive (ou identifiants) de ta photo et de ton CV artistique. Vides : rien n'est joint. |
| `MODE_PJ` | `'pieces_jointes'` : vrais fichiers joints, donc un brouillon Gmail par annonce (seul cas où des brouillons sont créés ; ceux que tu ne modifies pas sont supprimés au bout de 14 jours). `'liens'` : aucun brouillon, des liens vers la photo et le CV sont ajoutés au texte du mail (fichiers à partager en « Tous les utilisateurs disposant du lien »). |
| `DIGEST_EMAIL` | Destinataire du digest. Vide : le compte Google qui fait tourner le script. |
| `EXPEDITEUR_NEWSLETTER` | Adresse d'expéditeur de la newsletter telle qu'elle apparaît dans ta boîte Gmail. |
| `JOURS_ACTIFS`, `FENETRE_DEBUT`, `FENETRE_FIN`, `INTERVALLE_MIN` | Jours et heures d'arrivée de la newsletter. Relance `installerDeclencheur()` après un changement. |
| `MODEL`, `BASE_URL` | Modèle et adresse de l'API. Pour une clé « Token Plan » : `https://token-plan-sgp.xiaomimimo.com/v1` (ou `-cn` / `-ams`). |
| `SEUIL_SCORE` | Score minimal au tri pour rédiger un mail : monte-le pour dépenser moins. |

Après chaque modification, lance `verifierProfil()`. Si `Profil.gs` contient une erreur pendant le fonctionnement automatique, le script se met en pause et t'envoie une alerte par mail (une par jour au plus). Les newsletters ne sont pas perdues : elles sont analysées dès que c'est corrigé.

## Fonctionnement

1. **Découpage.** Le mail est découpé annonce par annonce à partir du sommaire et des rubriques. Le script essaie la version HTML et la version texte brut du mail, et garde celle qui se découpe le mieux. Seules les rubriques « comédiens » sont analysées.
2. **Tri (passe 1).** Le modèle MiMo donne un score de 0 à 100 à chaque annonce, sur un texte abrégé. La réponse est minuscule (`{"12":0,"13":75}`), ce qui coûte peu de tokens. Les appels partent en parallèle.
3. **Rédaction (passe 2).** Uniquement pour les annonces retenues au tri. Le modèle relit les critères, puis rédige une fiche et un mail de candidature. Chaque mail reçoit un angle d'accroche différent, pour que tous les mails restent uniques.
4. **Digest.** Les annonces sont classées par niveau (rémunéré, frais couverts, bénévole) puis par score. Chaque carte affiche :
   - un bouton de candidature : brouillon Gmail ou lien mailto ;
   - le lien vers le formulaire en ligne, s'il y en a un ;
   - les avertissements utiles, par exemple une annonce non retrouvée ou une API en panne.

### Horaires

Le script ne tourne qu'aux jours et heures de `Profil.gs` (par défaut **lundi, mercredi et vendredi de 14h30 à 21h30**, heure de Paris), toutes les 15 minutes. Une newsletter reçue en dehors de ces créneaux est traitée à l'ouverture suivante.

### Fiabilité

- **Limite de 6 minutes :** Apps Script coupe toute exécution au bout de 6 minutes. Si l'analyse n'a pas fini, le script se relance tout seul une minute plus tard et reprend où il s'était arrêté. Les résultats sont en cache, donc rien n'est payé deux fois.
- **API en panne :** nouvel essai toutes les 5 minutes. Après plusieurs échecs, le digest part avec ce qui a pu être fait et la liste de ce qui manque.
- **Clé API invalide ou solde épuisé :** une seule alerte par jour. Les newsletters restent en attente jusqu'à la réparation.
- **Changement de profil :** les résultats en cache sont automatiquement ignorés, les annonces sont réanalysées avec le nouveau profil.

## Fonctions à lancer à la main

| Fonction | Usage |
|---|---|
| `verifierProfil()` | Après chaque modification de `Profil.gs`. Aucun appel API, aucun mail envoyé. |
| `installerDeclencheur()` | Une fois, à l'installation ou après un changement d'horaires. |
| `testAvecDerniermailCineaste()` | Retraite le dernier mail reçu, même déjà traité, et envoie le digest. |
| `testDecoupage()` | Diagnostic du découpage (HTML et texte brut), sans aucun appel API. |

## Limites connues

- Le script est conçu pour la newsletter de cineaste.org et pour des comédiens ou comédiennes : les rubriques « techniciens », « matériel », « stages », etc. sont ignorées.
- Le lien qui ouvre directement un brouillon Gmail (`#drafts?compose=…`) n'est pas documenté par Google. S'il n'ouvre que le dossier Brouillons, le lien « ou mailto » placé à côté fonctionne toujours, mais sans les pièces jointes.
- Les mails sont générés automatiquement : relis chaque candidature avant de l'envoyer.

## Données personnelles

- Ton `Profil.gs` contient ton nom, ton téléphone et ta description : **ne le publie pas** dans un dépôt public. Le `.gitignore` ignore les fichiers `*.perso.gs` si tu veux en garder une copie locale.
- Le script tourne dans ton propre compte Google. Le texte des annonces et la description de ton profil sont envoyés à l'API MiMo pour l'analyse.
- La clé d'API se met dans les propriétés du script, jamais dans le code.

## Contribuer

Les contributions sont bienvenues : signale un bug ou propose une idée dans les [issues](https://github.com/AEmanuelli/CINEASTE_digest/issues), ou ouvre une pull request.

- Le moteur (`CINEASTE.gs`) ne doit contenir aucune donnée personnelle : tout réglage propre à une personne va dans `Profil.gs`, avec une valeur par défaut dans `PROFIL_DEFAUT` et un contrôle dans `controlerProfil()`.
- Le modèle `Profil.gs` et le générateur du site viennent du même gabarit, `assets/profil-modele.js`. Après l'avoir modifié, régénère le modèle :

  ```bash
  node assets/profil-modele.js > Profil.gs
  ```

- Le site est `index.html` à la racine, servi par GitHub Pages depuis la branche `main`.

## Avertissement

Projet indépendant, sans lien avec cineaste.org ni avec Xiaomi. Le format de la newsletter peut changer et casser le découpage : `testDecoupage()` aide à diagnostiquer. Relis toujours les candidatures avant de les envoyer.

## Licence

[MIT](LICENSE) © 2026 Les contributeurs de Cinéaste Digest
