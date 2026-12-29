'use client';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, RefereeTournamentRow, RefereeContactPolicy, RefereeContactSettings } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useIsDesktop } from '@/lib/hooks/useIsDesktop';
import { dangerBanner } from '@/lib/theme/theme';
import { Screen } from '@/components/ui/Screen';
import { PillTabs, Segmented } from '@/components/ui/atoms';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { ClubNav } from '@/components/layout/ClubNav';
import { ProfileMenu } from '@/components/layout/ProfileMenu';
import { RefereeTournamentCard } from '@/components/referee/RefereeTournamentCard';
import { FieldShell } from '@/components/profile/ProfileFields';
import { cardStyle } from '@/components/clubhouse/SectionHeader';
import { RefereeDefaultsCard } from '@/components/referee/RefereeDefaultsCard';
import type { RefereeDefaults } from '@/lib/api';

const ERRORS: Record<string, string> = {
  TOURNAMENT_NOT_YOURS: "Vous n'êtes plus juge-arbitre de ce tournoi.",
  TOURNAMENT_NOT_FOUND: 'Ce tournoi est introuvable.',
  VALIDATION_ERROR: "Ce réglage n'a pas pu être enregistré.",
};
const errorLabel = (e: unknown) => ERRORS[(e as Error).message] ?? (e as Error).message;

/**
 * Une ligne de canal : l'interrupteur, son libellé, et sa coordonnée quand il est ouvert.
 * Les canaux sont CUMULABLES — trois interrupteurs indépendants, jamais un choix exclusif.
 * `SwitchRow` plutôt qu'une case à cocher native : c'est l'idiome maison des réglages
 * personnels (cf. l'onglet « Préférences » du profil), les cases brutes juraient avec la palette.
 * Le champ est décalé de 54px = largeur de l'interrupteur (42) + sa gouttière (12), il s'aligne
 * donc exactement sous le libellé du canal qu'il complète.
 */
function ContactChannelRow({ label, description, checked, onToggle, last, children }: {
  label: string; description?: string; checked: boolean; onToggle: () => void;
  last?: boolean; children?: React.ReactNode;
}) {
  const { th } = useTheme();
  return (
    <div style={{ borderBottom: last ? 'none' : `1px solid ${th.line}`, padding: '5px 0 7px' }}>
      <SwitchRow checked={checked} onChange={onToggle} title={label} description={description} />
      {checked && children && <div style={{ paddingLeft: 54, paddingTop: 8 }}>{children}</div>}
    </div>
  );
}

/**
 * Champ d'une coordonnée, dans le gabarit de champ du profil (`FieldShell`) : boîte arrondie,
 * anneau accent au focus. Largeur capée — un numéro de téléphone étiré sur toute la carte se
 * lisait comme un champ vide.
 * Libellé masqué (`hideLabel`) : l'interrupteur juste au-dessus nomme déjà le canal, un
 * « VOTRE TÉLÉPHONE » sous le mot « Téléphone » n'était que du bruit. Il survit en `aria-label`,
 * où il reste le nom accessible du champ.
 */
function ContactField({ label, value, placeholder, type, onChange, onCommit }: {
  label: string; value: string; placeholder: string; type: 'tel' | 'email';
  onChange: (v: string) => void; onCommit: () => void;
}) {
  const { th } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <FieldShell label={label} hideLabel focused={focused} maxWidth={340}>
      <input
        type={type} value={value} placeholder={placeholder} aria-label={label}
        inputMode={type === 'tel' ? 'tel' : 'email'} autoComplete="off"
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); onCommit(); }}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        style={{
          width: '100%', boxSizing: 'border-box', background: 'transparent', border: 'none',
          outline: 'none', padding: 0, margin: 0, fontFamily: th.fontUI, fontSize: 16.5, color: th.text,
        }}
      />
    </FieldShell>
  );
}

/**
 * Espace juge-arbitre / organisateur : le J/A gère SES tournois (à venir + passés) sans être
 * STAFF du club ; un organisateur d'events non-J/A n'a ici que son réglage de disponibilité
 * (le bloc tournois est réservé aux J/A). Gate côté serveur = facette isReferee/isOrganizer +
 * propriété (NOT_A_REFEREE / NOT_A_HOST mappés sur des messages dédiés, jamais un écran d'erreur).
 *
 * « À venir » = pas encore fini : un tournoi EN COURS y figure, c'est là que le J/A le cherche.
 * Chaque carte ouvre la table de marque (les inscrits, le jour J) — l'ex-panneau « Inscrits »
 * déplié a été absorbé par la table de marque. La porte « Tableaux » (le déroulé) est retirée
 * depuis le 2026-08-03, cf. CLAUDE.md.
 */
