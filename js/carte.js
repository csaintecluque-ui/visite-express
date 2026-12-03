/* ======================================================================
   carte.js — capture d'un fond de carte IGN (plan ou vue aérienne)
   pour en faire un plan de la visite. Le plan garde son géoréférencement
   (zoom et origine en pixels-monde) pour y placer les photos géolocalisées.
   Les tuiles (256 px, projection Web Mercator) viennent de la
   Géoplateforme IGN, libre et sans clé. Elles se téléchargent au moment
   de la capture (connexion requise) ; ensuite le plan est une image
   stockée, utilisable hors ligne comme n'importe quel plan importé.
   ====================================================================== */
'use strict';
(() => {
  const { $ } = RP;
  const scene = $('#carte-scene');
  const canvas = $('#carte-canvas');
  const ctx = canvas.getContext('2d');
  const T = 256;
  const FONDS = {
    plan: { couche: 'GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', format: 'image/png', zmax: 19, attrib: '© IGN – Géoplateforme · Plan IGN' },
    satellite: { couche: 'ORTHOIMAGERY.ORTHOPHOTOS', format: 'image/jpeg', zmax: 20, attrib: '© IGN – Géoplateforme · Orthophotographies' },
  };
  const urlTuile = (f, z, x, y) => 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0'
    + `&LAYER=${FONDS[f].couche}&STYLE=normal&FORMAT=${encodeURIComponent(FONDS[f].format)}`
    + `&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`;

  let fond = 'plan', z = 6, cx = 0, cy = 0;   // centre de la vue, en pixels-monde au zoom z
  const cache = new Map();
  let erreurs = 0;

  const versMonde = (lat, lon, zz) => {
    const n = T * 2 ** zz, s = Math.sin(lat * Math.PI / 180);
    return { x: (lon + 180) / 360 * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
  };
  const latitudeDe = (y, zz) => {
    const m = Math.PI - 2 * Math.PI * y / (T * 2 ** zz);
    return 180 / Math.PI * Math.atan(Math.sinh(m));
  };
  const borneZ = (v) => Math.max(3, Math.min(FONDS[fond].zmax, v));
  const message = (t) => RP.etat_('#carte-message', t);

  function tuile(f, zz, x, y, rappel) {
    const n = 2 ** zz;
    if (y < 0 || y >= n) return null;
    x = ((x % n) + n) % n;
    const cle = `${f}/${zz}/${x}/${y}`;
    let t = cache.get(cle);
    if (!t) {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      t = { im, ok: false, ko: false };
      im.onload = () => { t.ok = true; rappel?.(); };
      im.onerror = () => {
        t.ko = true;
        if (++erreurs === 4) message('Certaines tuiles ne se chargent pas : vérifiez la connexion.');
        rappel?.();
      };
      im.src = urlTuile(f, zz, x, y);
      cache.set(cle, t);
      if (cache.size > 800) cache.delete(cache.keys().next().value);
    }
    return t;
  }
  function rendreTuiles(c, f, zz, ox, oy, w, h, rappel) {
    const x0 = Math.floor(ox / T), x1 = Math.floor((ox + w) / T);
    const y0 = Math.floor(oy / T), y1 = Math.floor((oy + h) / T);
    const n2 = 2 ** (zz - 1);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const t = tuile(f, zz, tx, ty, rappel);
        const dx = tx * T - ox, dy = ty * T - oy;
        if (t?.ok) { c.drawImage(t.im, dx, dy, T, T); continue; }
        /* En attendant : la tuile parente agrandie, si elle est déjà là */
        const parent = zz > 0 && cache.get(`${f}/${zz - 1}/${(((tx >> 1) % n2) + n2) % n2}/${ty >> 1}`);
        if (parent?.ok) c.drawImage(parent.im, (tx & 1) * 128, (ty & 1) * 128, 128, 128, dx, dy, T, T);
      }
    }
  }

  let rafPrevu = false;
  const planifier = () => {
    if (rafPrevu) return;
    rafPrevu = true;
    requestAnimationFrame(() => { rafPrevu = false; dessiner(); });
  };
  function dessiner() {
    const w = scene.clientWidth, h = scene.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#e9e6df';
    ctx.fillRect(0, 0, w, h);
    rendreTuiles(ctx, fond, z, cx - w / 2, cy - h / 2, w, h, planifier);
    $('#carte-z').textContent = 'z' + z;
    $('#carte-attrib').textContent = FONDS[fond].attrib;
    $('#btn-carte-zplus').disabled = z >= FONDS[fond].zmax;
    $('#btn-carte-zmoins').disabled = z <= 3;
  }
  function centrer(lat, lon, zz) {
    z = borneZ(zz);
    const p = versMonde(lat, lon, z);
    cx = p.x;
    cy = p.y;
    dessiner();
  }
  function zoomer(dz, sx = scene.clientWidth / 2, sy = scene.clientHeight / 2) {
    const nz = borneZ(z + dz);
    if (nz === z) return;
    const w = scene.clientWidth, h = scene.clientHeight, k = 2 ** (nz - z);
    const mx = cx - w / 2 + sx, my = cy - h / 2 + sy;
    cx = mx * k - sx + w / 2;
    cy = my * k - sy + h / 2;
    z = nz;
    dessiner();
  }

  async function ouvrir() {
    erreurs = 0;
    message('');
    RP.nav.aller('e-carte');
    await RP.attendre(0);
    const d = RP.etat.dossier;
    $('#carte-q').value = d.adresse || '';
    if (!navigator.onLine) message('Pas de connexion : la carte ne peut pas se charger. Les plans déjà importés restent utilisables.');
    if (d.gps) centrer(d.gps.latitude, d.gps.longitude, 18);
    else {
      centrer(46.6, 2.4, 6);
      if (d.adresse && navigator.onLine) chercher(d.adresse);
    }
  }
  async function chercher(q) {
    if (!q.trim()) return;
    message('Recherche de l\'adresse…');
    try {
      const r = await RP.geo.chercher(q);
      if (r) { centrer(r.lat, r.lon, 18); message(''); } else message('Adresse introuvable.');
    } catch (e) { message('Recherche impossible (connexion ?).'); }
  }

  /* ---- Capture : rendu à double résolution (tuiles du niveau suivant) ---- */
  function attendreTuiles(f, zz, ox, oy, w, h) {
    const attentes = [];
    for (let ty = Math.floor(oy / T); ty <= Math.floor((oy + h) / T); ty++) {
      for (let tx = Math.floor(ox / T); tx <= Math.floor((ox + w) / T); tx++) {
        const t = tuile(f, zz, tx, ty, null);
        if (t && !t.ok && !t.ko) {
          attentes.push(new Promise((ok) => {
            t.im.addEventListener('load', ok, { once: true });
            t.im.addEventListener('error', ok, { once: true });
            setTimeout(ok, 15000);
          }));
        }
      }
    }
    return Promise.all(attentes);
  }
  function habillage(c, W, H, k, zz, yMonde) {
    const fs = Math.round(12 * k);
    c.textBaseline = 'middle';
    /* Échelle graphique */
    const mpp = 156543.03392 * Math.cos(latitudeDe(yMonde, zz) * Math.PI / 180) / 2 ** zz;
    const cible = mpp * W * 0.22;
    const p10 = 10 ** Math.floor(Math.log10(cible));
    const metres = [5, 2, 1].map((m) => m * p10).find((v) => v <= cible) || p10;
    const px = metres / mpp;
    const libelle = metres >= 1000 ? `${metres / 1000} km` : `${metres} m`;
    const m = Math.round(10 * k);
    c.font = `600 ${fs}px system-ui, sans-serif`;
    const lb = px + c.measureText(libelle).width + 4 * m;
    c.fillStyle = 'rgba(255,255,255,.88)';
    c.fillRect(m, H - m - 3.2 * fs, lb, 2.6 * fs);
    c.fillStyle = '#111';
    c.fillRect(1.6 * m, H - m - 1.4 * fs, px, Math.max(3, 0.32 * fs));
    c.fillRect(1.6 * m, H - m - 2.1 * fs, Math.max(2, 0.18 * fs), 1.0 * fs);
    c.fillRect(1.6 * m + px - Math.max(2, 0.18 * fs), H - m - 2.1 * fs, Math.max(2, 0.18 * fs), 1.0 * fs);
    c.fillText(libelle, 2.6 * m + px, H - m - 1.9 * fs);
    /* Flèche du nord */
    const nx = W - m - 1.6 * fs, ny = m + 2 * fs;
    c.fillStyle = 'rgba(255,255,255,.88)';
    c.beginPath(); c.arc(nx, ny, 1.6 * fs, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#111';
    c.beginPath(); c.moveTo(nx, ny - 1.2 * fs); c.lineTo(nx + 0.55 * fs, ny + 0.2 * fs); c.lineTo(nx - 0.55 * fs, ny + 0.2 * fs); c.closePath(); c.fill();
    c.font = `800 ${Math.round(fs * 0.95)}px system-ui, sans-serif`;
    c.textAlign = 'center';
    c.fillText('N', nx, ny + 0.75 * fs);
    /* Attribution (obligatoire) */
    const a = FONDS[fond].attrib;
    c.font = `${Math.round(fs * 0.9)}px system-ui, sans-serif`;
    c.textAlign = 'right';
    const la = c.measureText(a).width + 2 * m;
    c.fillStyle = 'rgba(255,255,255,.85)';
    c.fillRect(W - la, H - 1.8 * fs, la, 1.8 * fs);
    c.fillStyle = '#222';
    c.fillText(a, W - m, H - 0.9 * fs);
    c.textAlign = 'left';
  }
  async function capturer() {
    const w = scene.clientWidth, h = scene.clientHeight;
    const nom = await RP.saisir('Nom du plan', 'Nom', fond === 'plan' ? 'Plan de situation' : 'Vue aérienne');
    if (!nom) return;
    const b = $('#btn-carte-capturer');
    b.disabled = true;
    message('Capture en cours…');
    try {
      const zc = Math.min(FONDS[fond].zmax, z + 1);
      const k = 2 ** (zc - z);
      const W = Math.round(w * k), H = Math.round(h * k);
      const ox = cx * k - W / 2, oy = cy * k - H / 2;
      await attendreTuiles(fond, zc, ox, oy, W, H);
      const c = RP.el('canvas', { width: W, height: H });
      const x = c.getContext('2d');
      x.fillStyle = '#e9e6df';
      x.fillRect(0, 0, W, H);
      rendreTuiles(x, fond, zc, ox, oy, W, H, null);
      habillage(x, W, H, k, zc, cy * k);
      await RP.plans.creerPlan(c, nom, { geo: { z: zc, ox, oy, l: W, h: H } });
      message('');
      RP.nav.retour();
      RP.toast('Carte ajoutée aux plans de la visite');
    } catch (e) {
      message(e?.name === 'SecurityError' ? 'Capture refusée par le serveur de cartes.' : 'Capture impossible : ' + (e.message || 'erreur inconnue'));
    } finally { b.disabled = false; }
  }

  function init() {
    const ptrs = new Map();
    let geste = null, cumulMolette = 0;
    const pt = (e) => { const r = scene.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    scene.addEventListener('pointerdown', (e) => {
      scene.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, pt(e));
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        geste = { type: 'pince', d0: Math.hypot(b.x - a.x, b.y - a.y) || 1, m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      } else if (ptrs.size === 1) {
        geste = { type: 'glisser', p: pt(e) };
        scene.style.cursor = 'grabbing';
      }
    });
    scene.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId)) return;
      const p = pt(e);
      ptrs.set(e.pointerId, p);
      if (geste?.type === 'glisser') {
        cx -= p.x - geste.p.x;
        cy -= p.y - geste.p.y;
        geste.p = p;
        planifier();
      } else if (geste?.type === 'pince' && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        cx -= m.x - geste.m.x;
        cy -= m.y - geste.m.y;
        geste.m = m;
        const r = Math.hypot(b.x - a.x, b.y - a.y) / geste.d0;
        if (r > 1.6 || r < 0.62) { zoomer(r > 1 ? 1 : -1, m.x, m.y); geste.d0 = Math.hypot(b.x - a.x, b.y - a.y) || 1; }
        else planifier();
      }
    });
    const fin = (e) => {
      ptrs.delete(e.pointerId);
      if (!ptrs.size) { geste = null; scene.style.cursor = ''; }
      else if (geste?.type === 'pince') geste = null;
    };
    scene.addEventListener('pointerup', fin);
    scene.addEventListener('pointercancel', fin);
    scene.addEventListener('dblclick', (e) => { const p = pt(e); zoomer(1, p.x, p.y); });
    scene.addEventListener('wheel', (e) => {
      e.preventDefault();
      cumulMolette += e.deltaY;
      if (Math.abs(cumulMolette) >= 90) {
        const p = pt(e);
        zoomer(cumulMolette < 0 ? 1 : -1, p.x, p.y);
        cumulMolette = 0;
      }
    }, { passive: false });

    $('#btn-carte-zplus').addEventListener('click', () => zoomer(1));
    $('#btn-carte-zmoins').addEventListener('click', () => zoomer(-1));
    $('#btn-carte-capturer').addEventListener('click', capturer);
    $('#form-carte').addEventListener('submit', (e) => { e.preventDefault(); $('#carte-q').blur(); chercher($('#carte-q').value); });
    $('#btn-carte-gps').addEventListener('click', async () => {
      message('Recherche de votre position…');
      try {
        const p = await RP.geo.position();
        centrer(p.latitude, p.longitude, 18);
        message('');
      } catch (err) { message(err.message); }
    });
    RP.$$('#e-carte [data-fond]').forEach((b) => b.addEventListener('click', () => {
      fond = b.dataset.fond;
      RP.$$('#e-carte [data-fond]').forEach((x) => x.classList.toggle('segment__btn--actif', x === b));
      const nz = borneZ(z);
      if (nz !== z) { cx *= 2 ** (nz - z); cy *= 2 ** (nz - z); z = nz; }
      dessiner();
    }));
    addEventListener('resize', () => { if (RP.nav.courant === 'e-carte') dessiner(); });
  }

  /* Position (0 à 1) d'un point GPS sur une carte capturée, ou null s'il est hors du cadre */
  function situer(geo, lat, lon) {
    if (!geo || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const p = versMonde(lat, lon, geo.z);
    const x = (p.x - geo.ox) / geo.l, y = (p.y - geo.oy) / geo.h;
    return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
  }

  RP.carte = { init, ouvrir, situer };
})();
