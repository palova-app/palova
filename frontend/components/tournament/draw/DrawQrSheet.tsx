'use client';
import { useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { SheetShell } from '@/components/ui/SheetShell';
import { Btn } from '@/components/ui/atoms';
import { QrCode } from '@/components/ui/QrCode';

/**
 * Le QR que le club affiche ou imprime : les joueurs le scannent et tombent sur la page du
 * tournoi — leur match, leur terrain, leur heure, le tableau et le classement.
 *
 * ⚠️ **L'adresse est ÉCRITE sous le code**, pas seulement encodée. Un QR ne se recopie pas :
 * le joueur dont l'appareil photo ne veut rien savoir n'a aucun autre moyen d'arriver, et
 * c'est exactement celui qu'on est en train de perdre.
 *
 * ⚠️ **Le QR pointe la page PUBLIQUE, jamais le cockpit.** Il finit affiché au mur.
 */
export function DrawQrSheet({ tournamentId, tournamentName, onClose }: {
  tournamentId: string;
  tournamentName: string;
  onClose: () => void;
}) {
  const { th } = useTheme();
  // `window` n'existe pas au rendu serveur : l'URL n'est connue qu'une fois monté.
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { setUrl(`${window.location.origin}/tournois/${tournamentId}`); }, [tournamentId]);

  /** Enregistre le QR en SVG — vectoriel, donc net sur une affiche A4 comme sur un A0. */
  const download = () => {
    const svg = document.getElementById('pl-draw-qr')?.querySelector('svg');
    if (!svg) return;
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = `qr-${tournamentId}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(href);
  };

  return (
    <SheetShell onClose={onClose} label="QR code pour les joueurs">
      <div style={{ padding: '4px 4px 8px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <div style={{ fontFamily: th.fontDisplay, fontWeight: 700, fontSize: 18, color: th.text }}>
            QR code pour les joueurs
          </div>
          <p style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, margin: '6px 0 0', lineHeight: 1.5 }}>
            Affichez-le au comptoir ou au bord des terrains. En le scannant, un joueur arrive sur
            la page du tournoi : son match, son terrain, son heure, le tableau et le classement.
          </p>
        </div>

        <div id="pl-draw-qr" style={{
          alignSelf: 'center', background: '#fff', padding: 14, borderRadius: 14,
          boxShadow: `inset 0 0 0 1px ${th.line}`,
        }}>
          {url
            ? <QrCode value={url} size={240} title={`Page du tournoi ${tournamentName}`} />
            : <div style={{ width: 240, height: 240 }} />}
        </div>

        {url && (
          <div style={{
            fontFamily: th.fontMono, fontSize: 12.5, color: th.textMute,
            textAlign: 'center', wordBreak: 'break-all', lineHeight: 1.5,
          }}>{url}</div>
        )}

        <Btn variant="surface" onClick={download} style={{ height: 42, fontSize: 13.5 }}>
          Télécharger le QR
        </Btn>
      </div>
    </SheetShell>
  );
}
