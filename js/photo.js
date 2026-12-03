/* ======================================================================
   photo.js — fiche rapide d'une photo.
   « ＋ Repère », puis un toucher sur la photo : un repère numéroté y est
   posé et une ligne « Note du repère n » s'ouvre aussitôt, clavier prêt
   pour la dictée. Hors de ce mode, toucher la photo ne pose rien.
   Les repères sont des formes « repere » (avec leur note) de la liste
   d'annotations : l'éditeur complet peut ensuite les déplacer.
   ====================================================================== */
'use strict';
(() => {
  const { $, el } = RP;
  const canvas = $('#photo-canvas');
  const ctx = canvas.getContext('2d');
  let photo = null, image = null, voisins = {}, numero = 0, minuteurObs = null;
  let modeRepere = false;
  let reperesAvant = 0;   // repères posés sur les photos précédentes de la visite
  let notesEnAttente = null, minuteurNotes = null;   // notes de repères pas encore enregistrées
  let file = Promise.resolve();   // enregistrements successifs, dans l'ordre

  /* options.repere : ouvre directement en attente d'un repère (bouton ◎ de la caméra) */
  async function ouvrir(id, options = {}) {
    if (!(await charger(id))) return;
    RP.nav.aller('e-photo');
    if (options.repere) activerRepere(true);
  }

  async function charger(id) {
    await terminer();
    const d = RP.etat.dossier;
    const photos = await RP.photosDuDossier(d.id);
    const i = photos.findIndex((p) => p.id === id);
    if (i < 0) return false;
    photo = photos[i];
    photo.annotations ||= [];
    photo.tags ||= [];
    numero = i + 1;
    reperesAvant = photos.slice(0, i).reduce((s, p) => s + RP.reperesDe(p).length, 0);
    if (image?.close) image.close();
    image = await RP.decoder(photo.image);
    const { l, h } = RP.dimensions(image);
    canvas.width = l;
    canvas.height = h;
    const corrige = renumeroter();
    dessiner();
    if (corrige) enregistrer();
    $('#photo-titre').textContent = `Photo n°${numero}`;
    voisins = { prec: photos[i - 1]?.id, suiv: photos[i + 1]?.id };
    $('#btn-photo-prec').hidden = !voisins.prec;
    $('#btn-photo-suiv').hidden = !voisins.suiv;
    $('#photo-observation').value = photo.observation || '';
    $('#photo-drapeau').checked = Boolean(photo.aAnnoter);
    RP.etat_('#etat-micro', '');
    majSousTitre(photos.length);
    rendrePieces();
    rendreRemarques();
    rendreGps();
    rendrePlans();
    activerRepere(false);
    rendreReperes();
    return true;
  }
  function majSousTitre(nb) {
    const piece = RP.pieceDe(RP.etat.dossier, photo);
    $('#photo-sous-titre').textContent = `${numero}${nb ? ' sur ' + nb : ''} · ${piece ? piece.libelle : 'sans pièce'}`;
  }

  function dessiner() {
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const f of photo.annotations) RP.annotation.dessinerForme(ctx, f);
  }

  /* ---- Enregistrement des annotations (+ aperçu et vignette à jour) ---- */
  function enregistrer() {
    const p = photo;
    file = file.then(async () => {
      if (p.annotations.length) {
        p.apercu = await RP.versBlob(canvas, 'image/jpeg', 0.88);
        p.vignette = await RP.versJpeg(canvas, 360, 0.72);
      } else {
        p.apercu = null;
        p.vignette = await RP.versJpeg(image, 360, 0.72);
      }
      await RP.db.ecrire('photos', p);
      /* Les repères des photos suivantes se décalent si besoin */
      await RP.renumeroterReperes(p.dossierId);
      if (RP.nav.courant === 'e-visite') RP.visites.afficherVisite();
      if (RP.nav.courant === 'e-capture') RP.capture.rafraichir();
    }).catch(() => RP.toast('Enregistrement impossible.'));
    return file;
  }
  async function enregistrerObservation() {
    clearTimeout(minuteurObs);
    if (!photo) return;
    const v = $('#photo-observation').value;
    if (v === (photo.observation || '')) return;
    photo.observation = v;
    await RP.db.ecrire('photos', photo);
    RP.majDossier(RP.etat.dossier);
  }
  async function enregistrerNotesReperes() {
    clearTimeout(minuteurNotes);
    const p = notesEnAttente;
    notesEnAttente = null;
    if (p) await RP.db.ecrire('photos', p);
  }
  async function terminer() {
    await enregistrerObservation();
    await enregistrerNotesReperes();
    await file;
  }

  /* ---- Repères : « ＋ Repère » puis un toucher sur la photo ---- */
  /* Numéros des repères de cette photo, à la suite de ceux des photos précédentes */
  function renumeroter() {
    let change = false;
    RP.reperesDe(photo).forEach((f, i) => {
      const n = reperesAvant + i + 1;
      if (f.n !== n) { f.n = n; change = true; }
      if (RP.recolorerRepere(RP.etat.dossier, f)) change = true;
    });
    return change;
  }
  function activerRepere(oui) {
    modeRepere = oui;
    $('.fiche__visuel--reperes').classList.toggle('fiche__visuel--attente', oui);
    $('#aide-reperes').hidden = !oui;
    const b = $('#btn-repere-ajouter');
    b.textContent = oui ? '✕ Annuler' : '＋ Repère';
    b.classList.toggle('btn--principal', !oui);
    b.classList.toggle('btn--attention', oui);
    if (oui) window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function surToucher(e) {
    if (!modeRepere) {
      RP.toast('Pour poser un repère : « ＋ Repère », puis touchez la photo', 1800);
      return;
    }
    const r = canvas.getBoundingClientRect();
    const p = { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height };
    const f = {
      id: RP.uid(), type: 'repere', x: Math.round(p.x), y: Math.round(p.y), n: 0, note: '', theme: null,
      taille: Math.round(Math.max(canvas.width, canvas.height) * 0.065), couleur: RP.COULEUR_REPERE,
    };
    /* Le nouveau repère reprend le thème du précédent (série de points amiante, par exemple) */
    const d = RP.etat.dossier;
    const precedent = d.themeRepere && RP.remarques(d).find((t) => t.id === d.themeRepere);
    if (precedent) {
      f.theme = precedent.id;
      f.couleur = RP.couleurRemarque(d, precedent.id);
      if (!photo.tags.includes(precedent.id)) { photo.tags.push(precedent.id); rendreRemarques(); }
    }
    photo.annotations.push(f);
    navigator.vibrate?.(15);
    activerRepere(false);
    renumeroter();
    dessiner();
    rendreReperes();
    enregistrer();
    /* Le clavier s'ouvre dans la note du repère (focus pendant le toucher : indispensable sur iPhone) */
    const champ = document.getElementById('note-repere-' + f.id);
    if (champ) RP.dictee.clavier(champ);
  }
  function rendreReperes() {
    const reperes = RP.reperesDe(photo);
    $('#bloc-reperes').hidden = !reperes.length;
    $('#liste-reperes').replaceChildren(...reperes.map((f) => {
      const champ = el('input', {
        id: 'note-repere-' + f.id, type: 'text', value: f.note || '', autocomplete: 'off', enterkeyhint: 'done',
        placeholder: `Note du repère ${f.n}…`, 'aria-label': `Note du repère ${f.n}`,
      });
      champ.addEventListener('input', () => {
        f.note = champ.value;
        notesEnAttente = photo;
        clearTimeout(minuteurNotes);
        minuteurNotes = setTimeout(enregistrerNotesReperes, 600);
      });
      champ.addEventListener('blur', enregistrerNotesReperes);
      champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') champ.blur(); });
      return el('div', { class: 'repere-bloc' },
        el('div', { class: 'repere-ligne' },
          el('span', { class: 'repere-ligne__num', style: `background:${f.couleur || RP.COULEUR_REPERE}`, text: String(f.n) }),
          champ,
          el('button', { class: 'mini mini--danger', type: 'button', 'aria-label': `Supprimer le repère ${f.n}`, onclick: () => supprimerRepere(f) }, '🗑')),
        el('div', { class: 'puces puces--mini repere-themes' }, themesProposes().map((t) => el('button', {
          class: 'puce puce--remarque' + (t.id ? '' : ' puce--ajout'), type: 'button',
          'aria-pressed': String(Boolean(t.id) && f.theme === t.id), style: t.id ? `--c:${t.couleur}` : null,
          onclick: () => choisirTheme(f, t),
        }, t.id ? el('span', { class: 'puce__point', style: `--c:${t.couleur}` }) : null, t.id ? t.libelle : '＋ ' + t.libelle))));
    }));
  }
  /* Thèmes proposés sous chaque repère : remarques de la visite, puis quelques thèmes courants */
  function themesProposes() {
    const d = RP.etat.dossier;
    const presents = RP.remarques(d).map((t) => ({ id: t.id, libelle: t.libelle, couleur: RP.couleurRemarque(d, t.id) }));
    const deja = new Set(presents.map((t) => t.libelle.toLowerCase()));
    const courants = ['Amiante', 'Plomb', 'Travaux', 'Gaz', 'Électricité', 'Termites', 'Humidité'].filter((l) => !deja.has(l.toLowerCase())).slice(0, Math.max(2, 5 - presents.length));
    return [...presents, ...courants.map((l) => ({ id: null, libelle: l })), { id: null, libelle: 'Autre', autre: true }];
  }
  async function choisirTheme(f, t) {
    const d = RP.etat.dossier;
    let tag = t.id ? RP.remarques(d).find((x) => x.id === t.id) : null;
    if (!tag) {
      const libelle = t.autre ? await RP.saisir('Nouveau thème', 'Libellé', '', 'Ex. : HAP, Fibres-ciment…') : t.libelle;
      if (!libelle) return;
      tag = await RP.tags.creer(libelle, 'remarque');
      if (!tag) return;
    }
    if (f.theme === tag.id) {
      f.theme = null;
      f.couleur = RP.COULEUR_REPERE;
      d.themeRepere = null;
    } else {
      f.theme = tag.id;
      f.couleur = RP.couleurRemarque(d, tag.id);
      d.themeRepere = tag.id;
      if (!photo.tags.includes(tag.id)) photo.tags.push(tag.id);
    }
    RP.majDossier(d);
    dessiner();
    rendreReperes();
    rendreRemarques();
    enregistrer();
  }
  async function supprimerRepere(f) {
    if ((f.note || '').trim()) {
      const ok = await RP.confirmer(`Supprimer le repère ${f.n} ?`, 'Sa note sera effacée. Les repères suivants seront renumérotés.', 'Supprimer');
      if (!ok) return;
    }
    photo.annotations.splice(photo.annotations.indexOf(f), 1);
    renumeroter();
    dessiner();
    rendreReperes();
    enregistrer();
  }

  /* ---- Pièce (une seule) et remarques (plusieurs) ---- */
  function rendrePieces() {
    const d = RP.etat.dossier;
    const actuelle = RP.pieceDe(d, photo);
    $('#photo-pieces').replaceChildren(
      ...d.tags.filter((t) => t.type === 'localisation').map((t) => el('button', {
        class: 'puce', type: 'button', 'aria-pressed': String(actuelle?.id === t.id), onclick: () => changerPiece(actuelle?.id === t.id ? null : t),
      }, t.libelle)),
      el('button', { class: 'puce puce--ajout', type: 'button', onclick: async () => { const t = await RP.capture.choisirPiece(); if (t) changerPiece(t); } }, '＋ Pièce'));
  }
  async function changerPiece(tag) {
    const d = RP.etat.dossier;
    const pieces = new Set(d.tags.filter((t) => t.type === 'localisation').map((t) => t.id));
    photo.tags = photo.tags.filter((id) => !pieces.has(id));
    if (tag) photo.tags.push(tag.id);
    /* Pièce extérieure : la photo devient extérieure et se géolocalise */
    const dehors = tag && RP.pieceExterieure(tag.libelle) && !photo.exterieure;
    if (dehors) photo.exterieure = true;
    await RP.db.ecrire('photos', photo);
    rendrePieces();
    majSousTitre();
    if (dehors) { rendreGps(); if (!photo.gps) releverPosition(); }
  }

  /* ---- Plans sur lesquels la photo est située ---- */
  async function rendrePlans() {
    const p = photo;
    const plans = await RP.plans.plansDe(p.dossierId, p.id);
    if (photo !== p) return;
    $('#photo-plans').replaceChildren(
      ...plans.map((pl) => el('button', {
        class: 'puce puce--plan', type: 'button', 'aria-pressed': 'true', title: 'Voir le plan',
        onclick: async () => { await terminer(); RP.plans.ouvrirPlan(pl.id); },
      }, '🗺️ ' + pl.nom)),
      el('button', {
        class: 'puce puce--ajout', type: 'button',
        onclick: async () => { await terminer(); RP.plans.situerPhoto(p.id); },
      }, plans.length ? '＋ Autre plan / déplacer' : '＋ Situer sur un plan'));
  }

  /* ---- Géolocalisation d'une photo extérieure ---- */
  function rendreGps() {
    const actif = Boolean(photo.exterieure);
    $('#photo-exterieure').checked = actif;
    $('#photo-gps').hidden = !actif;
    const coord = (v) => (Number.isFinite(v) ? String(Number(v.toFixed(6))) : '');
    $('#photo-lat').value = coord(photo.gps?.latitude);
    $('#photo-lon').value = coord(photo.gps?.longitude);
    $('#btn-gps-photo').textContent = photo.gps ? '📍 Relever à nouveau' : '📍 Relever ma position';
    RP.etat_('#etat-gps-photo', photo.gps?.precision ? `Position relevée (± ${Math.round(photo.gps.precision)} m)` : '');
    majLienCarte();
  }
  function majLienCarte() {
    const a = $('#lien-carte-photo');
    const g = photo.gps;
    a.hidden = !(g && Number.isFinite(g.latitude) && Number.isFinite(g.longitude));
    if (!a.hidden) a.href = RP.lienCarte(g);
  }
  async function releverPosition() {
    const p = photo;
    const b = $('#btn-gps-photo');
    b.disabled = true;
    RP.etat_('#etat-gps-photo', 'Recherche de la position GPS…');
    try {
      const pos = await RP.geo.position();
      p.gps = pos;
      await RP.db.ecrire('photos', p);
      if (photo === p) rendreGps();
    } catch (e) {
      if (photo === p) RP.etat_('#etat-gps-photo', e.message);
    } finally { b.disabled = false; }
  }
  async function saisieCoordonnees() {
    const lat = RP.geo.lireCoord($('#photo-lat').value, -90, 90);
    const lon = RP.geo.lireCoord($('#photo-lon').value, -180, 180);
    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      RP.etat_('#etat-gps-photo', 'Coordonnée invalide : degrés décimaux attendus (ex. 48.8566 et 2.3522).');
      return;
    }
    const avant = JSON.stringify(photo.gps || null);
    photo.gps = lat != null && lon != null ? { latitude: lat, longitude: lon, precision: null } : null;
    if (JSON.stringify(photo.gps) === avant) return;
    RP.etat_('#etat-gps-photo', photo.gps ? 'Coordonnées saisies à la main.' : '');
    majLienCarte();
    await RP.db.ecrire('photos', photo);
  }
  async function rendreRemarques() {
    const d = RP.etat.dossier;
    const presentes = d.tags.filter((t) => t.type === 'remarque');
    const sugg = (await RP.tags.suggestions('remarque')).slice(0, 8);
    $('#photo-remarques').replaceChildren(
      ...presentes.map((t) => el('button', {
        class: 'puce puce--remarque', type: 'button', 'aria-pressed': String(photo.tags.includes(t.id)),
        style: `--c:${RP.couleurRemarque(d, t.id)}`, onclick: () => basculer(t.id),
      }, el('span', { class: 'puce__point' }), t.libelle)),
      ...sugg.map((l) => el('button', { class: 'puce puce--ajout', type: 'button', onclick: () => ajouterRemarque(l) }, '＋ ' + l)),
      el('button', { class: 'puce puce--ajout', type: 'button', onclick: async () => { const l = await RP.saisir('Nouvelle remarque', 'Libellé', '', 'Ex. : Dalle vinyle'); if (l) ajouterRemarque(l); } }, '＋ Autre'));
  }
  async function basculer(id) {
    const i = photo.tags.indexOf(id);
    if (i >= 0) photo.tags.splice(i, 1); else photo.tags.push(id);
    await RP.db.ecrire('photos', photo);
    rendreRemarques();
  }
  async function ajouterRemarque(libelle) {
    const t = await RP.tags.creer(libelle, 'remarque');
    if (t && !photo.tags.includes(t.id)) photo.tags.push(t.id);
    await RP.db.ecrire('photos', photo);
    rendreRemarques();
  }

  /* ---- Dictée dans la note ---- */
  function dicter() {
    if (RP.dictee.active) { RP.dictee.arreter(); return; }
    const champ = $('#photo-observation');
    if (!RP.dictee.auto) {
      RP.etat_('#etat-micro', 'Touchez 🎤 sur le clavier et parlez.');
      RP.dictee.clavier(champ);
      return;
    }
    let base = champ.value;
    const ok = RP.dictee.demarrer({
      surFinal: (t) => { base = RP.dictee.ajouter(base, t); champ.value = base; enregistrerObservation(); },
      surProvisoire: (t) => { champ.value = t ? RP.dictee.ajouter(base, t) : base; RP.etat_('#etat-micro', 'À l\'écoute… touchez 🎤 pour arrêter.'); },
      surErreur: (code) => { if (code !== 'no-speech') { RP.etat_('#etat-micro', RP.dictee.message(code)); champ.focus(); } },
      surFin: () => {
        $('#btn-micro').classList.remove('micro--actif');
        if (/^(…|À l'écoute)/.test($('#etat-micro').textContent)) RP.etat_('#etat-micro', '');
      },
    });
    if (ok) {
      $('#btn-micro').classList.add('micro--actif');
      RP.etat_('#etat-micro', 'À l\'écoute… touchez 🎤 pour arrêter.');
    }
  }

  async function supprimer() {
    const ok = await RP.confirmer('Supprimer cette photo ?', 'La photo, sa note et ses repères seront effacés. Les photos suivantes seront renumérotées.');
    if (!ok) return;
    await file;
    const dossierId = photo.dossierId;
    const avaitReperes = RP.reperesDe(photo).length > 0;
    await RP.db.effacer('photos', photo.id);
    await RP.plans.retirerPhoto(dossierId, photo.id);
    await RP.majDossier(RP.etat.dossier);
    photo = null;
    if (avaitReperes) await RP.renumeroterReperes(dossierId);
    RP.toast('Photo supprimée');
    RP.nav.retour();
  }

  function init() {
    canvas.addEventListener('click', surToucher);
    $('#btn-repere-ajouter').addEventListener('click', () => activerRepere(!modeRepere));
    $('#btn-editeur').addEventListener('click', async () => { await terminer(); RP.annotation.ouvrir(photo); });
    $('#btn-supprimer-photo').addEventListener('click', supprimer);
    $('#btn-photo-prec').addEventListener('click', () => { RP.dictee.arreter(); charger(voisins.prec); });
    $('#btn-photo-suiv').addEventListener('click', () => { RP.dictee.arreter(); charger(voisins.suiv); });
    $('#photo-drapeau').addEventListener('change', async (e) => {
      photo.aAnnoter = e.target.checked;
      await RP.db.ecrire('photos', photo);
    });
    $('#photo-observation').addEventListener('input', () => {
      clearTimeout(minuteurObs);
      minuteurObs = setTimeout(enregistrerObservation, 600);
    });
    $('#photo-observation').addEventListener('blur', () => { enregistrerObservation(); if ($('#etat-micro').textContent.startsWith('Touchez')) RP.etat_('#etat-micro', ''); });
    $('#btn-micro').addEventListener('click', dicter);
    $('#photo-exterieure').addEventListener('change', async (e) => {
      photo.exterieure = e.target.checked;
      await RP.db.ecrire('photos', photo);
      rendreGps();
      if (photo.exterieure && !photo.gps) releverPosition();
    });
    $('#btn-gps-photo').addEventListener('click', releverPosition);
    ['#photo-lat', '#photo-lon'].forEach((s) => $(s).addEventListener('change', saisieCoordonnees));
    /* Position relevée en arrière-plan (photo prise dans une pièce extérieure) */
    document.addEventListener('vx-gps', (e) => {
      if (photo?.id !== e.detail.id || photo.gps) return;
      photo.gps = e.detail.gps;
      if (RP.nav.courant === 'e-photo') rendreGps();
    });
    document.addEventListener('keydown', (e) => {
      if (RP.nav.courant !== 'e-photo' || /INPUT|TEXTAREA/.test(document.activeElement?.tagName) || RP.$('dialog[open]')) return;
      if (e.key === 'ArrowLeft' && voisins.prec) charger(voisins.prec);
      if (e.key === 'ArrowRight' && voisins.suiv) charger(voisins.suiv);
    });
    RP.nav.entrer['e-photo'] = async () => { if (!photo || !(await charger(photo.id))) RP.nav.retour(); };
    RP.nav.quitter['e-photo'] = () => { RP.dictee.arreter(); activerRepere(false); terminer(); };
  }

  RP.photo = { init, ouvrir };
})();
