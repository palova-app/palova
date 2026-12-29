'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, type ClubPresentation, type PublicClubFaq } from '@/lib/api';
import { formatPhoneFr, telHref } from '@/lib/phone';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ContentShell } from '@/components/content/ContentShell';
import { HelpBrowser, type HelpBrowserEntry } from '@/components/help/HelpBrowser';
import { Icon } from '@/components/ui/Icon';

/** La rubrique des questions propres au club, quand elle n'en précise pas une. */
const CLUB_CATEGORY = 'Le club';

/** L'ordre des rubriques suit l'ordre d'arrivée des entrées : le backend (playerHelp)
 *  les émet déjà groupées par rubrique — pas de liste dupliquée côté front. */
function categoriesInOrder(entries: { category: string }[]): string[] {
  const order: string[] = [];
  for (const e of entries) if (!order.includes(e.category)) order.push(e.category);
  return order;
}

/** Aide joueur : le club est l'interlocuteur de 1er niveau (modèle 2 étages, cf. spec support). */
export default function AidePage() {
  const { slug, club } = useClub();
  const router = useRouter();
  const { th } = useTheme();
  const [pres, setPres] = useState<ClubPresentation | null>(null);
  const [faq, setFaq] = useState<PublicClubFaq | null>(null);
  const [faqFailed, setFaqFailed] = useState(false);

  // Hôte plateforme : l'aide joueur n'a pas de club → la FAQ plateforme fait foi.
  useEffect(() => { if (slug === null) router.replace('/faq'); }, [slug, router]);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    api.getClubPresentation(slug).then((p) => { if (!cancelled) setPres(p); }).catch(() => {});
    api.getClubFaq(slug).then((f) => { if (!cancelled) setFaq(f); }).catch(() => { if (!cancelled) setFaqFailed(true); });
    return () => { cancelled = true; };
  }, [slug]);

  const entries: HelpBrowserEntry[] = useMemo(() => {
    if (!faq) return [];
    return [
      ...faq.socle,
      ...faq.custom.map((c) => ({ id: c.id, category: c.category || CLUB_CATEGORY, question: c.question, answer: c.answer })),
    ];
  }, [faq]);
  const categories = useMemo(() => categoriesInOrder(entries), [entries]);

  if (slug === null) return null;

  const phone = pres?.contactPhone?.trim() || null;
  const phoneHref = telHref(phone);
  const email = pres?.contactEmail?.trim() || null;
  const hours = pres?.openingHoursText?.trim() || null;
  const card: React.CSSProperties = { background: th.surface, border: `1px solid ${th.line}`, borderRadius: 14, padding: '16px 18px' };
  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, fontFamily: th.fontUI, fontSize: 14.5, color: th.text };

  return (
    <ContentShell>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        <h1 style={{ fontFamily: th.fontUI, fontSize: 28, fontWeight: 800, letterSpacing: -0.4, color: th.text, margin: 0 }}>Aide</h1>

        <section aria-label="Contacter le club" style={card}>
          <h2 style={{ fontFamily: th.fontUI, fontSize: 16, fontWeight: 700, color: th.text, margin: '0 0 10px' }}>
            Contacter {club?.name ?? 'le club'}
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {club?.address && (
              <div style={row}><Icon name="pin" size={16} color={th.textMute} />{club.address}{club.city ? `, ${club.city}` : ''}</div>
            )}
            {phone && (
              <div style={row}>
                <Icon name="phone" size={16} color={th.textMute} />
                {/* ⚠️ Texte libre : sans numéro appelable on affiche la ligne sans en faire un
                    lien, plutôt qu'un `tel:` qui n'appelle personne. */}
                {phoneHref
                  ? <a href={phoneHref} style={{ color: th.accentInk, fontWeight: 600 }}>{formatPhoneFr(phone)}</a>
                  : <span>{phone}</span>}
              </div>
            )}
            {email && (
              <div style={row}>
                <Icon name="mail" size={16} color={th.textMute} />
                <a href={`mailto:${email}`} style={{ color: th.accentInk, fontWeight: 600 }}>{email}</a>
              </div>
            )}
            {hours && (
              <div style={row}><Icon name="clock" size={16} color={th.textMute} />{hours}</div>
            )}
            {!phone && !email && (
              <p style={{ margin: 0, fontFamily: th.fontUI, fontSize: 14, color: th.textMute }}>
                Renseignez-vous directement à l'accueil du club.
              </p>
            )}
          </div>
        </section>

        <h1 style={{ fontFamily: th.fontUI, fontSize: 20, fontWeight: 800, letterSpacing: -0.3, color: th.text, margin: 0 }}>
          Questions fréquentes
        </h1>
        {faqFailed ? (
          <p style={{ color: th.textFaint }}>La FAQ est momentanément indisponible.</p>
        ) : !faq ? (
          <p style={{ color: th.textFaint }}>Chargement…</p>
        ) : (
          <HelpBrowser entries={entries} categories={categories} />
        )}
      </div>
    </ContentShell>
  );
}
