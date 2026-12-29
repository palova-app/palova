'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon, IconName } from '@/components/ui/Icon';
import { closingSoon } from '@/lib/admin/dashboard';

/**
 * La file d'actions du tableau de bord : ce qui attend une décision aujourd'hui.
 *
 * ⚠️ Le tableau de bord MONTRE et EMMÈNE, il ne tranche jamais : chaque ligne est un lien
 * vers la surface qui porte déjà le geste, ses gardes et ses confirmations. Rejouer
 * un geste ici créerait une deuxième vérité à tenir alignée.
 *
 * ⚠️ Une file vide ne s'affiche pas : pas de « 0 », pas de coche verte. Un club sain ne voit
 * simplement rien — et si toutes les files sont vides, le bloc entier disparaît.
 */
export function DashboardTodo({ clubId, token, isAdmin, outstanding }: {
  clubId: string;
  token: string;
  isAdmin: boolean;
  outstanding: string | undefined;
}) {
  const { th } = useTheme();
  const [reports, setReports] = useState(0);
  const [closing, setClosing] = useState(0);
  const [noShow, setNoShow] = useState<{ count: number; oldestDate: string | null }>({ count: 0, oldestDate: null });
  const [preRegs, setPreRegs] = useState(0);
  const [failures, setFailures] = useState<Record<string, boolean>>({});
  const [attempt, setAttempt] = useState(0);

  // Une panne ne vaut pas zéro : chaque source garde un avertissement jusqu'à sa reprise.
  useEffect(() => {
    let annule = false;
    const failed = (source: string, value: boolean) => { if (!annule) setFailures((current) => ({ ...current, [source]: value })); };
    if (isAdmin) {
      api.adminListReports(clubId, token, 'OPEN')
        .then((r) => { if (!annule) setReports(r.items.length); failed('Signalements', false); })
        .catch(() => { failed('Signalements', true); });
      // Gaté ADMIN comme la route qui porte le geste : un STAFF y prendrait un 403 en boucle,
      // pour une ligne dont il ne pourrait rien faire.
      api.adminNoShowBacklog(clubId, token)
        .then((b) => { if (!annule) setNoShow(b); failed('Absences facturables', false); })
        .catch(() => { failed('Absences facturables', true); });
    }
    // Pré-inscriptions EN ATTENTE seulement : les acceptées attendent le joueur, pas le club.
    Promise.resolve().then(() => api.adminListPreRegistrations(clubId, token))
      .then((rows) => { if (!annule) setPreRegs((rows ?? []).filter((r) => r.status === 'PENDING').length); failed('Pré-inscriptions', false); })
      .catch(() => { failed('Pré-inscriptions', true); });
    api.adminGetTournaments(clubId, token)
      .then((rows) => { if (!annule) setClosing(closingSoon(rows, new Date()).length); failed('Tournois', false); })
      .catch(() => { failed('Tournois', true); });
    return () => { annule = true; };
  }, [clubId, token, isAdmin, attempt]);

  const dû = Number(outstanding ?? 0);
  const lignes: { key: string; icon: IconName; label: string; href: string; cta: string }[] = [];
  if (dû > 0) lignes.push({
    key: 'due', icon: 'wallet',
    label: `${dû.toLocaleString('fr-FR', { minimumFractionDigits: 2 })} € restent à encaisser aujourd'hui`,
    // ⚠️ `?periode=jour` : ce montant est celui de la JOURNÉE, alors que la caisse s'ouvre sur
    // « À venir ». En soirée, le lien tombait sur « Aucune réservation » juste après avoir
    // annoncé un reste dû — le gérant croyait à un bug de la caisse.
    href: '/admin/encaissement?periode=jour', cta: 'Encaisser',
  });
  // ⚠️ Le « reste dû » ci-dessus ne parle QUE d'aujourd'hui : sans cette ligne, une absence
  // d'hier n'apparaissait nulle part et le club devait s'en souvenir seul. Le lien ouvre la
  // journée la plus ANCIENNE — c'est la plus près d'être oubliée, et le geste y est.
  if (isAdmin && noShow.count > 0 && !failures['Absences facturables']) lignes.push({
    key: 'noshow', icon: 'card',
    label: `${noShow.count} absence${noShow.count > 1 ? 's' : ''} facturable${noShow.count > 1 ? 's' : ''} (créneau passé, non réglé, carte enregistrée)`,
    href: `/admin/encaissement?periode=jour${noShow.oldestDate ? `&date=${noShow.oldestDate}` : ''}`,
    cta: 'Facturer',
  });
  if (isAdmin && reports > 0 && !failures.Signalements) lignes.push({
    key: 'reports', icon: 'flag',
    label: `${reports} message${reports > 1 ? 's' : ''} signalé${reports > 1 ? 's' : ''}`,
    href: '/admin/moderation', cta: 'Examiner',
  });
  if (preRegs > 0 && !failures['Pré-inscriptions']) lignes.push({
    key: 'prereg', icon: 'ticket',
    label: `${preRegs} pré-inscription${preRegs > 1 ? 's' : ''} à étudier`,
    href: '/admin/members#pre-inscriptions', cta: 'Étudier',
  });
  if (closing > 0 && !failures.Tournois) lignes.push({
    key: 'closing', icon: 'trophy',
    label: `${closing} tournoi${closing > 1 ? 's' : ''} ferme${closing > 1 ? 'nt' : ''} ses inscriptions sous 48 h, avec des places libres`,
    href: '/admin/tournaments', cta: 'Relancer',
  });

  const missing = Object.keys(failures).filter((source) => failures[source] && (isAdmin || !['Signalements', 'Absences facturables'].includes(source)));
  if (lignes.length === 0 && missing.length === 0) return null;

  return (
    <section
      aria-label="À traiter"
      style={{ background: th.surface, borderRadius: 18, padding: '16px 18px', boxShadow: `inset 0 0 0 1px ${th.line}`, marginBottom: 16 }}
    >
      <h2 style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase', color: th.accentInk, margin: '0 0 10px' }}>
        À traiter
      </h2>
      {!!missing.length && <p role="alert" style={{ color: th.textMute, fontSize: 13 }}>
        Certaines alertes n’ont pas pu être vérifiées : {missing.join(', ')}.{' '}
        <button type="button" onClick={() => setAttempt((n) => n + 1)} style={{ color: th.accentInk, background: 'none', border: 0, cursor: 'pointer', textDecoration: 'underline' }}>Réessayer</button>
      </p>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {lignes.map((l) => (
          <li key={l.key} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Icon name={l.icon} size={17} color={th.textMute} />
            <span style={{ fontFamily: th.fontUI, fontSize: 14, color: th.text }}>{l.label}</span>
            <Link
              href={l.href}
              style={{ marginLeft: 'auto', fontFamily: th.fontUI, fontSize: 13.5, fontWeight: 700, color: th.accentInk, textDecoration: 'none' }}
            >
              {l.cta}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
