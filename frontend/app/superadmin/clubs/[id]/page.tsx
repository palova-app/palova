'use client';
import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/hooks/useAuth';
import { api, ImpersonationTarget, PlatformClubDetail } from '@/lib/api';
import { startClubImpersonation } from '@/lib/session/postAuth';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { dangerBanner } from '@/lib/theme/theme';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ChangeSlugDialog } from '@/components/superadmin/ChangeSlugDialog';
import { CountBarsChart } from '@/components/superadmin/CountBarsChart';
import { KpiCard } from '@/components/superadmin/KpiCard';
import { formatDate } from '@/lib/platform/platformBilling';
import { CANONICAL_ROOT } from '@/lib/access/roots';

const STRIPE_ACCOUNT_STATUS_LABEL: Record<PlatformClubDetail['stripe']['accountStatus'], string> = {
  NONE: 'non connecté', PENDING: 'onboarding incomplet', ACTIVE: 'actif', RESTRICTED: 'restreint',
};

export default function SuperAdminClubDetail() {
  const { th } = useTheme();
  const { token } = useAuth();
  const params = useParams();
  const id = typeof params.id === 'string' ? params.id : Array.isArray(params.id) ? params.id[0] : '';

  const [club, setClub] = useState<PlatformClubDetail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'status' | 'slug' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [targetQuery, setTargetQuery] = useState('');
  const [targets, setTargets] = useState<ImpersonationTarget[]>([]);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [impersonationError, setImpersonationError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!token || !id) return;
    setNotFound(false); setLoadError(null);
    api.platformClubDetail(id, token).then(setClub).catch((err) => {
      // Un backend indisponible n'est PAS « ce club est introuvable » (audit superadmin §6.2) :
      // le premier annonce un fait sur les données, le second une panne — les confondre envoie
      // l'opérateur chercher un club qui existe très bien.
      if ((err as Error).message === 'CLUB_NOT_FOUND') setNotFound(true);
      else setLoadError('Impossible de charger la fiche du club. Réessayez.');
    });
  }, [token, id]);

  useEffect(load, [load]);

  async function run(fn: () => Promise<unknown>, badMsg: string) {
    if (!token || busy) return;
    setBusy(true); setError(null);
    try { await fn(); setDialog(null); load(); }
    catch (err) {
      const m = (err as Error).message;
      setError(m === 'NO_SUBSCRIPTION' ? "Ce club n'a pas d'abonnement actif." : badMsg);
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (!token || !club || targetQuery.trim().length === 0) { setTargets([]); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      api.platformSearchImpersonationTargets(club.id, targetQuery, token)
        .then((r) => { if (!cancelled) setTargets(r.items); })
        .catch(() => { if (!cancelled) setTargets([]); });
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [token, club, targetQuery]);

  async function startImpersonation(target: ImpersonationTarget) {
    if (!token || !club) return;
    setStartingId(target.userId); setImpersonationError(null);
    try {
      const res = await api.platformStartImpersonation(club.id, target.userId, undefined, token);
      startClubImpersonation(res.session.clubSlug, '/admin', club.id);
    } catch {
      setImpersonationError('Échec du démarrage. Réessayez.');
      setStartingId(null);
    }
  }

  const card: React.CSSProperties = {
    background: th.bgElev, border: `1px solid ${th.line}`, borderRadius: 14, padding: '18px 20px', marginBottom: 16,
  };
  const actionBtn: React.CSSProperties = {
    border: `1px solid ${th.line}`, background: 'transparent', color: th.text,
    borderRadius: 9, padding: '8px 14px', cursor: 'pointer', fontSize: 13.5, fontWeight: 600,
  };
  const sectionTitle: React.CSSProperties = { fontFamily: th.fontUI, fontWeight: 700, fontSize: 14, color: th.text, marginBottom: 12 };

  if (notFound || loadError) {
    return (
      <div>
        <Link href="/superadmin/clubs" style={{ color: th.textMute, fontSize: 13.5, textDecoration: 'none' }}>← Clubs</Link>
        <p style={{ color: loadError ? th.danger : th.textFaint, fontFamily: th.fontUI, marginTop: 20 }}>
          {loadError ?? 'Ce club est introuvable.'}
        </p>
      </div>
    );
  }
  if (!club) return <div style={{ color: th.textFaint, fontFamily: th.fontUI }}>Chargement…</div>;

  return (
    <div>
      <Link href="/superadmin/clubs" style={{ color: th.textMute, fontSize: 13.5, textDecoration: 'none' }}>← Clubs</Link>

      {/* Identité */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '12px 0 6px', flexWrap: 'wrap' }}>
        <h1 style={{ fontFamily: th.fontDisplay, fontSize: 30, fontWeight: 700, color: th.text, margin: 0 }}>{club.name}</h1>
        <span style={{ fontSize: 12.5, fontWeight: 700, color: club.status === 'ACTIVE' ? th.accentInk : th.textFaint }}>
          {club.status === 'ACTIVE' ? 'Actif' : 'Suspendu'}
        </span>
      </div>
      <a href={`https://${club.slug}.${CANONICAL_ROOT}`} target="_blank" rel="noreferrer"
        style={{ fontFamily: th.fontMono, fontSize: 13, color: th.textMute, textDecoration: 'none' }}>
        {club.slug}.{CANONICAL_ROOT}
      </a>
      <div style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint, marginTop: 4 }}>
        {club.city ? `${club.city} · ` : ''}créé le {formatDate(club.createdAt)}
        {club.aliases.length > 0 && <> · alias : {club.aliases.join(', ')}</>}
      </div>
      {club.owners.length > 0 && (
        <div style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint, marginTop: 3 }}>
          Gérant{club.owners.length > 1 ? 's' : ''} : {club.owners.map((o) => o.email).join(', ')}
        </div>
      )}
      {club.siret && (
        <div style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, marginTop: 3 }}>
          SIRET : {club.siret}{club.siretLegalName ? ` · ${club.siretLegalName}` : ''}
          {' · '}{club.siretVerifiedAt ? 'vérifié' : 'non vérifié'}
        </div>
      )}
      {/* Sans ce statut, l'appel support n°1 (« mes joueurs ne peuvent pas payer ») est
          indiagnostiquable depuis la console (audit superadmin §10). */}
      <div style={{
        fontFamily: th.fontUI, fontSize: 13, marginTop: 3,
        color: club.stripe.accountStatus === 'ACTIVE' ? th.accentInk
          : club.stripe.accountStatus === 'RESTRICTED' ? th.danger
          : club.stripe.accountStatus === 'PENDING' ? th.warning : th.textFaint,
      }}>
        Stripe Connect {STRIPE_ACCOUNT_STATUS_LABEL[club.stripe.accountStatus]}
      </div>

      {/* Actions club */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '16px 0 22px' }}>
        <button style={actionBtn} onClick={() => setDialog('status')}>
          {club.status === 'ACTIVE' ? 'Suspendre' : 'Réactiver'}
        </button>
        <button style={actionBtn} onClick={() => setDialog('slug')}>Changer l&apos;alias</button>
      </div>

      {error && (
        <div style={{ ...dangerBanner(th), marginBottom: 16 }}>{error}</div>
      )}

      <section style={card}>
        <div style={sectionTitle}>Diagnostiquer en tant que…</div>
        <input
          value={targetQuery}
          onChange={(e) => setTargetQuery(e.target.value)}
          placeholder="Rechercher un membre (nom, email)…"
          style={{
            display: 'block', width: '100%', maxWidth: 360, padding: '9px 13px',
            borderRadius: 10, border: `1px solid ${th.line}`, background: th.bg,
            color: th.text, fontFamily: th.fontUI, fontSize: 13.5, outline: 'none', marginBottom: 10,
          }}
        />
        {impersonationError && (
          <div style={{ ...dangerBanner(th), marginBottom: 10 }}>{impersonationError}</div>
        )}
        {targets.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {targets.map((t) => (
              <div key={t.userId} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                padding: '8px 12px', borderRadius: 10, background: th.surface2,
              }}>
                <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.text }}>
                  {t.name} <span style={{ color: th.textFaint, fontSize: 12 }}>· {t.role} · {t.email}</span>
                </div>
                <button
                  disabled={startingId === t.userId}
                  onClick={() => startImpersonation(t)}
                  style={actionBtn}
                >
                  {startingId === t.userId ? '…' : `Se connecter en tant que ${t.name}`}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Membres actifs 90 j (l'abonnement club, qui en dépendait, est supprimé depuis le 2026-11-28) */}
      <section style={card}>
        <div style={sectionTitle}>Membres actifs (90 jours)</div>
        <div style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>
          <strong>{club.billing.activeMembers}</strong> membres actifs
          {club.billing.countedAt && <> · compté le {formatDate(club.billing.countedAt)}</>}
        </div>
        <div style={{ marginTop: 12 }}>
          <button style={actionBtn} onClick={() => run(
            () => api.platformRecountActiveMembers(club.id, token!),
            'Échec du recomptage.',
          )}>
            Recompter
          </button>
        </div>
      </section>

      {/* Activité */}
      <section style={card}>
        <div style={sectionTitle}>Activité — réservations confirmées / mois</div>
        <CountBarsChart series={club.activity.reservationsByMonth} unit="résas" />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 12, marginTop: 16 }}>
          <KpiCard label="Résas 30 j" value={club.activity.reservations30d} />
          <KpiCard label="Adhérents" value={club.counts.adherents} />
          <KpiCard label="Terrains" value={club.counts.resources} />
          <KpiCard label="Tournois" value={club.counts.tournaments} />
          <KpiCard label="Events" value={club.counts.events} />
        </div>
        <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint, marginTop: 12 }}>
          Dernière réservation : {formatDate(club.activity.lastReservationAt)}
        </div>
      </section>

      {/* Dialogues */}
      {dialog === 'status' && (
        <ConfirmDialog
          title={club.status === 'ACTIVE' ? `Suspendre ${club.name} ?` : `Réactiver ${club.name} ?`}
          message={club.status === 'ACTIVE'
            ? "Le club disparaîtra de l'annuaire public et sa page ne sera plus accessible."
            : "Le club redeviendra visible dans l'annuaire et sa page sera de nouveau accessible."}
          confirmLabel={club.status === 'ACTIVE' ? 'Suspendre' : 'Réactiver'}
          busy={busy}
          error={error}
          onConfirm={() => run(
            () => api.platformSetClubStatus(club.id, club.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE', token!),
            'Échec de la mise à jour du statut.',
          )}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog === 'slug' && (
        <ChangeSlugDialog club={{ id: club.id, slug: club.slug, name: club.name }}
          onDone={() => { setDialog(null); load(); }} onCancel={() => setDialog(null)} />
      )}
    </div>
  );
}
