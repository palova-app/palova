'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useClub } from '@/lib/club/ClubProvider';
import { useAuth } from '@/lib/hooks/useAuth';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api, LessonDetail, LessonParticipant, MyLessonEnrollment, EventParticipant } from '@/lib/api';
import { lessonKindLabel, capacityLabel, fillRatioLesson } from '@/lib/events/lessons';
import { formatDateTimeRange } from '@/lib/tournament/tournament';
import { Screen } from '@/components/ui/Screen';
import { Icon } from '@/components/ui/Icon';
import { ClubNav } from '@/components/layout/ClubNav';
import { ActivityHero, ActivityFact } from '@/components/agenda/ActivityHero';
import { PlayerPage } from '@/components/tournament/player/PlayerPage';
import { SharePanel } from '@/components/tournament/player/SharePanel';
import { agendaKindMeta } from '@/lib/agenda/calendar';
import { RegistrationCard, LeaveButton } from '@/components/agenda/RegistrationUI';
import { ParticipantsGrid } from '@/components/events/ParticipantsGrid';
import { dangerBanner } from '@/lib/theme/theme';

const ERROR_LABEL: Record<string, string> = {
  SELF_ENROLL_DISABLED: "L’inscription directe n’est pas disponible — contactez le club.",
  ENROLLMENT_LOCKED: "Trop tard pour se désinscrire — rapprochez-vous de l’accueil.",
  ALREADY_ENROLLED: "Vous êtes déjà inscrit à ce cours.",
  MEMBERSHIP_BLOCKED: "Votre compte est bloqué dans ce club — rapprochez-vous de l’accueil.",
};

/** Mappe un LessonParticipant vers la forme EventParticipant attendue par ParticipantsGrid. */
function toEventParticipant(p: LessonParticipant): EventParticipant {
  return {
    id: p.id,
    status: p.status as 'CONFIRMED' | 'WAITLISTED',
    user: { firstName: p.firstName, lastName: p.lastName, avatarUrl: p.avatarUrl },
  };
}

