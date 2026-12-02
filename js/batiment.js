/* ======================================================================
   batiment.js — fiche bâtiment, remplie en touchant plutôt qu'en tapant :
   choix uniques ou multiples, compteurs +/−, quelques champs texte.
   Tout est enregistré au fil de l'eau dans dossier.fiche.
   ====================================================================== */
'use strict';
(() => {
  const { $, el } = RP;
  const SCHEMA = [
    { titre: 'Le bien' },
    { cle: 'type', libelle: 'Type de bien', type: 'choix', options: ['Maison', 'Appartement', 'Immeuble d\'habitation', 'Bureaux', 'Commerce', 'Local d\'activité / entrepôt', 'ERP', 'Établissement scolaire', 'Autre'] },
    { cle: 'regime', libelle: 'Propriété', type: 'choix', options: ['Copropriété', 'Monopropriété', 'Bailleur social', 'Collectivité'] },
    { cle: 'occupation', libelle: 'Occupation', type: 'choix', options: ['Occupé', 'Vacant', 'Partiellement occupé'] },
    { cle: 'construction', libelle: 'Construction (date du permis de construire)', type: 'annee' },
    { titre: 'Dimensions' },
    { cle: 'batiments', libelle: 'Bâtiments', type: 'nombre', min: 1 },
    { cle: 'niveaux', libelle: 'Étages au-dessus du rez-de-chaussée (R+…)', type: 'nombre', min: 0 },
    { cle: 'lots', libelle: 'Logements / lots', type: 'nombre', min: 1 },
    { cle: 'surface', libelle: 'Surface approximative (m²)', type: 'nombre', min: 0, pas: 10, depart: 50 },
    { cle: 'sousSol', libelle: 'Sous-sol', type: 'choix', options: ['Aucun', 'Caves', 'Parking', 'Caves et parking'] },
    { cle: 'combles', libelle: 'Combles', type: 'choix', options: ['Aucun', 'Perdus', 'Aménagés'] },
    { titre: 'Énergie' },
    { cle: 'chauffage', libelle: 'Chauffage', type: 'choix', options: ['Individuel', 'Collectif', 'Mixte', 'Aucun'] },
    { cle: 'energie', libelle: 'Énergie', type: 'multi', options: ['Gaz', 'Électricité', 'Fioul', 'Réseau de chaleur', 'Bois', 'Pompe à chaleur'] },
    { titre: 'Contact sur place' },
    { cle: 'contactNom', libelle: 'Nom', type: 'texte', aide: 'Ex. : Mme Durand' },
    { cle: 'contactFonction', libelle: 'Fonction', type: 'texte', aide: 'Ex. : gestionnaire, gardien…' },
    { cle: 'contactTel', libelle: 'Téléphone', type: 'tel' },
    { cle: 'contactEmail', libelle: 'E-mail', type: 'email' },
    { titre: 'Notes générales' },
    { cle: 'notes', libelle: 'Notes générales', type: 'note' },
  ];
  const CHAMPS = SCHEMA.filter((c) => c.cle);
  const PERIODES = [
    { v: 'avant1949', l: 'Avant 1949', aide: 'Avant 1949 : plomb (CREP) et amiante concernés.' },
    { v: '1949-1997', l: '1949 – juin 1997', aide: 'Permis avant le 1er juillet 1997 : amiante concerné.' },
    { v: 'apres1997', l: 'Après juillet 1997', aide: 'Permis après le 1er juillet 1997 : amiante en principe non concerné (à confirmer selon la mission).' },
    { v: 'inconnue', l: 'Inconnue', aide: 'Date inconnue : à demander au client (permis de construire).' },
  ];

  const rempli = (f, c) => {
    const v = c.type === 'annee' ? (f.annee || f.periode) : f[c.cle];
    return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== '';
  };
  function progression(d) {
    const f = d.fiche || {};
    return { fait: CHAMPS.filter((c) => rempli(f, c)).length, total: CHAMPS.length };
  }

  let minuteur = null;
  function sauver(differe = false) {
    clearTimeout(minuteur);
    const go = () => { RP.majDossier(RP.etat.dossier); majSousTitre(); };
    if (differe) minuteur = setTimeout(go, 500); else go();
  }
  function majSousTitre() {
    const { fait, total } = progression(RP.etat.dossier);
    $('#batiment-sous-titre').textContent = `${fait} / ${total} renseignés`;
  }

  /* ---- Construction des champs ---- */
  function champ(c) {
    const f = RP.etat.dossier.fiche;
    const ligne = el('div', { class: 'champ-fiche' }, el('span', { class: 'champ-fiche__libelle', text: c.libelle }));
    const remplacer = () => ligne.replaceWith(champ(c));

    if (c.type === 'choix' || c.type === 'multi') {
      const multi = c.type === 'multi';
      const valeur = multi ? (f[c.cle] || []) : f[c.cle];
      ligne.append(el('div', { class: 'puces' }, c.options.map((o) => {
        const actif = multi ? valeur.includes(o) : valeur === o;
        return el('button', {
          class: 'puce', type: 'button', 'aria-pressed': String(actif),
          onclick: () => {
            if (multi) f[c.cle] = actif ? valeur.filter((x) => x !== o) : [...valeur, o];
            else f[c.cle] = actif ? undefined : o;
            sauver();
            remplacer();
          },
        }, o);
      })));
    } else if (c.type === 'nombre') {
      const min = c.min ?? 0, pas = c.pas || 1;
      const entree = el('input', { type: 'text', inputmode: 'numeric', class: 'compteur__valeur', value: f[c.cle] ?? '', 'aria-label': c.libelle, placeholder: '—' });
      const fixer = (v) => {
        f[c.cle] = v === '' || v == null || Number.isNaN(v) ? undefined : Math.max(min, v);
        entree.value = f[c.cle] ?? '';
        sauver();
      };
      entree.addEventListener('change', () => fixer(entree.value.trim() === '' ? '' : Math.round(Number(entree.value.replace(',', '.')))));
      ligne.append(el('div', { class: 'compteur' },
        el('button', { class: 'compteur__btn', type: 'button', 'aria-label': 'Moins', onclick: () => { const v = f[c.cle]; fixer(v == null ? undefined : v - pas < min ? undefined : v - pas); } }, '−'),
        entree,
        el('button', { class: 'compteur__btn', type: 'button', 'aria-label': 'Plus', onclick: () => fixer(f[c.cle] == null ? (c.depart ?? min) : f[c.cle] + pas) }, '+')));
    } else if (c.type === 'annee') {
      const aide = el('p', { class: 'champ-fiche__aide' });
      const majAide = () => {
        const p = PERIODES.find((x) => x.v === f.periode);
        aide.textContent = Number(f.annee) === 1997 && !f.periode ? '1997 : vérifiez si le permis est antérieur au 1er juillet.' : p ? 'Repère : ' + p.aide : '';
        aide.hidden = !aide.textContent;
      };
      const entree = el('input', { type: 'text', inputmode: 'numeric', maxlength: '4', class: 'champ-annee', placeholder: 'Année', value: f.annee || '', 'aria-label': 'Année du permis de construire' });
      entree.addEventListener('input', () => {
        const a = entree.value.replace(/\D/g, '').slice(0, 4);
        entree.value = a;
        if (a.length !== 4 && a.length !== 0) return;
        f.annee = a || undefined;
        const n = Number(a);
        if (a) f.periode = n < 1949 ? 'avant1949' : n < 1997 ? '1949-1997' : n > 1997 ? 'apres1997' : undefined;
        sauver(true);
        ligne.querySelectorAll('[data-periode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.periode === f.periode)));
        majAide();
      });
      ligne.append(el('div', { class: 'ligne-annee' }, entree,
        el('div', { class: 'puces' }, PERIODES.map((p) => el('button', {
          class: 'puce', type: 'button', 'data-periode': p.v, 'aria-pressed': String(f.periode === p.v),
          onclick: () => { f.periode = f.periode === p.v ? undefined : p.v; sauver(); remplacer(); },
        }, p.l)))), aide);
      majAide();
    } else if (c.type === 'note') {
      const zone = el('textarea', { rows: '5', placeholder: 'Dictez ou tapez : contexte, attentes du client, contraintes…' });
      zone.value = f.notes || '';
      zone.addEventListener('input', () => { f.notes = zone.value; sauver(true); });
      const etat = el('p', { class: 'etat etat--petit', hidden: true });
      const micro = el('button', { class: 'micro', type: 'button', 'aria-label': 'Dicter', title: 'Dicter' }, '🎤');
      micro.addEventListener('click', () => {
        if (RP.dictee.active) { RP.dictee.arreter(); return; }
        let base = zone.value;
        const ok = RP.dictee.demarrer({
          surFinal: (t) => { base = RP.dictee.ajouter(base, t); zone.value = base; f.notes = base; sauver(true); },
          surProvisoire: (t) => { etat.hidden = false; etat.textContent = t ? '… ' + t : 'À l\'écoute…'; },
          surErreur: (code) => { if (code !== 'no-speech') { etat.hidden = false; etat.textContent = RP.dictee.message(code); zone.focus(); } },
          surFin: () => { micro.classList.remove('micro--actif'); if (/^(…|À l'écoute)/.test(etat.textContent)) etat.hidden = true; },
        });
        if (ok) { micro.classList.add('micro--actif'); etat.hidden = false; etat.textContent = 'À l\'écoute… touchez 🎤 pour arrêter.'; }
      });
      ligne.firstChild.replaceWith(el('div', { class: 'bloc__entete' }, el('span', { class: 'champ-fiche__libelle', text: c.libelle }), micro));
      ligne.append(zone, etat);
    } else {
      const entree = el('input', {
        type: 'text', value: f[c.cle] || '', placeholder: c.aide || '', 'aria-label': c.libelle,
        inputmode: c.type === 'tel' ? 'tel' : c.type === 'email' ? 'email' : null,
        autocomplete: 'off',
      });
      entree.addEventListener('input', () => { f[c.cle] = entree.value.trim() || undefined; sauver(true); });
      ligne.append(entree);
    }
    return ligne;
  }

  function ouvrir() {
    const d = RP.etat.dossier;
    d.fiche ||= {};
    $('#form-batiment').replaceChildren(...SCHEMA.map((c) => (c.titre ? el('h2', { class: 'section-fiche', text: c.titre }) : champ(c))));
    majSousTitre();
    RP.nav.aller('e-batiment');
  }

  function init() {
    $('#form-batiment').addEventListener('submit', (e) => e.preventDefault());
    RP.nav.quitter['e-batiment'] = () => { RP.dictee.arreter(); if (minuteur) { clearTimeout(minuteur); RP.majDossier(RP.etat.dossier); } };
  }

  RP.batiment = { init, ouvrir, progression, SCHEMA, PERIODES };
})();
