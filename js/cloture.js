/* ======================================================================
   cloture.js — sorties de fin de visite :
   • résumé texte structuré à copier (devis, Registre, BlueGen) ;
   • mail de demande des documents manquants (pré-coché d'après la fiche) ;
   • compte rendu PDF (avec les plans) ; sauvegarde ZIP et restauration.
   ====================================================================== */
'use strict';
(() => {
  const { $, el } = RP;
  let corpsModifie = false;
  let dernierFichier = null;
  let nbPlansVisite = 0;   // des plans déjà fournis : inutile de les redemander par mail

  /* ================================================================ Données communes */
  /* Fiche bâtiment regroupée par section, sans le contact (repris à part) ni les notes générales */
  function sectionsFiche(d) {
    const f = d.fiche || {};
    const sections = [];
    let courante = { titre: null, lignes: [] };
    for (const l of RP.batiment.lignes(d)) {
      if (l.type === 'titre') { sections.push(courante); courante = { titre: l.libelle, lignes: [] }; continue; }
      if (l.id.startsWith('contact') || l.type === 'note') continue;
      const v = RP.batiment.valeur(l, f);
      if (v) courante.lignes.push([l.libelle, v]);
    }
    sections.push(courante);
    return sections.filter((s) => s.lignes.length);
  }
  function contactTexte(f) {
    return [f.contactNom && (f.contactNom + (f.contactFonction ? ` (${f.contactFonction})` : '')), f.contactTel, f.contactEmail].filter(Boolean).join(' · ');
  }
  async function donnees() {
    const d = RP.etat.dossier;
    const photos = await RP.photosDuDossier(d.id);
    const plans = await RP.plans.plansDuDossier(d.id);
    /* Plans où chaque photo est située */
    const plansDe = new Map();
    for (const pl of plans) for (const r of pl.reperes || []) (plansDe.get(r.photoId) || plansDe.set(r.photoId, []).get(r.photoId)).push(pl.nom);
    return { d, f: d.fiche || {}, photos, num: RP.numeros(photos), reg: await RP.reglages.lire(), plans, plansDe };
  }
  const gpsDe = (p) => (p.exterieure && Number.isFinite(p.gps?.latitude) && Number.isFinite(p.gps?.longitude)
    ? `${p.gps.latitude.toFixed(6)}, ${p.gps.longitude.toFixed(6)}` : '');
  function parPiece(d, photos) {
    const groupes = new Map();
    for (const t of d.tags.filter((x) => x.type === 'localisation')) groupes.set(t.id, { titre: t.libelle, photos: [] });
    groupes.set('', { titre: 'Sans pièce', photos: [] });
    for (const p of photos) groupes.get(RP.pieceDe(d, p)?.id || '').photos.push(p);
    return [...groupes.values()].filter((g) => g.photos.length);
  }

  /* ================================================================ Résumé */
  async function resume() {
    const { d, f, photos, num, plans, plansDe } = await donnees();
    const L = [];
    L.push(`VISITE — ${d.nom}`);
    L.push([`Date : ${RP.dateCourte(d.dateCreation)}`, d.adresse && `Adresse : ${d.adresse}`, d.reference && `Réf. : ${d.reference}`].filter(Boolean).join(' · '));
    const contact = contactTexte(f);
    if (contact) L.push(`Contact : ${contact}`);
    const sections = sectionsFiche(d);
    if (sections.length) {
      L.push('', 'FICHE BÂTIMENT');
      for (const s of sections) {
        if (s.titre && sections.length > 1) L.push(`[${s.titre}]`);
        for (const [l, v] of s.lignes) L.push(`- ${l.replace(/ \(.*\)$/, '')} : ${v}`);
      }
    }
    if ((f.notes || '').trim()) L.push('', 'NOTES GÉNÉRALES', f.notes.trim());
    if (photos.length) {
      L.push('', `PHOTOS (${photos.length})`);
      for (const g of parPiece(d, photos)) {
        L.push(`▸ ${g.titre}`);
        for (const p of g.photos) {
          const rem = RP.tagsDe(d, p, 'remarque').map((t) => t.libelle);
          const morceaux = [`Photo ${num.get(p.id)}`];
          if (rem.length) morceaux.push(rem.join(', '));
          if ((p.observation || '').trim()) morceaux.push(p.observation.trim().replace(/\s*\n\s*/g, ' '));
          L.push(`  • ${morceaux.join(' — ')}${p.aAnnoter ? ' [à annoter]' : ''}`);
          const situation = [plansDe.has(p.id) && 'plan : ' + plansDe.get(p.id).join(', '), gpsDe(p) && 'GPS : ' + gpsDe(p)].filter(Boolean);
          if (situation.length) L.push(`      ${situation.join(' · ')}`);
          for (const f of RP.reperesDe(p)) {
            const th = RP.themeDe(d, f);
            L.push(`      Repère ${f.n}${th ? ' (' + th.libelle + ')' : ''} : ${(f.note || '').trim() || '(sans note)'}`);
          }
        }
      }
    }
    if (plans.length) {
      L.push('', `PLANS (${plans.length})`);
      for (const pl of plans) {
        const nums = (pl.reperes || []).map((r) => num.get(r.photoId)).filter(Boolean).sort((a, b) => a - b);
        L.push(`- ${pl.nom}${(pl.annotations || []).length ? ' (annoté)' : ''} : ${nums.length ? (nums.length > 1 ? 'photos ' : 'photo ') + nums.join(', ') : 'aucune photo située'}`);
      }
    }
    return L.join('\n');
  }

  /* ================================================================ Mail */
  const DOCS = [
    { id: 'plans', l: 'les plans des locaux (PDF ou DWG)', auto: () => !nbPlansVisite },
    { id: 'permis', l: 'la date du permis de construire (ou à défaut l\'année de construction)', auto: (f) => !f.annee && (!f.periode || f.periode === 'inconnue') },
    { id: 'dta', l: 'le Dossier Technique Amiante (DTA) et les rapports de repérage amiante existants', auto: (f) => f.periode !== 'apres1997' },
    { id: 'crep', l: 'le constat de risque d\'exposition au plomb (CREP) existant', auto: (f) => f.periode === 'avant1949' },
    { id: 'diags', l: 'les rapports de diagnostics antérieurs (DPE, gaz, électricité, termites…)', auto: () => true },
    { id: 'lots', l: 'la liste des lots ou logements avec leurs surfaces', auto: (f) => (f.lots || 0) > 1 },
    { id: 'copro', l: 'le règlement de copropriété et l\'état descriptif de division', auto: (f) => f.regime === 'Copropriété' },
    { id: 'travaux', l: 'le programme ou le descriptif des travaux envisagés', auto: (f, d) => RP.remarques(d).some((t) => /^travaux/i.test(t.libelle)) },
    { id: 'energie', l: 'les factures d\'énergie ou les caractéristiques du chauffage', auto: () => false },
    { id: 'acces', l: 'les coordonnées du contact sur site et les modalités d\'accès (clés, badges, horaires)', auto: (f) => !f.contactTel },
    { id: 'facturation', l: 'vos informations de facturation : raison sociale, SIRET, n° de TVA intracommunautaire et, le cas échéant, les références attendues pour la facturation électronique (code service, n° d\'engagement)', auto: () => true },
  ];
  const majuscule = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function etatDocs() {
    const d = RP.etat.dossier;
    d.docs ||= { forces: {}, ajouts: [] };
    d.docs.forces ||= {};
    d.docs.ajouts ||= [];
    const f = d.fiche || {};
    return [
      ...DOCS.map((x) => ({ ...x, coche: d.docs.forces[x.id] ?? x.auto(f, d) })),
      ...d.docs.ajouts.map((a) => ({ id: a.id, l: a.l, coche: d.docs.forces[a.id] ?? true, perso: true })),
    ];
  }
  function rendreDocs() {
    const d = RP.etat.dossier;
    $('#mail-docs').replaceChildren(...etatDocs().map((x) => el('label', { class: 'doc' },
      el('input', {
        type: 'checkbox', checked: x.coche || null,
        onchange: (e) => { d.docs.forces[x.id] = e.target.checked; RP.majDossier(d); regenerer(); },
      }),
      el('span', { text: majuscule(x.l) }),
      x.perso ? el('button', {
        class: 'doc__suppr', type: 'button', 'aria-label': 'Retirer', onclick: (e) => {
          e.preventDefault();
          d.docs.ajouts = d.docs.ajouts.filter((a) => a.id !== x.id);
          RP.majDossier(d);
          rendreDocs();
          regenerer();
        },
      }, '✕') : null)));
  }
  async function genererMail() {
    const { d, f, reg } = await donnees();
    const docs = etatDocs().filter((x) => x.coche);
    const objet = `Visite du ${RP.dateJour(d.dateCreation)} – ${d.nom} : éléments pour l'établissement de notre devis${d.reference ? ` (réf. ${d.reference})` : ''}`;
    const salut = /^(m\.|mme|mlle|monsieur|madame|maître|me|dr|docteur)\b/i.test((f.contactNom || '').trim()) ? `Bonjour ${f.contactNom.trim()},` : 'Bonjour,';
    const lignes = [
      salut, '',
      `Je vous remercie pour votre accueil lors de notre visite du ${RP.dateJour(d.dateCreation)}${d.adresse ? ` (${d.adresse})` : ''}.`, '',
    ];
    if (docs.length) {
      lignes.push('Afin d\'établir notre proposition, pourriez-vous me transmettre les éléments suivants :');
      docs.forEach((x) => lignes.push(`- ${majuscule(x.l)}`));
      lignes.push('', 'Dès réception, je vous adresserai notre devis dans les meilleurs délais.');
    } else {
      lignes.push('Je vous adresserai notre devis dans les meilleurs délais.');
    }
    lignes.push('Je reste à votre disposition pour toute question.', '', 'Cordialement,', '');
    [reg.operateur, reg.fonction, reg.organisme, reg.telephone, reg.email].filter(Boolean).forEach((l) => lignes.push(l));
    return { objet, corps: lignes.join('\n').trim() };
  }
  async function regenerer(force = false) {
    if (corpsModifie && !force) { $('#btn-regenerer')?.removeAttribute('hidden'); majLien(); return; }
    const { objet, corps } = await genererMail();
    $('#mail-objet').value = objet;
    $('#mail-corps').value = corps;
    corpsModifie = false;
    $('#btn-regenerer')?.setAttribute('hidden', '');
    majLien();
  }
  function majLien() {
    const a = ($('#mail-a').value || '').trim().replace(/[^\w.@+\-]/g, '');
    const corps = $('#mail-corps').value.replace(/\r?\n/g, '\r\n');
    $('#lien-mailto').href = `mailto:${a}?subject=${encodeURIComponent($('#mail-objet').value)}&body=${encodeURIComponent(corps)}`;
  }

  /* ================================================================ PDF */
  const MM = 0.3528;
  const COBALT = [18, 64, 224], ENCRE = [11, 16, 32], GRIS = [92, 100, 122], TRAIT = [217, 223, 238], DOUX = [238, 242, 255];
  const rgb = (h) => { const n = parseInt(String(h).slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const octets = async (blob) => new Uint8Array(await blob.arrayBuffer());
  const txt = (s) => String(s ?? '')
    .replace(/[‘’‚ʼ′]/g, '\'').replace(/[“”„]/g, '"')
    .replace(/…/g, '...').replace(/[–—−]/g, '-').replace(/[   ]/g, ' ')
    .replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/€/g, 'EUR').replace(/[▸•]/g, '-')
    .replace(/[^\n\x20-\x7E -ÿ]/g, '');
  const nomFichier = (ext) => {
    const d = RP.etat.dossier;
    const base = (d.reference || d.nom || 'visite').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 50) || 'visite';
    return `${base}_visite_${RP.dateFichier()}.${ext}`;
  };
  const progression = (t) => RP.etat_('#etat-export', t);
  function livrer(blob, nom) {
    RP.telecharger(blob, nom);
    dernierFichier = new File([blob], nom, { type: blob.type });
    $('#btn-partager').hidden = !(navigator.canShare && navigator.canShare({ files: [dernierFichier] }));
  }

  async function genererPdf() {
    const { jsPDF } = window.jspdf;
    const { d, f, photos, num, reg, plans, plansDe } = await donnees();
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const M = 14, LP = 210, HP = 297, BAS = HP - M - 8;
    const police = (style, taille, couleur = ENCRE) => { pdf.setFont('helvetica', style); pdf.setFontSize(taille); pdf.setTextColor(...couleur); };

    progression('Première page…');
    pdf.setFillColor(...COBALT);
    pdf.rect(0, 0, LP, 44, 'F');
    if (reg.logo) {
      try {
        const im = await RP.decoder(reg.logo);
        const { l, h } = RP.dimensions(im);
        if (im.close) im.close();
        const bw = 46, bh = 28, k = Math.min((bw - 6) / l, (bh - 6) / h);
        pdf.setFillColor(255, 255, 255);
        pdf.roundedRect(LP - M - bw, 8, bw, bh, 2, 2, 'F');
        pdf.addImage(await octets(reg.logo), 'PNG', LP - M - bw + (bw - l * k) / 2, 8 + (bh - h * k) / 2, l * k, h * k);
      } catch (e) { /* sans logo */ }
    }
    police('bold', 22, [255, 255, 255]);
    pdf.text('Compte rendu de visite', M, 22);
    if (reg.organisme) { police('normal', 11, [255, 255, 255]); pdf.text(pdf.splitTextToSize(txt(reg.organisme), 120)[0], M, 31); }

    let y = 58;
    const saut = (h) => { if (y + h > BAS) { pdf.addPage('a4', 'portrait'); y = M + 4; } };
    const champ = (label, valeur, grand = false) => {
      if (!valeur) return;
      const taille = grand ? 16 : 11.5;
      police(grand ? 'bold' : 'normal', taille);
      const lignes = pdf.splitTextToSize(txt(valeur), LP - 2 * M);
      saut(8 + lignes.length * taille * MM * 1.2);
      police('bold', 7.5, GRIS);
      pdf.text(label, M, y);
      police(grand ? 'bold' : 'normal', taille);
      pdf.text(lignes, M, y + 6.2);
      y += 6.2 + (lignes.length - 1) * taille * MM * 1.2 + 6.5;
    };
    champ('CLIENT / SITE', d.nom, true);
    champ('ADRESSE', d.adresse);
    champ('DATE DE LA VISITE', RP.dateLongue(d.dateCreation));
    champ('RÉFÉRENCE', d.reference);
    champ('CONTACT SUR PLACE', contactTexte(f));
    champ('VISITE RÉALISÉE PAR', [reg.operateur, reg.fonction].filter(Boolean).join(', '));

    const titre = (t) => { saut(16); y += 6; police('bold', 13, COBALT); pdf.text(t, M, y); y += 4; };
    const sections = sectionsFiche(d);
    if (sections.length) {
      titre('Fiche bâtiment');
      for (const s of sections) {
        if (s.titre && sections.length > 1) {
          saut(12);
          police('bold', 8, COBALT);
          pdf.text(txt(s.titre.toUpperCase()), M + 1, y + 6);
          y += 8;
        }
        for (const [l, v] of s.lignes) {
          police('normal', 10);
          const lv = pdf.splitTextToSize(txt(v), LP - 2 * M - 72);
          const ll = pdf.splitTextToSize(txt(l), 66);
          const h = Math.max(lv.length, ll.length) * 10 * MM * 1.25 + 3.2;
          saut(h);
          police('normal', 9, GRIS);
          pdf.text(ll, M + 1, y + 4.2);
          police('bold', 10);
          pdf.text(lv, M + 72, y + 4.2);
          pdf.setDrawColor(...TRAIT);
          pdf.setLineWidth(0.2);
          pdf.line(M, y + h, LP - M, y + h);
          y += h;
        }
      }
      const p = RP.batiment.PERIODES.find((x) => x.v === f.periode);
      if (p) { saut(8); police('italic', 8.5, GRIS); const lg = pdf.splitTextToSize(txt('Repère réglementaire : ' + p.aide), LP - 2 * M); pdf.text(lg, M, y + 5); y += 4 + lg.length * 4; }
    }
    if ((f.notes || '').trim()) {
      titre('Notes générales');
      police('normal', 10.5);
      for (const l of pdf.splitTextToSize(txt(f.notes.trim()), LP - 2 * M)) {
        saut(5);
        pdf.text(l, M, y + 4);
        y += 10.5 * MM * 1.35;
      }
      y += 3;
    }
    /* Index des photos par pièce */
    if (photos.length) {
      titre(`Photos (${photos.length}) par pièce`);
      police('normal', 10);
      for (const g of parPiece(d, photos)) {
        const lg = pdf.splitTextToSize(txt(`${g.titre} : photos ${g.photos.map((p) => num.get(p.id)).join(', ')}`), LP - 2 * M);
        saut(lg.length * 5);
        pdf.text(lg, M, y + 4);
        y += lg.length * 10 * MM * 1.3 + 1;
      }
      y += 3;
    }
    /* Tous les repères de la visite, dans l'ordre */
    const tousReperes = photos.flatMap((p) => RP.reperesDe(p).map((f) => ({ f, p })));
    if (tousReperes.length) {
      titre(`Repères de la visite (${tousReperes.length})`);
      for (const { f, p } of tousReperes) {
        const piece = RP.pieceDe(d, p);
        police('normal', 9);
        const lt = pdf.splitTextToSize(txt(`Photo ${num.get(p.id)} · ${piece ? piece.libelle : 'sans pièce'}`), 44);
        police('bold', 10);
        const th = RP.themeDe(d, f);
        const ln = pdf.splitTextToSize(txt((th ? th.libelle + ' — ' : '') + ((f.note || '').trim() || '-')), LP - 2 * M - 62);
        const h = Math.max(lt.length, ln.length) * 10 * MM * 1.25 + 3.4;
        saut(h);
        pdf.setFillColor(...rgb(f.couleur || RP.COULEUR_REPERE));
        pdf.circle(M + 3.2, y + 3.6, 3, 'F');
        police('bold', f.n > 99 ? 6.5 : 8, [255, 255, 255]);
        pdf.text(String(f.n), M + 3.2, y + 3.7, { align: 'center', baseline: 'middle' });
        police('normal', 9, GRIS);
        pdf.text(lt, M + 10, y + 4.4);
        police('bold', 10);
        pdf.text(ln, M + 60, y + 4.4);
        pdf.setDrawColor(...TRAIT);
        pdf.setLineWidth(0.2);
        pdf.line(M, y + h, LP - M, y + h);
        y += h;
      }
    }

    /* Plans : une page paysage chacun, photos situées en carrés numérotés */
    if ($('#pdf-plans').checked) {
      for (const pl of plans) {
        progression(`Plan « ${pl.nom} »…`);
        pdf.addPage('a4', 'landscape');
        const L2 = 297, H2 = 210;
        police('bold', 13, COBALT);
        pdf.text(txt('Plan : ' + pl.nom), M, M + 4);
        const source = pl.apercu || pl.image;
        const im = await RP.decoder(source);
        const { l, h } = RP.dimensions(im);
        if (im.close) im.close();
        const haut = 22, dispoL = L2 - 2 * M, dispoH = H2 - haut - 22;
        const k = Math.min(dispoL / l, dispoH / h);
        const iw = l * k, ih = h * k, ix = (L2 - iw) / 2;
        pdf.addImage(await octets(source), 'JPEG', ix, haut, iw, ih, undefined, 'FAST');
        pdf.setDrawColor(...TRAIT);
        pdf.setLineWidth(0.2);
        pdf.rect(ix, haut, iw, ih);
        const utilisees = new Set();
        const parId = new Map(photos.map((p) => [p.id, p]));
        for (const r of pl.reperes || []) {
          const p = parId.get(r.photoId);
          if (!p) continue;
          const n = num.get(p.id);
          const t = RP.remarques(d).find((x) => (p.tags || []).includes(x.id));
          utilisees.add(t ? t.id : '');
          const c = 7, cx = ix + r.x * iw, cy = haut + r.y * ih;
          pdf.setFillColor(...rgb(RP.couleurPhoto(d, p)));
          pdf.setDrawColor(255, 255, 255);
          pdf.setLineWidth(0.6);
          pdf.roundedRect(cx - c / 2, cy - c / 2, c, c, 1.1, 1.1, 'FD');
          police('bold', n > 99 ? 8 : 10, [255, 255, 255]);
          pdf.text(String(n), cx, cy + 0.1, { align: 'center', baseline: 'middle' });
        }
        /* Légende : couleurs utilisées sur ce plan */
        let lx = M;
        const ly = H2 - 15.5;
        police('italic', 8, GRIS);
        const aide = (pl.reperes || []).length ? 'Carré = numéro de la photo.' : 'Aucune photo située sur ce plan.';
        pdf.text(aide, lx, ly);
        lx += pdf.getTextWidth(aide) + 6;
        police('normal', 8.5);
        const items = [...RP.remarques(d).filter((t) => utilisees.has(t.id)).map((t) => [RP.couleurRemarque(d, t.id), t.libelle]),
          ...(utilisees.has('') ? [[RP.GRIS, 'Sans remarque']] : [])];
        for (const [coul, lib] of items) {
          const lt = pdf.getTextWidth(txt(lib));
          if (lx + lt + 8 > L2 - M) break;
          pdf.setFillColor(...rgb(coul));
          pdf.rect(lx, ly - 2.9, 3.4, 3.4, 'F');
          pdf.text(txt(lib), lx + 5, ly);
          lx += lt + 10;
        }
      }
    }

    /* Photos : deux par page */
    if ($('#pdf-photos').checked) {
      const blocH = (HP - 2 * M - 8) / 2;
      for (let i = 0; i < photos.length; i++) {
        const p = photos[i];
        const n = num.get(p.id);
        progression(`Photo ${i + 1} / ${photos.length}…`);
        if (i % 2 === 0) pdf.addPage('a4', 'portrait');
        const y0 = M + (i % 2) * (blocH + 4);
        const piece = RP.pieceDe(d, p);
        pdf.setFillColor(...rgb(RP.couleurPhoto(d, p)));
        pdf.circle(M + 4.5, y0 + 4.5, 4.5, 'F');
        police('bold', n > 99 ? 8 : 10, [255, 255, 255]);
        pdf.text(String(n), M + 4.5, y0 + 4.6, { align: 'center', baseline: 'middle' });
        police('bold', 12.5);
        pdf.text(txt(`Photo n°${n}${piece ? ' · ' + piece.libelle : ''}`), M + 12, y0 + 6);

        const source = p.apercu || p.image;
        const im = await RP.decoder(source);
        const { l, h } = RP.dimensions(im);
        if (im.close) im.close();
        const boiteL = 106, boiteH = blocH - 13;
        const k = Math.min(boiteL / l, boiteH / h);
        const iw = l * k, ih = h * k;
        pdf.addImage(await octets(source), 'JPEG', M, y0 + 11, iw, ih, undefined, 'FAST');
        pdf.setDrawColor(...TRAIT);
        pdf.setLineWidth(0.2);
        pdf.rect(M, y0 + 11, iw, ih);

        const xi = M + boiteL + 6, li = LP - M - xi, ymax = y0 + blocH;
        let yi = y0 + 15;
        const lh = 9.5 * MM * 1.3;
        const rubrique = (t) => { police('bold', 7.5, GRIS); pdf.text(t, xi, yi); yi += 4.6; };
        const rem = RP.tagsDe(d, p, 'remarque');
        if (rem.length) {
          rubrique('REMARQUES');
          for (const t of rem) {
            police('normal', 9.5);
            const lg = pdf.splitTextToSize(txt(t.libelle), li - 4);
            pdf.setFillColor(...rgb(RP.couleurRemarque(d, t.id)));
            pdf.circle(xi + 1.3, yi - 1.1, 1.3, 'F');
            pdf.text(lg, xi + 4, yi);
            yi += lg.length * lh;
          }
          yi += 2.5;
        }
        const surPlans = (plansDe.get(p.id) || []).map((nom) => 'Plan : ' + nom);
        if (surPlans.length || gpsDe(p)) {
          rubrique('SITUATION');
          police('normal', 9.5);
          for (const s of surPlans) {
            const lg = pdf.splitTextToSize(txt(s), li);
            pdf.text(lg, xi, yi);
            yi += lg.length * lh;
          }
          if (gpsDe(p)) {
            /* Coordonnées cliquables : ouvrent la carte à l'emplacement de la photo */
            const t = 'GPS : ' + gpsDe(p);
            pdf.setTextColor(...COBALT);
            pdf.text(t, xi, yi);
            pdf.link(xi, yi - 3.4, pdf.getTextWidth(t), 4.4, { url: RP.lienCarte(p.gps) });
            yi += lh;
          }
          yi += 2.5;
        }
        const reperes = RP.reperesDe(p);
        if (reperes.length) {
          rubrique('REPÈRES');
          for (const f of reperes) {
            if (yi > ymax - 2) break;
            const th = RP.themeDe(d, f);
            const lg = pdf.splitTextToSize(txt((th ? th.libelle + ' — ' : '') + ((f.note || '').trim() || '-')), li - 6);
            pdf.setFillColor(...rgb(f.couleur || RP.COULEUR_REPERE));
            pdf.circle(xi + 2.1, yi - 1.2, 2.1, 'F');
            police('bold', 7, [255, 255, 255]);
            pdf.text(String(f.n), xi + 2.1, yi - 1.1, { align: 'center', baseline: 'middle' });
            police('normal', 9.5);
            pdf.text(lg, xi + 6, yi);
            yi += lg.length * lh + 0.8;
          }
          yi += 2;
        }
        const note = (p.observation || '').trim();
        if (note) {
          rubrique('NOTE');
          police('normal', 9.5);
          const lg = pdf.splitTextToSize(txt(note), li);
          const place = Math.max(0, Math.floor((ymax - yi) / lh));
          pdf.text(lg.slice(0, place), xi, yi);
          /* La suite de la note passe sous la photo, sur toute la largeur */
          let reste = lg.slice(place).join(' ');
          if (reste) {
            const yb = y0 + 11 + ih + 5;
            let lb = pdf.splitTextToSize(reste, LP - 2 * M);
            const placeB = Math.floor((ymax - yb) / lh);
            if (lb.length > placeB) { lb = lb.slice(0, Math.max(0, placeB - 1)); lb.push('[note complète dans le résumé]'); }
            if (placeB > 0) pdf.text(lb, M, yb + 2);
          }
        }
        if (i % 2 === 0 && i + 1 < photos.length) {
          pdf.setDrawColor(...TRAIT);
          pdf.line(M, y0 + blocH + 2, LP - M, y0 + blocH + 2);
        }
      }
    }

    const total = pdf.getNumberOfPages();
    for (let i = 1; i <= total; i++) {
      pdf.setPage(i);
      const lp = pdf.internal.pageSize.getWidth(), hp = pdf.internal.pageSize.getHeight();
      pdf.setDrawColor(...TRAIT);
      pdf.setLineWidth(0.2);
      pdf.line(M, hp - 10, lp - M, hp - 10);
      police('normal', 7.5, GRIS);
      pdf.text(txt(`${d.nom} · visite du ${RP.dateCourte(d.dateCreation)}`).slice(0, 110), M, hp - 6);
      pdf.text(`Page ${i} / ${total}`, lp - M, hp - 6, { align: 'right' });
    }
    livrer(pdf.output('blob'), nomFichier('pdf'));
    progression(`Compte rendu généré : ${RP.pluriel(total, 'page')}.`);
  }

  /* ================================================================ ZIP */
  async function genererZip() {
    const { d, photos, num, plans } = await donnees();
    const zip = new JSZip();
    const contenu = {
      format: 'photo-report', versionFormat: 2, application: 'Visite express', versionApplication: RP.VERSION,
      dossier: {
        id: d.id, nom: d.nom, reference: d.reference, adresse: d.adresse, gps: d.gps || null, tags: d.tags || [],
        fiche: d.fiche || {}, lignes: d.lignes || null, docs: d.docs || null, dateCreation: d.dateCreation, dateModification: d.dateModification,
      },
      photos: [], plans: [], exporteLe: new Date().toISOString(),
    };
    photos.forEach((p, i) => {
      progression(`Archive : photo ${i + 1} / ${photos.length}…`);
      const n = num.get(p.id);
      const base = `photo-${String(n).padStart(3, '0')}`;
      zip.file(`photos-optimisees/${base}.jpg`, p.image);
      let fichierAnnote = null;
      if (p.apercu) { fichierAnnote = `photos-annotees/${base}-annotee.jpg`; zip.file(fichierAnnote, p.apercu); }
      contenu.photos.push({
        id: p.id, numero: n, fichier: `photos-optimisees/${base}.jpg`, fichierAnnote, tags: p.tags || [],
        observation: p.observation || '', aAnnoter: Boolean(p.aAnnoter), exterieure: Boolean(p.exterieure), gps: p.gps || null,
        annotations: p.annotations || [], dateCreation: p.dateCreation,
      });
    });
    /* Plans : « fichier » = plan tel qu'il s'affiche (annotations comprises) ;
       l'original et les annotations modifiables sont gardés à part */
    plans.forEach((pl, i) => {
      const base = `plans/plan-${String(i + 1).padStart(2, '0')}`;
      zip.file(`${base}.jpg`, pl.apercu || pl.image);
      let fichierOriginal = null;
      if (pl.apercu) { fichierOriginal = `${base}-original.jpg`; zip.file(fichierOriginal, pl.image); }
      contenu.plans.push({
        id: pl.id, nom: pl.nom, fichier: `${base}.jpg`, fichierOriginal, annotations: pl.annotations || [], geo: pl.geo || null,
        dateCreation: pl.dateCreation, reperes: (pl.reperes || []).filter((r) => num.has(r.photoId))
          .map((r) => ({ id: r.id, photoId: r.photoId, numeroPhoto: num.get(r.photoId), x: r.x, y: r.y })),
      });
    });
    zip.file('donnees.json', JSON.stringify(contenu, null, 2), { compression: 'DEFLATE' });
    zip.file('resume.txt', await resume(), { compression: 'DEFLATE' });
    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE', mimeType: 'application/zip' },
      (m) => progression(`Création de l'archive… ${Math.round(m.percent)} %`));
    livrer(blob, nomFichier('zip'));
    progression(`Sauvegarde créée : ${RP.pluriel(photos.length, 'photo')}${plans.length ? ', ' + RP.pluriel(plans.length, 'plan') : ''}. Elle se restaure depuis l'accueil.`);
  }

  /* ================================================================ Restauration */
  const nombre = (v) => typeof v === 'number' && Number.isFinite(v);
  const gpsValide = (g) => (g && nombre(Number(g.latitude)) && nombre(Number(g.longitude)) && Math.abs(g.latitude) <= 90 && Math.abs(g.longitude) <= 180
    ? { latitude: Number(g.latitude), longitude: Number(g.longitude), precision: nombre(g.precision) ? g.precision : null } : null);
  function formeValide(f) {
    if (!f || typeof f !== 'object' || typeof f.couleur !== 'string') return false;
    if (f.type === 'trace') return Array.isArray(f.points) && f.points.length > 0 && f.points.every((p) => nombre(p?.x) && nombre(p?.y));
    if (f.type === 'texte') return nombre(f.x) && nombre(f.y) && nombre(f.taille) && typeof f.texte === 'string';
    if (f.type === 'repere') return nombre(f.x) && nombre(f.y) && nombre(f.taille);
    if (['fleche', 'rectangle', 'ellipse'].includes(f.type)) return ['x1', 'y1', 'x2', 'y2'].every((k) => nombre(f[k]));
    return false;
  }
  function ficheValide(f) {
    const sortie = {};
    if (!f || typeof f !== 'object') return sortie;
    for (const [k, v] of Object.entries(f)) {
      if (typeof v === 'string') sortie[k] = v.slice(0, 5000);
      else if (nombre(v)) sortie[k] = v;
      else if (Array.isArray(v)) sortie[k] = v.filter((x) => typeof x === 'string').slice(0, 30);
    }
    return sortie;
  }
  function lignesValides(lignes) {
    if (!Array.isArray(lignes)) return undefined;
    const ok = lignes.filter((l) => l && typeof l.id === 'string' && typeof l.libelle === 'string' && RP.batiment.TYPES[l.type])
      .map((l) => ({
        id: l.id.slice(0, 40), type: l.type, libelle: l.libelle.slice(0, 80),
        ...(Array.isArray(l.options) ? { options: l.options.filter((o) => typeof o === 'string').slice(0, 30) } : {}),
        ...(['min', 'pas', 'depart'].reduce((o, k) => (nombre(l[k]) ? { ...o, [k]: l[k] } : o), {})),
        ...(typeof l.aide === 'string' ? { aide: l.aide.slice(0, 80) } : {}),
        ...(l.saisie === 'tel' || l.saisie === 'email' ? { saisie: l.saisie } : {}),
      }));
    return ok.length ? ok : undefined;
  }
  const jpeg = async (entree) => new Blob([await entree.async('arraybuffer')], { type: 'image/jpeg' });

  async function restaurer(fichier) {
    const etat = (t) => RP.etat_('#etat-restauration', t);
    $('#btn-restaurer').disabled = true;
    etat('Lecture de la sauvegarde…');
    let dossier = null;
    try {
      const zip = await JSZip.loadAsync(fichier);
      const fj = zip.file('donnees.json');
      if (!fj) throw new Error('fichier donnees.json absent');
      const data = JSON.parse(await fj.async('string'));
      if ((data.format && data.format !== 'photo-report') || (data.versionFormat || 1) > 2 || !data.dossier) throw new Error('format non reconnu');
      const src = data.dossier;
      const tags = (Array.isArray(src.tags) ? src.tags : [])
        .filter((t) => t && t.libelle && (t.type === 'localisation' || t.type === 'remarque'))
        .map((t) => ({ id: String(t.id || RP.uid()), libelle: String(t.libelle).slice(0, 60), type: t.type }));
      const noms = new Set((await RP.db.tout('dossiers')).map((x) => x.nom));
      let nom = String(src.nom || 'Visite restaurée');
      if (noms.has(nom)) nom += ' (restaurée)';
      const docs = src.docs && typeof src.docs === 'object' ? {
        forces: Object.fromEntries(Object.entries(src.docs.forces || {}).filter(([, v]) => typeof v === 'boolean')),
        ajouts: (Array.isArray(src.docs.ajouts) ? src.docs.ajouts : []).filter((a) => a && typeof a.l === 'string').map((a) => ({ id: String(a.id || RP.uid()), l: a.l.slice(0, 200) })),
      } : undefined;
      dossier = {
        id: RP.uid(), nom, reference: String(src.reference || ''), adresse: String(src.adresse || ''), gps: gpsValide(src.gps),
        tags, fiche: ficheValide(src.fiche), lignes: lignesValides(src.lignes), docs, pieceCourante: null,
        dateCreation: nombre(src.dateCreation) ? src.dateCreation : Date.now(), dateModification: Date.now(),
      };
      await RP.db.ecrire('dossiers', dossier);
      const metas = (Array.isArray(data.photos) ? data.photos : []).slice()
        .sort((a, b) => (a.numero ?? 0) - (b.numero ?? 0) || (a.dateCreation ?? 0) - (b.dateCreation ?? 0));
      let precedent = 0, nb = 0;
      const correspondance = new Map();   // ancien id de photo → nouvel id (repères des plans)
      for (let i = 0; i < metas.length; i++) {
        const m = metas[i];
        etat(`Restauration : photo ${i + 1} / ${metas.length}…`);
        const entree = m.fichier && zip.file(m.fichier);
        if (!entree) continue;
        const image = await jpeg(entree);
        const ea = m.fichierAnnote && zip.file(m.fichierAnnote);
        const apercu = ea ? await jpeg(ea) : null;
        const visuel = await RP.decoder(apercu || image);
        const vignette = await RP.versJpeg(visuel, 360, 0.72);
        if (visuel.close) visuel.close();
        precedent = Math.max(nombre(m.dateCreation) ? m.dateCreation : 0, precedent + 1);
        const id = RP.uid();
        if (m.id != null) correspondance.set(String(m.id), id);
        await RP.db.ecrire('photos', {
          id, dossierId: dossier.id, image, vignette, apercu,
          annotations: (Array.isArray(m.annotations) ? m.annotations : []).filter(formeValide),
          tags: (Array.isArray(m.tags) ? m.tags.map(String) : []).filter((id) => tags.some((t) => t.id === id)),
          observation: String(m.observation || ''), aAnnoter: Boolean(m.aAnnoter), exterieure: Boolean(m.exterieure),
          gps: gpsValide(m.gps), dateCreation: precedent,
        });
        nb++;
      }
      const plans = Array.isArray(data.plans) ? data.plans : [];
      let nbPlans = 0;
      for (let i = 0; i < plans.length; i++) {
        const m = plans[i];
        etat(`Restauration : plan ${i + 1} / ${plans.length}…`);
        const entree = m.fichier && zip.file(m.fichier);
        if (!entree) continue;
        const affiche = await jpeg(entree);
        const eo = m.fichierOriginal && zip.file(m.fichierOriginal);
        const image = eo ? await jpeg(eo) : affiche;
        const visuel = await RP.decoder(affiche);
        const vignette = await RP.versJpeg(visuel, 480, 0.75);
        if (visuel.close) visuel.close();
        const annotations = eo ? (Array.isArray(m.annotations) ? m.annotations : []).filter(formeValide) : [];
        const g = m.geo;
        await RP.db.ecrire('plans', {
          id: RP.uid(), dossierId: dossier.id, nom: String(m.nom || `Plan ${i + 1}`).slice(0, 80), image, vignette,
          apercu: annotations.length ? affiche : null, annotations,
          geo: g && ['z', 'ox', 'oy', 'l', 'h'].every((k) => nombre(g[k])) && g.l > 0 && g.h > 0 ? { z: g.z, ox: g.ox, oy: g.oy, l: g.l, h: g.h } : null,
          dateCreation: nombre(m.dateCreation) ? m.dateCreation : Date.now() + i,
          reperes: (Array.isArray(m.reperes) ? m.reperes : [])
            .filter((r) => r && correspondance.has(String(r.photoId)) && nombre(r.x) && nombre(r.y))
            .map((r) => ({ id: RP.uid(), x: Math.min(1, Math.max(0, r.x)), y: Math.min(1, Math.max(0, r.y)), photoId: correspondance.get(String(r.photoId)) })),
        });
        nbPlans++;
      }
      await RP.renumeroterReperes(dossier.id);
      etat(`« ${dossier.nom} » restaurée : ${RP.pluriel(nb, 'photo')}${nbPlans ? ', ' + RP.pluriel(nbPlans, 'plan') : ''}.`);
    } catch (e) {
      if (dossier) await RP.db.supprimerDossier(dossier.id).catch(() => {});
      etat('Restauration impossible : ' + (e.message || 'archive illisible') + '.');
    } finally {
      $('#btn-restaurer').disabled = false;
      RP.visites.afficher();
      RP.majStockage();
    }
  }

  /* ================================================================ Écran */
  function onglet(nom) {
    RP.$$('#e-cloture [data-onglet]').forEach((b) => b.classList.toggle('segment__btn--actif', b.dataset.onglet === nom));
    ['resume', 'mail', 'pdf'].forEach((o) => { $('#onglet-' + o).hidden = o !== nom; });
    if (nom === 'mail') { rendreDocs(); regenerer(); }
  }
  async function ouvrir() {
    const { d, f, photos, plans } = await donnees();
    nbPlansVisite = plans.length;
    $('#bloc-pdf-plans').hidden = !plans.length;
    $('#cloture-sous-titre').textContent = d.nom;
    $('#resume-texte').value = await resume();
    $('#mail-a').value = f.contactEmail || '';
    corpsModifie = false;
    dernierFichier = null;
    $('#btn-partager').hidden = true;
    progression('');
    const aAnnoter = photos.filter((p) => p.aAnnoter).length;
    RP.etat_('#pdf-alerte', aAnnoter ? `⚑ ${RP.pluriel(aAnnoter, 'photo')} encore marquée(s) « à annoter » : annotez-les avant d'envoyer le compte rendu si besoin.` : '');
    onglet('resume');
    RP.nav.aller('e-cloture');
  }

  function init() {
    RP.$$('#e-cloture [data-onglet]').forEach((b) => b.addEventListener('click', () => onglet(b.dataset.onglet)));
    $('#btn-copier-resume').addEventListener('click', async () => {
      RP.toast(await RP.copier($('#resume-texte').value) ? 'Résumé copié' : 'Copie impossible : sélectionnez le texte à la main.');
    });
    $('#btn-partager-resume').addEventListener('click', () => {
      const texte = $('#resume-texte').value;
      if (navigator.share) navigator.share({ title: RP.etat.dossier.nom, text: texte }).catch(() => {});
      else RP.copier(texte).then((ok) => RP.toast(ok ? 'Partage indisponible ici : résumé copié' : 'Partage indisponible.'));
    });
    $('#form-doc').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('#f-doc').value.trim();
      if (!v) return;
      const d = RP.etat.dossier;
      etatDocs();
      d.docs.ajouts.push({ id: RP.uid(), l: v.charAt(0).toLowerCase() + v.slice(1) });
      $('#f-doc').value = '';
      RP.majDossier(d);
      rendreDocs();
      regenerer();
    });
    $('#mail-corps').addEventListener('input', () => { corpsModifie = true; majLien(); });
    $('#mail-objet').addEventListener('input', majLien);
    $('#mail-a').addEventListener('input', majLien);
    $('#mail-a').addEventListener('change', () => {
      const d = RP.etat.dossier;
      d.fiche.contactEmail = $('#mail-a').value.trim() || undefined;
      RP.majDossier(d);
    });
    const regen = el('button', { id: 'btn-regenerer', class: 'lien', type: 'button', hidden: true, onclick: () => regenerer(true) }, '↻ Régénérer le message (vos modifications seront remplacées)');
    $('#mail-corps').closest('.champ').after(regen);
    $('#btn-copier-mail').addEventListener('click', async () => {
      const ok = await RP.copier($('#mail-corps').value);
      RP.toast(ok ? 'Message copié — l\'objet est à copier à part si besoin' : 'Copie impossible : sélectionnez le texte à la main.', 3200);
    });
    $('#btn-export-pdf').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { await genererPdf(); } catch (err) { console.error(err); progression('Erreur pendant la génération du PDF.'); } finally { e.target.disabled = false; }
    });
    $('#btn-export-zip').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { await genererZip(); } catch (err) { console.error(err); progression('Erreur pendant la création de l\'archive.'); } finally { e.target.disabled = false; }
    });
    $('#btn-partager').addEventListener('click', () => {
      if (dernierFichier) navigator.share({ files: [dernierFichier], title: dernierFichier.name }).catch(() => {});
    });
    $('#btn-restaurer').addEventListener('click', () => $('#in-restaurer').click());
    $('#in-restaurer').addEventListener('change', (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f) restaurer(f);
    });
  }

  RP.cloture = { init, ouvrir, resume };
})();