export default function LessonDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { club, loading } = useClub();
  const { token, ready } = useAuth();
  const { th } = useTheme();
  const router = useRouter();

  const [lesson, setLesson] = useState<LessonDetail | null>(null);
  const [participants, setParticipants] = useState<LessonParticipant[] | null>(null);
  const [myReg, setMyReg] = useState<MyLessonEnrollment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  // Horloge unique : null au premier rendu (hydration-safe).
  const [now, setNow] = useState<Date | null>(null);

  const load = useCallback(() => {
    const lessonPromise = api.getLesson(id).catch(() => null);
    lessonPromise.then((l) => { if (l) setLesson(l); else setNotFound(true); });
    api.getLessonParticipants(id).then(setParticipants).catch(() => setParticipants([]));
    if (token) {
      // Load lesson and enrollments in parallel, then match by lessonId (or seriesId in SERIES mode only)
      Promise.all([lessonPromise, api.getMyLessons(token).catch(() => [])])
        .then(([loadedLesson, list]) => {
          const found = list.find(
            (x) =>
              x.lesson.id === id ||
              (loadedLesson?.series?.enrollmentMode === 'SERIES' &&
                loadedLesson?.seriesId &&
                x.lesson.seriesId === loadedLesson.seriesId)
          ) ?? null;
          setMyReg(found);
        });
    }
  }, [id, token]);

  useEffect(() => { if (ready) load(); }, [ready, load]);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const t = setTimeout(tick, 0);
    const h = setInterval(tick, 60_000);
    return () => { clearTimeout(t); clearInterval(h); };
  }, []);

  if (loading || !club || (!lesson && !notFound)) {
    return (
      <div style={{ minHeight: '100vh', background: th.bg, color: th.textFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: th.fontUI }}>
        Chargement…
      </div>
    );
  }

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try { await fn(); load(); }
    catch (e) { const code = (e as Error).message; setError(ERROR_LABEL[code] ?? code); }
    finally { setBusy(false); }
  };

  if (notFound || !lesson) {
    return (
      <Screen>
        <div style={{ paddingBottom: 40 }}>
          <ClubNav club={club} />
          <div style={{ padding: '40px 20px', fontFamily: th.fontUI, color: th.textMute }}>
            Ce cours n'existe pas ou n'est plus visible.
          </div>
        </div>
      </Screen>
    );
  }

  const tz = lesson.club.timezone;
  const lessonStarted = new Date(lesson.reservation.startTime) <= new Date();
  const full = lesson.confirmedCount >= lesson.capacity;
  const left = lesson.capacity - lesson.confirmedCount;
  const places = left <= 0
    ? { text: "Complet · liste d'attente possible", urgent: false }
    : left <= 3
      ? { text: `Plus que ${left} place${left > 1 ? 's' : ''}`, urgent: true }
      : { text: `${left} places restantes`, urgent: false };

  const counter =
    capacityLabel(lesson.confirmedCount, lesson.capacity) + ' inscrits'
    + (lesson.waitlistCount > 0 ? ` · ${lesson.waitlistCount} en attente` : '');

  const facts: ActivityFact[] = [
    { icon: 'calendar', label: 'Horaire', value: formatDateTimeRange(lesson.reservation.startTime, lesson.reservation.endTime, tz) },
    { icon: 'user', label: 'Coach', value: lesson.coach.name },
    { icon: 'pin', label: 'Terrain', value: lesson.reservation.resource.name },
  ];

  const enrolled = myReg !== null;
  const waitlistPos = enrolled && participants
    ? (participants.filter((p) => p.status === 'WAITLISTED').findIndex((p) => p.id === myReg!.enrollmentId) + 1) || null
    : null;

  const mappedParticipants: EventParticipant[] | null = participants
    ? participants.map(toEventParticipant)
    : null;
  const confirmedCount = participants?.filter((p) => p.status === 'CONFIRMED').length ?? lesson.confirmedCount;
  const title = lesson.series?.title ?? 'Cours';
  const accent = agendaKindMeta('lesson', th.mode).color;
  const shareUrl = typeof window !== 'undefined' ? `${window.location.origin}/cours/${id}` : undefined;
  const primaryBtn = { border: 'none', cursor: 'pointer', background: th.accent, color: th.onAccent, borderRadius: 11, padding: '12px 16px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 14.5, opacity: busy ? 0.6 : 1 };

  // ⚠️ Même graphisme que la fiche tournoi (décision d'Emil du 2026-09-30) : la coquille
  // `PlayerPage` et `ActivityHero`, à la couleur des cours dans l'agenda, sans liseré.
  return (
    <PlayerPage nav={<ClubNav club={club} />} accent={accent}>
      <div className="tp-toolbar">
        <button onClick={() => router.push('/events')} className="tp-back">
          <Icon name="chevL" size={16} />Tous les events
        </button>
        {/* La barre pousse son DERNIER élément à droite (`.tp-toolbar > :last-child`) : sans
            partage ici, ce vide garde le retour à gauche. */}
        <span />
      </div>

      <ActivityHero
        accent={accent}
        pills={[{ label: lessonKindLabel(lesson.lessonKind), strong: true }]}
        strongIcon="users"
        deadline={lesson.reservation.startTime}
        now={now}
        title={title}
        clubName={lesson.club.name}
        startTime={lesson.reservation.startTime}
        timezone={tz}
        counter={counter}
        places={places}
        ratio={fillRatioLesson(lesson.confirmedCount, lesson.capacity)}
        facts={facts}
      />

      <div className="tp-home">
        <div className="tp-main">
          <div className="tp-panel tp-registration">
            {lesson.allowSelfEnroll && !enrolled && !lessonStarted && <h2 className="tp-registration-title">Votre inscription</h2>}
            {error && <div style={{ ...dangerBanner(th), marginBottom: 14 }}>{error}</div>}

            {/* Pas d'auto-inscription */}
            {!lesson.allowSelfEnroll && (
              <div className="tp-closed">
                <span className="tp-status-icon" aria-hidden="true"><Icon name="info" size={20} /></span>
                <div>
                  <h2>Inscription gérée par le club</h2>
                  <p>Contactez le club pour vous inscrire à ce cours.</p>
                </div>
              </div>
            )}

            {/* Non connecté */}
            {lesson.allowSelfEnroll && !token && ready && !lessonStarted && (
              <button onClick={() => router.push('/login')} style={primaryBtn}>Se connecter pour s&apos;inscrire</button>
            )}

            {/* Connecté, pas encore inscrit */}
            {lesson.allowSelfEnroll && token && !enrolled && !lessonStarted && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
                {full && (
                  <div style={{ fontFamily: th.fontUI, fontSize: 14, color: th.textMute, lineHeight: 1.5 }}>
                    Cours complet : vous serez placé en liste d&apos;attente.
                  </div>
                )}
                <button onClick={() => act(() => api.enrollLesson(id, token))} disabled={busy} style={primaryBtn}>
                  {busy ? '…' : full ? "Rejoindre la liste d'attente" : "S'inscrire"}
                </button>
              </div>
            )}

            {/* Cours déjà passé et non inscrit */}
            {lesson.allowSelfEnroll && !enrolled && lessonStarted && (
              <div className="tp-closed">
                <span className="tp-status-icon" aria-hidden="true"><Icon name="lock" size={20} /></span>
                <div>
                  <h2>Inscriptions closes</h2>
                  <p>Ce cours est passé — l&apos;inscription n&apos;est plus possible.</p>
                </div>
              </div>
            )}

            {/* Inscrit */}
            {lesson.allowSelfEnroll && token && enrolled && (
              <RegistrationCard
                confirmed={myReg!.status === 'CONFIRMED'}
                waitlistPos={waitlistPos}
                action={!lessonStarted ? (
                  <LeaveButton
                    onClick={() => act(() => api.cancelLessonEnrollment(id, token))}
                    disabled={busy}
                    label={busy ? '…' : 'Se désinscrire'}
                    full={false}
                    small
                  />
                ) : undefined}
                note={lessonStarted ? "Le cours a commencé — la désinscription se fait à l'accueil." : undefined}
              />
            )}
          </div>

          <section aria-label="Inscrits" className="tp-panel tp-pairs">
            <div className="tp-pairs-heading">
              <span className="tp-status-icon" aria-hidden="true"><Icon name="users" size={20} /></span>
              <h2>Inscrits · {confirmedCount}</h2>
            </div>
            <ParticipantsGrid participants={mappedParticipants} myRegId={myReg?.enrollmentId} />
          </section>
        </div>

        <aside className="tp-aside">
          {shareUrl && (
            <SharePanel url={shareUrl} qrTitle={`Page du cours ${title}`}
              hint="Scannez le code pour retrouver le cours sur votre téléphone." />
          )}
        </aside>
      </div>
    </PlayerPage>
  );
}
