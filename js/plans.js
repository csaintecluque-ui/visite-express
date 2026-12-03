/* ======================================================================
   plans.js — plans de la visite (image, PDF ou carte IGN capturée).
   Préparés avant la visite, annotables avec l'éditeur complet, ils
   reçoivent des repères de photos : { id, x, y, photoId }, x et y en
   proportion (0 à 1) du plan. Un repère de plan est un carré portant le
   numéro de la photo (les repères posés sur les photos restent ronds).
   Une carte capturée garde son géoréférencement (plan.geo) : les photos
   extérieures géolocalisées peuvent s'y placer toutes seules.
   ====================================================================== */
'use strict';
(() => {
  const { $, el } = RP;
  const scene = $('#plan-scene');
  const feuille = $('#plan-feuille');
  const img = $('#plan-image');
  const calque = $('#plan-reperes');

  let plan = null, placement = false, enAttente = null, apercuId = null;
  let aSituer = null;            // photo à situer d'un toucher (depuis sa fiche ou la caméra)
  let infosPhotos = new Map();   // photoId → { p, n }
  let largeur = 1, hauteur = 1;
  const vue = { s: 1, x: 0, y: 0, fit: 1 };
  const ptrs = new Map();
  let geste = null;

  const plansDuDossier = async (dossierId) =>
    (await RP.db.parDossier('plans', dossierId)).sort((a, b) => a.dateCreation - b.dateCreation);

  /* ================================================================
     LISTE DES PLANS
     ================================================================ */
  async function ouvrirListe() {
    await rendreListe();
    RP.nav.aller('e-plans');
  }
  async function rendreListe() {
    const d = RP.etat.dossier;
    const plans = await plansDuDossier(d.id);
    RP.libererUrls('plans');
    $('#plans-sous-titre').textContent = `${d.nom} · ${RP.pluriel(plans.length, 'plan')}`;
    $('#vide-plans').hidden = plans.length > 0;
    $('#grille-plans').replaceChildren(...plans.map((pl) => el('li', {},
      el('button', { class: 'plan-carte', type: 'button', onclick: () => ouvrirPlan(pl.id) },
        el('img', { src: RP.url('plans', pl.vignette || pl.image), alt: '', loading: 'lazy' }),
        el('span', { text: pl.nom }),
        el('small', { text: [RP.pluriel((pl.reperes || []).length, 'photo') + ' située' + ((pl.reperes || []).length > 1 ? 's' : ''),
          (pl.annotations || []).length ? 'annoté' : '', pl.geo ? 'carte' : ''].filter(Boolean).join(' · ') })))));
  }

  /* extra : { geo } pour une carte capturée */
  async function creerPlan(source, nom, extra = {}) {
    const d = RP.etat.dossier;
    const pl = {
      id: RP.uid(), dossierId: d.id, nom: String(nom || 'Plan').slice(0, 80),
      image: await RP.versJpeg(source, 3000, 0.85), vignette: await RP.versJpeg(source, 480, 0.75), apercu: null,
      annotations: [], reperes: [], geo: extra.geo || null, dateCreation: Date.now(),
    };
    await RP.db.ecrire('plans', pl);
    await RP.majDossier(d);
    RP.demanderPersistance();
    return pl;
  }
  const nomDeFichier = (f) => f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Plan';

  async function importer(fichier) {
    try {
      if (fichier.type === 'application/pdf' || /\.pdf$/i.test(fichier.name)) {
        await importerPdf(fichier);
      } else {
        RP.etat_('#etat-plan', 'Import du plan…');
        const src = await RP.decoder(fichier);
        await creerPlan(src, nomDeFichier(fichier));
        if (src.close) src.close();
      }
      RP.etat_('#etat-plan', '');
      await rendreListe();
    } catch (e) {
      RP.etat_('#etat-plan', `Import impossible : ${e.message || 'fichier illisible'}.`);
    }
  }
  async function importerPdf(fichier) {
    if (!window.pdfjsLib) throw new Error('lecteur PDF indisponible');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
    RP.etat_('#etat-plan', 'Lecture du PDF…');
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await fichier.arrayBuffer()) }).promise;
    const n = Math.min(doc.numPages, 40);
    for (let i = 1; i <= n; i++) {
      RP.etat_('#etat-plan', `Conversion du PDF… page ${i} / ${n}`);
      const page = await doc.getPage(i);
      const v1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(4, 3000 / Math.max(v1.width, v1.height)) });
      const c = el('canvas', { width: Math.round(vp.width), height: Math.round(vp.height) });
      const cx = c.getContext('2d');
      cx.fillStyle = '#fff';
      cx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: cx, viewport: vp }).promise;
      await creerPlan(c, doc.numPages > 1 ? `${nomDeFichier(fichier)} — p. ${i}` : nomDeFichier(fichier));
      page.cleanup();
    }
    if (doc.numPages > n) RP.toast(`Seules les ${n} premières pages ont été importées.`, 4000);
    doc.destroy();
  }

  /* ================================================================
     VUE D'UN PLAN
     options.photo : id d'une photo à situer d'un toucher, puis retour
     ================================================================ */
  async function ouvrirPlan(id, options = {}) {
    const pl = await RP.db.lire('plans', id);
    if (!pl) return;
    plan = pl;
    plan.reperes ||= [];
    plan.annotations ||= [];
    placement = false;
    aSituer = options.photo || null;
    masquerApercu();
    await afficherImage();
    largeur = img.naturalWidth || 1;
    hauteur = img.naturalHeight || 1;
    feuille.style.width = largeur + 'px';
    feuille.style.height = hauteur + 'px';
    $('#plan-titre').textContent = plan.nom;
    await rendreReperes();
    majMode();
    RP.nav.aller('e-plan');
    requestAnimationFrame(ajuster);
  }
  /* Le plan annoté (aperçu) s'affiche à la place de l'original ; mêmes dimensions */
  async function afficherImage() {
    RP.libererUrls('plan');
    await new Promise((ok) => { img.onload = ok; img.onerror = ok; img.src = RP.url('plan', plan.apercu || plan.image); });
  }
  /* Retour sur le plan (après l'éditeur ou une photo) : on relit le plan enregistré */
  async function recharger() {
    masquerApercu();
    const pl = plan && await RP.db.lire('plans', plan.id);
    if (!pl) { RP.nav.retour(); return; }
    plan = pl;
    plan.reperes ||= [];
    plan.annotations ||= [];
    await afficherImage();
    await rendreReperes();
    majMode();
  }

  async function rendreReperes() {
    const d = RP.etat.dossier;
    const photos = await RP.photosDuDossier(d.id);
    infosPhotos = new Map(photos.map((p, i) => [p.id, { p, n: i + 1 }]));
    const valides = plan.reperes.filter((r) => infosPhotos.has(r.photoId));
    calque.replaceChildren(...valides.map((r) => {
      const { p, n } = infosPhotos.get(r.photoId);
      const b = el('button', {
        class: 'repere repere--plan' + (r.photoId === aSituer ? ' repere--cible' : ''), type: 'button', 'aria-label': `Photo n°${n}`,
        style: `left:${r.x * 100}%;top:${r.y * 100}%;--c:${RP.couleurPhoto(d, p)}`,
      }, String(n));
      brancherRepere(b, r, p, n);
      return b;
    }));
    $('#plan-sous-titre').textContent = RP.pluriel(valides.length, 'photo') + ' située' + (valides.length > 1 ? 's' : '')
      + (plan.geo ? ' · carte' : '') + (placement ? ' · placement' : '');
    majGps();
  }

  /* ---- Vue : zoom et déplacement ---- */
  const borne = (s) => Math.min(Math.max(s, vue.fit * 0.5), Math.max(6, vue.fit * 12));
  function appliquer() {
    feuille.style.transform = `translate(${vue.x}px, ${vue.y}px) scale(${vue.s})`;
    feuille.style.setProperty('--inv', String(1 / vue.s));
  }
  function ajuster() {
    const sw = scene.clientWidth, sh = scene.clientHeight;
    if (!sw || !sh) return;
    vue.fit = vue.s = Math.min(sw / largeur, sh / hauteur) * 0.96;
    vue.x = (sw - largeur * vue.s) / 2;
    vue.y = (sh - hauteur * vue.s) / 2;
    appliquer();
  }
  function zoomer(f, sx = scene.clientWidth / 2, sy = scene.clientHeight / 2) {
    const ns = borne(vue.s * f), k = ns / vue.s;
    vue.x = sx - (sx - vue.x) * k;
    vue.y = sy - (sy - vue.y) * k;
    vue.s = ns;
    appliquer();
    masquerApercu();
  }
  function pointScene(e) {
    const r = scene.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function pointPlan(e) {
    const r = feuille.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }
  const borne01 = (v) => Math.min(1, Math.max(0, v));

  async function surTap(e) {
    if (!$('#apercu').hidden) { masquerApercu(); return; }
    if (!placement && !aSituer) return;
    const p = pointPlan(e);
    if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return;
    if (aSituer) { await situer(aSituer, p); return; }
    enAttente = p;
    $('#d-repere').showModal();
  }
  /* Pose (ou déplace) le repère de la photo à situer, puis revient d'où l'on vient */
  async function situer(photoId, p) {
    const existant = plan.reperes.find((r) => r.photoId === photoId);
    if (existant) { existant.x = p.x; existant.y = p.y; } else plan.reperes.push({ id: RP.uid(), x: p.x, y: p.y, photoId });
    await RP.db.ecrire('plans', plan);
    await RP.majDossier(RP.etat.dossier);
    navigator.vibrate?.(15);
    const n = infosPhotos.get(photoId)?.n;
    aSituer = null;
    RP.toast(`Photo n°${n || ''} située sur « ${plan.nom} »`, 1800);
    RP.nav.retour();
  }

  function brancherScene() {
    scene.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.zoom, .apercu, .repere, .plan-gps')) return;
      scene.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, pointScene(e));
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        geste = { type: 'pince', d0: Math.hypot(b.x - a.x, b.y - a.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s0: vue.s, x0: vue.x, y0: vue.y };
        masquerApercu();
        return;
      }
      if (ptrs.size > 2) return;
      geste = { type: 'vue', x0: e.clientX, y0: e.clientY, vx: vue.x, vy: vue.y, bouge: false };
    });
    scene.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, pointScene(e));
      if (geste?.type === 'pince' && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const g = geste;
        const ns = borne(g.s0 * Math.hypot(b.x - a.x, b.y - a.y) / g.d0);
        const ux = (g.m0.x - g.x0) / g.s0, uy = (g.m0.y - g.y0) / g.s0;
        vue.s = ns;
        vue.x = (a.x + b.x) / 2 - ux * ns;
        vue.y = (a.y + b.y) / 2 - uy * ns;
        appliquer();
      } else if (geste?.type === 'vue') {
        if (!geste.bouge && Math.hypot(e.clientX - geste.x0, e.clientY - geste.y0) < 8) return;
        if (!geste.bouge) masquerApercu();
        geste.bouge = true;
        vue.x = geste.vx + e.clientX - geste.x0;
        vue.y = geste.vy + e.clientY - geste.y0;
        appliquer();
      }
    });
    const fin = (e, annule) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (geste?.type === 'pince') { if (!ptrs.size) geste = null; return; }
      const g = geste;
      geste = null;
      if (!annule && g?.type === 'vue' && !g.bouge) surTap(e);
    };
    scene.addEventListener('pointerup', (e) => fin(e, false));
    scene.addEventListener('pointercancel', (e) => fin(e, true));
    scene.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = pointScene(e);
      zoomer(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
    }, { passive: false });
  }

  /* ---- Repères ---- */
  function brancherRepere(b, r, p, n) {
    let depart = null, bouge = false;
    b.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      depart = { x: e.clientX, y: e.clientY };
      bouge = false;
      if (placement) b.setPointerCapture(e.pointerId);
    });
    b.addEventListener('pointermove', (e) => {
      if (!placement || !depart || !b.hasPointerCapture(e.pointerId)) return;
      if (!bouge && Math.hypot(e.clientX - depart.x, e.clientY - depart.y) < 6) return;
      bouge = true;
      const q = pointPlan(e);
      r.x = borne01(q.x);
      r.y = borne01(q.y);
      b.style.left = r.x * 100 + '%';
      b.style.top = r.y * 100 + '%';
    });
    b.addEventListener('pointerup', async (e) => {
      e.stopPropagation();
      if (!depart) return;
      depart = null;
      if (aSituer) { await situer(aSituer, { x: r.x, y: r.y }); return; }
      if (placement) {
        if (bouge) {
          await RP.db.ecrire('plans', plan);
        } else if (await RP.confirmer(`Retirer la photo n°${n} du plan ?`, 'Le repère est retiré du plan ; la photo est conservée.', 'Retirer')) {
          plan.reperes = plan.reperes.filter((x) => x !== r);
          await RP.db.ecrire('plans', plan);
          await rendreReperes();
        }
        return;
      }
      afficherApercu(p, n, b);
    });
    b.addEventListener('pointercancel', () => { depart = null; });
  }

  function afficherApercu(p, n, bouton) {
    const d = RP.etat.dossier;
    apercuId = p.id;
    RP.libererUrls('apercu');
    $('#apercu-img').src = RP.url('apercu', p.vignette);
    $('#apercu-num').textContent = `Photo n°${n}`;
    const piece = RP.pieceDe(d, p);
    const tg = [
      ...(piece ? [el('span', { class: 'puce', text: piece.libelle })] : []),
      ...RP.tagsDe(d, p, 'remarque').map((t) => el('span', { class: 'puce', style: `--c:${RP.couleurRemarque(d, t.id)}` },
        el('span', { class: 'puce__point' }), t.libelle)),
    ];
    $('#apercu-tags').replaceChildren(...tg);
    const note = (p.observation || '').trim();
    $('#apercu-note').textContent = note.length > 120 ? note.slice(0, 118) + '…' : note;
    $('#apercu-note').hidden = !note;
    const a = $('#apercu');
    a.hidden = false;
    const sr = scene.getBoundingClientRect(), br = bouton.getBoundingClientRect();
    const w = a.offsetWidth, h = a.offsetHeight;
    const x = br.left - sr.left + br.width / 2 - w / 2;
    let y = br.top - sr.top - h - 10;
    if (y < 8) y = br.bottom - sr.top + 10;
    a.style.left = Math.max(8, Math.min(x, sr.width - w - 8)) + 'px';
    a.style.top = Math.max(8, Math.min(y, sr.height - h - 8)) + 'px';
  }
  function masquerApercu() { $('#apercu').hidden = true; apercuId = null; }

  function majMode() {
    const b = $('#btn-mode-repere');
    const n = aSituer ? infosPhotos.get(aSituer)?.n : null;
    b.textContent = aSituer ? '✕ Annuler' : placement ? '✓ Terminer' : '＋ Photo sur le plan';
    b.classList.toggle('btn--principal', !placement && !aSituer);
    b.classList.toggle('btn--attention', placement || Boolean(aSituer));
    $('#btn-annoter-plan').hidden = Boolean(aSituer) || placement;
    $('#btn-legende').hidden = Boolean(aSituer);
    scene.classList.toggle('scene--placement', placement || Boolean(aSituer));
    const aide = $('#plan-aide');
    aide.hidden = !placement && !aSituer;
    aide.textContent = aSituer
      ? `👆 Touchez le plan à l'endroit de la photo n°${n || ''}`
      : 'Touchez le plan pour y situer une photo · glissez un carré pour le déplacer · touchez-le pour le retirer';
  }

  /* ---- Association d'un nouveau repère ---- */
  async function finaliser(photoId) {
    if (!enAttente || !plan) return;
    plan.reperes.push({ id: RP.uid(), x: enAttente.x, y: enAttente.y, photoId });
    enAttente = null;
    await RP.db.ecrire('plans', plan);
    await RP.majDossier(RP.etat.dossier);
    await rendreReperes();
  }
  async function choisirPhoto() {
    const d = RP.etat.dossier;
    const photos = await RP.photosDuDossier(d.id);
    const deja = new Set(plan.reperes.map((r) => r.photoId));
    RP.libererUrls('choix');
    $('#choix-photos').replaceChildren(...(photos.length ? photos.map((p, i) => el('li', {},
      el('button', {
        class: 'vignette', type: 'button', style: `--pastille:${RP.couleurPhoto(d, p)}`, 'aria-label': `Photo n°${i + 1}`,
        onclick: async () => {
          $('#d-choix-photo').close();
          /* Une photo n'a qu'un repère par plan : on la déplace si elle y est déjà */
          const existant = plan.reperes.find((r) => r.photoId === p.id);
          if (existant && enAttente) {
            existant.x = enAttente.x; existant.y = enAttente.y; enAttente = null;
            await RP.db.ecrire('plans', plan);
            await rendreReperes();
          } else await finaliser(p.id);
        },
      },
      el('img', { src: RP.url('choix', p.vignette), alt: '', loading: 'lazy' }),
      el('span', { class: 'vignette__num', text: String(i + 1) }),
      deja.has(p.id) ? el('span', { class: 'vignette__coche', text: '✓' }) : null)))
      : [el('li', { class: 'puces-vide', text: 'Aucune photo dans cette visite : prenez-en une d\'abord.' })]));
    $('#d-choix-photo').showModal();
  }

  function legende() {
    const d = RP.etat.dossier;
    const compte = new Map();
    for (const r of plan.reperes) {
      const info = infosPhotos.get(r.photoId);
      if (!info) continue;
      const t = RP.remarques(d).find((x) => (info.p.tags || []).includes(x.id));
      const k = t ? t.id : '';
      compte.set(k, (compte.get(k) || 0) + 1);
    }
    const ligne = (couleur, texte, n) => el('div', { class: 'legende__ligne' },
      el('span', { class: 'legende__carre', style: `--c:${couleur}` }),
      el('span', { text: texte }), el('small', { text: n ? RP.pluriel(n, 'photo') : '—' }));
    $('#legende').replaceChildren(
      ...RP.remarques(d).filter((t) => compte.get(t.id)).map((t) => ligne(RP.couleurRemarque(d, t.id), t.libelle, compte.get(t.id))),
      ligne(RP.GRIS, 'Sans remarque', compte.get('')));
    $('#d-legende').showModal();
  }

  /* ---- Photos géolocalisées sur une carte capturée ---- */
  function aPlacerParGps() {
    if (!plan?.geo || aSituer) return [];
    const deja = new Set(plan.reperes.map((r) => r.photoId));
    const res = [];
    for (const { p } of infosPhotos.values()) {
      if (deja.has(p.id) || !p.exterieure || !Number.isFinite(p.gps?.latitude) || !Number.isFinite(p.gps?.longitude)) continue;
      const q = RP.carte.situer(plan.geo, p.gps.latitude, p.gps.longitude);
      if (q) res.push({ p, q });
    }
    return res;
  }
  function majGps() {
    const n = aPlacerParGps().length;
    const b = $('#btn-plan-gps');
    b.hidden = !n;
    b.textContent = `📍 Placer ${n > 1 ? 'les ' + n + ' photos géolocalisées' : 'la photo géolocalisée'}`;
  }
  async function placerParGps() {
    const liste = aPlacerParGps();
    if (!liste.length) return;
    for (const { p, q } of liste) plan.reperes.push({ id: RP.uid(), x: q.x, y: q.y, photoId: p.id });
    await RP.db.ecrire('plans', plan);
    await RP.majDossier(RP.etat.dossier);
    await rendreReperes();
    RP.toast(`${RP.pluriel(liste.length, 'photo')} placée${liste.length > 1 ? 's' : ''} d'après le GPS`);
  }

  /* ================================================================
     DEPUIS UNE PHOTO : la situer sur un plan
     ================================================================ */
  async function situerPhoto(photoId) {
    const d = RP.etat.dossier;
    const plans = await plansDuDossier(d.id);
    if (!plans.length) {
      RP.toast('Aucun plan : ajoutez-en depuis la visite (tuile « Plans »).', 3200);
      return;
    }
    if (plans.length === 1) { ouvrirPlan(plans[0].id, { photo: photoId }); return; }
    RP.libererUrls('choix-plan');
    $('#choix-plans').replaceChildren(...plans.map((pl) => el('li', {},
      el('button', {
        class: 'plan-carte', type: 'button',
        onclick: () => { $('#d-choix-plan').close(); ouvrirPlan(pl.id, { photo: photoId }); },
      },
      el('img', { src: RP.url('choix-plan', pl.vignette || pl.image), alt: '', loading: 'lazy' }),
      el('span', { text: pl.nom }),
      el('small', { text: (pl.reperes || []).some((r) => r.photoId === photoId) ? '✓ déjà située ici' : ' ' })))));
    $('#d-choix-plan').showModal();
  }
  /* Plans sur lesquels la photo est située */
  async function plansDe(dossierId, photoId) {
    return (await plansDuDossier(dossierId)).filter((pl) => (pl.reperes || []).some((r) => r.photoId === photoId));
  }
  async function retirerPhoto(dossierId, photoId) {
    for (const pl of await plansDuDossier(dossierId)) {
      const avant = (pl.reperes || []).length;
      pl.reperes = (pl.reperes || []).filter((r) => r.photoId !== photoId);
      if (pl.reperes.length !== avant) await RP.db.ecrire('plans', pl);
    }
  }

  /* ================================================================
     BRANCHEMENTS
     ================================================================ */
  async function photoPourRepere(f) {
    try {
      const p = await RP.creerPhoto(f, []);
      await finaliser(p.id);
      RP.toast('Photo ajoutée et située sur le plan');
    } catch (err) { RP.toast('Image illisible.'); }
  }

  function init() {
    brancherScene();
    $('#btn-importer-plan').addEventListener('click', () => $('#in-plan').click());
    $('#in-plan').addEventListener('change', (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f) importer(f);
    });
    $('#btn-capturer-carte').addEventListener('click', () => RP.carte.ouvrir());
    $('#btn-plan-zplus').addEventListener('click', () => zoomer(1.4));
    $('#btn-plan-zmoins').addEventListener('click', () => zoomer(1 / 1.4));
    $('#btn-plan-zfit').addEventListener('click', ajuster);
    $('#btn-mode-repere').addEventListener('click', () => {
      if (aSituer) { aSituer = null; RP.nav.retour(); return; }
      placement = !placement;
      masquerApercu();
      majMode();
      rendreReperes();
    });
    $('#btn-annoter-plan').addEventListener('click', () => { masquerApercu(); RP.annotation.ouvrir(plan, { magasin: 'plans' }); });
    $('#btn-legende').addEventListener('click', legende);
    $('#btn-plan-gps').addEventListener('click', placerParGps);
    $('#apercu-fermer').addEventListener('click', masquerApercu);
    $('#apercu-ouvrir').addEventListener('click', () => { const id = apercuId; masquerApercu(); if (id) RP.photo.ouvrir(id); });
    $('#btn-renommer-plan').addEventListener('click', async () => {
      const v = await RP.saisir('Renommer le plan', 'Nom du plan', plan.nom);
      if (!v) return;
      plan.nom = v.slice(0, 80);
      await RP.db.ecrire('plans', plan);
      $('#plan-titre').textContent = plan.nom;
    });
    $('#btn-supprimer-plan').addEventListener('click', async () => {
      const ok = await RP.confirmer('Supprimer ce plan ?', 'Le plan, ses annotations et ses repères seront supprimés. Les photos, elles, sont conservées.');
      if (!ok) return;
      await RP.db.effacer('plans', plan.id);
      await RP.majDossier(RP.etat.dossier);
      RP.toast('Plan supprimé');
      RP.nav.retour();
    });

    $('#btn-repere-existante').addEventListener('click', () => { $('#d-repere').close(); choisirPhoto(); });
    $('#btn-repere-nouvelle').addEventListener('click', () => { $('#d-repere').close(); $('#in-repere-camera').click(); });
    $('#btn-repere-galerie').addEventListener('click', () => { $('#d-repere').close(); $('#in-repere-galerie').click(); });
    ['#in-repere-camera', '#in-repere-galerie'].forEach((s) => $(s).addEventListener('change', (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f) photoPourRepere(f); else enAttente = null;
    }));

    addEventListener('resize', () => { if (RP.nav.courant === 'e-plan') ajuster(); });
    RP.nav.entrer['e-plans'] = rendreListe;
    RP.nav.entrer['e-plan'] = recharger;
    RP.nav.quitter['e-plan'] = () => { masquerApercu(); ptrs.clear(); geste = null; aSituer = null; };
  }

  RP.plans = { init, ouvrirListe, ouvrirPlan, creerPlan, situerPhoto, plansDe, retirerPhoto, plansDuDossier };
})();
