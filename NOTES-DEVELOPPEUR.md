# Visite express : fonctions à intégrer dans Reportage Photo

Prototype de test pour les visites commerciales avant devis. Le besoin : monter le dossier **pendant** la visite, face au client, sans passer plusieurs minutes par photo. Le code de ce prototype est indépendant de celui de Reportage Photo ; ce document décrit les fonctions et les données pour pouvoir les reprendre dans l'appli d'origine.

## 1. Fonctions

| Fonction | Comportement | Pourquoi |
|---|---|---|
| Capture en enchaînement | La caméra reste ouverte ; chaque déclenchement enregistre une photo ; un bandeau rappelle la dernière photo (numéro, pièce, note). | On ne quitte pas la caméra entre deux photos. |
| Pièce collante | Barre de pièces au-dessus du viseur ; la pièce choisie s'applique à toutes les photos suivantes (tag de localisation). Le choix « Chambre » propose ensuite « Chambre 2 ». | Une seule action par pièce, pas une par photo. |
| Note sur la dernière photo | Bouton 🎤 à côté du déclencheur : fenêtre de note rattachée à la dernière photo (champ `observation`), curseur placé dans le champ **dans le geste même** pour que le clavier s'ouvre aussi sur iPhone ; on dicte avec le micro du clavier. Sans photo : note générale. La dictée du navigateur (Web Speech) reste en option dans les réglages : sur iPhone, Safari ne renvoie souvent que des résultats provisoires, l'appli les conserve à la fin de l'écoute. | Noter sans taper ni ouvrir la photo, y compris hors ligne. |
| ⚑ À annoter plus tard | Bascule sur la dernière photo (et dans sa fiche) ; compteur et filtre sur le tableau de bord ; rappel avant le PDF. | Reporter l'annotation détaillée au bureau. |
| Repères numérotés avec note | « ＋ Repère » (ou ◎ depuis la caméra), puis un toucher sur la photo : cercle rouge numéroté posé à cet endroit et ligne « Note du repère n » ouverte, curseur dedans (clavier prêt pour la dictée). Un repère à la fois ; hors de ce mode, toucher la photo ne pose rien (évite les repères posés par erreur). Suppression par 🗑 dans la liste. **Numérotation continue sur toute la visite**, dans l'ordre des photos (photo 1 : 1, 2 ; photo 2 : 3…) : après un ajout ou une suppression de repère, ou la suppression d'une photo, les numéros suivants se recalent et les photos annotées concernées sont redessinées. Le compte rendu PDF ajoute un tableau de tous les repères (numéro, photo, pièce, thème, note). **Thème et couleur** : sous chaque repère, des choix de thème (remarques de la visite + Amiante, Plomb, Gaz… + « Autre ») ; le thème fixe la couleur du repère, coche la remarque sur la photo, et le repère suivant le reprend. Les repères sont des formes d'annotation : l'éditeur complet peut les déplacer. | Désigner une zone et la commenter en quelques secondes ; un numéro unique par visite, lisible dans le compte rendu. |
| Fiche bâtiment | Champs en touches (choix, compteurs +/−), enregistrés au fil de l'eau ; jauge « x / n renseignés ». Lignes modifiables par visite : ajouter (oui/non, choix unique ou multiples, nombre, texte, titre de section), retirer, renommer, déplacer, modifier les choix ; « En faire mon modèle » pour les visites suivantes. Repère réglementaire selon la date du permis. | Une fiche adaptée au type de site (logement, tertiaire, industriel…), sans clavier. |
| Clôture | Résumé texte à copier ; mail de demande de documents ; compte rendu PDF ; ZIP. | Sortir de la visite avec tout le nécessaire pour le devis. |

## 2. Données ajoutées

Tout reste dans le format d'archive `photo-report` version 2 ; les champs ajoutés sont facultatifs.

**Dossier**

```js
/* Lignes de la fiche de CETTE visite (copiées du modèle à la création) */
dossier.lignes = [
  { id: "t-bien", type: "titre", libelle: "Le bien" },
  { id: "type", type: "choix", libelle: "Type de bien", options: ["Bureaux", "Commerce", …] },
  { id: "construction", type: "annee", libelle: "Construction (date du permis de construire)" },
  { id: "surface", type: "nombre", libelle: "Surface approximative (m²)", min: 0, pas: 10, depart: 50 },
  { id: "l-3f9a1c2b7d", type: "multi", libelle: "Couverture", options: ["Bac acier", "Tuiles", …] },  // ligne ajoutée
  { id: "notes", type: "note", libelle: "Notes générales" },
  …
];  // types : titre | choix | multi | nombre | texte | annee | note  (« Oui / Non » = choix ["Oui", "Non"])

/* Valeurs, rangées par identifiant de ligne */
dossier.fiche = {
  type: "Bureaux", surface: 4200, "l-3f9a1c2b7d": ["Bac acier"],
  annee: "1972", periode: "1949-1997",   // ligne « annee » : année + période
  contactNom, contactFonction, contactTel, contactEmail,   // utilisés par le mail et le compte rendu
  notes
};
/* Modèle de l'utilisateur pour les visites suivantes : reglages « modele-fiche » = { lignes: [...] } */
dossier.pieceCourante = "<id d'un tag de localisation>" | null;
dossier.docs = { forces: { "<idDoc>": true|false }, ajouts: [{ id, l }] };  // choix faits dans le mail
```

