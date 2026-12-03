/* ======================================================================
   visites.js — accueil (liste des visites), création / modification
   d'une visite et tableau de bord de la visite (photos par pièce).
   ====================================================================== */
'use strict';
(() => {
  const { $, el } = RP;
  let enEdition = null;
  let gpsTrouve = null;
  let filtreAnnoter = false;

  /* ================================================================ ACCUEIL */
  let jeton = 0;
  async function afficher() {
    const moi = ++jeton;
    const visites = (await RP.db.tout('dossiers'))
      .sort((a, b) => (b.dateModification || b.dateCreation) - (a.dateModification || a.dateCreation));
    const recherche = $('#recherche-dossiers');
    recherche.hidden = visites.length < 5;
    const q = recherche.hidden ? '' : recherche.value.trim().toLowerCase();
    const visibles = q ? visites.filter((d) => [d.nom, d.reference, d.adresse].join(' ').toLowerCase().includes(q)) : visites;
    $('#vide-dossiers').hidden = visites.length > 0;
    RP.libererUrls('accueil');
    const items = [];
    for (const d of visibles) {
      const photos = await RP.photosDuDossier(d.id);
      const nbPlans = await RP.db.compter('plans', d.id);
      if (moi !== jeton) return;
      const aAnnoter = photos.filter((p) => p.aAnnoter).length;
      const { fait, total } = RP.batiment.progression(d);
      const couv = photos[0]
        ? el('img', { class: 'dossier__couv', src: RP.url('accueil', photos[0].vignette), alt: '' })
        : el('span', { class: 'dossier__couv', 'aria-hidden': 'true' }, '🏢');
      items.push(el('li', { class: 'dossier' },
        el('button', { class: 'dossier__ouvrir', type: 'button', onclick: () => ouvrir(d.id) },
          couv,
          el('span', { class: 'dossier__textes' },
            el('span', { class: 'dossier__nom', text: d.nom }),
            el('span', { class: 'dossier__detail', text: ['Visite du ' + RP.dateCourte(d.dateCreation), d.adresse].filter(Boolean).join(' · ') }),
            el('span', { class: 'dossier__meta' },
              el('b', { text: RP.pluriel(photos.length, 'photo') }),
              el('span', { text: `fiche ${fait}/${total}` }),
              nbPlans ? el('span', { text: RP.pluriel(nbPlans, 'plan') }) : null,
              aAnnoter ? el('span', { class: 'meta-alerte', text: `⚑ ${aAnnoter} à annoter` }) : null))),
        el('button', {
          class: 'dossier__suppr', type: 'button', 'aria-label': 'Supprimer la visite ' + d.nom, title: 'Supprimer',
          onclick: () => supprimer(d, photos.length),
        }, '🗑')));
    }
    if (q && !visibles.length) items.push(el('li', { class: 'puces-vide', text: 'Aucune visite ne correspond.' }));
    $('#liste-dossiers').replaceChildren(...items);
    majSousTitre();
  }
  async function majSousTitre() {
    const r = await RP.reglages.lire();
    $('#accueil-sous-titre').textContent = r.organisme || 'Visites avant devis';
  }
  async function supprimer(d, nb) {
    const ok = await RP.confirmer('Supprimer cette visite ?',
      `« ${d.nom} » et ses ${RP.pluriel(nb, 'photo')} seront définitivement effacés de l'appareil.`);
    if (!ok) return;
    await RP.db.supprimerDossier(d.id);
    RP.toast('Visite supprimée');
    afficher();
    RP.majStockage();
  }

  /* ================================================================ VISITE */
  async function ouvrir(id, { capture = false } = {}) {
    const d = await RP.db.lire('dossiers', id);
    if (!d) return;
    d.tags ||= [];
    d.fiche ||= {};
    RP.etat.dossier = d;
    filtreAnnoter = false;
    await afficherVisite();
    RP.nav.aller('e-visite');
    if (capture) RP.capture.ouvrir();
    RP.renumeroterReperes(d.id).then((n) => { if (n && RP.nav.courant === 'e-visite') afficherVisite(); }).catch(() => {});
  }
  function majEntete() {
    const d = RP.etat.dossier;
    $('#visite-titre').textContent = d.nom;
    $('#visite-sous-titre').textContent = ['Visite du ' + RP.dateCourte(d.dateCreation), d.adresse].filter(Boolean).join(' · ');
  }
  async function afficherVisite() {
    const d = RP.etat.dossier;
    majEntete();
    const { fait, total } = RP.batiment.progression(d);
    $('#fiche-progression').textContent = `${fait} / ${total} renseignés`;
    $('#fiche-jauge').style.width = Math.round(fait / total * 100) + '%';
    const photos = await RP.photosDuDossier(d.id);
    const plans = await RP.plans.plansDuDossier(d.id);
    const situees = new Set(plans.flatMap((pl) => (pl.reperes || []).map((r) => r.photoId)));
    $('#plans-resume').textContent = plans.length
      ? `${RP.pluriel(plans.length, 'plan')} · ${situees.size} photo${situees.size > 1 ? 's' : ''} située${situees.size > 1 ? 's' : ''}`
      : 'Image, PDF, carte IGN';
    const num = RP.numeros(photos);
    const aAnnoter = photos.filter((p) => p.aAnnoter).length;
    if (!aAnnoter) filtreAnnoter = false;
    $('#btn-filtre-annoter').hidden = !aAnnoter;
    $('#btn-filtre-annoter').setAttribute('aria-pressed', String(filtreAnnoter));
    $('#nb-annoter').textContent = aAnnoter;
    $('#vide-photos').hidden = photos.length > 0;

    /* Regroupement par pièce, dans l'ordre où les pièces ont été créées */
    const visibles = filtreAnnoter ? photos.filter((p) => p.aAnnoter) : photos;
    const groupes = new Map();
    for (const t of d.tags.filter((x) => x.type === 'localisation')) groupes.set(t.id, { titre: t.libelle, photos: [] });
    groupes.set('', { titre: 'Sans pièce', photos: [] });
    for (const p of visibles) groupes.get(RP.pieceDe(d, p)?.id || '').photos.push(p);

    RP.libererUrls('visite');
    $('#groupes-photos').replaceChildren(...[...groupes.values()].filter((g) => g.photos.length).map((g) => el('section', { class: 'groupe-piece' },
      el('h2', { class: 'groupe-piece__titre' }, g.titre, el('small', { text: ' · ' + g.photos.length })),
      el('ul', { class: 'grille' }, g.photos.map((p) => {
        const icones = [];
        if ((p.observation || '').trim()) icones.push(el('span', { title: 'Note' }, '💬'));
        const nr = RP.reperesDe(p).length;
        if (nr) icones.push(el('span', { title: 'Repères' }, '◎' + nr));
        if (situees.has(p.id)) icones.push(el('span', { title: 'Située sur un plan' }, '🗺'));
        if (p.exterieure && p.gps) icones.push(el('span', { title: 'Géolocalisée' }, '📍'));
        if (p.aAnnoter) icones.push(el('span', { class: 'icone-drapeau', title: 'À annoter' }, '⚑'));
        return el('li', {}, el('button', {
          class: 'vignette', type: 'button', style: `--pastille:${RP.couleurPhoto(d, p)}`,
          'aria-label': `Photo n°${num.get(p.id)}`, onclick: () => RP.photo.ouvrir(p.id),
        },
        el('img', { src: RP.url('visite', p.vignette), alt: '', loading: 'lazy' }),
        el('span', { class: 'vignette__num', text: String(num.get(p.id)) }),
        icones.length ? el('span', { class: 'vignette__icones' }, icones) : null));
      })))));
  }

  async function importer(fichiers) {
    const liste = [...fichiers].sort((a, b) => (a.lastModified || 0) - (b.lastModified || 0));
    let erreurs = 0;
    for (let i = 0; i < liste.length; i++) {
      RP.etat_('#etat-ajout', `Ajout des photos… ${i + 1} / ${liste.length}`);
      try { await RP.creerPhoto(liste[i], []); } catch (e) { erreurs++; }
    }
    RP.etat_('#etat-ajout', '');
    await RP.majDossier(RP.etat.dossier);
    if (erreurs) RP.toast(`${erreurs} fichier(s) illisible(s) ignoré(s)`);
    afficherVisite();
  }

  /* ================================================================ FENÊTRE VISITE */
  function ouvrirFenetre(d = null) {
    enEdition = d;
    gpsTrouve = d?.gps || null;
    $('#d-dossier-titre').textContent = d ? 'Modifier la visite' : 'Nouvelle visite';
    $('#btn-valider-dossier').textContent = d ? 'Enregistrer' : 'Commencer la visite';
    $('#f-nom').value = d?.nom || '';
    $('#f-ref').value = d?.reference || '';
    $('#f-adresse').value = d?.adresse || '';
    RP.etat_('#etat-localiser', '');
    $('#d-dossier').showModal();
    if (!d) setTimeout(() => $('#f-nom').focus(), 60);
  }
  async function localiser() {
    const b = $('#btn-localiser');
    b.disabled = true;
    RP.etat_('#etat-localiser', 'Recherche de la position…');
    try {
      gpsTrouve = await RP.geo.position();
      RP.etat_('#etat-localiser', 'Position trouvée, recherche de l\'adresse…');
      const adr = await RP.geo.adresse(gpsTrouve.latitude, gpsTrouve.longitude);
      if (adr) $('#f-adresse').value = adr;
      RP.etat_('#etat-localiser', adr ? 'Adresse complétée — vérifiez-la.' : 'Coordonnées relevées ; adresse à saisir (pas de réseau).');
    } catch (e) {
      RP.etat_('#etat-localiser', e.message);
    } finally { b.disabled = false; }
  }
  async function valider(e) {
    e.preventDefault();
    const nom = $('#f-nom').value.trim();
    if (!nom) { $('#f-nom').focus(); return; }
    const champs = { nom, reference: $('#f-ref').value.trim(), adresse: $('#f-adresse').value.trim(), gps: gpsTrouve };
    $('#d-dossier').close();
    if (enEdition) {
      Object.assign(enEdition, champs);
      await RP.majDossier(enEdition);
      majEntete();
      return;
    }
    const d = { id: RP.uid(), ...champs, tags: [], fiche: {}, lignes: await RP.batiment.modele(), pieceCourante: null, dateCreation: Date.now(), dateModification: Date.now() };
    await RP.db.ecrire('dossiers', d);
    RP.demanderPersistance();
    await afficher();
    ouvrir(d.id);
  }

  function init() {
    $('#btn-nouvelle-visite').addEventListener('click', () => ouvrirFenetre());
    $('#btn-modifier-visite').addEventListener('click', () => ouvrirFenetre(RP.etat.dossier));
    $('#btn-localiser').addEventListener('click', localiser);
    $('#form-dossier').addEventListener('submit', valider);
    $('#recherche-dossiers').addEventListener('input', afficher);
    $('#btn-capture').addEventListener('click', () => RP.capture.ouvrir());
    $('#btn-fiche').addEventListener('click', () => RP.batiment.ouvrir());
    $('#btn-plans').addEventListener('click', () => RP.plans.ouvrirListe());
    $('#btn-cloture').addEventListener('click', () => RP.cloture.ouvrir());
    $('#btn-filtre-annoter').addEventListener('click', () => { filtreAnnoter = !filtreAnnoter; afficherVisite(); });
    $('#btn-importer-photos').addEventListener('click', () => $('#in-galerie').click());
    $('#in-galerie').addEventListener('change', (e) => {
      const f = [...e.target.files];
      e.target.value = '';
      if (f.length) importer(f);
    });
    RP.nav.entrer['e-accueil'] = () => { RP.etat.dossier = null; afficher(); RP.majStockage(); };
    RP.nav.entrer['e-visite'] = afficherVisite;
  }

  RP.visites = { init, afficher, ouvrir, afficherVisite, majSousTitre };
})();
