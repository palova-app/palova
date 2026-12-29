'use client';
import { useState, useSyncExternalStore } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Logotype } from '@/components/ui/atoms';
import { PlatformLink } from '@/components/ui/PlatformLink';
import { clubUrl } from '@/lib/access/clubUrl';
import { goToInviteCode } from '@/lib/access/inviteNavigate';

// Remplace la fenêtre grise du navigateur pour tout visiteur sans code : un curieux, un robot
// d'indexation, ou le collègue à qui un gérant a transféré l'adresse sans le lien complet.
// C'est ce dernier cas qui justifie le champ de saisie.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function normalize(raw: string): string | null {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length !== 6) return null;
  for (const ch of cleaned) if (!ALPHABET.includes(ch)) return null;
  return cleaned;
}

/** La démo générale, sur la racine visitée ; l'hôte n'est connu que du navigateur. */
const DEMO_FALLBACK = 'https://demo.palova.fr/';
const noSubscribe = () => () => {};

export default function InvitationPage() {
  const { th } = useTheme();
  const demoUrl = useSyncExternalStore(noSubscribe, () => clubUrl('demo'), () => DEMO_FALLBACK);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalize(value);
    if (!code) { setError('Ce code n’est pas valide. Il fait 6 caractères.'); return; }
    goToInviteCode(code);
  };

  return (
    <main style={{
      minHeight: '100vh', background: th.bg, color: th.text, fontFamily: th.fontUI,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
    }}>
      <div style={{ width: '100%', maxWidth: 420, textAlign: 'center' }}>
        <Logotype size={26} />
        <h1 style={{ fontFamily: th.fontTitle, fontSize: 26, fontWeight: 400, margin: '20px 0 10px' }}>
          Cette page est sur invitation
        </h1>
        <p style={{ color: th.textMute, fontSize: 15, lineHeight: 1.6, margin: '0 0 24px' }}>
          Vous avez reçu un lien d’accès ? Ouvrez-le, il vous fera entrer directement.
          Si vous n’avez que le code, collez-le ici.
        </p>
        <form onSubmit={submit} style={{ display: 'flex', gap: 8 }}>
          <label htmlFor="invite-code" style={{
            position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)',
          }}>Votre code</label>
          <input
            id="invite-code" value={value} autoComplete="off"
            onChange={(e) => { setValue(e.target.value); setError(null); }}
            placeholder="Votre code"
            style={{
              flex: 1, padding: '12px 14px', borderRadius: 10, border: `1px solid ${th.line}`,
              background: th.surface, color: th.text, fontSize: 15, letterSpacing: 2,
              textTransform: 'uppercase', fontFamily: th.fontMono,
            }}
          />
          <button type="submit" style={{
            padding: '12px 20px', borderRadius: 10, border: 'none', cursor: 'pointer',
            background: th.accent, color: th.onAccent, fontSize: 15, fontWeight: 700,
          }}>Entrer</button>
        </form>
        {/* Hauteur réservée : sans elle, l'apparition du message pousse le pied de page. */}
        <div style={{ minHeight: 22, marginTop: 10, fontSize: 13, color: th.danger }}>{error}</div>
        <p style={{ margin: '14px 0 0', fontSize: 15, lineHeight: 1.6, color: th.textMute }}>
          Pas de code ? <a href={demoUrl} style={{ color: th.text, fontWeight: 700 }}>Visitez la démo</a>, ouverte à
          tous, ou <PlatformLink path="/pour-les-clubs" style={{ color: th.text, fontWeight: 700 }}>découvrez Palova</PlatformLink>.
        </p>
        <p style={{ marginTop: 20, fontSize: 13, color: th.textFaint }}>
          <a href="mailto:contact@palova.fr?subject=Acc%C3%A8s%20%C3%A0%20la%20d%C3%A9monstration"
             style={{ color: th.textFaint }}>Nous écrire</a> pour demander un accès.
        </p>
      </div>
    </main>
  );
}
