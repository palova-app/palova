'use client';
import type { CSSProperties, ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { Icon, IconName } from '@/components/ui/Icon';
import { PlatformLink } from '@/components/ui/PlatformLink';
import { TwoWaysNote } from '@/components/platform/TwoWaysNote';
import { useClub } from '@/lib/club/ClubProvider';
import { showsPlatformDoors } from '@/lib/access/platformDoors';
import { HERO_GRADIENT, HERO_INK, HERO_INK_MUTED } from '@/components/agenda/AgendaHero';
import { PRICING_CASES } from '@/lib/club/landingContent';
import { PLATFORM_FEE_PER_PLACE_CENTS, formatCentsEur } from '@/lib/booking/platformFee';

/*
 * ⚠️ Texte PROVISOIRE (2026-11-29) : Palova est gratuit pour les clubs depuis le 2026-11-28
 * (fin des paliers). Texte définitif au chantier 3, avec les CGU / CGV club. Ne jamais écrire
 * « aucune commission » ni « gratuit à vie » : un frais de réservation en ligne, payé par le
 * joueur, peut s'appliquer aux paiements en ligne.
 */

/** En-tête éditorial de section : tiret accent + kicker + titre display. */
function Section({ kicker, title, children }: { kicker: string; title: string; children: ReactNode }) {
  const { th } = useTheme();
  return (
    <section style={{ marginTop: 46 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
        <span aria-hidden style={{ width: 22, height: 3, borderRadius: 2, background: th.accent }} />
        <span style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 800, letterSpacing: 1.1, textTransform: 'uppercase', color: th.textMute }}>
          {kicker}
        </span>
      </div>
      <h2 style={{ fontFamily: th.fontDisplay, fontSize: 25, fontWeight: 600, letterSpacing: -0.4, color: th.text, margin: '8px 0 14px' }}>
        {title}
      </h2>
      {children}
    </section>
  );
}

const FEATURES: Array<{ icon: IconName; label: string }> = [
  { icon: 'calendar', label: 'Réservations en ligne' },
  { icon: 'home',     label: 'Page club brandée + app installable (PWA)' },
  { icon: 'users',    label: 'Membres, abonnements & carnets' },
  { icon: 'trophy',   label: 'Tournois & événements' },
  { icon: 'euro',     label: 'Caisse & comptabilité' },
  { icon: 'card',     label: 'Paiement en ligne (100 % de votre prix pour vous)' },
  { icon: 'ball',     label: 'Multi-sports' },
  { icon: 'mail',     label: 'Emails automatiques personnalisables' },
  { icon: 'chart',    label: 'Statistiques du club' },
];

const ACCENT_CYCLE = [ACCENTS.blue, ACCENTS.emerald, ACCENTS.coral, ACCENTS.violet, ACCENTS.apricot, ACCENTS.cyan];

const STRIPE_STEPS: Array<{ title: string; body: string }> = [
  {
    title: 'Votre club connecte SON compte Stripe',
    body: 'Création guidée en quelques minutes depuis votre espace d\'administration. Le compte est au nom de votre club — c\'est votre argent, votre compte.',
  },
  {
    title: 'Vos adhérents paient en ligne',
    body: 'Réservations, inscriptions aux tournois, formules : chaque paiement arrive directement sur le compte Stripe de votre club. Les fonds ne transitent jamais par Palova.',
  },
  {
    title: 'Stripe vire sur votre compte bancaire',
    body: 'Virements automatiques au rythme que vous choisissez, suivi complet depuis votre tableau de bord Stripe.',
  },
];

// `paid` : ce qui se paie quand même (en ligne seulement), dit ici aussi : la liste promet « zéro frais caché ».
const NO_FEES: Array<{ label: string; value: string; paid?: boolean }> = [
  { label: 'Abonnement Palova pour le club', value: '0 €' },
  { label: 'Frais d\'installation ou de mise en service', value: '0 €' },
  { label: 'Coût pour le club par terrain, par membre ou par sport', value: '0 €' },
  { label: 'Options ou modules payants', value: 'Aucun' },
  { label: 'Engagement de durée', value: 'Aucun' },
  { label: 'Frais du joueur, s\'il paie en ligne', value: `${formatCentsEur(PLATFORM_FEE_PER_PLACE_CENTS)} par place`, paid: true },
  { label: 'Frais de carte bancaire en ligne, à la charge du club', value: 'Tarif Stripe', paid: true },
];

export function PricingContent() {
  const { th } = useTheme();
  // ⚠️ Cette page est d'abord une page PLATEFORME, mais elle s'affiche aussi sur un hôte club
  // (cf. app/tarifs/page.tsx). Hors hôte club, `club` est `null` et les portes restent ouvertes.
  const { club } = useClub();
  const doors = showsPlatformDoors(club);

  const card: CSSProperties = {
    background: th.bgElev, border: `1px solid ${th.line}`, borderRadius: 14, padding: '16px 18px',
  };
  const chip: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 6,
    background: 'rgba(255,255,255,0.55)', color: HERO_INK, borderRadius: 999,
    padding: '6px 12px', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700,
  };

  return (
    <div>
      {/* ---- Hero brume bleue ---- */}
      <section style={{ background: HERO_GRADIENT, borderRadius: 20, padding: '30px 26px 26px' }}>
        <div style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 800, letterSpacing: 1.2, textTransform: 'uppercase', color: HERO_INK_MUTED }}>
          Tarifs
        </div>
        <h1 style={{ fontFamily: th.fontDisplay, fontSize: 36, fontWeight: 700, letterSpacing: -0.8, color: HERO_INK, margin: '8px 0 10px', lineHeight: 1.08 }}>
          0 € par mois.
        </h1>
        <p style={{ fontFamily: th.fontUI, fontSize: 15, color: HERO_INK_MUTED, margin: 0, maxWidth: 560, lineHeight: 1.5 }}>
          Pas un essai, pas une version au rabais : Palova est gratuit pour les clubs, sans
          limite de durée, avec toutes les fonctionnalités.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 }}>
          <span style={chip}><Icon name="check" size={13} color={ACCENTS.emerald} /> 0 € pour le club</span>
          <span style={chip}><Icon name="check" size={13} color={ACCENTS.emerald} /> Toutes les fonctionnalités, pour tous</span>
          <span style={chip}><Icon name="check" size={13} color={ACCENTS.emerald} /> Sans engagement</span>
        </div>
      </section>

      {/* ---- Les deux cas ---- */}
      <Section kicker="Comment c'est possible" title="Deux cas. Aucun piège.">
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))' }}>
          {PRICING_CASES.map((c, i) => {
            const color = i === 0 ? ACCENTS.emerald : ACCENTS.blue;
            return (
              <div key={c.id} style={{ ...card, background: `${color}14`, border: `1px solid ${color}44` }}>
                <div style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 800, letterSpacing: 1.1, textTransform: 'uppercase', color }}>{c.label}</div>
                <div style={{ fontFamily: th.fontDisplay, fontSize: 40, fontWeight: 700, letterSpacing: -1, color: th.text, lineHeight: 1.1, marginTop: 4 }}>{c.big}</div>
                <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.text, marginTop: 4, lineHeight: 1.5 }}>{c.text}</div>
              </div>
            );
          })}
        </div>
      </Section>

      {/* Une porte vers la plateforme, donc soumise au mur du club comme « Créer mon club ». */}
      {doors && <TwoWaysNote style={{ marginTop: 18 }} />}

      {/* ---- Tout inclus ---- */}
      <Section kicker="Sans restriction" title="Tout est inclus, pour tous les comptes">
        <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: '0 0 14px', lineHeight: 1.55 }}>
          <strong style={{ color: th.text }}>Aucune fonctionnalité n&apos;est verrouillée.</strong>{' '}
          Le club de 30 joueurs a exactement le même produit que celui de 1 000.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8 }}>
          {FEATURES.map((f, i) => {
            const color = ACCENT_CYCLE[i % ACCENT_CYCLE.length];
            return (
              <div key={f.label} style={{ ...card, display: 'flex', alignItems: 'center', gap: 11, padding: '11px 13px' }}>
                <span style={{
                  width: 32, height: 32, borderRadius: 9, background: `${color}22`,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}>
                  <Icon name={f.icon} size={16} color={color} />
                </span>
                <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.text, lineHeight: 1.35 }}>
                  {f.label}
                </span>
              </div>
            );
          })}
        </div>
      </Section>

      {/* ---- Stripe ---- */}
      <Section kicker="Vos encaissements" title="Stripe, en direct : votre argent va à votre club">
        <div style={{ display: 'grid', gap: 10 }}>
          {STRIPE_STEPS.map((s, i) => (
            <div key={s.title} style={{ ...card, display: 'flex', gap: 14, alignItems: 'flex-start' }}>
              <span style={{
                width: 30, height: 30, borderRadius: '50%', background: ACCENTS.blue, color: '#fff',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                fontFamily: th.fontDisplay, fontSize: 15, fontWeight: 700, flexShrink: 0, marginTop: 2,
              }}>{i + 1}</span>
              <div>
                <div style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 700, color: th.text }}>{s.title}</div>
                <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, marginTop: 4, lineHeight: 1.55 }}>{s.body}</div>
              </div>
            </div>
          ))}
        </div>
        <div style={{
          marginTop: 12, borderRadius: 14, padding: '14px 18px',
          background: `${ACCENTS.emerald}18`, border: `1px solid ${ACCENTS.emerald}55`,
        }}>
          <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.text, lineHeight: 1.6 }}>
            <strong>Palova ne touche jamais votre argent : vous recevez toujours 100 % de votre prix.</strong>{' '}
            Les frais bancaires standard de Stripe s&apos;appliquent aux paiements en ligne, au tarif public Stripe.
            Quand un joueur paie en ligne, il ajoute {formatCentsEur(PLATFORM_FEE_PER_PLACE_CENTS)} de frais de
            réservation en ligne par place, en plus de votre prix. Le paiement en ligne reste optionnel : la caisse au
            comptoir fonctionne sans Stripe, et sans aucun frais, ni pour vous ni pour vos joueurs.
          </div>
        </div>
      </Section>

      {/* ---- Zéro frais caché ---- */}
      <Section kicker="Transparence" title="Zéro frais caché">
        <div style={{ ...card, padding: '6px 18px' }}>
          {NO_FEES.map((row) => (
            <div key={row.label} style={{
              display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 14,
              padding: '11px 0', borderBottom: `1px solid ${th.line}`,
            }}>
              <span style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>{row.label}</span>
              <span style={{ fontFamily: th.fontDisplay, fontSize: 17, fontWeight: 700, color: row.paid ? th.text : ACCENTS.emerald, whiteSpace: 'nowrap' }}>
                {row.value}
              </span>
            </div>
          ))}
          <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint, margin: 0, padding: '11px 0', lineHeight: 1.55 }}>
            Palova ne coûte rien à votre club : ni abonnement, ni installation. Les frais de réservation
            en ligne sont payés par le joueur, en plus de votre prix. Vous pouvez arrêter quand vous voulez.
          </p>
        </div>
      </Section>

      {/* ---- CTA ---- */}
      <section style={{
        marginTop: 46, background: HERO_GRADIENT, borderRadius: 20, padding: '28px 26px',
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16,
      }}>
        <div>
          <div style={{ fontFamily: th.fontDisplay, fontSize: 23, fontWeight: 700, letterSpacing: -0.4, color: HERO_INK }}>
            Prêt à équiper votre club ?
          </div>
          <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: HERO_INK_MUTED, marginTop: 4 }}>
            0 € par mois, tout inclus. Nous montons votre club avec vous.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {/* PlatformLink, pas Link : /tarifs s'affiche aussi sur un hôte club (choix assumé,
              cf. app/tarifs/page.tsx) et un href relatif y viserait <slug>.palova.fr/clubs/new. */}
          {doors && (
            <PlatformLink path="/clubs/new" style={{
              background: HERO_INK, color: '#fff', textDecoration: 'none', borderRadius: 11,
              padding: '11px 20px', fontFamily: th.fontUI, fontSize: 14, fontWeight: 700,
            }}>
              Créer mon club
            </PlatformLink>
          )}
          <a href="mailto:contact@palova.fr" style={{
            background: 'rgba(255,255,255,0.6)', color: HERO_INK, textDecoration: 'none', borderRadius: 11,
            padding: '11px 20px', fontFamily: th.fontUI, fontSize: 14, fontWeight: 700,
          }}>
            contact@palova.fr
          </a>
        </div>
      </section>
    </div>
  );
}
