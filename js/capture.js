/* ======================================================================
   capture.js — prise de vue en enchaînement pendant la visite.
   • La pièce choisie en haut est « collante » : toutes les photos
     suivantes la prennent, jusqu'au prochain changement.
   • Le bouton 🎤 dicte une note rattachée à la DERNIÈRE photo prise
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
  let derniere = null, total = 0;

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
        const arriere = cameras.findIndex((c) => /back|rear|arri[eè]re|environment/i.test(c.label));
        if (arriere >= 0 && arriere !== indice && /front|avant|user|facetime/i.test(cameras[indice]?.label || '')) {
          indice = arriere;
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
    const nr = RP.reperesDe(derniere).length;
    $('#btn-derniere-reperes').textContent = nr ? `◎ ${RP.pluriel(nr, 'repère')}` : '◎ Repères';
  }
  async function ajouter(fichier) {
    const d = RP.etat.dossier;
    derniere = await RP.creerPhoto(fichier, d.pieceCourante ? [d.pieceCourante] : []);
    total++;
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

  /* ================================================================ Note vocale */
  async function note() {
    if (RP.dictee.active) { RP.dictee.arreter(); return; }
    const d = RP.etat.dossier;
    const cible = derniere;
    const numero = total;
    const titre = cible ? `Note de la photo ${numero}` : 'Note générale de la visite';
    const lire = () => (cible ? cible.observation : d.fiche.notes) || '';
    const ecrire = async (v) => {
      if (cible) { cible.observation = v; await RP.db.ecrire('photos', cible); } else d.fiche.notes = v;
      await RP.majDossier(d);
      majDerniere();
    };
    let texte = lire();
    const depart = texte;
    let echec = false;
    const voile = $('#dictee-voile');
    const ok = RP.dictee.demarrer({
      surFinal: (t) => { texte = RP.dictee.ajouter(texte, t); $('#dictee-texte').textContent = texte; ecrire(texte); },
      surProvisoire: (t) => { $('#dictee-texte').textContent = t ? RP.dictee.ajouter(texte, t) : (texte || 'Parlez…'); },
      surErreur: async (code) => {
        if (code === 'no-speech') return;
        echec = true;
        voile.hidden = true;
        $('#btn-note').classList.remove('micro--actif');
        const v = await RP.saisirNote(titre, RP.dictee.message(code), lire());
        if (v != null) { await ecrire(v); RP.toast('Note enregistrée'); }
      },
      surFin: () => {
        voile.hidden = true;
        $('#btn-note').classList.remove('micro--actif');
        if (!echec && texte !== depart) RP.toast(cible ? `Note ajoutée à la photo ${numero}` : 'Note générale enregistrée');
      },
    });
    if (ok) {
      $('#dictee-cible').textContent = '🎤 ' + titre;
      $('#dictee-texte').textContent = texte || 'Parlez…';
      voile.hidden = false;
      $('#btn-note').classList.add('micro--actif');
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
    $('#btn-note').addEventListener('click', note);
    $('#btn-dictee-stop').addEventListener('click', () => RP.dictee.arreter());
    $('#btn-derniere-drapeau').addEventListener('click', async () => {
      if (!derniere) return;
      derniere.aAnnoter = !derniere.aAnnoter;
      await RP.db.ecrire('photos', derniere);
      majDerniere();
      RP.toast(derniere.aAnnoter ? 'Marquée « à annoter plus tard »' : 'Marque retirée', 1400);
    });
    const ouvrirDerniere = () => { if (derniere) RP.photo.ouvrir(derniere.id); };
    $('#btn-derniere-reperes').addEventListener('click', ouvrirDerniere);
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
      if (RP.nav.courant !== 'e-capture' || RP.$('dialog[open]') || e.repeat) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); capturer(); }
      if (e.key.toLowerCase() === 'n') note();
    });
    document.addEventListener('visibilitychange', () => {
      if (RP.nav.courant !== 'e-capture') return;
      if (document.hidden) arreter(); else demarrer();
    });
    RP.nav.entrer['e-capture'] = async () => { rendrePieces(); await rafraichir(); demarrer(); };
    RP.nav.quitter['e-capture'] = () => { RP.dictee.arreter(); arreter(); };
  }

  RP.capture = { init, ouvrir, choisirPiece, rafraichir };
})();
