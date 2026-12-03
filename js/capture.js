/* ======================================================================
   capture.js — prise de vue en enchaînement pendant la visite.
   • La pièce choisie en haut est « collante » : toutes les photos
     suivantes la prennent, jusqu'au prochain changement.
   • Le bouton 🎤 ouvre une note rattachée à la DERNIÈRE photo prise
     (ou à la note générale de la visite s'il n'y en a pas encore).
   • ⚑ marque la dernière photo « à annoter plus tard » ; ◎ ouvre la
     photo pour poser des repères numérotés en un toucher.
   ====================================================================== */
'use strict';
(() => {
  const { $, el } = RP;
  const video = $('#camera-video');
  const qualite = { width: { ideal: 4032 }, height: { ideal: 3024 } };
  let flux = null, cameras = [], indice = 0, occupe = false, verrouEcran = null;
  let derniere = null, total = 0, nbPlans = 0;

  /* ================================================================ Pièces */
  function rendrePieces() {
    const d = RP.etat.dossier;
    const pieces = d.tags.filter((t) => t.type === 'localisation');
    const actif = (id) => (d.pieceCourante || null) === id;
    $('#capture-pieces').replaceChildren(
      el('button', { class: 'piece' + (actif(null) ? ' piece--active' : ''), type: 'button', 'aria-pressed': String(actif(null)), onclick: () => choisir(null) }, 'Sans pièce'),
      ...pieces.map((t) => el('button', {
        class: 'piece' + (actif(t.id) ? ' piece--active' : ''), type: 'button', 'aria-pressed': String(actif(t.id)), onclick: () => choisir(t.id),
      }, t.libelle)),
      el('button', { class: 'piece piece--ajout', type: 'button', onclick: async () => { const t = await choisirPiece(); if (t) choisir(t.id); } }, '＋ Pièce'));
    $('#capture-pieces .piece--active')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }
  async function choisir(id) {
    const d = RP.etat.dossier;
    d.pieceCourante = id;
    rendrePieces();
    await RP.majDossier(d);
  }

  /* Fenêtre de choix d'une pièce (nouvelle ou suggérée). Renvoie le tag, ou null. */
  function choisirPiece() {
    return new Promise(async (resoudre) => {
      const d = RP.etat.dossier;
      const dlg = $('#d-piece');
      let choisi = null;
      const fin = async (libelle) => {
        choisi = await RP.tags.creer(libelle, 'localisation');
        dlg.close();
      };
      /* « Chambre » existe déjà → on propose « Chambre 2 », etc. */
      const predef = new Set(RP.PREDEFINIS.localisation.map((l) => l.toLowerCase()));
      const suivantes = d.tags.filter((t) => t.type === 'localisation').map((t) => {
        const m = t.libelle.match(/^(.*?)(?:\s+(\d+))?$/);
        if (!m[2] && !predef.has(t.libelle.toLowerCase())) return null;
        return `${m[1]} ${m[2] ? Number(m[2]) + 1 : 2}`;
      }).filter(Boolean);
      const existants = new Set(d.tags.map((t) => t.libelle.toLowerCase()));
      const propositions = [...new Set([...suivantes.filter((l) => !existants.has(l.toLowerCase())), ...await RP.tags.suggestions('localisation')])];
      $('#pieces-suggestions').replaceChildren(...propositions.map((l) => el('button', { class: 'puce puce--ajout', type: 'button', onclick: () => fin(l) }, l)));
      $('#f-piece').value = '';
      $('#form-piece').onsubmit = (e) => { e.preventDefault(); if ($('#f-piece').value.trim()) fin($('#f-piece').value); };
      dlg.onclose = () => resoudre(choisi);
      dlg.showModal();
    });
  }

  /* ================================================================ Caméra */
  function arreter() {
    if (flux) flux.getTracks().forEach((t) => t.stop());
    flux = null;
    video.srcObject = null;
    verrouEcran?.release?.().catch(() => {});
    verrouEcran = null;
  }
  function erreur(e) {
    const n = e?.name;
    $('#camera-erreur-texte').textContent =
      n === 'NotAllowedError' ? 'Accès à la caméra refusé. Autorisez-le dans les réglages du navigateur, ou utilisez l\'appareil photo du téléphone.'
      : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'Aucune caméra utilisable détectée.'
      : n === 'NotReadableError' ? 'La caméra est déjà utilisée par une autre application.'
      : typeof e === 'string' ? e : 'La caméra en direct n\'a pas pu démarrer.';
    $('#camera-erreur').hidden = false;
  }
  async function demarrer() {
    arreter();
    $('#camera-erreur').hidden = true;
    if (!navigator.mediaDevices?.getUserMedia) { erreur('Caméra en direct indisponible ici (connexion non sécurisée ou navigateur ancien).'); return; }
    try {
      if (!cameras.length) {
        flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, ...qualite }, audio: false });
        cameras = (await navigator.mediaDevices.enumerateDevices()).filter((c) => c.kind === 'videoinput');
        const actuel = flux.getVideoTracks()[0]?.getSettings?.().deviceId;
        indice = Math.max(0, cameras.findIndex((c) => c.deviceId === actuel));
        /* On préfère l'objectif arrière principal : sur iPhone, la caméra « multi-objectifs »
           change d'objectif toute seule de près (effet de zoom qui saute). */
        const arrieres = cameras.map((c, i) => ({ c, i })).filter((x) => /back|rear|arri[eè]re|environment/i.test(x.c.label));
        const principal = arrieres.find((x) => !/ultra|dual|double|triple|t[ée]l[ée]|wide|grand|macro|desk|bureau/i.test(x.c.label));
        const actuelle = cameras[indice]?.label || '';
        const surAvant = /front|avant|user|facetime/i.test(actuelle);
        const cible = principal || arrieres[0];
        if (cible && cible.i !== indice && (surAvant || (principal && arrieres.some((x) => x.i === indice)))) {
          indice = cible.i;
          return demarrer();
        }
      } else {
        flux = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: cameras[indice].deviceId }, ...qualite }, audio: false });
      }
      if (RP.nav.courant !== 'e-capture') { arreter(); return; }
      video.srcObject = flux;
      await video.play().catch(() => {});
      $('#btn-basculer-camera').hidden = cameras.length < 2;
      try { verrouEcran = await navigator.wakeLock?.request('screen'); } catch (e) { /* écran de veille normal */ }
    } catch (e) { arreter(); erreur(e); }
  }

  /* ================================================================ Dernière photo */
  async function rafraichir() {
    const photos = await RP.photosDuDossier(RP.etat.dossier.id);
    nbPlans = await RP.db.compter('plans', RP.etat.dossier.id);
    total = photos.length;
    derniere = photos[photos.length - 1] || null;
    majDerniere();
  }
  function majDerniere() {
    const d = RP.etat.dossier;
    $('#camera-nb').textContent = String(total);
    const img = $('#camera-derniere');
    $('#capture-derniere').hidden = !derniere;
    if (!derniere) { img.hidden = true; return; }
    RP.libererUrls('capture');
    img.src = RP.url('capture', derniere.vignette);
    img.hidden = false;
    const piece = RP.pieceDe(d, derniere);
    $('#derniere-libelle').textContent = `Photo ${total} · ${piece ? piece.libelle : 'sans pièce'}${(derniere.observation || '').trim() ? ' · 💬' : ''}`;
    const dr = $('#btn-derniere-drapeau');
    dr.setAttribute('aria-pressed', String(Boolean(derniere.aAnnoter)));
    dr.textContent = derniere.aAnnoter ? '⚑ À annoter' : '⚑ Plus tard';
    $('#btn-derniere-plan').hidden = !nbPlans;
    const nr = RP.reperesDe(derniere).length;
    $('#btn-derniere-reperes').textContent = nr ? `◎ ${RP.pluriel(nr, 'repère')}` : '◎ Repères';
  }
  async function ajouter(fichier) {
    const d = RP.etat.dossier;
    derniere = await RP.creerPhoto(fichier, d.pieceCourante ? [d.pieceCourante] : []);
    total++;
    /* Pièce extérieure (façade, toiture, jardin…) : photo géolocalisée d'office, en arrière-plan */
    const piece = RP.pieceDe(d, derniere);
    if (piece && RP.pieceExterieure(piece.libelle)) {
      derniere.exterieure = true;
      await RP.db.ecrire('photos', derniere);
      RP.geolocaliserPhoto(derniere).catch(() => { /* position indisponible : saisie possible sur la fiche */ });
    }
    majDerniere();
    RP.majDossier(d);
    RP.demanderPersistance();
  }
  async function capturer() {
    if (!flux || occupe || !video.videoWidth) return;
    occupe = true;
    try {
      const c = el('canvas', { width: video.videoWidth, height: video.videoHeight });
      c.getContext('2d').drawImage(video, 0, 0);
      const f = $('#camera-flash');
      f.classList.add('camera__flash--on');
      requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('camera__flash--on')));
      navigator.vibrate?.(25);
      await ajouter(await RP.versBlob(c, 'image/jpeg', 0.92));
    } catch (e) {
      RP.toast('La photo n\'a pas pu être enregistrée.');
    } finally { occupe = false; }
  }

  /* ================================================================ Note
     Par défaut : la fenêtre de note s'ouvre avec le curseur dans le champ,
     le clavier du téléphone apparaît et son micro sert à dicter (fiable,
     hors ligne). La dictée du navigateur n'est utilisée que si elle est
     activée dans les réglages. */
  let cibleNote = null;
  const feuille = () => $('#note-feuille');
  function ouvrirNote() {
    if (!feuille().hidden) { enregistrerNote(); return; }
    const d = RP.etat.dossier;
    cibleNote = { photo: derniere, numero: total };
    $('#note-cible').textContent = derniere ? `Note de la photo ${total}` : 'Note générale de la visite';
    const t = $('#note-texte');
    t.value = (derniere ? derniere.observation : d.fiche.notes) || '';
    feuille().hidden = false;
    $('#btn-note-auto').hidden = !RP.dictee.auto;
    if (RP.dictee.auto) {
      RP.etat_('#note-etat', '');
      dicterAuto();
    } else {
      RP.etat_('#note-etat', 'Touchez 🎤 sur le clavier et parlez, puis « Enregistrer ».');
      RP.dictee.clavier(t);   /* appel direct dans le toucher : le clavier s'ouvre aussi sur iPhone */
    }
  }
  function fermerNote() {
    RP.dictee.arreter();
    feuille().hidden = true;
    $('#note-texte').blur();
    cibleNote = null;
  }
  async function enregistrerNote() {
    if (!cibleNote) { fermerNote(); return; }
    const d = RP.etat.dossier;
    const { photo, numero } = cibleNote;
    const v = $('#note-texte').value.trim();
    fermerNote();
    if (photo) {
      if (v === (photo.observation || '').trim()) return;
      photo.observation = v;
      await RP.db.ecrire('photos', photo);
    } else {
      if (v === (d.fiche.notes || '').trim()) return;
      d.fiche.notes = v;
    }
    await RP.majDossier(d);
    majDerniere();
    RP.toast(photo ? `Note enregistrée sur la photo ${numero}` : 'Note générale enregistrée');
  }
  function dicterAuto() {
    const b = $('#btn-note-auto');
    if (RP.dictee.active) { RP.dictee.arreter(); return; }
    const t = $('#note-texte');
    let base = t.value;
    const ok = RP.dictee.demarrer({
      surFinal: (s) => { base = RP.dictee.ajouter(base, s); t.value = base; },
      surProvisoire: (s) => { t.value = s ? RP.dictee.ajouter(base, s) : base; },
      surErreur: (code) => { if (code !== 'no-speech') RP.etat_('#note-etat', RP.dictee.message(code)); },
      surFin: () => {
        b.classList.remove('micro--actif');
        b.textContent = '🎙 Dictée auto';
        if ($('#note-etat').textContent.startsWith('À l\'écoute')) RP.etat_('#note-etat', '');
      },
    });
    if (ok) {
      b.classList.add('micro--actif');
      b.textContent = '⏹ Arrêter';
      RP.etat_('#note-etat', 'À l\'écoute…');
    }
  }

  /* ================================================================ Ouverture */
  async function ouvrir() {
    $('#capture-titre').textContent = RP.etat.dossier.nom;
    RP.nav.aller('e-capture');
    rendrePieces();
    await rafraichir();
    demarrer();
  }

  function init() {
    $('#btn-declencher').addEventListener('click', capturer);
    $('#btn-note').addEventListener('click', ouvrirNote);
    $('#btn-note-ok').addEventListener('click', enregistrerNote);
    $('#btn-note-annuler').addEventListener('click', fermerNote);
    $('#btn-note-auto').addEventListener('click', dicterAuto);
    $('#btn-derniere-drapeau').addEventListener('click', async () => {
      if (!derniere) return;
      derniere.aAnnoter = !derniere.aAnnoter;
      await RP.db.ecrire('photos', derniere);
      majDerniere();
      RP.toast(derniere.aAnnoter ? 'Marquée « à annoter plus tard »' : 'Marque retirée', 1400);
    });
    const ouvrirDerniere = () => { if (derniere) RP.photo.ouvrir(derniere.id); };
    $('#btn-derniere-reperes').addEventListener('click', () => { if (derniere) RP.photo.ouvrir(derniere.id, { repere: true }); });
    $('#btn-derniere-plan').addEventListener('click', () => { if (derniere) RP.plans.situerPhoto(derniere.id); });
    $('#btn-derniere-vignette').addEventListener('click', ouvrirDerniere);
    $('#btn-basculer-camera').addEventListener('click', () => {
      if (cameras.length < 2) return;
      indice = (indice + 1) % cameras.length;
      demarrer();
    });
    const natif = () => $('#in-camera').click();
    $('#btn-camera-natif').addEventListener('click', natif);
    $('#btn-camera-natif-2').addEventListener('click', natif);
    $('#in-camera').addEventListener('change', async (e) => {
      const fichiers = [...e.target.files];
      e.target.value = '';
      for (const f of fichiers) {
        try { await ajouter(f); } catch (err) { RP.toast('Image illisible.'); }
      }
    });
    document.addEventListener('keydown', (e) => {
      if (RP.nav.courant !== 'e-capture' || RP.$('dialog[open]') || e.repeat || !feuille().hidden) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); capturer(); }
      if (e.key.toLowerCase() === 'n') { e.preventDefault(); ouvrirNote(); }
    });
    document.addEventListener('visibilitychange', () => {
      if (RP.nav.courant !== 'e-capture') return;
      if (document.hidden) arreter(); else demarrer();
    });
    RP.nav.entrer['e-capture'] = async () => { rendrePieces(); await rafraichir(); demarrer(); };
    RP.nav.quitter['e-capture'] = () => { if (!feuille().hidden) enregistrerNote(); arreter(); };
  }

  RP.capture = { init, ouvrir, choisirPiece, rafraichir };
})();
