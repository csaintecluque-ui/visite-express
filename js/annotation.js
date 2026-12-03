/* ======================================================================
   annotation.js — éditeur d'annotations d'une photo ou d'un plan.
   Les formes restent des objets séparés (jamais fondues dans l'original) :
   on peut rouvrir la photo plus tard pour déplacer ou supprimer une forme.
   Formes : trace (main levée), fleche, rectangle, ellipse, texte.
   Un doigt dessine ; deux doigts zooment / déplacent ; molette = zoom ;
   Espace + glisser (souris) = déplacement de la vue.
   ====================================================================== */
'use strict';
(() => {
  const { $ } = RP;
  const scene = $('#annot-scene');
  const canvas = $('#annot-canvas');
  const ctx = canvas.getContext('2d');
  const loupe = $('#annot-loupe');
  const lctx = loupe.getContext('2d');

  let image = null, photo = null, formes = [], historique = [], pos = 0, sel = null, modifie = false;
  /* magasin : 'photos' ou 'plans' ; facteur : épaisseurs plus fortes sur les grandes images (plans) */
  let magasin = 'photos', coteVignette = 360, facteur = 1;
  let outil = 'selection', couleur = '#E53935', epaisseur = 6, style = 'plein', pointe = 'pleine';
  const vue = { s: 1, x: 0, y: 0, fit: 1 };
  const ptrs = new Map();
  let geste = null, espace = false;
  const W = () => canvas.width, H = () => canvas.height;
  const POLICE = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
  const POINTES = { pleine: '▶ Pointe pleine', ouverte: '＞ Pointe ouverte', double: '◀▶ Double' };

  /* ---------------------------------------------------- Ouverture */
  async function ouvrir(p, options = {}) {
    photo = p;
    magasin = options.magasin || 'photos';
    coteVignette = magasin === 'plans' ? 480 : 360;
    image = await RP.decoder(p.image);
    const { l, h } = RP.dimensions(image);
    facteur = Math.max(1, Math.max(l, h) / 1600);
    canvas.width = l;
    canvas.height = h;
    canvas.style.width = l + 'px';
    canvas.style.height = h + 'px';
    formes = JSON.parse(JSON.stringify(p.annotations || []));
    historique = [JSON.stringify(formes)];
    pos = 0; sel = null; modifie = false; geste = null;
    ptrs.clear();
    RP.nav.aller('e-annot');
    majBarre();
    requestAnimationFrame(() => { ajuster(); dessiner(); });
  }

  /* ---------------------------------------------------- Vue (zoom) */
  const borne = (s) => Math.min(Math.max(s, vue.fit * 0.5), Math.max(8, vue.fit * 8));
  function appliquer() { canvas.style.transform = `translate(${vue.x}px, ${vue.y}px) scale(${vue.s})`; }
  function ajuster() {
    const sw = scene.clientWidth, sh = scene.clientHeight;
    if (!sw || !sh) return;
    vue.fit = vue.s = Math.min(sw / W(), sh / H()) * 0.96;
    vue.x = (sw - W() * vue.s) / 2;
    vue.y = (sh - H() * vue.s) / 2;
    appliquer();
    if (sel) dessiner();
  }
  function zoomer(f, sx = scene.clientWidth / 2, sy = scene.clientHeight / 2) {
    const ns = borne(vue.s * f), k = ns / vue.s;
    vue.x = sx - (sx - vue.x) * k;
    vue.y = sy - (sy - vue.y) * k;
    vue.s = ns;
    appliquer();
    if (sel) dessiner();
  }
  function pointScene(e) {
    const r = scene.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function pointImage(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * W() / r.width, y: (e.clientY - r.top) * H() / r.height };
  }

  /* ---------------------------------------------------- Dessin */
  function dessiner(avecSelection = true) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W(), H());
    if (image) ctx.drawImage(image, 0, 0, W(), H());
    for (const f of formes) dessinerForme(ctx, f);
    if (avecSelection && sel) cadre(sel);
  }
  function dessinerForme(c, f) {
    c.save();
    c.strokeStyle = c.fillStyle = f.couleur;
    c.lineWidth = f.epaisseur || 6;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.setLineDash(f.style === 'pointille' ? [c.lineWidth * 2.4, c.lineWidth * 2] : []);
    if (f.type === 'trace') {
      c.beginPath();
      f.points.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
      if (f.points.length === 1) c.lineTo(f.points[0].x + 0.1, f.points[0].y);
      c.stroke();
    } else if (f.type === 'rectangle') {
      c.strokeRect(Math.min(f.x1, f.x2), Math.min(f.y1, f.y2), Math.abs(f.x2 - f.x1), Math.abs(f.y2 - f.y1));
    } else if (f.type === 'ellipse') {
      c.beginPath();
      c.ellipse((f.x1 + f.x2) / 2, (f.y1 + f.y2) / 2, Math.abs(f.x2 - f.x1) / 2, Math.abs(f.y2 - f.y1) / 2, 0, 0, Math.PI * 2);
      c.stroke();
    } else if (f.type === 'fleche') {
      fleche(c, f);
    } else if (f.type === 'texte') {
      texte(c, f);
    } else if (f.type === 'repere') {
      repere(c, f);
    }
    c.restore();
  }
  /* Repère numéroté posé en un toucher depuis la fiche photo */
  function repere(c, f) {
    const r = f.taille / 2;
    c.setLineDash([]);
    c.beginPath();
    c.arc(f.x, f.y, r, 0, Math.PI * 2);
    c.fillStyle = f.couleur;
    c.fill();
    c.lineWidth = Math.max(2, r * 0.16);
    c.strokeStyle = '#fff';
    c.stroke();
    c.fillStyle = estClair(f.couleur) ? '#000' : '#fff';
    c.font = `800 ${Math.round(r * 1.1)}px ${POLICE}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(f.n ?? ''), f.x, f.y + r * 0.06);
  }
  function fleche(c, f) {
    const a = Math.atan2(f.y2 - f.y1, f.x2 - f.x1);
    const ep = f.epaisseur || 6;
    const L = Math.max(16, ep * 3.6), ouverture = Math.PI / 7;
    const pleine = f.pointe !== 'ouverte';
    const double = f.pointe === 'double';
    const recul = pleine ? L * 0.75 : 0;
    c.beginPath();
    c.moveTo(f.x1 + (double ? Math.cos(a) * recul : 0), f.y1 + (double ? Math.sin(a) * recul : 0));
    c.lineTo(f.x2 - Math.cos(a) * recul, f.y2 - Math.sin(a) * recul);
    c.stroke();
    c.setLineDash([]);
    const tete = (x, y, ang) => {
      c.beginPath();
      c.moveTo(x - L * Math.cos(ang - ouverture), y - L * Math.sin(ang - ouverture));
      c.lineTo(x, y);
      c.lineTo(x - L * Math.cos(ang + ouverture), y - L * Math.sin(ang + ouverture));
      if (pleine) {
        c.closePath();
        c.fill();
        c.lineWidth = Math.max(1, ep * 0.4);
      }
      c.stroke();
    };
    tete(f.x2, f.y2, a);
    if (double) tete(f.x1, f.y1, a + Math.PI);
  }
  const estClair = (hex) => {
    const n = parseInt(String(hex).replace('#', '').padEnd(6, '0').slice(0, 6), 16);
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 160;
  };
  function texte(c, f) {
    c.setLineDash([]);
    c.font = `700 ${f.taille}px ${POLICE}`;
    c.textBaseline = 'top';
    c.lineJoin = 'round';
    c.lineWidth = Math.max(2, f.taille * 0.16);
    c.strokeStyle = estClair(f.couleur) ? 'rgba(0,0,0,.85)' : 'rgba(255,255,255,.92)';
    String(f.texte).split('\n').forEach((l, i) => {
      const y = f.y + i * f.taille * 1.15;
      c.strokeText(l, f.x, y);
      c.fillText(l, f.x, y);
    });
  }
  function boite(f) {
    if (f.type === 'trace') {
      const xs = f.points.map((p) => p.x), ys = f.points.map((p) => p.y);
      return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
    }
    if (f.type === 'repere') {
      const r = f.taille / 2;
      return { x1: f.x - r, y1: f.y - r, x2: f.x + r, y2: f.y + r };
    }
    if (f.type === 'texte') {
      ctx.save();
      ctx.font = `700 ${f.taille}px ${POLICE}`;
      const lignes = String(f.texte).split('\n');
      const l = Math.max(...lignes.map((t) => ctx.measureText(t).width));
      ctx.restore();
      return { x1: f.x, y1: f.y, x2: f.x + l, y2: f.y + lignes.length * f.taille * 1.15 };
    }
    return { x1: Math.min(f.x1, f.x2), y1: Math.min(f.y1, f.y2), x2: Math.max(f.x1, f.x2), y2: Math.max(f.y1, f.y2) };
  }
  function cadre(f) {
    const b = boite(f);
    const m = (f.type === 'texte' || f.type === 'repere' ? 0 : (f.epaisseur || 0) / 2) + 8 / vue.s;
    ctx.save();
    ctx.lineWidth = 4 / vue.s;
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.strokeRect(b.x1 - m, b.y1 - m, b.x2 - b.x1 + 2 * m, b.y2 - b.y1 + 2 * m);
    ctx.lineWidth = 2 / vue.s;
    ctx.setLineDash([7 / vue.s, 5 / vue.s]);
    ctx.strokeStyle = '#1240e0';
    ctx.strokeRect(b.x1 - m, b.y1 - m, b.x2 - b.x1 + 2 * m, b.y2 - b.y1 + 2 * m);
    ctx.restore();
  }

  /* ---------------------------------------------------- Sélection */
  function distSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }
  function touche(f, p) {
    const tol = (f.type === 'texte' ? 0 : (f.epaisseur || 0) / 2) + 14 / vue.s;
    if (f.type === 'trace') {
      const pts = f.points;
      for (let i = 0; i < pts.length; i++) if (distSegment(p, pts[i], pts[i + 1] || pts[i]) < tol) return true;
      return false;
    }
    if (f.type === 'fleche') return distSegment(p, { x: f.x1, y: f.y1 }, { x: f.x2, y: f.y2 }) < tol;
    const b = boite(f);
    const dedans = p.x > b.x1 - tol && p.x < b.x2 + tol && p.y > b.y1 - tol && p.y < b.y2 + tol;
    if (f.type === 'texte' || f.type === 'repere') return dedans;
    if (f.type === 'rectangle') return dedans && !(p.x > b.x1 + tol && p.x < b.x2 - tol && p.y > b.y1 + tol && p.y < b.y2 - tol);
    if (f.type === 'ellipse') {
      const rx = Math.max(1, (b.x2 - b.x1) / 2), ry = Math.max(1, (b.y2 - b.y1) / 2);
      const d = Math.hypot((p.x - (b.x1 + rx)) / rx, (p.y - (b.y1 + ry)) / ry);
      return Math.abs(d - 1) * Math.min(rx, ry) < tol || (rx < tol && ry < tol && dedans);
    }
    return false;
  }
  function trouver(p) {
    for (let i = formes.length - 1; i >= 0; i--) if (touche(formes[i], p)) return formes[i];
    return null;
  }
  function deplacer(f, dx, dy) {
    if (f.type === 'trace') f.points.forEach((p) => { p.x += dx; p.y += dy; });
    else if (f.type === 'texte' || f.type === 'repere') { f.x += dx; f.y += dy; }
    else { f.x1 += dx; f.y1 += dy; f.x2 += dx; f.y2 += dy; }
  }
  function significative(f) {
    if (f.type === 'trace') {
      const b = boite(f);
      return f.points.length > 1 && Math.hypot(b.x2 - b.x1, b.y2 - b.y1) > 3;
    }
    return Math.hypot(f.x2 - f.x1, f.y2 - f.y1) > 8;
  }

  /* ---------------------------------------------------- Historique */
  function etape() {
    historique = historique.slice(0, pos + 1);
    historique.push(JSON.stringify(formes));
    if (historique.length > 100) historique.shift();
    pos = historique.length - 1;
    modifie = true;
    majBarre();
  }
  function annuler() {
    if (pos <= 0) return;
    formes = JSON.parse(historique[--pos]);
    sel = null; modifie = true;
    dessiner(); majBarre();
  }
  function retablir() {
    if (pos >= historique.length - 1) return;
    formes = JSON.parse(historique[++pos]);
    sel = null; modifie = true;
    dessiner(); majBarre();
  }
  function supprimerSelection() {
    if (!sel) return;
    formes.splice(formes.indexOf(sel), 1);
    sel = null;
    etape();
    dessiner();
  }

  /* ---------------------------------------------------- Texte */
  const tailleTexte = (ep) => Math.round((28 + ep * 3.2) * Math.max(W(), H()) / 1600);
  async function nouveauTexte(p) {
    const t = await RP.saisir('Ajouter un texte', 'Texte', '', 'Ex. : Fissure 2 mm');
    if (!t) return;
    const f = { id: RP.uid(), type: 'texte', x: p.x, y: p.y, texte: t, couleur, taille: tailleTexte(epaisseur), style: 'plein' };
    formes.push(f);
    sel = f;
    etape();
    dessiner();
  }
  async function editerTexte(f) {
    const t = await RP.saisir('Modifier le texte', 'Texte', f.texte);
    if (!t) return;
    f.texte = t;
    etape();
    dessiner();
  }

  /* ---------------------------------------------------- Loupe */
  function majLoupe(e, p) {
    const sr = scene.getBoundingClientRect();
    loupe.hidden = false;
    loupe.classList.toggle('loupe--droite', e.clientX - sr.left < 170 && e.clientY - sr.top < 170);
    const t = 128, r = t / (vue.s * 2);
    lctx.fillStyle = '#000';
    lctx.fillRect(0, 0, t, t);
    lctx.drawImage(canvas, p.x - r / 2, p.y - r / 2, r, r, 0, 0, t, t);
    lctx.strokeStyle = 'rgba(255,255,255,.95)';
    lctx.lineWidth = 1.5;
    lctx.beginPath();
    lctx.moveTo(t / 2 - 9, t / 2); lctx.lineTo(t / 2 + 9, t / 2);
    lctx.moveTo(t / 2, t / 2 - 9); lctx.lineTo(t / 2, t / 2 + 9);
    lctx.stroke();
  }
  const masquerLoupe = () => { loupe.hidden = true; };

  /* ---------------------------------------------------- Gestes */
  function debutPince() {
    const [a, b] = [...ptrs.values()];
    geste = { type: 'pince', d0: Math.hypot(b.x - a.x, b.y - a.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s0: vue.s, x0: vue.x, y0: vue.y };
  }
  function majPince() {
    if (ptrs.size < 2) return;
    const [a, b] = [...ptrs.values()];
    const g = geste;
    const ns = borne(g.s0 * Math.hypot(b.x - a.x, b.y - a.y) / g.d0);
    const ux = (g.m0.x - g.x0) / g.s0, uy = (g.m0.y - g.y0) / g.s0;
    vue.s = ns;
    vue.x = (a.x + b.x) / 2 - ux * ns;
    vue.y = (a.y + b.y) / 2 - uy * ns;
    appliquer();
    if (sel) dessiner();
  }
  function abandonnerGeste() {
    if (geste?.type === 'dessin') formes.splice(formes.indexOf(geste.forme), 1);
    if (geste?.type === 'deplacer' && geste.bouge) etape();
    geste = null;
    masquerLoupe();
    dessiner();
  }

  function auDebut(e) {
    if (e.target.closest('.zoom')) return;
    scene.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, pointScene(e));
    if (ptrs.size === 2) { abandonnerGeste(); debutPince(); return; }
    if (ptrs.size > 2 || geste?.type === 'pince') return;
    const p = pointImage(e);
    if (e.button === 1 || e.button === 2 || (espace && e.pointerType === 'mouse')) {
      geste = { type: 'vue', x0: e.clientX, y0: e.clientY, vx: vue.x, vy: vue.y };
      return;
    }
    if (outil === 'selection') {
      const f = trouver(p);
      const dejaSel = Boolean(f) && f === sel;
      sel = f;
      geste = f ? { type: 'deplacer', dernier: p, bouge: false, dejaSel, x0: e.clientX, y0: e.clientY }
        : { type: 'vue', x0: e.clientX, y0: e.clientY, vx: vue.x, vy: vue.y };
      dessiner();
      majBarre();
      return;
    }
    if (outil === 'texte') { geste = { type: 'texte', p, x0: e.clientX, y0: e.clientY }; return; }
    sel = null;
    const base = { id: RP.uid(), couleur, epaisseur: Math.round(epaisseur * facteur), style };
    const f = outil === 'trace'
      ? { ...base, type: 'trace', points: [{ x: p.x, y: p.y }] }
      : { ...base, type: outil, x1: p.x, y1: p.y, x2: p.x, y2: p.y, ...(outil === 'fleche' ? { pointe } : {}) };
    formes.push(f);
    geste = { type: 'dessin', forme: f };
    if (e.pointerType !== 'mouse') majLoupe(e, p);
    dessiner();
    majBarre();
  }
  function auDeplacement(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, pointScene(e));
    if (!geste) return;
    if (geste.type === 'pince') { majPince(); return; }
    const p = pointImage(e);
    if (geste.type === 'dessin') {
      const f = geste.forme;
      if (f.type === 'trace') {
        const d = f.points[f.points.length - 1];
        if (Math.hypot(p.x - d.x, p.y - d.y) > 1.5 / vue.s) f.points.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
      } else {
        f.x2 = p.x; f.y2 = p.y;
        if (e.shiftKey && f.type !== 'fleche') {
          const c = Math.max(Math.abs(f.x2 - f.x1), Math.abs(f.y2 - f.y1));
          f.x2 = f.x1 + Math.sign(f.x2 - f.x1 || 1) * c;
          f.y2 = f.y1 + Math.sign(f.y2 - f.y1 || 1) * c;
        }
      }
      dessiner();
      if (e.pointerType !== 'mouse') majLoupe(e, p);
    } else if (geste.type === 'deplacer') {
      if (!geste.bouge && Math.hypot(e.clientX - geste.x0, e.clientY - geste.y0) < 5) return;
      geste.bouge = true;
      deplacer(sel, p.x - geste.dernier.x, p.y - geste.dernier.y);
      geste.dernier = p;
      dessiner();
    } else if (geste.type === 'vue') {
      vue.x = geste.vx + e.clientX - geste.x0;
      vue.y = geste.vy + e.clientY - geste.y0;
      appliquer();
    }
  }
  function auFin(e, annule = false) {
    ptrs.delete(e.pointerId);
    if (geste?.type === 'pince') { if (!ptrs.size) geste = null; return; }
    if (!geste) return;
    const g = geste;
    geste = null;
    masquerLoupe();
    if (g.type === 'dessin') {
      if (annule || !significative(g.forme)) formes.splice(formes.indexOf(g.forme), 1);
      else etape();
      dessiner();
    } else if (g.type === 'deplacer') {
      if (g.bouge) etape();
      else if (g.dejaSel && sel?.type === 'texte') editerTexte(sel);
    } else if (g.type === 'texte' && !annule && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < 10) {
      const f = trouver(g.p);
      if (f?.type === 'texte') editerTexte(f); else nouveauTexte(g.p);
    }
  }

  /* ---------------------------------------------------- Barre d'outils */
  function majBarre() {
    $('#btn-annul').disabled = pos <= 0;
    $('#btn-retab').disabled = pos >= historique.length - 1;
    $('#btn-annot-suppr').disabled = !sel;
    RP.$$('.outil[data-outil]').forEach((b) => b.classList.toggle('outil--actif', b.dataset.outil === outil));
    const btnPointe = $('#btn-annot-pointe');
    btnPointe.hidden = !(outil === 'fleche' || sel?.type === 'fleche');
    btnPointe.textContent = POINTES[sel?.type === 'fleche' ? (POINTES[sel.pointe] ? sel.pointe : 'pleine') : pointe];
    $('#btn-annot-style').textContent = style === 'plein' ? '─ Plein' : '┄ Pointillé';
    scene.style.cursor = outil === 'selection' ? 'grab' : outil === 'texte' ? 'text' : 'crosshair';
  }
  function surSelection(maj) {
    if (!sel) return;
    maj(sel);
    etape();
    dessiner();
  }

  async function enregistrer() {
    const b = $('#btn-annot-ok');
    b.disabled = true;
    try {
      sel = null;
      dessiner(false);
      photo.annotations = JSON.parse(JSON.stringify(formes));
      if (formes.length) {
        photo.apercu = await RP.versBlob(canvas, 'image/jpeg', 0.88);
        photo.vignette = await RP.versJpeg(canvas, coteVignette, 0.72);
      } else {
        photo.apercu = null;
        photo.vignette = await RP.versJpeg(image, coteVignette, 0.72);
      }
      await RP.db.ecrire(magasin, photo);
      await RP.majDossier(RP.etat.dossier);
      modifie = false;
      RP.nav.retour();
      RP.toast(formes.length ? 'Annotations enregistrées' : 'Annotations retirées');
    } catch (e) {
      RP.toast('Enregistrement impossible.');
    } finally { b.disabled = false; }
  }

  function init() {
    scene.addEventListener('pointerdown', auDebut);
    scene.addEventListener('pointermove', auDeplacement);
    scene.addEventListener('pointerup', (e) => auFin(e));
    scene.addEventListener('pointercancel', (e) => auFin(e, true));
    scene.addEventListener('contextmenu', (e) => e.preventDefault());
    scene.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = pointScene(e);
      zoomer(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
    }, { passive: false });

    $('#btn-annot-zplus').addEventListener('click', () => zoomer(1.4));
    $('#btn-annot-zmoins').addEventListener('click', () => zoomer(1 / 1.4));
    $('#btn-annot-zfit').addEventListener('click', ajuster);
    $('#btn-annul').addEventListener('click', annuler);
    $('#btn-retab').addEventListener('click', retablir);
    $('#btn-annot-suppr').addEventListener('click', supprimerSelection);
    $('#btn-annot-ok').addEventListener('click', enregistrer);
    $('#btn-annot-fermer').addEventListener('click', () => RP.nav.retour());

    RP.$$('.outil[data-outil]').forEach((b) => b.addEventListener('click', () => {
      outil = b.dataset.outil;
      if (outil !== 'selection') sel = null;
      dessiner();
      majBarre();
    }));
    RP.$$('#annot-couleurs .couleur').forEach((b) => b.addEventListener('click', () => {
      couleur = b.dataset.couleur;
      RP.$$('#annot-couleurs .couleur').forEach((x) => x.classList.toggle('couleur--active', x === b));
      surSelection((f) => { f.couleur = couleur; });
    }));
    RP.$$('#annot-epaisseurs .ep').forEach((b) => b.addEventListener('click', () => {
      epaisseur = Number(b.dataset.ep);
      RP.$$('#annot-epaisseurs .ep').forEach((x) => x.classList.toggle('ep--active', x === b));
      surSelection((f) => { if (f.type === 'texte') f.taille = tailleTexte(epaisseur); else if (f.type !== 'repere') f.epaisseur = Math.round(epaisseur * facteur); });
    }));
    $('#btn-annot-style').addEventListener('click', () => {
      style = style === 'plein' ? 'pointille' : 'plein';
      majBarre();
      if (sel && sel.type !== 'texte') surSelection((f) => { f.style = style; });
    });
    $('#btn-annot-pointe').addEventListener('click', () => {
      const ordre = Object.keys(POINTES);
      const actuelle = sel?.type === 'fleche' ? (POINTES[sel.pointe] ? sel.pointe : 'pleine') : pointe;
      pointe = ordre[(ordre.indexOf(actuelle) + 1) % ordre.length];
      if (sel?.type === 'fleche') surSelection((f) => { f.pointe = pointe; });
      majBarre();
    });

    document.addEventListener('keydown', (e) => {
      if (RP.nav.courant !== 'e-annot' || RP.$('dialog[open]')) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) retablir(); else annuler(); }
      else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); retablir(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); supprimerSelection(); }
      else if (e.key === ' ') { e.preventDefault(); espace = true; scene.style.cursor = 'grab'; }
      else if (e.key === 'Escape' && sel) { sel = null; dessiner(); majBarre(); }
    });
    document.addEventListener('keyup', (e) => { if (e.key === ' ') { espace = false; majBarre(); } });
    addEventListener('resize', () => { if (RP.nav.courant === 'e-annot') ajuster(); });

    RP.nav.garde['e-annot'] = () => (modifie
      ? RP.confirmer('Quitter sans enregistrer ?', 'Les modifications d\'annotation seront perdues.', 'Quitter sans enregistrer')
      : null);
    RP.nav.quitter['e-annot'] = () => {
      if (image?.close) image.close();
      image = null;
      ptrs.clear();
      geste = null;
    };
  }

  RP.annotation = { init, ouvrir, dessinerForme };
})();
