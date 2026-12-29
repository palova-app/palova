'use client';
import { useState, useEffect, CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useOverlayClose } from '@/lib/hooks/useOverlayClose';
import { dangerBanner } from '@/lib/theme/theme';
import { api } from '@/lib/api';
import { Btn, Segmented } from '@/components/ui/atoms';
import { PillChoice } from '@/components/profile/ProfileFields';

type Tab = 'existing' | 'new';

// Dialog unifié d'ajout de membre : onglet « Compte existant » (par email) / « Nouveau compte » (création).
export function AddMemberDialog({ clubId, token, onClose, onAdded }: {
  clubId: string;
  token: string;
  onClose: () => void;
  onAdded: () => Promise<void>;
}) {
  const { th } = useTheme();
  const veil = useOverlayClose(onClose);
  const [tab, setTab] = useState<Tab>('existing');
  const [email, setEmail] = useState('');
  const [nm, setNm] = useState<{ firstName: string; lastName: string; email: string; phone: string; membershipNo: string; sex: 'MALE' | 'FEMALE' | null }>(
    { firstName: '', lastName: '', email: '', phone: '', membershipNo: '', sex: null },
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const input: CSSProperties = { border: `1px solid ${th.line}`, background: th.bg, color: th.text, borderRadius: 9, padding: '10px 11px', fontFamily: th.fontUI, fontSize: 14, width: '100%' };
  const label: CSSProperties = { fontFamily: th.fontUI, fontSize: 12, fontWeight: 700, color: th.textMute, textTransform: 'uppercase', letterSpacing: 0.3, display: 'block', marginBottom: 5 };

  const addByEmail = async () => {
    if (!email.trim()) return;
    setBusy(true);
    try {
      setErr(null);
      await api.adminAddMemberByEmail(clubId, email.trim(), token);
      await onAdded();
      onClose();
    } catch (e) {
      const msg = (e as Error).message;
      setErr(msg === 'USER_NOT_FOUND' ? "Aucun compte avec cet email. Utilisez « Nouveau compte »." : msg);
    } finally { setBusy(false); }
  };

  const create = async () => {
    if (!nm.firstName.trim() || !nm.lastName.trim() || !nm.email.trim()) return;
    setBusy(true);
    try {
      setErr(null); setCreated(null);
      const { sex, ...rest } = nm;
      // ⚠️ Non renseigné = clé ABSENTE, jamais `null` : le serveur ne comble un trou que sur
      // une valeur reçue, et un compte déjà existant ne doit rien se faire réécrire.
      const r = await api.adminCreateMember(clubId, sex ? { ...rest, sex } : rest, token);
      setCreated(r.existed
        ? `Compte existant « ${nm.email} » ajouté comme membre.`
        : `Membre créé. Mot de passe temporaire à transmettre : ${r.tempPassword}`);
      setNm({ firstName: '', lastName: '', email: '', phone: '', membershipNo: '', sex: null });
      await onAdded();
    } catch (e) {
      setErr((e as Error).message === 'VALIDATION_ERROR' ? 'Prénom, nom et email requis.' : (e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <div {...veil} style={{ position: 'fixed', boxSizing: 'border-box', inset: 0, zIndex: 95, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}>
      <div role="dialog" aria-modal="true" aria-label="Ajouter un membre" onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', boxSizing: 'border-box', maxWidth: 440, background: th.surface, borderRadius: 18, boxShadow: th.shadow, padding: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <h2 style={{ fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 20, margin: 0, color: th.text }}>Ajouter un membre</h2>
          <button onClick={onClose} aria-label="Fermer" style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 22, lineHeight: 1 }}>×</button>
        </div>

        <div style={{ marginBottom: 16 }}>
          <Segmented<Tab>
            value={tab}
            onChange={(t) => { setTab(t); setErr(null); }}
            options={[{ value: 'existing', label: 'Compte existant' }, { value: 'new', label: 'Nouveau compte' }]}
          />
        </div>

        {err && <div style={{ ...dangerBanner(th), marginBottom: 12 }}>{err}</div>}
        {created && <div style={{ marginBottom: 12, background: `${th.accent}22`, color: th.text, borderRadius: 10, padding: '10px 12px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, userSelect: 'all' }}>{created}</div>}

        {tab === 'existing' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: 0 }}>Ajoute au club un joueur qui a déjà un compte Palova.</p>
            <div><span style={label}>Email d'un compte joueur</span><input aria-label="Email d'un compte joueur" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="joueur@exemple.fr" type="email" style={input} /></div>
            <Btn onClick={addByEmail} icon="plus" disabled={busy || !email.trim()} style={{ height: 46 }}>{busy ? '…' : 'Ajouter'}</Btn>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: 0 }}>Crée un compte joueur et l'ajoute au club. Un mot de passe temporaire s'affichera à transmettre.</p>
            <div style={{ display: 'flex', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}><span style={label}>Prénom</span><input aria-label="Prénom" value={nm.firstName} onChange={(e) => setNm({ ...nm, firstName: e.target.value })} style={input} /></div>
              <div style={{ flex: 1, minWidth: 0 }}><span style={label}>Nom</span><input aria-label="Nom" value={nm.lastName} onChange={(e) => setNm({ ...nm, lastName: e.target.value })} style={input} /></div>
            </div>
            <div><span style={label}>Email</span><input aria-label="Email" type="email" value={nm.email} onChange={(e) => setNm({ ...nm, email: e.target.value })} style={input} /></div>
            <div style={{ display: 'flex', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}><span style={label}>Téléphone</span><input aria-label="Téléphone" value={nm.phone} onChange={(e) => setNm({ ...nm, phone: e.target.value })} style={input} /></div>
              <div style={{ flex: 1, minWidth: 0 }}><span style={label}>N° adhérent</span><input aria-label="N° adhérent" value={nm.membershipNo} onChange={(e) => setNm({ ...nm, membershipNo: e.target.value })} style={input} /></div>
            </div>
            {/* ⚠️ Facultatif, comme partout ailleurs : sans lui le joueur naît `sex: null` et se
                voit refuser l'entrée d'une partie Féminine ou Mixte (`SEX_REQUIRED`). Même liste
                que « Créer un joueur » (Caisse, Ventes & journée…) et la fiche membre. */}
            <PillChoice<'MALE' | 'FEMALE'>
              label="Sexe" value={nm.sex} onChange={(v) => setNm({ ...nm, sex: v })}
              options={[{ value: 'MALE', label: 'Homme' }, { value: 'FEMALE', label: 'Femme' }]}
            />
            <Btn onClick={create} icon="plus" disabled={busy || !nm.firstName.trim() || !nm.lastName.trim() || !nm.email.trim()} style={{ height: 46 }}>{busy ? 'Création…' : 'Créer'}</Btn>
          </div>
        )}
      </div>
    </div>
  );
}
