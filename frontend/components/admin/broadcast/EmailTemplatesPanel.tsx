'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { api, AdminEmailSummary } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon, IconName } from '@/components/ui/Icon';
import { humanError } from '@/lib/errors';

const GROUP_META: Record<string, { label: string; icon: IconName; color: string }> = {
  inscriptions: { label: 'Inscriptions', icon: 'trophy', color: '#e8b04b' },
  organisateur: { label: 'Organisateur', icon: 'users', color: '#2bb6a3' },
  parties: { label: 'Parties ouvertes', icon: 'ball', color: '#5e93da' },
  reservations: { label: 'Réservations', icon: 'calendar', color: '#d98f4f' },
  messages: { label: 'Messagerie', icon: 'mail', color: '#8e7cc3' },
  matchs: { label: 'Matchs', icon: 'bolt', color: '#e0705a' },
  paiement: { label: 'Paiement', icon: 'euro', color: '#5bbd6e' },
  abonnements: { label: 'Abonnements', icon: 'ticket', color: '#5e93da' },
};
// Un groupe absent de cette liste rend ses emails INVISIBLES ici (le rendu filtre dessus) :
// toute nouvelle valeur de `EmailDef['group']` côté backend doit y être ajoutée.
const GROUP_ORDER = ['inscriptions', 'organisateur', 'parties', 'reservations', 'messages', 'matchs', 'paiement', 'abonnements'];

// Panneau « Emails automatiques » — ex-page /admin/emails (un simple sommaire des 18 modèles ;
// l'édition vit sur /admin/emails/[type]), absorbée le 2026-08-04 par l'onglet du même nom de
// /admin/broadcast (« Communication »).
export function EmailTemplatesPanel() {
  const { th } = useTheme();
  const { token, ready } = useAuth();
  const { club } = useClub();
  const clubId = club?.id;
  const [items, setItems] = useState<AdminEmailSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token || !clubId) return;
    setLoading(true);
    setError(null);
    try { setItems((await api.adminListEmails(clubId, token)).items); }
    catch (e) { setError(humanError(e)); }
    finally { setLoading(false); }
  }, [token, clubId]);

  useEffect(() => { if (ready && token && clubId) load(); }, [ready, token, clubId, load]);

  return (
    <div style={{ maxWidth: 1160 }}>
      <p style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, margin: '18px 0 28px' }}>
        Personnalisez le contenu de chaque email automatique — texte, mise en forme et photos, sans aucune technique.
      </p>
      {loading && <p style={{ fontFamily: th.fontUI, color: th.textFaint }}>Chargement…</p>}
      {error && <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.danger, margin: '0 0 20px' }}>{error}</p>}
      {GROUP_ORDER.map((g) => {
        const groupItems = items.filter((i) => i.group === g);
        if (groupItems.length === 0) return null;
        const meta = GROUP_META[g];
        return (
          <section key={g} style={{ marginBottom: 32 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 14px' }}>
              <span style={{ width: 34, height: 34, borderRadius: 10, background: `${meta.color}22`, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={meta.icon} size={17} color={meta.color} />
              </span>
              <h2 style={{ fontFamily: th.fontUI, fontSize: 16, fontWeight: 700, color: th.text, margin: 0 }}>{meta.label}</h2>
            </div>
            <div className="admin-cards-2col">
              {groupItems.map((it) => (
                <Link key={it.type} href={`/admin/emails/${it.type}`} style={{ textDecoration: 'none' }}>
                  <div style={{ background: th.bgElev, borderRadius: 14, padding: '14px 18px', border: `1px solid ${th.line}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700, color: th.text }}>{it.title}</div>
                      <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, marginTop: 2 }}>{it.description}</div>
                    </div>
                    <span style={{ flexShrink: 0, fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, padding: '3px 11px', borderRadius: 99, background: it.customized ? `${th.accent}22` : 'transparent', color: it.customized ? th.accentInk : th.textFaint, border: `1px solid ${it.customized ? th.accent : th.line}` }}>
                      {it.customized ? 'Personnalisé' : 'Défaut'}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
