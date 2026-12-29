'use client';
import { useEffect, useState } from 'react';
import { api, type TournamentDetail } from '@/lib/api';
import { countdownParts } from '@/lib/booking/bookingWindow';
import { QrCode } from '@/components/ui/QrCode';
import { TournoiPaletteProvider } from '@/components/tournament/TournoiPaletteProvider';
import { digits, display, glass, label, useTvLook } from './tvLook';
import { TvBackdrop, TvStyles } from './TvScenes';

/**
 * **Avant le lancement** — l'affiche du tournoi, et le compte à rebours.
 *
 * C'était une phrase grise au milieu d'un écran vide : « L'écran s'ouvrira au lancement du
 * tableau. » Or c'est l'état où la télé passe le plus de temps le matin, pendant que les joueurs
 * arrivent, s'échauffent et cherchent l'heure du premier match. Elle montre donc le tournoi en
 * affiche, le temps qui reste, et le QR pour suivre sur son téléphone.
 *
 * ⚠️ La fiche du tournoi est une lecture PUBLIQUE et silencieuse : si elle échoue, l'écran
 * retombe sur la phrase d'attente — il ne doit jamais afficher une erreur sur la télé du club.
 * ⚠️ Le compte à rebours est SEGMENTÉ (`countdownParts`), jamais un `hh:mm:ss` : « 23:00:00 »
 * ressemble à une heure de la journée. Au-delà d'un jour, il compte en jours.
 * ⚠️ Le sondage du tableau continue derrière (dans `DrawTv`) : l'écran s'allume tout seul.
 */
export function TvWaiting({ tournamentId, shareUrl }: { tournamentId: string; shareUrl: string | null }) {
  const [t, setT] = useState<TournamentDetail | null>(null);
  useEffect(() => {
    let alive = true;
    // `Promise.resolve` : même une réponse absente (un appel qui ne rend rien) ne casse pas la télé.
    Promise.resolve(api.getTournament(tournamentId)).then((d) => { if (alive && d) setT(d); }).catch(() => {});
    return () => { alive = false; };
  }, [tournamentId]);
  return (
    <TournoiPaletteProvider palette={t?.palette}>
      <Poster t={t} shareUrl={shareUrl} />
    </TournoiPaletteProvider>
  );
}

function Poster({ t, shareUrl }: { t: TournamentDetail | null; shareUrl: string | null }) {
  const l = useTvLook();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, []);

  const start = t ? new Date(t.startTime).getTime() : null;
  const left = start != null && now != null ? start - now : null;
  const days = left != null ? Math.floor(left / 86_400_000) : 0;
  const when = t ? new Date(t.startTime).toLocaleString('fr-FR', {
    weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
    timeZone: t.club?.timezone,
  }) : '';
  const parts = left != null && left > 0
    ? (days >= 1 ? [{ value: String(days), unit: days > 1 ? 'jours' : 'jour' }] : countdownParts(left))
    : [];

  return (
    <div style={{
      minHeight: '100vh', position: 'relative', overflow: 'hidden', color: l.ink, fontFamily: l.font,
      display: 'flex', alignItems: 'center', padding: '6vh 7vw', gap: '5vw',
    }}>
      <TvStyles />
      <TvBackdrop l={l} />
      <div style={{ flex: 1, minWidth: 0, position: 'relative', zIndex: 1 }}>
        {t ? (
          <>
            <div className="tv-enter" style={{ ...label(l, 26, 700), color: l.accent }}>
              {t.club?.name}{t.category ? ` · ${t.category}` : ''}
            </div>
            <h1 className="tv-rise" style={{ margin: '18px 0 0', ...display(l, 128, 850), lineHeight: 0.95, animationDelay: '120ms' }}>
              {t.name}
            </h1>
            <div className="tv-enter" style={{ ...label(l, 32, 600), color: l.ink, marginTop: 28, animationDelay: '350ms' }}>
              {when.charAt(0).toUpperCase() + when.slice(1)}
            </div>
            {parts.length > 0 && (
              <div className="tv-enter" style={{ display: 'flex', alignItems: 'flex-end', gap: 18, marginTop: 48, animationDelay: '550ms' }}>
                {parts.map((p) => (
                  <div key={p.unit} style={{ ...glass(l, 30), padding: '22px 30px 18px', minWidth: 170, textAlign: 'center' }}>
                    <div style={{ ...digits(l, 128, 850), lineHeight: 0.9, color: l.accent }}>{p.value}</div>
                    <div style={{ ...label(l, 22, 600), marginTop: 10 }}>{p.unit}</div>
                  </div>
                ))}
                <div style={{ ...label(l, 30, 600), marginBottom: 22, marginLeft: 10 }}>avant le début</div>
              </div>
            )}
            <div className="tv-enter" style={{ ...label(l, 22, 500), marginTop: 44, animationDelay: '700ms' }}>
              {left != null && left <= 0 ? 'Le tableau va être lancé. ' : ''}L&apos;écran s&apos;allumera tout seul au lancement du tableau.
            </div>
          </>
        ) : (
          <>
            <div style={{ ...display(l, 72, 800) }}>L&apos;écran s&apos;ouvrira au lancement du tableau.</div>
            <div style={{ ...label(l, 24, 500), marginTop: 18 }}>
              Laissez cette page ouverte : elle démarrera toute seule.
            </div>
          </>
        )}
      </div>

      {shareUrl && (
        <div className="tv-pop" style={{ ...glass(l, 34), position: 'relative', zIndex: 1, flexShrink: 0, textAlign: 'center', padding: 26, animationDelay: '800ms' }}>
          <div style={{ background: '#fff', padding: 18, borderRadius: 22 }}>
            <QrCode value={shareUrl} size={250} title="Page du tournoi" />
          </div>
          <div style={{ ...display(l, 30, 800), marginTop: 20 }}>Suivez le tournoi</div>
          <div style={{ ...label(l, 18, 500), marginTop: 6 }}>Votre match, votre terrain, votre heure.</div>
        </div>
      )}
    </div>
  );
}
