/* ======================================================================
   core.js — socle commun : base de données locale, images, navigation,
   fenêtres de dialogue, thème, réglages, GPS, dictée, tags.
   Tout est rangé dans l'objet global RP.
   ====================================================================== */
'use strict';
(() => {
  const RP = (window.RP = {});
  RP.VERSION = '1.1.0';
  RP.etat = { dossier: null, photoId: null, plan: null };

  /* ---------------------------------------------------------------- DOM */
  RP.$ = (s, r = document) => r.querySelector(s);
  RP.$$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  RP.uid = () => (crypto.randomUUID ? crypto.randomUUID()
    : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

  /* Crée un élément ; le texte passe toujours par textContent (jamais de HTML injecté) */
  RP.el = (tag, props = {}, ...enfants) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'style') e.style.cssText = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of enfants.flat()) if (c != null && c !== false) e.append(c);
    return e;
  };

  /* URL temporaires des Blobs, libérées par groupe (un groupe par écran) */
  const groupesUrl = {};
  RP.url = (groupe, blob) => {
    const u = URL.createObjectURL(blob);
    (groupesUrl[groupe] ||= []).push(u);
    return u;
  };
  RP.libererUrls = (groupe) => {
    (groupesUrl[groupe] || []).forEach((u) => URL.revokeObjectURL(u));
    groupesUrl[groupe] = [];
  };

  RP.dateCourte = (t) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  RP.dateLongue = (t) => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  RP.dateJour = (t) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  RP.dateFichier = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  RP.octets = (n) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' Go' : n > 1e6 ? (n / 1e6).toFixed(0) + ' Mo' : Math.round(n / 1e3) + ' Ko');
  RP.pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
  RP.attendre = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ------------------------------------------------- Base IndexedDB */
  RP.db = (() => {
    let base = null;
    function ouvrir() {
      if (base) return Promise.resolve(base);
      return new Promise((resoudre, rejeter) => {
        const r = indexedDB.open('visite-express', 2);
        r.onupgradeneeded = () => {
          const b = r.result;
          const manque = (m) => !b.objectStoreNames.contains(m);
          if (manque('dossiers')) b.createObjectStore('dossiers', { keyPath: 'id' });
          if (manque('photos')) b.createObjectStore('photos', { keyPath: 'id' }).createIndex('dossier', 'dossierId');
          if (manque('bibliotheque')) b.createObjectStore('bibliotheque', { keyPath: 'id' });
          if (manque('reglages')) b.createObjectStore('reglages', { keyPath: 'cle' });
          if (manque('plans')) b.createObjectStore('plans', { keyPath: 'id' }).createIndex('dossier', 'dossierId');
        };
        r.onsuccess = () => {
          base = r.result;
          base.onversionchange = () => { base.close(); base = null; };
          resoudre(base);
        };
        r.onerror = () => rejeter(r.error);
      });
    }
    async function requete(magasin, mode, action) {
      const b = await ouvrir();
      return new Promise((resoudre, rejeter) => {
        const t = b.transaction(magasin, mode);
        const req = action(t.objectStore(magasin));
        let resultat;
        if (req) req.onsuccess = () => { resultat = req.result; };
        t.oncomplete = () => resoudre(resultat);
        t.onerror = () => rejeter(t.error);
        t.onabort = () => rejeter(t.error || new Error('Transaction annulée'));
      });
    }
    return {
      lire: (m, id) => requete(m, 'readonly', (s) => s.get(id)),
      tout: (m) => requete(m, 'readonly', (s) => s.getAll()),
      parDossier: (m, id) => requete(m, 'readonly', (s) => s.index('dossier').getAll(id)),
      compter: (m, id) => requete(m, 'readonly', (s) => s.index('dossier').count(id)),
      ecrire: (m, v) => requete(m, 'readwrite', (s) => s.put(v)),
      effacer: (m, id) => requete(m, 'readwrite', (s) => s.delete(id)),
      async supprimerDossier(id) {
        const b = await ouvrir();
        const clesPhotos = await requete('photos', 'readonly', (s) => s.index('dossier').getAllKeys(id));
        const clesPlans = await requete('plans', 'readonly', (s) => s.index('dossier').getAllKeys(id));
        return new Promise((resoudre, rejeter) => {
          const t = b.transaction(['dossiers', 'photos', 'plans'], 'readwrite');
          clesPhotos.forEach((k) => t.objectStore('photos').delete(k));
          clesPlans.forEach((k) => t.objectStore('plans').delete(k));
          t.objectStore('dossiers').delete(id);
          t.oncomplete = () => resoudre();
          t.onerror = () => rejeter(t.error);
        });
      },
    };
  })();

  RP.majDossier = async (dossier) => {
    dossier.dateModification = Date.now();
    await RP.db.ecrire('dossiers', dossier);
  };

  /* Photos triées par ordre de prise : le rang donne le numéro (1, 2, 3…) */
  RP.photosDuDossier = async (dossierId) =>
    (await RP.db.parDossier('photos', dossierId)).sort((a, b) => a.dateCreation - b.dateCreation);
  RP.numeros = (photos) => new Map(photos.map((p, i) => [p.id, i + 1]));

  /* Couleurs des remarques (thèmes des repères, pastilles des photos).
     Les thèmes courants ont une couleur fixe, la même dans toutes les visites ;
     les autres prennent une couleur de la palette, dans l'ordre de création. */
  const cle = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  RP.COULEURS_THEMES = {
    amiante: '#D62828', plomb: '#1D4ED8', travaux: '#FACC15', gaz: '#EA580C', electricite: '#9333EA',
    termites: '#92400E', merule: '#A16207', humidite: '#0891B2', infiltration: '#0E7490', fissure: '#DB2777',
    degradation: '#9D174D', 'materiau suspect': '#4C1D95', radon: '#4D7C0F', dpe: '#15803D',
  };
  RP.PALETTE = ['#4338CA', '#65A30D', '#0F766E', '#C2410C', '#0369A1', '#A21CAF', '#3F6212', '#334155'];
  RP.GRIS = '#64748B';
  RP.COULEUR_REPERE = '#1F2937';   /* repère sans thème */
  RP.remarques = (dossier) => (dossier.tags || []).filter((t) => t.type === 'remarque');
  RP.couleurRemarque = (dossier, tagId) => {
    const rem = RP.remarques(dossier);
    const t = rem.find((x) => x.id === tagId);
    if (!t) return RP.GRIS;
    const fixe = RP.COULEURS_THEMES[cle(t.libelle)];
    if (fixe) return fixe;
    const libres = rem.filter((x) => !RP.COULEURS_THEMES[cle(x.libelle)]);
    return RP.PALETTE[libres.indexOf(t) % RP.PALETTE.length];
  };
  /* Remet le repère à la couleur actuelle de son thème ; renvoie true si elle a changé */
  RP.recolorerRepere = (dossier, f) => {
    if (!f.theme) return false;
    const c = RP.couleurRemarque(dossier, f.theme);
    if (c === RP.GRIS || f.couleur === c) return false;
    f.couleur = c;
    return true;
  };
  RP.themeDe = (dossier, f) => (f.theme ? RP.remarques(dossier).find((t) => t.id === f.theme) || null : null);
  RP.couleurPhoto = (dossier, photo) => {
    const t = RP.remarques(dossier).find((r) => (photo?.tags || []).includes(r.id));
    return t ? RP.couleurRemarque(dossier, t.id) : RP.GRIS;
  };
  RP.tagsDe = (dossier, photo, type) =>
    (dossier.tags || []).filter((t) => t.type === type && (photo.tags || []).includes(t.id));

  /* ---------------------------------------------------------- Images */
  RP.chargerImage = (blob) => new Promise((resoudre, rejeter) => {
    const u = URL.createObjectURL(blob);
    const i = new Image();
    i.onload = () => { URL.revokeObjectURL(u); resoudre(i); };
    i.onerror = () => { URL.revokeObjectURL(u); rejeter(new Error('Image illisible')); };
    i.src = u;
  });
  RP.decoder = async (blob) => {
    if ('createImageBitmap' in window) {
      try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (e) { /* repli */ }
    }
    return RP.chargerImage(blob);
  };
  RP.dimensions = (src) => ({ l: src.naturalWidth || src.videoWidth || src.width, h: src.naturalHeight || src.videoHeight || src.height });
  RP.versBlob = (canvas, type = 'image/jpeg', qualite = 0.85) => new Promise((resoudre, rejeter) =>
    canvas.toBlob((b) => (b ? resoudre(b) : rejeter(new Error('Conversion impossible'))), type, qualite));
  /* Redimensionne (grand côté ≤ coteMax) et convertit en JPEG sur fond blanc */
  RP.versJpeg = (src, coteMax, qualite = 0.85) => {
    const { l, h } = RP.dimensions(src);
    const k = Math.min(1, coteMax / Math.max(l, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(l * k));
    c.height = Math.max(1, Math.round(h * k));
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingQuality = 'high';
    x.drawImage(src, 0, 0, c.width, c.height);
    return RP.versBlob(c, 'image/jpeg', qualite);
  };
  RP.COTE_PHOTO = 1600;
  RP.preparerPhoto = async (fichier) => {
    const src = await RP.decoder(fichier);
    try {
      return {
        image: await RP.versJpeg(src, RP.COTE_PHOTO, 0.85),
        vignette: await RP.versJpeg(src, 360, 0.72),
      };
    } finally { if (src.close) src.close(); }
  };
  RP.versDataUrl = (blob) => new Promise((resoudre, rejeter) => {
    const f = new FileReader();
    f.onload = () => resoudre(f.result);
    f.onerror = () => rejeter(f.error);
    f.readAsDataURL(blob);
  });
  RP.telecharger = (blob, nom) => {
    const u = URL.createObjectURL(blob);
    const a = RP.el('a', { href: u, download: nom });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 5000);
  };

  /* ------------------------------------------------------ Navigation
     Chaque écran ouvert ajoute une entrée d'historique : le bouton
     « retour » du téléphone ramène à l'écran précédent au lieu de
     quitter l'appli. */
  RP.nav = (() => {
    let courant = 'e-accueil';
    const entrer = {};   // rafraîchissement quand on revient sur un écran
    const quitter = {};  // nettoyage quand on quitte un écran
    const garde = {};    // demande de confirmation avant de quitter (async → bool)
    let libre = false;
    const defilement = {};   // position de défilement mémorisée par écran
    try { history.scrollRestoration = 'manual'; } catch (e) { /* ancien navigateur */ }

    function montrer(id, viaRetour) {
      const ancien = courant;
      defilement[ancien] = window.scrollY;
      courant = id;
      RP.$$('.ecran').forEach((e) => e.classList.toggle('ecran--visible', e.id === id));
      if (ancien !== id && quitter[ancien]) quitter[ancien]();
      if (!viaRetour) { window.scrollTo(0, 0); return; }
      /* Au retour, on retrouve l'écran là où on l'avait laissé (utile dans une grande grille) */
      const y = defilement[id] || 0;
      window.scrollTo(0, y);
      Promise.resolve(entrer[id] ? entrer[id]() : null).then(() => { if (courant === id) window.scrollTo(0, y); });
    }
    window.addEventListener('popstate', (ev) => {
      const question = !libre && garde[courant] ? garde[courant]() : null;
      if (question) {
        /* On revient sur l'écran le temps de demander confirmation */
        const id = courant;
        history.pushState({ e: id }, '');
        question.then((ok) => { if (ok) { libre = true; history.back(); } });
        return;
      }
      libre = false;
      RP.$$('dialog[open]').forEach((d) => d.close());
      montrer(ev.state?.e || 'e-accueil', true);
    });
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-retour]')) history.back();
      const f = e.target.closest('[data-fermer]');
      if (f) f.closest('dialog')?.close();
    });
    return {
      aller(id) { history.pushState({ e: id }, ''); montrer(id, false); },
      retour() { history.back(); },
      libererGarde() { libre = true; },
      get courant() { return courant; },
      entrer, quitter, garde,
      init() { history.replaceState({ e: 'e-accueil' }, ''); },
    };
  })();

  /* ---------------------------------------------- Fenêtres génériques */
  RP.confirmer = (titre, texte, libelleOk = 'Supprimer', danger = true) => new Promise((resoudre) => {
    const d = RP.$('#d-confirmer');
    RP.$('#dc-titre').textContent = titre;
    RP.$('#dc-texte').textContent = texte;
    const ok = RP.$('#dc-ok');
    ok.textContent = libelleOk;
    ok.className = 'btn ' + (danger ? 'btn--danger' : 'btn--principal');
    d.returnValue = '';
    d.onclose = () => resoudre(d.returnValue === 'ok');
    d.showModal();
  });
  RP.saisir = (titre, libelle, valeur = '', placeholder = '') => new Promise((resoudre) => {
    const d = RP.$('#d-saisir');
    RP.$('#ds-titre').textContent = titre;
    RP.$('#ds-libelle').textContent = libelle;
    const champ = RP.$('#ds-valeur');
    champ.value = valeur;
    champ.placeholder = placeholder;
    d.returnValue = '';
    d.onclose = () => resoudre(d.returnValue === 'ok' && champ.value.trim() ? champ.value.trim() : null);
    d.showModal();
    setTimeout(() => { champ.focus(); champ.select(); }, 50);
  });

  let minuteurToast = null;
  RP.toast = (texte, ms = 2600) => {
    const t = RP.$('#toast');
    t.textContent = texte;
    t.hidden = false;
    clearTimeout(minuteurToast);
    minuteurToast = setTimeout(() => { t.hidden = true; }, ms);
  };
  RP.etat_ = (selecteur, texte) => {
    const p = RP.$(selecteur);
    p.hidden = !texte;
    p.textContent = texte || '';
  };

  /* ------------------------------------------------- Thème */
  const memo = {
    lire(k, d) { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } },
    ecrire(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* stockage indisponible */ } },
  };
  RP.memo = memo;
  RP.theme = {
    get: () => memo.lire('vx-theme', 'auto'),
    appliquer(t) {
      memo.ecrire('vx-theme', t);
      const r = document.documentElement;
      if (t === 'clair') r.dataset.theme = 'light';
      else if (t === 'sombre') r.dataset.theme = 'dark';
      else delete r.dataset.theme;
      const sombre = t === 'sombre' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
      RP.$('meta[name="theme-color"]').content = sombre ? '#111a3d' : '#1240e0';
      RP.$$('[data-theme-choix]').forEach((b) => b.classList.toggle('segment__btn--actif', b.dataset.themeChoix === t));
    },
    basculer() {
      const ordre = ['auto', 'clair', 'sombre'];
      const t = ordre[(ordre.indexOf(RP.theme.get()) + 1) % 3];
      RP.theme.appliquer(t);
      RP.toast({ auto: 'Thème automatique (suit l\'appareil)', clair: 'Thème clair', sombre: 'Thème sombre' }[t], 1600);
    },
  };

  /* ------------------------------------------------- Réglages du rapport */
  RP.reglages = {
    async lire() {
      return { cle: 'rapport', organisme: '', operateur: '', fonction: '', telephone: '', email: '', logo: null,
        ...((await RP.db.lire('reglages', 'rapport')) || {}) };
    },
    async ouvrir() {
      const r = await RP.reglages.lire();
      ['organisme', 'operateur', 'fonction', 'telephone', 'email'].forEach((k) => { RP.$('#r-' + k).value = r[k] || ''; });
      RP.$('#r-dictee-auto').checked = RP.memo.lire('vx-dictee-auto', '0') === '1';
      logoTemp = r.logo || null;
      afficherLogo();
      RP.$('#r-version').textContent = `Version ${RP.VERSION} · données stockées uniquement sur cet appareil`;
      RP.theme.appliquer(RP.theme.get());
      RP.$('#d-reglages').showModal();
    },
  };
  let logoTemp = null;
  function afficherLogo() {
    const z = RP.$('#r-logo-apercu');
    RP.libererUrls('logo');
    z.replaceChildren(logoTemp ? RP.el('img', { src: RP.url('logo', logoTemp), alt: 'Logo du rapport' }) : 'Aucun logo');
    RP.$('#btn-r-logo-retirer').hidden = !logoTemp;
  }

  /* ------------------------------------------------- GPS et adresses */
  async function requeteJson(url, ms = 8000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  RP.geo = {
    position() {
      return new Promise((resoudre, rejeter) => {
        if (!('geolocation' in navigator)) return rejeter(new Error('La géolocalisation n\'est pas disponible sur cet appareil.'));
        navigator.geolocation.getCurrentPosition(
          (p) => resoudre({ latitude: p.coords.latitude, longitude: p.coords.longitude, precision: p.coords.accuracy }),
          (e) => rejeter(new Error(e.code === 1 ? 'Accès à la position refusé : autorisez-le dans les réglages du navigateur.'
            : e.code === 3 ? 'Position introuvable à temps (essayez près d\'une fenêtre ou dehors).' : 'Position indisponible.')),
          { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
      });
    },
    /* Coordonnées → adresse (Géoplateforme IGN, sinon OpenStreetMap). Null si hors ligne. */
    async adresse(lat, lon) {
      if (!navigator.onLine) return null;
      try {
        const j = await requeteJson(`https://data.geopf.fr/geocodage/reverse?lat=${lat}&lon=${lon}&limit=1`);
        const l = j.features?.[0]?.properties?.label;
        if (l) return l;
      } catch (e) { /* repli */ }
      try {
        const j = await requeteJson(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&accept-language=fr&zoom=18`);
        const a = j.address || {};
        const rue = [a.house_number, a.road].filter(Boolean).join(' ');
        const ville = [a.postcode, a.city || a.town || a.village || a.municipality].filter(Boolean).join(' ');
        return [rue, ville].filter(Boolean).join(', ') || j.display_name || null;
      } catch (e) { return null; }
    },
    /* Adresse → coordonnées */
    async chercher(q) {
      try {
        const j = await requeteJson(`https://data.geopf.fr/geocodage/search?q=${encodeURIComponent(q)}&limit=1`);
        const f = j.features?.[0];
        if (f) return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], label: f.properties?.label || q };
      } catch (e) { /* repli */ }
      const j = await requeteJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=fr&q=${encodeURIComponent(q)}`);
      if (j[0]) return { lat: Number(j[0].lat), lon: Number(j[0].lon), label: j[0].display_name };
      return null;
    },
    lireCoord(v, min, max) {
      if (v === '' || v == null) return null;
      const n = Number(String(v).trim().replace(',', '.'));
      return Number.isFinite(n) && n >= min && n <= max ? n : NaN;
    },
  };

  /* ------------------------------------------------- Tags (pièces, remarques) */
  RP.PREDEFINIS = {
    localisation: ['Extérieur', 'Façade', 'Toiture', 'Combles', 'Sous-sol', 'Cave', 'Parking', 'Hall d\'entrée',
      'Cage d\'escalier', 'Palier', 'Couloir', 'Local technique', 'Chaufferie', 'Local poubelles', 'Entrée', 'Séjour',
      'Cuisine', 'Chambre', 'Salle de bains', 'Salle d\'eau', 'WC', 'Bureau', 'Dégagement', 'Garage', 'Jardin', 'Balcon'],
    remarque: ['Amiante', 'Plomb', 'Travaux', 'Fissure', 'Humidité', 'Infiltration', 'Dégradation', 'Matériau suspect',
      'Termites', 'Électricité', 'Gaz', 'Accès difficile', 'Non visité'],
  };
  const norme = (s) => String(s).trim().replace(/\s+/g, ' ').slice(0, 60);
  RP.tags = {
    /* Crée le tag dans la visite (ou renvoie l'existant) et l'ajoute à la bibliothèque commune */
    async creer(libelle, type) {
      libelle = norme(libelle);
      if (!libelle) return null;
      const d = RP.etat.dossier;
      const existant = d.tags.find((x) => x.type === type && x.libelle.toLowerCase() === libelle.toLowerCase());
      if (existant) return existant;
      const tag = { id: RP.uid(), libelle, type };
      d.tags.push(tag);
      await RP.majDossier(d);
      await RP.db.ecrire('bibliotheque', { id: type + ':' + libelle.toLowerCase(), libelle, type, utilise: Date.now() });
      return tag;
    },
    /* Suggestions : bibliothèque (les plus récentes d'abord) puis liste prédéfinie, hors tags déjà présents */
    async suggestions(type) {
      const deja = new Set(RP.etat.dossier.tags.filter((t) => t.type === type).map((t) => t.libelle.toLowerCase()));
      const biblio = (await RP.db.tout('bibliotheque')).filter((b) => b.type === type)
        .sort((a, b) => (b.utilise || 0) - (a.utilise || 0)).map((b) => b.libelle);
      const vus = new Set();
      return [...biblio, ...RP.PREDEFINIS[type]].filter((l) => {
        const k = l.toLowerCase();
        if (deja.has(k) || vus.has(k)) return false;
        vus.add(k);
        return true;
      });
    },
  };

  /* ------------------------------------------------- Photos */
  let dernierHorodatage = 0;
  RP.creerPhoto = async (fichier, tags = []) => {
    const { image, vignette } = await RP.preparerPhoto(fichier);
    dernierHorodatage = Math.max(Date.now(), dernierHorodatage + 1);
    const p = {
      id: RP.uid(), dossierId: RP.etat.dossier.id, image, vignette, apercu: null, annotations: [],
      tags: [...tags], observation: '', aAnnoter: false, exterieure: false, gps: null, dateCreation: dernierHorodatage,
    };
    await RP.db.ecrire('photos', p);
    return p;
  };
  RP.reperesDe = (p) => (p.annotations || []).filter((f) => f.type === 'repere');
  RP.lienCarte = (g) => `https://www.openstreetmap.org/?mlat=${g.latitude}&mlon=${g.longitude}#map=19/${g.latitude}/${g.longitude}`;
  /* Pièces « dehors » : les photos qui y sont prises sont géolocalisées d'office */
  RP.pieceExterieure = (libelle) => /^(ext[ée]rieur|fa[çc]ade|toiture|jardin|cour\b|terrasse|balcon|abords|parvis)/i.test(String(libelle || '').trim());
  /* Relève la position en arrière-plan pour une photo extérieure (sans écraser une saisie) */
  RP.geolocaliserPhoto = async (p) => {
    const pos = await RP.geo.position();
    const frais = await RP.db.lire('photos', p.id);
    if (!frais || !frais.exterieure || frais.gps) return frais?.gps || null;
    frais.gps = pos;
    p.gps = pos;
    await RP.db.ecrire('photos', frais);
    document.dispatchEvent(new CustomEvent('vx-gps', { detail: { id: p.id, gps: pos } }));
    return pos;
  };
  RP.pieceDe = (dossier, p) => RP.tagsDe(dossier, p, 'localisation')[0] || null;

  /* Redessine la photo annotée (aperçu + vignette) à partir de l'originale et des formes */
  RP.rendreApercu = async (p) => {
    const src = await RP.decoder(p.image);
    try {
      const { l, h } = RP.dimensions(src);
      if ((p.annotations || []).length) {
        const c = RP.el('canvas', { width: l, height: h });
        const x = c.getContext('2d');
        x.drawImage(src, 0, 0, l, h);
        for (const f of p.annotations) RP.annotation.dessinerForme(x, f);
        p.apercu = await RP.versBlob(c, 'image/jpeg', 0.88);
        p.vignette = await RP.versJpeg(c, 360, 0.72);
      } else {
        p.apercu = null;
        p.vignette = await RP.versJpeg(src, 360, 0.72);
      }
    } finally { if (src.close) src.close(); }
    await RP.db.ecrire('photos', p);
  };
  /* Les repères se suivent sur toute la visite, dans l'ordre des photos (1, 2 sur la photo 1,
     3 sur la photo 2…). Recale les numéros et redessine les photos dont un numéro a changé.
     Renvoie le nombre de photos modifiées. */
  RP.renumeroterReperes = async (dossierId) => {
    const photos = await RP.photosDuDossier(dossierId);
    const d = await RP.db.lire('dossiers', dossierId);
    let n = 0, modifiees = 0;
    for (const p of photos) {
      let change = false;
      for (const f of RP.reperesDe(p)) {
        n++;
        if (f.n !== n) { f.n = n; change = true; }
        if (d && RP.recolorerRepere(d, f)) change = true;
      }
      if (change) { await RP.rendreApercu(p); modifiees++; }
    }
    return modifiees;
  };

  /* ------------------------------------------------- Dictée vocale
     Reconnaissance vocale du navigateur : nécessite le réseau (Chrome,
     Edge, Safari). Sans réseau, on bascule sur une saisie au clavier
     où le micro du clavier du téléphone prend le relais. */
  RP.dictee = (() => {
    const Reco = window.SpeechRecognition || window.webkitSpeechRecognition;
    /* Sur iPhone / iPad, le mode continu de Safari renvoie rarement des résultats « définitifs » */
    const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let reco = null, minuteur = null;
    const MESSAGES = {
      indisponible: 'Dictée non disponible sur ce navigateur : utilisez le micro du clavier.',
      'hors-ligne': 'Pas de réseau : utilisez le micro du clavier.',
      'not-allowed': 'Micro refusé : autorisez-le dans les réglages du navigateur.',
      'service-not-allowed': 'Dictée refusée par le navigateur : utilisez le micro du clavier.',
      network: 'Réseau insuffisant pour la dictée : utilisez le micro du clavier.',
      'no-speech': 'Aucune parole détectée.',
      'audio-capture': 'Aucun micro détecté.',
    };
    function demarrer({ surFinal, surProvisoire, surFin, surErreur }) {
      if (!Reco) { surErreur?.('indisponible'); return false; }
      if (!navigator.onLine) { surErreur?.('hors-ligne'); return false; }
      arreter();
      const r = new Reco();
      reco = r;
      r.lang = 'fr-FR';
      r.continuous = !iOS;
      r.interimResults = true;
      let provisoire = '';
      const silence = () => { clearTimeout(minuteur); minuteur = setTimeout(() => { try { r.stop(); } catch (e) { /* déjà arrêtée */ } }, 6000); };
      r.onstart = silence;
      r.onresult = (e) => {
        let prov = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) { surFinal?.(e.results[i][0].transcript); provisoire = ''; } else prov += e.results[i][0].transcript;
        }
        provisoire = prov;
        surProvisoire?.(prov);
        silence();
      };
      r.onerror = (e) => surErreur?.(e.error);
      r.onend = () => {
        clearTimeout(minuteur);
        /* Texte reconnu mais jamais marqué « définitif » : on le garde quand même */
        if (provisoire.trim()) { surFinal?.(provisoire); provisoire = ''; }
        if (reco === r) reco = null;
        surFin?.();
      };
      try { r.start(); } catch (e) { reco = null; surErreur?.('indisponible'); return false; }
      return true;
    }
    function arreter() { if (reco) { try { reco.stop(); } catch (e) { /* déjà arrêtée */ } } }
    /* Ajoute une phrase à un texte existant, avec majuscule en début de phrase */
    function ajouter(texte, phrase) {
      phrase = String(phrase).trim();
      if (!phrase) return texte || '';
      const v = texte || '';
      if (!v.trim() || /[.!?:]\s*$/.test(v)) phrase = phrase[0].toUpperCase() + phrase.slice(1);
      return v.trim() ? v.replace(/\s*$/, ' ') + phrase : phrase;
    }
    return {
      demarrer, arreter, ajouter, message: (code) => MESSAGES[code] || 'Dictée interrompue.',
      get active() { return Boolean(reco); },
      /* Dictée du navigateur seulement si l'utilisateur l'a choisie dans les réglages */
      get auto() { return Boolean(Reco) && RP.memo.lire('vx-dictee-auto', '0') === '1'; },
      /* Sinon : on met le curseur dans le champ, le clavier s'ouvre avec son micro */
      clavier(champ) {
        champ.focus();
        try { champ.setSelectionRange(champ.value.length, champ.value.length); } catch (e) { /* champ non texte */ }
      },
    };
  })();

  /* Saisie de note au clavier (repli quand la dictée n'est pas possible) */
  RP.saisirNote = (titre, aide, valeur = '') => new Promise((resoudre) => {
    const d = RP.$('#d-note');
    RP.$('#dn-titre').textContent = titre;
    RP.$('#dn-aide').textContent = aide || '';
    RP.$('#dn-aide').hidden = !aide;
    const t = RP.$('#dn-texte');
    t.value = valeur;
    d.returnValue = '';
    d.onclose = () => resoudre(d.returnValue === 'ok' ? t.value : null);
    d.showModal();
    setTimeout(() => { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }, 60);
  });

  /* ------------------------------------------------- Presse-papiers, partage */
  RP.copier = async (texte) => {
    try {
      await navigator.clipboard.writeText(texte);
      return true;
    } catch (e) {
      const t = RP.el('textarea', { style: 'position:fixed;opacity:0' });
      t.value = texte;
      document.body.append(t);
      t.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      t.remove();
      return ok;
    }
  };

  /* ------------------------------------------------- Divers */
  async function majStockage() {
    const p = RP.$('#etat-stockage');
    if (!navigator.storage?.estimate) { p.textContent = ''; return; }
    try {
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      const persiste = navigator.storage.persisted ? await navigator.storage.persisted() : false;
      p.textContent = `Stockage : ${RP.octets(usage)} utilisés sur ${RP.octets(quota)}`
        + (persiste ? ' · protégé contre l\'effacement automatique' : '') + '. Pensez à archiver en ZIP les dossiers terminés.';
    } catch (e) { p.textContent = ''; }
  }
  RP.majStockage = majStockage;
  RP.demanderPersistance = () => { try { navigator.storage?.persist?.(); } catch (e) { /* facultatif */ } };

  RP.demarrer = () => {
    RP.nav.init();
    /* iPhone : pas de zoom de la page au pincement (les écrans d'annotation gèrent leur propre zoom) */
    ['gesturestart', 'gesturechange'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
    RP.theme.appliquer(RP.theme.get());
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => RP.theme.appliquer(RP.theme.get()));
    RP.$('#btn-theme').addEventListener('click', RP.theme.basculer);
    RP.$('#btn-reglages').addEventListener('click', RP.reglages.ouvrir);
    RP.$$('[data-theme-choix]').forEach((b) => b.addEventListener('click', () => RP.theme.appliquer(b.dataset.themeChoix)));
    RP.$('#btn-r-logo').addEventListener('click', () => RP.$('#in-r-logo').click());
    RP.$('#in-r-logo').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const src = await RP.decoder(f);
        const { l, h } = RP.dimensions(src);
        const k = Math.min(1, 600 / Math.max(l, h));
        const c = RP.el('canvas', { width: Math.round(l * k), height: Math.round(h * k) });
        c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
        logoTemp = await RP.versBlob(c, 'image/png');
        afficherLogo();
      } catch (err) { RP.toast('Image illisible.'); }
    });
    RP.$('#btn-r-logo-retirer').addEventListener('click', () => { logoTemp = null; afficherLogo(); });
    RP.$('#form-reglages').addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = { cle: 'rapport', logo: logoTemp };
      ['organisme', 'operateur', 'fonction', 'telephone', 'email'].forEach((k) => { r[k] = RP.$('#r-' + k).value.trim(); });
      await RP.db.ecrire('reglages', r);
      RP.memo.ecrire('vx-dictee-auto', RP.$('#r-dictee-auto').checked ? '1' : '0');
      RP.$('#d-reglages').close();
      RP.visites.majSousTitre();
      RP.toast('Réglages enregistrés');
    });

    const reseau = () => { RP.$('#pastille-reseau').hidden = navigator.onLine; };
    addEventListener('online', reseau);
    addEventListener('offline', reseau);
    reseau();

    RP.visites.init();
    RP.capture.init();
    RP.photo.init();
    RP.annotation.init();
    RP.plans.init();
    RP.carte.init();
    RP.batiment.init();
    RP.cloture.init();
    RP.visites.afficher();
    majStockage();

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      const avaitControleur = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').catch(() => { /* hors PWA : sans effet */ });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (avaitControleur) RP.toast('Nouvelle version installée — elle sera active au prochain lancement.', 5000);
      });
    }
  };
})();