export default function MeRefereeingPage() {
  const { th } = useTheme();
  const router = useRouter();
  const { token, ready } = useAuth();
  const { slug, club } = useClub();
  const isDesktop = useIsDesktop(700);
  const tz = club?.timezone ?? 'Europe/Paris';
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming');
  const [tournaments, setTournaments] = useState<RefereeTournamentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notReferee, setNotReferee] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Horloge unique posée au mount : jamais de `new Date()` au rendu (hydration).
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); }, []);

  // Réglage de contact (null tant que non chargé → bloc masqué ; un 403 NOT_A_HOST laisse null).
  // Volontairement INDÉPENDANT de `notReferee` : la route sert les deux facettes, donc un
  // organisateur d'events qui n'arbitre aucun tournoi reçoit bien son réglage alors que la liste
  // des tournois, elle, lui répond NOT_A_REFEREE. Les lier masquerait son seul réglage.
  const [settings, setSettings] = useState<RefereeContactSettings | null>(null);
  // Brouillons de saisie + cases ouvertes. Une case cochée sans coordonnée validée n'existe QUE
  // localement : côté serveur, une coordonnée renseignée est la seule façon d'ouvrir le canal.
  const [draft, setDraft] = useState<{ phone: string; email: string }>({ phone: '', email: '' });
  const [open, setOpen] = useState<{ phone: boolean; email: boolean }>({ phone: false, email: false });
  useEffect(() => {
    if (!ready || !token || !slug) return;
    api.getRefereeContactPolicy(slug, token)
      .then(applySettings)
      .catch((e) => { if ((e as Error).message !== 'NOT_A_HOST') setError(errorLabel(e)); });
  }, [ready, token, slug]);

  function applySettings(r: RefereeContactSettings) {
    setSettings(r);
    setDraft({ phone: r.phone ?? '', email: r.email ?? '' });
    setOpen({ phone: r.phone !== null, email: r.email !== null });
  }

  // Persistance optimiste — en cas d'échec on reconverge sur la vérité serveur (pas un
  // instantané local capturé avant le clic : deux clics rapides en vol se doubleraient sinon).
  const patch = async (p: Partial<Pick<RefereeContactSettings, 'policy' | 'messaging' | 'phone' | 'email'>>) => {
    if (!token || !slug || !settings) return;
    // Tout décocher exprime désormais l'indisponibilité : la vieille politique NEVER ferait
    // doublon et laisserait l'hôte coincé, puisque l'écran ne l'expose plus. On la relève au
    // défaut métier dès qu'il touche à ses canaux.
    const body = settings.policy === 'NEVER' && p.policy === undefined
      ? { ...p, policy: 'AFTER_DEADLINE' as const }
      : p;
    setSettings({ ...settings, ...body });
    try { await api.setRefereeContactPolicy(slug, body, token); }
    catch (e) {
      setError(errorLabel(e));
      api.getRefereeContactPolicy(slug, token).then(applySettings).catch(() => {});
    }
  };

  /** Cocher pré-remplit depuis le profil SANS enregistrer — c'est à l'hôte de valider ce qu'il
   *  expose ; enregistrer au clic publierait son numéro personnel par simple curiosité.
   *  Décocher, en revanche, ferme tout de suite : on ne laisse pas traîner une coordonnée visible. */
  const toggleKind = (kind: 'phone' | 'email') => {
    if (!settings) return;
    if (open[kind]) {
      setOpen({ ...open, [kind]: false });
      setDraft({ ...draft, [kind]: '' });
      if (settings[kind]) patch({ [kind]: '' });
      return;
    }
    setOpen({ ...open, [kind]: true });
    if (!draft[kind]) setDraft({ ...draft, [kind]: settings.suggested[kind] ?? '' });
  };

  const saveKind = (kind: 'phone' | 'email') => {
    if (!settings || (settings[kind] ?? '') === draft[kind]) return;
    patch({ [kind]: draft[kind] });
  };

  const joignable = settings !== null && (settings.messaging || settings.phone !== null || settings.email !== null);
  // `null` = l'hôte n'a pas encore touché au repli : il suit alors la facette (cf. plus bas).
  const [contactExpanded, setContactOpen] = useState<boolean | null>(null);
  const contactOpen = contactExpanded ?? notReferee;
  const contactSummary = !settings || !joignable
    ? 'Personne ne peut vous joindre'
    : [
        settings.messaging && 'Messagerie',
        settings.phone !== null && 'Téléphone',
        settings.email !== null && 'Email',
      ].filter(Boolean).join(' · ') + (settings.policy === 'ALWAYS' ? ' — toujours' : ' — après clôture');

  // Réglages par défaut du J/A : recopiés sur chaque tournoi où il est désigné (création ou
  // désignation tardive). null = pas encore chargés, ou pas J/A (403 → carte absente).
  const [defaults, setDefaults] = useState<RefereeDefaults | null>(null);
  useEffect(() => {
    if (!ready || !token || !slug) return;
    api.getRefereeDefaults(slug, token).then(setDefaults).catch(() => {});
  }, [ready, token, slug]);
  // Optimiste, puis on reconverge sur ce que le serveur a vraiment enregistré.
  const saveDefaults = async (patch: RefereeDefaults) => {
    if (!token || !slug || !defaults) return;
    const before = defaults;
    setDefaults({ ...defaults, ...patch });
    try { setDefaults(await api.setRefereeDefaults(slug, patch, token)); }
    catch (e) { setDefaults(before); setError(errorLabel(e)); }
  };

  const load = useCallback(async () => {
    if (!token || !slug) return;
    setLoading(true);
    try {
      setError(null); setNotReferee(false);
      setTournaments(await api.getRefereeTournaments(slug, scope, token));
    } catch (e) {
      if ((e as Error).message === 'NOT_A_REFEREE') setNotReferee(true);
      else setError(errorLabel(e));
    } finally { setLoading(false); }
  }, [token, slug, scope]);

  useEffect(() => { if (ready && token && slug) load(); }, [ready, token, slug, load]);

  return (
    <Screen>
      {slug && club && <ClubNav club={club} />}
      {/* Pas de largeur par page : le ClubNav collant vit dans la colonne 1080 de Screen,
          une largeur locale ferait sauter la barre en naviguant (cf. Screen.tsx). */}
      <div style={{ padding: '16px 20px 40px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {/* Titre suivant la facette réellement portée : un organisateur qui n'arbitre rien
              n'a aucune raison de lire « Arbitrage » au-dessus de son seul réglage. */}
          <h1 style={{ fontFamily: th.fontDisplay, fontWeight: 700, fontSize: 24, margin: 0, color: th.text }}>{notReferee ? 'Organisation' : 'Arbitrage'}</h1>
          {/* Un J/A (ou un organisateur) n'a pas accès à /admin : c'est ici qu'il trouve
              le mode d'emploi de sa facette. */}
          <Link href="/me/aide?role=referee" style={{ marginLeft: 'auto', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 600, color: th.accentInk, textDecoration: 'none' }}>
            Aide juge-arbitre
          </Link>
          <span><ProfileMenu /></span>
        </div>

        {/* Ni juge-arbitre ni organisateur : la liste ET le réglage ont été refusés. */}
        {notReferee && settings === null ? (
          <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute }}>Cet espace est réservé aux juges-arbitres et aux organisateurs d&rsquo;events du club.</p>
        ) : (
          <>
            {settings !== null && (
              <section aria-label="Comment vous joindre" style={{ ...cardStyle(th), padding: contactOpen ? '14px 20px 18px' : '12px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Replié par défaut : c'est un réglage qu'on pose une fois, il ne doit pas
                    occuper le haut de la page au-dessus des tournois. La ligne résumée dit
                    l'état, le reste se déplie au clic. Ouvert d'office pour un organisateur
                    pur — c'est alors le seul contenu de la page. */}
                <button type="button" aria-expanded={contactOpen} onClick={() => setContactOpen(!contactOpen)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: 0, margin: 0,
                    background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: th.fontUI,
                  }}>
                  <span style={{ fontSize: 14, fontWeight: 600, color: th.text, flexShrink: 0 }}>Comment vous joindre</span>
                  <span style={{
                    fontSize: 13, color: joignable ? th.textMute : th.danger, minWidth: 0,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>{contactSummary}</span>
                  <span style={{ marginLeft: 'auto', fontSize: 13.5, fontWeight: 600, color: th.accentInk, flexShrink: 0 }}>
                    {contactOpen ? 'Fermer' : 'Modifier'}
                  </span>
                </button>

                {contactOpen && <>

                {/* Une ligne par canal, cumulables : trois interrupteurs qui se lisent de haut en
                    bas, au lieu d'un sélecteur à quatre colonnes où l'état actif ne se distinguait
                    que par un liseré. Chaque canal porte SA coordonnée — un email ne peut plus
                    se retrouver sous le libellé « Téléphone ». */}
                <div>
                  <ContactChannelRow label="Messagerie Palova" checked={settings.messaging}
                    description="Les inscrits vous écrivent depuis l’app, sans voir vos coordonnées."
                    onToggle={() => patch({ messaging: !settings.messaging })} />

                  <ContactChannelRow label="Téléphone" checked={open.phone} onToggle={() => toggleKind('phone')}>
                    <ContactField label="Votre téléphone" type="tel" placeholder="06 12 34 56 78"
                      value={draft.phone} onChange={(v) => setDraft({ ...draft, phone: v })}
                      onCommit={() => saveKind('phone')} />
                  </ContactChannelRow>

                  <ContactChannelRow label="Email" checked={open.email} onToggle={() => toggleKind('email')} last>
                    <ContactField label="Votre email" type="email" placeholder="vous@exemple.fr"
                      value={draft.email} onChange={(v) => setDraft({ ...draft, email: v })}
                      onCommit={() => saveKind('email')} />
                  </ContactChannelRow>
                </div>

                {joignable && (
                  // Largeur capée au même gabarit que les champs : sur la colonne 1080, deux
                  // options étalées sur 500px chacune se lisaient comme deux pavés, pas un choix.
                  <div style={{ maxWidth: 420 }}>
                    {/* Libellé AU-DESSUS, même convention que les champs : posé à gauche du
                        sélecteur il tassait les deux options sur une demi-largeur. */}
                    <span aria-hidden style={{
                      display: 'block', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
                      letterSpacing: 0.4, textTransform: 'uppercase', color: th.textMute, marginBottom: 7,
                    }}>Quand vous joindre</span>
                    <div role="group" aria-label="Quand vous joindre">
                      {/* Pastilles `sm`, pas `Segmented` : ce gros sélecteur (14,5 gras, pavés de
                          42 px) détonnait dans une carte écrite en 12,5–14. */}
                      <PillTabs<RefereeContactPolicy> size="sm" value={settings.policy === 'NEVER' ? 'AFTER_DEADLINE' : settings.policy}
                        onChange={(p) => patch({ policy: p })}
                        options={[{ value: 'ALWAYS', label: 'Toujours' }, { value: 'AFTER_DEADLINE', label: 'Après clôture' }]} />
                    </div>
                  </div>
                )}

                {joignable && (
                  <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: 0, lineHeight: 1.5 }}>
                    Seuls les inscrits de vos tournois et animations voient ces moyens de contact.
                  </p>
                )}
                </>}
              </section>
            )}
            {error && <div style={dangerBanner(th)}>{error}</div>}
            {/* Bloc tournois réservé aux juges-arbitres : un organisateur pur verrait sinon un
                sélecteur À venir/Passés et un « Aucun tournoi » qui ne le concernent pas. */}
            {!notReferee && defaults !== null && <RefereeDefaultsCard value={defaults} onChange={saveDefaults} />}
            {!notReferee && (
              <>
                <Segmented<'upcoming' | 'past'> value={scope} onChange={setScope}
                  options={[{ value: 'upcoming', label: 'À venir' }, { value: 'past', label: 'Passés' }]} />
                {loading ? (
                  <span style={{ fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</span>
                ) : tournaments.length === 0 ? (
                  <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textFaint }}>{scope === 'upcoming' ? 'Aucun tournoi à venir.' : 'Aucun tournoi passé.'}</p>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: isDesktop ? '1fr 1fr' : '1fr', gap: 16, alignItems: 'start' }}>
                    {tournaments.map((t) => (
                      <RefereeTournamentCard key={t.id} tournament={t} tz={tz} now={now}
                        onOpenMarkTable={() => router.push(`/me/refereeing/${t.id}`)}
                        onOpenDraw={() => router.push(`/me/refereeing/${t.id}/tableaux`)} />
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Screen>
  );
}
