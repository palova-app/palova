'use client';
import { useState } from 'react';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { SELF_HOSTED, SITE_DOMAIN, TOURNAMENT_CALENDAR } from '@/lib/platform/operator';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, inkOn } from '@/lib/theme/theme';
import { missingLegalFields, LEGAL_SOCLE_LABELS } from '@/lib/club/legalSocle';
import { CLOSED_REASONS, CLOSED_TEMPLATES, CLOSED_BADGE_MAX, CLOSED_MESSAGE_MAX, closedTemplate, type ClosedReason } from '@/lib/access/closedSite';
import { SettingsTabProps, useSettingsStyles } from './shared';

export function SettingsVisibility({ club, set, onTogglePublish }: SettingsTabProps & {
  /** Écriture IMMÉDIATE — cf. l'avertissement de la première carte. */
  onTogglePublish: (next: boolean) => Promise<void>;
}) {
  const { th } = useTheme();
  const { card, h2, hint, label, field } = useSettingsStyles();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const accent = ACCENTS.apricot;

  const apply = async (next: boolean) => {
    setBusy(true);
    try { await onTogglePublish(next); } finally { setBusy(false); setConfirming(false); }
  };

  const modele = closedTemplate(club.closedReason);

  // ⚠️ Cocher les trois interrupteurs de « Visibilité » ne suffit PAS : les trois `where`
  // backend (annuaire, calendrier national, parties nationales) exigent AUSSI `sitePublished`
  // ET le socle légal complet. Le seul écran qui l'expliquait (`LegalBanner`) n'est monté que
  // sur /admin et /admin/payments — pas ici, sur l'écran où l'on coche : le club cochait,
  // enregistrait, n'apparaissait nulle part, et rien ne le lui disait.
  // ⚠️ Les DEUX conditions sont nommées SÉPARÉMENT (règle « publié ≠ référencé ») : ce ne sont
  // pas les mêmes gestes, et ils vivent sur deux écrans différents.
  // ⚠️ Aucun appel de plus : les champs du socle sont déjà dans `ClubAdminDetail`.
  const missingLegal = missingLegalFields(club).map((f) => LEGAL_SOCLE_LABELS[f]);
  const blockers = [
    !club.sitePublished && (
      <li key="pub">votre site n’est <strong>pas publié</strong> — le bouton est en haut de cette page.</li>
    ),
    missingLegal.length > 0 && (
      <li key="legal">
        vos <strong>informations légales</strong> sont incomplètes : {missingLegal.join(' · ')}.{' '}
        <a href="/admin/pages" style={{ color: th.accentInk, fontWeight: 700 }}>Compléter</a>
      </li>
    ),
  ].filter(Boolean);

  // ⚠️ Changer de motif VIDE les deux textes : le motif est leur SOURCE, pas une étiquette
  // posée à côté d'eux — sinon on peut enregistrer « motif = travaux » avec « Ce club prépare
  // son espace ». Le club voit ses champs se vider AVANT d'enregistrer (barre de la page),
  // donc rien n'est perdu en silence.
  const pickReason = (r: ClosedReason) => {
    set('closedReason', r);
    set('closedBadge', null);
    set('closedMessage', null);
  };

  return (
    <>
      {/* ⚠️ Cette carte n'entre PAS dans le brouillon différé de la page : elle écrit tout de
          suite. Publier n'est pas une préférence d'affichage qu'on ajuste avant d'enregistrer,
          c'est un état du site — et `sitePublished` est volontairement absent de
          `buildUpdateBody`, sinon `isDirty` clignoterait après chaque bascule (même piège que
          `groupChatEnabled`). D'où le bouton d'action propre, et pas un SwitchRow, qui se
          lirait comme les trois réglages différés juste en dessous. */}
      <div style={card}>
        <h2 style={h2}>Publication du site</h2>
        <p style={hint}>
          {club.sitePublished
            ? 'Votre site est public : toute personne qui connaît son adresse peut le consulter.'
            : 'Votre site est fermé : vos visiteurs et vos membres arrivent sur la page ci-dessous. Vous et votre équipe voyez le site normalement.'}
        </p>
        <button type="button" disabled={busy}
          onClick={() => (club.sitePublished ? setConfirming(true) : apply(true))}
          style={{
            background: club.sitePublished ? 'transparent' : accent,
            color: club.sitePublished ? th.text : inkOn(accent),
            border: club.sitePublished ? `1.5px solid ${th.line}` : 'none',
            borderRadius: 11, padding: '11px 20px', cursor: busy ? 'default' : 'pointer',
            fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 800, opacity: busy ? 0.6 : 1,
          }}>
          {club.sitePublished ? 'Dépublier mon site' : 'Publier mon site'}
        </button>
      </div>

      {/* ⚠️ `ConfirmDialog` n'a pas de prop `open` : il se monte conditionnellement, comme
          partout ailleurs (`/admin/tournaments`, `/admin/events`). */}
      {confirming && (
        <ConfirmDialog
          title="Dépublier votre site ?"
          detail={club.name}
          message="Vos visiteurs ET vos membres arriveront sur la page d’attente ; seule votre équipe gardera l’accès au site. Les liens déjà partagés — aperçus de tournois et d’events, pages de parties ouvertes — ne montreront plus rien."
          confirmLabel="Dépublier"
          busy={busy}
          onConfirm={() => apply(false)}
          onCancel={() => setConfirming(false)}
        />
      )}

      {/* La page servie quand le site est fermé. Toujours visible, publié ou non : on prépare
          son message AVANT de fermer, pas après. Contrairement au bouton du dessus, ces trois
          champs passent par la barre d'enregistrement de la page — c'est du contenu. */}
      <div style={card}>
        <h2 style={h2}>La page servie quand votre site est fermé</h2>
        <p style={hint}>Choisissez ce qu’elle annonce. Les deux textes sont modifiables ; laissés vides, ce sont ceux du motif qui s’affichent.</p>

        <div role="radiogroup" aria-label="Motif" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          {CLOSED_REASONS.map((r) => {
            const actif = (club.closedReason ?? 'COMING_SOON') === r;
            return (
              <button key={r} type="button" role="radio" aria-checked={actif}
                onClick={() => pickReason(r)}
                style={{
                  borderRadius: 999, padding: '9px 16px', cursor: 'pointer',
                  background: actif ? accent : 'transparent',
                  color: actif ? inkOn(accent) : th.text,
                  border: actif ? 'none' : `1.5px solid ${th.line}`,
                  fontFamily: th.fontUI, fontSize: 13, fontWeight: 700,
                }}>
                {CLOSED_TEMPLATES[r].label}
              </button>
            );
          })}
        </div>

        <label style={label} htmlFor="closed-badge">Pastille</label>
        <input id="closed-badge" style={{ ...field, marginBottom: 14 }}
          maxLength={CLOSED_BADGE_MAX}
          placeholder={modele.badge}
          value={club.closedBadge ?? ''}
          onChange={(e) => set('closedBadge', e.target.value || null)} />

        <label style={label} htmlFor="closed-message">Message</label>
        <input id="closed-message" style={field}
          maxLength={CLOSED_MESSAGE_MAX}
          placeholder={modele.message}
          value={club.closedMessage ?? ''}
          onChange={(e) => set('closedMessage', e.target.value || null)} />
      </div>

      <div style={card}>
        <h2 style={h2}>Visibilité</h2>
        <p style={hint}>Ce que Palova montre de votre club en dehors de votre site. Les trois réglages sont indépendants.</p>
        {blockers.length > 0 && (
          <div role="status" style={{
            background: 'rgba(56,102,176,0.10)', border: '1px solid rgba(56,102,176,0.45)',
            borderRadius: 12, padding: '12px 16px', marginBottom: 16,
            fontFamily: th.fontUI, fontSize: 13.5, lineHeight: '21px', color: th.text,
          }}>
            Ces trois réglages n’auront <strong>aucun effet</strong> tant que :
            {/* `listStyle` posé À LA MAIN : le reset du site efface les puces, et sans elles
                deux conditions distinctes se lisent comme une seule phrase indentée. */}
            <ul style={{ margin: '6px 0 0', paddingLeft: 20, listStyle: 'disc outside' }}>{blockers}</ul>
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <SwitchRow checked={club.listedInDirectory} onChange={(v) => set('listedInDirectory', v)}
            title="Afficher mon club dans l’annuaire public"
            description={`Décoché, votre club reste joignable par son adresse directe (sous-domaine) — simplement introuvable depuis ${SELF_HOSTED ? SITE_DOMAIN : 'Palova'}.`} />
          <SwitchRow checked={club.listTournamentsNationally} onChange={(v) => set('listTournamentsNationally', v)}
            title={`Publier mes tournois dans ${TOURNAMENT_CALENDAR}${SELF_HOSTED ? '' : ' Palova'}`}
            description="Vos tournois publiés s’ouvrent aux joueurs des autres clubs, qui pourront s’y inscrire." />
          <SwitchRow checked={club.listOpenMatchesNationally ?? false} onChange={(v) => set('listOpenMatchesNationally', v)}
            title={`Publier mes parties ouvertes sur ${SITE_DOMAIN}`}
            description="Vos parties qui cherchent des joueurs sont proposées au-delà de vos adhérents." />
        </div>
      </div>

      {/* Sens INVERSE de la carte au-dessus : celle-là règle ce que Palova montre du club,
          celle-ci ce que Palova affiche CHEZ le club. Les deux se lisent à la suite.
          ⚠️ Interrupteur différé (dans le brouillon de la page), contrairement à « Publication
          du site » : ce n'est pas un état du site, c'est une préférence d'affichage. */}
      <div style={card}>
        <h2 style={h2}>Palova sur votre site</h2>
        <p style={hint}>Affiche le rond Palova dans votre barre, l&apos;entrée « Palova » du menu, la signature « Propulsé par Palova » et les autres clubs de vos joueurs. Décoché, votre site ne parle que de vous — vos joueurs peuvent toujours ouvrir {SITE_DOMAIN} par eux-mêmes.</p>
        <SwitchRow checked={club.showPlatformLinks} onChange={(v) => set('showPlatformLinks', v)} title="Renvoyer mes visiteurs vers Palova" />
        {/* Sous-réglage : n'a de sens QUE mur fermé — portes ouvertes, Mon agenda montre déjà
            tous les clubs et porte son propre rappel avec un bouton. L'afficher tout le temps
            offrirait un interrupteur sans effet, que rien à l'écran n'expliquerait. */}
        {!club.showPlatformLinks && (
          <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${th.line}` }}>
            <p style={{ ...hint, marginTop: 0 }}>Mon agenda ne montre plus que votre club. Cette ligne prévient quand même le joueur qu&apos;il a des réservations ailleurs — sans nommer aucun club et sans lien : « Vous avez aussi 2 réservations à venir dans d&apos;autres clubs. Retrouvez-les sur leur site. »</p>
            <SwitchRow checked={club.warnOtherClubBookings} onChange={(v) => set('warnOtherClubBookings', v)} title="Prévenir mes joueurs de leurs réservations ailleurs" />
          </div>
        )}
      </div>

      <div style={card}>
        <h2 style={h2}>Système de niveau de joueur</h2>
        {/* Le libellé doit décrire ce que le code fait VRAIMENT : le menu « Matchs » n'existe
            plus (absorbé en onglets de Signalements le 2026-08-04), le podium « Top du mois »
            non plus (retiré le 2026-08-11), et décocher retire aussi les niveaux des cartes de
            partie, la page /classement et sa porte sur le Club-house, les filtres Niveau et
            Classée/Amicale, et les fourchettes à l'ouverture d'une partie. */}
        <p style={hint}>Active le classement par niveau (Glicko-2), la saisie des résultats de matchs, la page « Classement du club » et le matchmaking par niveau. Décoché, les niveaux disparaissent de tout le site (cartes de partie, filtres, profils, partages), les parties ne se distinguent plus en « Classée / Amicale », et les onglets Matchs de « Signalements » sont masqués.</p>
        <SwitchRow checked={club.levelSystemEnabled} onChange={(v) => set('levelSystemEnabled', v)} title="Activer le système de niveau de joueur" />
      </div>

      {/* Pas de bloc « Page "Mes réservations" » ici : la portée de Mon agenda est un choix du
          JOUEUR (« Ce club / Tous mes clubs », mémorisé par club, défaut « tous » — cf.
          lib/agenda/agendaScope.ts), pas un réglage du club. La carte est restée un temps sans
          interrupteur, ce qui se lisait comme un bug ; supprimée le 2026-08-05. La colonne
          showOtherClubsReservations survit en base mais plus rien ne la lit. */}
    </>
  );
}
