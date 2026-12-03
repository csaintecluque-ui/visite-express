# Visite express

Appli web installable (PWA) pour les visites commerciales avant devis : plans préparés et annotés, photos classées par pièce et situées sur les plans, notes dictées, repères numérotés en un toucher, fiche bâtiment, puis résumé à copier, mail de demande de documents et compte rendu PDF. Fonctionne hors ligne ; les données restent sur l'appareil.

## Déroulé d'une visite

1. **Nouvelle visite** : nom du client ou du site, adresse (bouton GPS). On arrive sur le tableau de bord de la visite.
2. **Plans** (à préparer avant la visite) : importer une image ou un PDF (une page = un plan), ou capturer une carte IGN (plan ou vue aérienne). **✏️ Annoter** ouvre l'éditeur complet sur le plan. **＋ Photo sur le plan**, puis un toucher : on y situe une photo de la visite, une nouvelle photo ou une image de la galerie. Les photos situées apparaissent en carrés numérotés (les repères des photos restent ronds).
3. **Photos & notes** : choisir la pièce une fois en haut (« pièce collante »), puis enchaîner les photos.
   - **Zoom** : boutons 1× 2× 3× en bas du viseur, ou pincement à deux doigts. Le zoom de l'appareil est utilisé quand le navigateur le permet, sinon l'image est recadrée au centre (au-delà de 2×, la photo perd en définition ; pour un très fort zoom, le bouton « Natif » ouvre l'appareil photo du téléphone).
   - 🎤 **Note** : ouvre une note rattachée à la dernière photo (sans photo : note générale de la visite), curseur déjà dans le champ : on touche le micro du clavier du téléphone et on parle, puis « Enregistrer ».
   - **⚑ Plus tard** : marque la dernière photo « à annoter » pour la reprendre au bureau.
   - **🗺️ Situer** (s'il y a des plans) : choisir le plan, toucher l'endroit de la photo, retour à la caméra.
   - **Pièce extérieure** (Façade, Toiture, Jardin…) : les photos sont géolocalisées d'office. Sur la fiche photo, la case « Photo extérieure » permet aussi de relever ou saisir la position ; sur une carte IGN capturée, « 📍 Placer les photos géolocalisées » les pose toutes seules.
   - **◎ Repères** : ouvre la photo prête à recevoir un repère ; un toucher le pose (1, 2, 3…) et ouvre sa ligne de note, clavier prêt pour la dictée. « ＋ Repère » pour le suivant ; 🗑 pour en supprimer un. Sous chaque repère, un thème (Amiante, Plomb, Travaux, Gaz…) lui donne sa couleur, toujours la même d'une visite à l'autre ; le repère suivant reprend le thème du précédent. Les numéros se suivent sur toute la visite (photo 1 : repères 1 et 2, photo 2 : repère 3…) et se recalent tout seuls ; le compte rendu les reprend dans un tableau. Hors de ce mode, toucher la photo ne pose rien.
4. **Fiche bâtiment** : remplie en touchant des choix ou des compteurs +/−. Les lignes s'adaptent à chaque visite : **＋ Ajouter une ligne** (oui/non, choix, nombre, texte, section), **✎** pour retirer, renommer, déplacer ou modifier les choix. « En faire mon modèle » reprend la fiche pour les visites suivantes.
5. **Clôturer** : résumé texte (devis, Registre, BlueGen), mail des documents manquants pré-coché d'après la fiche, compte rendu PDF (avec les plans), sauvegarde ZIP.

## Mise en ligne sur GitHub Pages

1. Créer un dépôt et y déposer **le contenu** de ce dossier (Add file → Upload files).
2. Settings → Pages → branche `main`, dossier `/ (root)`.
3. Ouvrir `https://<compte>.github.io/<dépôt>/` sur le téléphone, puis « Ajouter à l'écran d'accueil ».

Le HTTPS est indispensable (caméra, GPS, micro). L'appli a sa propre base de données et son propre cache : elle peut cohabiter avec d'autres applis hébergées sur le même compte GitHub.

Pour publier une mise à jour : changer `VERSION` dans `sw.js` (et les `?v=` dans `index.html` et `sw.js`).

## Réseau

- **Sans réseau** : photos, pièces, repères, plans déjà importés ou capturés, GPS, fiche, résumé, mail, PDF et ZIP fonctionnent.
- **Dictée** : par défaut, micro du clavier du téléphone (fonctionne hors ligne sur iPhone et Android). La dictée automatique du navigateur peut être activée dans ⚙ Réglages ; elle demande le réseau et reste moins fiable sur iPhone.
- **Avec réseau seulement** : capture d'une carte IGN, adresse retrouvée depuis le GPS.

## Sauvegardes

Le ZIP suit le format « photo-report » version 2 : il se restaure dans cette appli et dans Reportage Photo (voir `NOTES-DEVELOPPEUR.md`).

## Fichiers

- `js/core.js` : base locale, images, navigation, réglages, GPS, dictée, tags
- `js/visites.js` : accueil et tableau de bord de la visite
- `js/capture.js` : prise de vue en enchaînement, pièce collante, note vocale
- `js/photo.js` : fiche rapide d'une photo (repères en un toucher, note, pièce, remarques)
- `js/annotation.js` : éditeur d'annotations complet (photos et plans)
- `js/plans.js` : plans de la visite (import image / PDF, photos situées, placement GPS)
- `js/carte.js` : capture d'une carte IGN (Géoplateforme)
- `js/batiment.js` : fiche bâtiment
- `js/cloture.js` : résumé, mail, compte rendu PDF, ZIP, restauration
- `lib/` : jsPDF (MIT), JSZip (MIT), PDF.js (Apache 2.0)
