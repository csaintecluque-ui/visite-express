# Visite express : fonctions à intégrer dans Reportage Photo

Prototype de test pour les visites commerciales avant devis. Le besoin : monter le dossier **pendant** la visite, face au client, sans passer plusieurs minutes par photo. Le code de ce prototype est indépendant de celui de Reportage Photo ; ce document décrit les fonctions et les données pour pouvoir les reprendre dans l'appli d'origine.

## 1. Fonctions

| Fonction | Comportement | Pourquoi |
|---|---|---|
| Capture en enchaînement | La caméra reste ouverte ; chaque déclenchement enregistre une photo ; un bandeau rappelle la dernière photo (numéro, pièce, note). | On ne quitte pas la caméra entre deux photos. |
| Pièce collante | Barre de pièces au-dessus du viseur ; la pièce choisie s'applique à toutes les photos suivantes (tag de localisation). Le choix « Chambre » propose ensuite « Chambre 2 ». | Une seule action par pièce, pas une par photo. |
| Note vocale sur la dernière photo | Bouton 🎤 à côté du déclencheur : dictée rattachée à la dernière photo (champ `observation`), arrêt après 6 s de silence. Sans photo : note générale de la visite. Sans réseau ou sans reconnaissance vocale : fenêtre de saisie clavier (micro du clavier). | Noter sans taper, sans ouvrir la photo. |
| ⚑ À annoter plus tard | Bascule sur la dernière photo (et dans sa fiche) ; compteur et filtre sur le tableau de bord ; rappel avant le PDF. | Reporter l'annotation détaillée au bureau. |
| Repères en un toucher | Dans la fiche photo, un toucher pose un cercle rouge numéroté ; un toucher dessus l'enlève ; renumérotation automatique ; « ↶ Dernier repère ». Les repères sont des formes d'annotation : l'éditeur complet peut les déplacer ou les supprimer. | Désigner une zone en une seconde ; la note dit « repère 1 : … ». |
| Fiche bâtiment | Champs en touches (choix, compteurs +/−), enregistrés au fil de l'eau ; jauge « x / 17 renseignés ». Repère réglementaire affiché selon la date du permis. | Les éléments du chiffrage, sans clavier. |
| Clôture | Résumé texte à copier ; mail de demande de documents ; compte rendu PDF ; ZIP. | Sortir de la visite avec tout le nécessaire pour le devis. |

## 2. Données ajoutées

Tout reste dans le format d'archive `photo-report` version 2 ; les champs ajoutés sont facultatifs.

**Dossier**

```js
dossier.fiche = {
  type, regime, occupation,            // texte (une valeur parmi des choix)
  annee,                               // "1972" (année du permis, facultative)
  periode,                             // "avant1949" | "1949-1997" | "apres1997" | "inconnue"
  batiments, niveaux, lots, surface,   // nombres (niveaux = R+n)
  sousSol, combles, chauffage,         // texte
  energie,                             // tableau de textes
  contactNom, contactFonction, contactTel, contactEmail,
  notes                                // notes générales de la visite
};
dossier.pieceCourante = "<id d'un tag de localisation>" | null;
dossier.docs = { forces: { "<idDoc>": true|false }, ajouts: [{ id, l }] };  // choix faits dans le mail
```

**Photo**

```js
photo.aAnnoter = true | false;
```

**Annotation « repère »** (nouvelle forme dans `photo.annotations`)

```js
{ id, type: "repere", x, y, n, taille, couleur }   // x, y en pixels de l'image ; taille = diamètre
// rendu : disque plein (couleur), contour blanc, numéro n centré en blanc gras
```

**Archive ZIP** : `donnees.json` contient ces champs en plus ; un fichier `resume.txt` est ajouté.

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
| Programme ou descriptif des travaux | jamais (à cocher) |
| Factures d'énergie / caractéristiques du chauffage | jamais (à cocher) |
| Contact sur site et modalités d'accès | pas de téléphone du contact dans la fiche |
| Informations de facturation (SIRET, TVA intracommunautaire, références de facturation électronique) | toujours |

Chaque case reste modifiable ; on peut ajouter des documents libres. Le message reprend la signature des réglages (nom, fonction, organisme, téléphone, e-mail).

## 5. Repères réglementaires affichés dans la fiche

- Avant 1949 : plomb (CREP) et amiante concernés.
- Permis avant le 1er juillet 1997 : amiante concerné.
- Permis après le 1er juillet 1997 : amiante en principe non concerné (à confirmer selon la mission).
- Date inconnue : à demander au client.
