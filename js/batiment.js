/* ======================================================================
   batiment.js — fiche bâtiment de la visite, remplie en touchant :
   choix uniques ou multiples, compteurs +/−, quelques champs texte.

   Les lignes de la fiche sont propres à chaque visite (dossier.lignes) :
   on peut en ajouter, en retirer, les renommer et les réordonner. La fiche
   d'une visite peut devenir « mon modèle », repris par les visites suivantes.
   Les valeurs sont dans dossier.fiche, rangées par identifiant de ligne.
   ====================================================================== */
'use strict';
(() => {
  const { $, el } = RP;
  const TYPES = {
    choix: 'Choix unique', multi: 'Choix multiples', ouinon: 'Oui / Non', nombre: 'Nombre', texte: 'Texte libre',
    titre: 'Titre de section', annee: 'Date de construction', note: 'Notes générales',
  };
  const MODELE_ORIGINE = [
    { id: 't-bien', type: 'titre', libelle: 'Le bien' },
    { id: 'type', type: 'choix', libelle: 'Type de bien', options: ['Logement individuel', 'Immeuble d\'habitation', 'Bureaux', 'Commerce', 'Local d\'activité / entrepôt', 'Site industriel', 'ERP', 'Enseignement / santé', 'Ouvrage / infrastructure', 'Autre'] },
    { id: 'regime', type: 'choix', libelle: 'Propriété', options: ['Privé', 'Copropriété', 'Bailleur social', 'Collectivité / public', 'Entreprise'] },
    { id: 'occupation', type: 'choix', libelle: 'Occupation', options: ['Occupé', 'Vacant', 'Partiellement occupé'] },
    { id: 'construction', type: 'annee', libelle: 'Construction (date du permis de construire)' },
    { id: 't-dim', type: 'titre', libelle: 'Dimensions' },
    { id: 'batiments', type: 'nombre', libelle: 'Bâtiments', min: 1 },
    { id: 'niveaux', type: 'nombre', libelle: 'Étages au-dessus du rez-de-chaussée (R+…)', min: 0 },
    { id: 'lots', type: 'nombre', libelle: 'Lots / locaux / logements', min: 1 },
    { id: 'surface', type: 'nombre', libelle: 'Surface approximative (m²)', min: 0, pas: 10, depart: 50 },
    { id: 'sousSol', type: 'choix', libelle: 'Sous-sol', options: ['Aucun', 'Caves', 'Parking', 'Locaux techniques'] },
    { id: 't-tech', type: 'titre', libelle: 'Technique' },
    { id: 'chauffage', type: 'choix', libelle: 'Chauffage', options: ['Individuel', 'Collectif', 'Mixte', 'Aucun'] },
    { id: 'energie', type: 'multi', libelle: 'Énergie', options: ['Gaz', 'Électricité', 'Fioul', 'Réseau de chaleur', 'Bois', 'Pompe à chaleur'] },
    { id: 't-contact', type: 'titre', libelle: 'Contact sur place' },
    { id: 'contactNom', type: 'texte', libelle: 'Nom', aide: 'Ex. : Mme Durand' },
    { id: 'contactFonction', type: 'texte', libelle: 'Fonction', aide: 'Ex. : gestionnaire, responsable technique…' },
    { id: 'contactTel', type: 'texte', libelle: 'Téléphone', saisie: 'tel' },
    { id: 'contactEmail', type: 'texte', libelle: 'E-mail', saisie: 'email' },
    { id: 't-notes', type: 'titre', libelle: 'Notes générales' },
    { id: 'notes', type: 'note', libelle: 'Notes générales' },
  ];
  const PERIODES = [
    { v: 'avant1949', l: 'Avant 1949', aide: 'Avant 1949 : plomb (CREP) et amiante concernés.' },
    { v: '1949-1997', l: '1949 – juin 1997', aide: 'Permis avant le 1er juillet 1997 : amiante concerné.' },
    { v: 'apres1997', l: 'Après juillet 1997', aide: 'Permis après le 1er juillet 1997 : amiante en principe non concerné (à confirmer selon la mission).' },
    { v: 'inconnue', l: 'Inconnue', aide: 'Date inconnue : à demander au client (permis de construire).' },
  ];
  const copie = (x) => JSON.parse(JSON.stringify(x));
  let edition = false;

  /* ================================================================ Modèle et lignes */
  async function modele() {
    const m = await RP.db.lire('reglages', 'modele-fiche');
    return copie(m?.lignes?.length ? m.lignes : MODELE_ORIGINE);
  }
  const lignes = (d) => d.lignes || MODELE_ORIGINE;
  const aRemplir = (d) => lignes(d).filter((l) => l.type !== 'titre');
  function rempli(f, l) {
    const v = l.type === 'annee' ? (f.annee || f.periode) : f[l.id];
    return Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== '';
  }
  function progression(d) {
    const f = d.fiche || {};
    const champs = aRemplir(d);
    return { fait: champs.filter((l) => rempli(f, l)).length, total: Math.max(1, champs.length) };
  }
  /* Valeur affichable d'une ligne (résumé, PDF) */
  function valeur(l, f) {
    if (l.type === 'annee') {
      const p = PERIODES.find((x) => x.v === f.periode)?.l;
      return [f.annee, p && (f.annee ? `(${p})` : p)].filter(Boolean).join(' ') || null;
    }
    const v = f[l.id];
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
    if (l.id === 'niveaux') return 'R+' + v;
    if (l.id === 'surface') return `environ ${Number(v).toLocaleString('fr-FR')} m²`;
    return Array.isArray(v) ? v.join(', ') : String(v);
  }

  let minuteur = null;
  function sauver(differe = false) {
    clearTimeout(minuteur);
    const go = () => { minuteur = null; RP.majDossier(RP.etat.dossier); majSousTitre(); };
    if (differe) minuteur = setTimeout(go, 500); else go();
  }
  function majSousTitre() {
    const { fait, total } = progression(RP.etat.dossier);
    $('#batiment-sous-titre').textContent = edition ? 'Modification des lignes' : `${fait} / ${total} renseignés`;
  }

  /* ================================================================ Saisie */
  function champ(l) {
    const f = RP.etat.dossier.fiche;
    const ligne = el('div', { class: 'champ-fiche', 'data-ligne': l.id }, el('span', { class: 'champ-fiche__libelle', text: l.libelle }));
    const remplacer = () => ligne.replaceWith(champ(l));

    if (l.type === 'choix' || l.type === 'multi') {
      const multi = l.type === 'multi';
      const val = multi ? (Array.isArray(f[l.id]) ? f[l.id] : []) : f[l.id];
      ligne.append(el('div', { class: 'puces' }, (l.options || []).map((o) => {
        const actif = multi ? val.includes(o) : val === o;
        return el('button', {
          class: 'puce', type: 'button', 'aria-pressed': String(actif),
          onclick: () => {
            if (multi) f[l.id] = actif ? val.filter((x) => x !== o) : [...val, o];
            else f[l.id] = actif ? undefined : o;
            sauver();
            remplacer();
          },
        }, o);
      })));
    } else if (l.type === 'nombre') {
      const min = l.min ?? 0, pas = l.pas || 1;
      const entree = el('input', { type: 'text', inputmode: 'numeric', class: 'compteur__valeur', value: f[l.id] ?? '', 'aria-label': l.libelle, placeholder: '—' });
      const fixer = (v) => {
        f[l.id] = v === '' || v == null || Number.isNaN(v) ? undefined : Math.max(min, v);
        entree.value = f[l.id] ?? '';
        sauver();
      };
      entree.addEventListener('change', () => fixer(entree.value.trim() === '' ? '' : Math.round(Number(entree.value.replace(',', '.')))));
      ligne.append(el('div', { class: 'compteur' },
        el('button', { class: 'compteur__btn', type: 'button', 'aria-label': 'Moins', onclick: () => { const v = f[l.id]; fixer(v == null ? undefined : v - pas < min ? undefined : v - pas); } }, '−'),
        entree,
        el('button', { class: 'compteur__btn', type: 'button', 'aria-label': 'Plus', onclick: () => fixer(f[l.id] == null ? (l.depart ?? min) : f[l.id] + pas) }, '+')));
    } else if (l.type === 'annee') {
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
    } else if (l.type === 'note') {
      const zone = el('textarea', { rows: '5', placeholder: 'Contexte, attentes du client, contraintes…' });
      zone.value = f[l.id] || '';
      zone.addEventListener('input', () => { f[l.id] = zone.value; sauver(true); });
      const etat = el('p', { class: 'etat etat--petit', hidden: true });
      const micro = el('button', { class: 'micro', type: 'button', 'aria-label': 'Dicter', title: 'Dicter' }, '🎤');
      micro.addEventListener('click', () => {
        if (RP.dictee.active) { RP.dictee.arreter(); return; }
        if (!RP.dictee.auto) {
          etat.hidden = false;
          etat.textContent = 'Touchez 🎤 sur le clavier et parlez.';
          RP.dictee.clavier(zone);
          return;
        }
        let base = zone.value;
        const ok = RP.dictee.demarrer({
          surFinal: (t) => { base = RP.dictee.ajouter(base, t); zone.value = base; f[l.id] = base; sauver(true); },
          surProvisoire: (t) => { zone.value = t ? RP.dictee.ajouter(base, t) : base; etat.hidden = false; etat.textContent = 'À l\'écoute…'; },
          surErreur: (code) => { if (code !== 'no-speech') { etat.hidden = false; etat.textContent = RP.dictee.message(code); zone.focus(); } },
          surFin: () => { micro.classList.remove('micro--actif'); if (/^À l'écoute/.test(etat.textContent)) etat.hidden = true; f[l.id] = zone.value; sauver(true); },
        });
        if (ok) { micro.classList.add('micro--actif'); etat.hidden = false; etat.textContent = 'À l\'écoute… touchez 🎤 pour arrêter.'; }
      });
      ligne.firstChild.replaceWith(el('div', { class: 'bloc__entete' }, el('span', { class: 'champ-fiche__libelle', text: l.libelle }), micro));
      ligne.append(zone, etat);
    } else {
      const entree = el('input', {
        type: 'text', value: f[l.id] || '', placeholder: l.aide || '', 'aria-label': l.libelle, autocomplete: 'off',
        inputmode: l.saisie === 'tel' ? 'tel' : l.saisie === 'email' ? 'email' : null,
      });
      entree.addEventListener('input', () => { f[l.id] = entree.value.trim() || undefined; sauver(true); });
      ligne.append(entree);
    }
    return ligne;
  }

  /* ================================================================ Modification des lignes */
  function ligneEdition(l, i, n) {
    const choix = l.type === 'choix' || l.type === 'multi';
    return el('div', { class: 'ligne-edit' + (l.type === 'titre' ? ' ligne-edit--titre' : ''), 'data-ligne': l.id },
      el('div', { class: 'ligne-edit__textes' },
        el('button', { class: 'ligne-edit__nom', type: 'button', title: 'Renommer', onclick: () => renommer(l) }, l.libelle, el('span', { class: 'discret', text: ' ✎' })),
        el('span', { class: 'ligne-edit__type', text: (TYPES[l.type] || l.type) + (choix && l.options?.length ? ' : ' + l.options.join(', ') : '') }),
        choix ? el('button', { class: 'lien lien--petit', type: 'button', onclick: () => modifierChoix(l) }, 'Modifier les choix') : null),
      el('div', { class: 'ligne-edit__actions' },
        el('button', { class: 'mini', type: 'button', 'aria-label': 'Monter', disabled: i === 0 || null, onclick: () => deplacer(i, -1) }, '↑'),
        el('button', { class: 'mini', type: 'button', 'aria-label': 'Descendre', disabled: i === n - 1 || null, onclick: () => deplacer(i, 1) }, '↓'),
        el('button', { class: 'mini mini--danger', type: 'button', 'aria-label': 'Retirer ' + l.libelle, onclick: () => retirer(l) }, '✕')));
  }
  async function renommer(l) {
    const v = await RP.saisir('Renommer la ligne', 'Libellé', l.libelle);
    if (!v) return;
    l.libelle = v.slice(0, 80);
    sauver();
    rendre();
  }
  async function modifierChoix(l) {
    const v = await RP.saisir('Choix proposés', 'Séparés par des virgules', (l.options || []).join(', '));
    if (!v) return;
    const options = [...new Set(v.split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 30);
    if (!options.length) return;
    l.options = options;
    sauver();
    rendre();
  }
  function deplacer(i, sens) {
    const L = RP.etat.dossier.lignes;
    const j = i + sens;
    if (j < 0 || j >= L.length) return;
    [L[i], L[j]] = [L[j], L[i]];
    sauver();
    rendre();
    $(`#form-batiment [data-ligne="${CSS.escape(L[j].id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  async function retirer(l) {
    const d = RP.etat.dossier;
    const f = d.fiche;
    if (l.type !== 'titre' && rempli(f, l)) {
      const ok = await RP.confirmer(`Retirer « ${l.libelle} » ?`, 'La valeur saisie sur cette ligne sera effacée de la fiche de cette visite.', 'Retirer');
      if (!ok) return;
    }
    d.lignes = d.lignes.filter((x) => x !== l);
    if (l.type === 'annee') { delete f.annee; delete f.periode; } else delete f[l.id];
    sauver();
    rendre();
  }

  /* Fenêtre « Ajouter une ligne » */
  let typeChoisi = 'ouinon';
  function ouvrirAjout() {
    const d = RP.etat.dossier;
    const ids = new Set(d.lignes.map((l) => l.id));
    const types = ['ouinon', 'choix', 'multi', 'nombre', 'texte', 'titre', ...(!ids.has('construction') ? ['annee'] : []), ...(!ids.has('notes') ? ['note'] : [])];
    typeChoisi = 'ouinon';
    const majTypes = () => {
      $('#fl-types').replaceChildren(...types.map((t) => el('button', {
        class: 'puce', type: 'button', 'aria-pressed': String(t === typeChoisi), onclick: () => { typeChoisi = t; majTypes(); },
      }, TYPES[t])));
      $('#fl-options-champ').hidden = !(typeChoisi === 'choix' || typeChoisi === 'multi');
      const libelle = $('#fl-libelle');
      if (typeChoisi === 'annee' && !libelle.value) libelle.value = 'Construction (date du permis de construire)';
      if (typeChoisi === 'note' && !libelle.value) libelle.value = 'Notes générales';
    };
    $('#fl-libelle').value = '';
    $('#fl-options').value = '';
    majTypes();
    $('#fl-section').replaceChildren(el('option', { value: '' }, 'À la fin de la fiche'),
      ...d.lignes.filter((l) => l.type === 'titre').map((l) => el('option', { value: l.id }, 'Section « ' + l.libelle + ' »')));
    $('#d-ligne').showModal();
    setTimeout(() => $('#fl-libelle').focus(), 60);
  }
  function ajouter(e) {
    e.preventDefault();
    const d = RP.etat.dossier;
    const libelle = $('#fl-libelle').value.trim().slice(0, 80);
    if (!libelle) { $('#fl-libelle').focus(); return; }
    const l = { id: 'l-' + RP.uid().replace(/-/g, '').slice(0, 10), type: typeChoisi, libelle };
    if (typeChoisi === 'ouinon') { l.type = 'choix'; l.options = ['Oui', 'Non']; }
    if (typeChoisi === 'choix' || typeChoisi === 'multi') {
      l.options = [...new Set($('#fl-options').value.split(',').map((x) => x.trim()).filter(Boolean))].slice(0, 30);
      if (!l.options.length) { RP.toast('Indiquez au moins un choix, séparés par des virgules.'); $('#fl-options').focus(); return; }
    }
    if (typeChoisi === 'nombre') l.min = 0;
    if (typeChoisi === 'annee') l.id = 'construction';
    if (typeChoisi === 'note') l.id = 'notes';
    /* Insertion à la fin de la section choisie (juste avant la section suivante) */
    const section = $('#fl-section').value;
    let pos = d.lignes.length;
    if (section) {
      const i = d.lignes.findIndex((x) => x.id === section);
      const suivante = d.lignes.findIndex((x, k) => k > i && x.type === 'titre');
      pos = suivante < 0 ? d.lignes.length : suivante;
    }
    d.lignes.splice(pos, 0, l);
    $('#d-ligne').close();
    sauver();
    rendre();
    $(`#form-batiment [data-ligne="${CSS.escape(l.id)}"]`)?.scrollIntoView({ block: 'center' });
    RP.toast('Ligne ajoutée à cette visite');
  }

  async function enregistrerModele() {
    const ok = await RP.confirmer('En faire mon modèle ?', 'Les prochaines visites commenceront avec les lignes de cette fiche (sans les valeurs).', 'Enregistrer', false);
    if (!ok) return;
    await RP.db.ecrire('reglages', { cle: 'modele-fiche', lignes: copie(RP.etat.dossier.lignes) });
    RP.toast('Modèle enregistré pour les prochaines visites');
  }
  async function appliquer(source, nom) {
    const ok = await RP.confirmer(`Repartir de ${nom} ?`, 'Les lignes de cette fiche seront remplacées. Les valeurs déjà saisies sur les lignes communes sont conservées.', 'Remplacer', false);
    if (!ok) return;
    RP.etat.dossier.lignes = source;
    sauver();
    rendre();
  }

  /* ================================================================ Écran */
  function rendre() {
    const d = RP.etat.dossier;
    const form = $('#form-batiment');
    $('#btn-lignes').textContent = edition ? '✓' : '✎';
    $('#btn-lignes').setAttribute('aria-label', edition ? 'Terminer la modification des lignes' : 'Modifier les lignes de la fiche');
    $('#btn-fin-fiche').textContent = edition ? '✓ Fin des modifications' : '✓ Terminé';
    if (edition) {
      const n = d.lignes.length;
      form.replaceChildren(
        el('p', { class: 'alerte alerte--info', text: 'Retirez, renommez ou déplacez les lignes de cette visite. « En faire mon modèle » reprend cette fiche pour les visites suivantes.' }),
        ...d.lignes.map((l, i) => ligneEdition(l, i, n)),
        el('div', { class: 'pile pile--fiche' },
          el('button', { class: 'btn btn--principal btn--plein', type: 'button', onclick: ouvrirAjout }, '＋ Ajouter une ligne'),
          el('button', { class: 'btn btn--plein', type: 'button', onclick: enregistrerModele }, '💾 En faire mon modèle pour les prochaines visites'),
          el('button', { class: 'btn btn--plein', type: 'button', onclick: async () => appliquer(await modele(), 'mon modèle') }, '↺ Repartir de mon modèle'),
          el('button', { class: 'btn btn--discret btn--plein', type: 'button', onclick: () => appliquer(copie(MODELE_ORIGINE), 'la fiche d\'origine') }, '↺ Repartir de la fiche d\'origine de l\'appli')));
    } else {
      form.replaceChildren(
        ...d.lignes.map((l) => (l.type === 'titre' ? el('h2', { class: 'section-fiche', 'data-ligne': l.id, text: l.libelle }) : champ(l))),
        el('div', { class: 'ligne-infos ligne-infos--fiche' },
          el('button', { class: 'lien', type: 'button', onclick: ouvrirAjout }, '＋ Ajouter une ligne'),
          el('button', { class: 'lien', type: 'button', onclick: () => basculer(true) }, '✎ Retirer / déplacer des lignes')));
    }
    majSousTitre();
  }
  function basculer(oui) {
    edition = oui;
    rendre();
    window.scrollTo(0, 0);
  }
  async function ouvrir() {
    const d = RP.etat.dossier;
    d.fiche ||= {};
    if (!d.lignes) { d.lignes = await modele(); await RP.majDossier(d); }
    edition = false;
    rendre();
    RP.nav.aller('e-batiment');
  }

  function init() {
    $('#form-batiment').addEventListener('submit', (e) => e.preventDefault());
    $('#form-ligne').addEventListener('submit', ajouter);
    $('#btn-lignes').addEventListener('click', () => basculer(!edition));
    $('#btn-fin-fiche').addEventListener('click', () => { if (edition) basculer(false); else RP.nav.retour(); });
    RP.nav.quitter['e-batiment'] = () => { RP.dictee.arreter(); if (minuteur) { clearTimeout(minuteur); minuteur = null; RP.majDossier(RP.etat.dossier); } };
  }

  RP.batiment = { init, ouvrir, progression, lignes, valeur, modele, PERIODES, TYPES };
})();