**Photo**

```js
photo.aAnnoter = true | false;
```

**Annotation « repère »** (nouvelle forme dans `photo.annotations`)

```js
{ id, type: "repere", x, y, n, taille, couleur, note }   // x, y en pixels de l'image ; taille = diamètre ; note = texte du repère
// n : numéro continu sur la visite (ordre des photos, puis ordre de pose sur la photo)
// theme : id du tag « remarque » (ex. Amiante) ; couleur : couleur du thème, ou #1F2937 sans thème
// dossier.themeRepere : dernier thème utilisé, repris par le repère suivant

/* Couleurs fixes par thème (mêmes couleurs dans toutes les visites ; les autres thèmes prennent la palette) */
amiante #D62828 · plomb #1D4ED8 · travaux #FACC15 · gaz #EA580C · électricité #9333EA · termites #92400E
mérule #A16207 · humidité #0891B2 · infiltration #0E7490 · fissure #DB2777 · dégradation #9D174D
matériau suspect #4C1D95 · radon #4D7C0F · DPE #15803D
// rendu : disque plein (couleur), contour blanc, numéro n centré en blanc gras
```

**Archive ZIP** : `donnees.json` contient ces champs en plus ; un fichier `resume.txt` est ajouté.

**Zoom sur iPhone** : `touch-action: manipulation` sur la page, `maximum-scale=1` dans la balise viewport et blocage de `gesturestart` évitent le zoom de la page au double toucher et au pincement. Pour la caméra en direct, l'appli choisit l'objectif arrière principal plutôt que la caméra virtuelle multi-objectifs d'iOS, qui change d'objectif toute seule de près.

## 3. Compatibilité constatée

Une archive ZIP de Visite express a été restaurée dans Reportage Photo 2.1.4 sans erreur : photos, pièces (localisation), remarques, notes et photos annotées sont repris.

- `fiche` et `docs` sont conservés dans le dossier restauré (l'import recopie `data.dossier`) mais pas affichés ;
- `aAnnoter` est ignoré ;
- les repères ne sont pas dessinés par l'éditeur actuel (type inconnu) : ils restent visibles sur la photo annotée tant qu'elle n'est pas ré-enregistrée dans l'éditeur.

## 4. Mail : règles de pré-cochage des documents

| Document | Coché d'office si |
|---|---|
| Plans des locaux | toujours |
| Date du permis de construire | année et période inconnues |
| DTA et rapports de repérage amiante | période différente de « après juillet 1997 » |
| CREP existant | période « avant 1949 » |
| Rapports de diagnostics antérieurs | toujours |
| Liste des lots ou logements avec surfaces | plus d'un lot |
| Règlement de copropriété et état descriptif de division | propriété = copropriété |
| Programme ou descriptif des travaux | un thème / une remarque « Travaux » existe dans la visite |
| Factures d'énergie / caractéristiques du chauffage | jamais (à cocher) |
| Contact sur site et modalités d'accès | pas de téléphone du contact dans la fiche |
| Informations de facturation (SIRET, TVA intracommunautaire, références de facturation électronique) | toujours |

Chaque case reste modifiable ; on peut ajouter des documents libres. Le message reprend la signature des réglages (nom, fonction, organisme, téléphone, e-mail).

## 5. Repères réglementaires affichés dans la fiche

- Avant 1949 : plomb (CREP) et amiante concernés.
- Permis avant le 1er juillet 1997 : amiante concerné.
- Permis après le 1er juillet 1997 : amiante en principe non concerné (à confirmer selon la mission).
- Date inconnue : à demander au client.

## 6. Ce que le prototype ne reprend pas de Reportage Photo

Le prototype se concentre sur la visite commerciale. Ces fonctions de Reportage Photo n'y sont pas, et restent à conserver telles quelles lors de l'intégration :

- les plans (import d'image ou de PDF, capture de carte IGN) et les repères posés sur les plans ;
- la géolocalisation d'une photo extérieure ;
- l'exclusion de photos par tag au moment de l'export ;
- l'écran de gestion des tags (renommer, supprimer).
