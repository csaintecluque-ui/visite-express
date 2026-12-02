# Visite express

Appli web installable (PWA) pour les visites commerciales avant devis : photos classées par pièce, notes dictées, repères numérotés en un toucher, fiche bâtiment, puis résumé à copier, mail de demande de documents et compte rendu PDF. Fonctionne hors ligne ; les données restent sur l'appareil.

## Déroulé d'une visite

1. **Nouvelle visite** : nom du client ou du site, adresse (bouton GPS). La caméra s'ouvre directement.
2. **Photos & notes** : choisir la pièce une fois en haut (« pièce collante »), puis enchaîner les photos.
   - 🎤 **Note** : dicte une note rattachée à la dernière photo (sans photo : note générale de la visite).
   - **⚑ Plus tard** : marque la dernière photo « à annoter » pour la reprendre au bureau.
   - **◎ Repères** : ouvre la photo ; chaque toucher pose un repère numéroté (1, 2, 3…), un toucher sur un repère l'enlève.
3. **Fiche bâtiment** : type de bien, propriété, occupation, date du permis, bâtiments, niveaux, lots, surface, sous-sol, combles, chauffage, énergie, contact, notes générales, le tout en touchant des choix ou des compteurs +/−.
4. **Clôturer** : résumé texte (devis, Registre, BlueGen), mail des documents manquants pré-coché d'après la fiche, compte rendu PDF, sauvegarde ZIP.

## Mise en ligne sur GitHub Pages

1. Créer un dépôt et y déposer **le contenu** de ce dossier (Add file → Upload files).
2. Settings → Pages → branche `main`, dossier `/ (root)`.
3. Ouvrir `https://<compte>.github.io/<dépôt>/` sur le téléphone, puis « Ajouter à l'écran d'accueil ».

Le HTTPS est indispensable (caméra, GPS, micro). L'appli a sa propre base de données et son propre cache : elle peut cohabiter avec d'autres applis hébergées sur le même compte GitHub.

Pour publier une mise à jour : changer `VERSION` dans `sw.js` (et les `?v=` dans `index.html` et `sw.js`).

## Réseau

- **Sans réseau** : photos, pièces, repères, fiche, résumé, mail, PDF et ZIP fonctionnent.
- **Avec réseau seulement** : dictée du navigateur (sinon l'appli ouvre une saisie au clavier, où le micro du clavier du téléphone prend le relais) et adresse retrouvée depuis le GPS.

## Sauvegardes

Le ZIP suit le format « photo-report » version 2 : il se restaure dans cette appli et dans Reportage Photo (voir `NOTES-DEVELOPPEUR.md`).

## Fichiers

- `js/core.js` : base locale, images, navigation, réglages, GPS, dictée, tags
- `js/visites.js` : accueil et tableau de bord de la visite
- `js/capture.js` : prise de vue en enchaînement, pièce collante, note vocale
- `js/photo.js` : fiche rapide d'une photo (repères en un toucher, note, pièce, remarques)
- `js/annotation.js` : éditeur d'annotations complet
- `js/batiment.js` : fiche bâtiment
- `js/cloture.js` : résumé, mail, compte rendu PDF, ZIP, restauration
- `lib/` : jsPDF (MIT), JSZip (MIT)
