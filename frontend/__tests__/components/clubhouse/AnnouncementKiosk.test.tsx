import { render, screen, fireEvent, act } from '@testing-library/react';
import { AnnouncementKiosk } from '@/components/clubhouse/AnnouncementKiosk';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import type { Announcement } from '@/lib/api';
import { coverFor } from '@/lib/club/announcementCover';

jest.mock('@/lib/api', () => ({ ...jest.requireActual('@/lib/api'), assetUrl: (p: string | null) => p }));

const ann = (over: Partial<Announcement>): Announcement => ({
  id: 'a1', title: 'Tournoi P100', body: 'Corps ici', linkUrl: null, imageUrl: null,
  kind: 'INFO', validUntil: null, eventAt: null, isPublished: true, pinned: false, sortOrder: 0, createdAt: '', updatedAt: '', ...over,
});
const wrap = (slides: Announcement[], now: Date | null = null) =>
  render(<ThemeProvider><AnnouncementKiosk clubName="Padel Arena" slides={slides} now={now} /></ThemeProvider>);

// jsdom n'a pas de layout : le défileur ne bouge jamais tout seul. On mocke `scrollTo`
// (patron d'AgendaRail.test) et, quand un test a besoin d'une position, on pose
// scrollWidth/clientWidth/scrollLeft/offsetLeft à la main avant de simuler le scroll.
let scrollTo: jest.Mock;
beforeEach(() => {
  scrollTo = jest.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: scrollTo, writable: true, configurable: true });
});

const rail = () => document.querySelector('.kio-rail') as HTMLElement;
/** Place le défileur : `width` de page, `at` = index de la diapo amenée en vue. */
const positionRail = (at: number, width = 300) => {
  const el = rail();
  const kids = Array.from(el.children) as HTMLElement[];
  kids.forEach((k, i) => Object.defineProperty(k, 'offsetLeft', { value: i * width, configurable: true }));
  Object.defineProperty(el, 'scrollWidth', { value: kids.length * width, configurable: true });
  Object.defineProperty(el, 'clientWidth', { value: width, configurable: true });
  Object.defineProperty(el, 'scrollLeft', { value: at * width, configurable: true });
  fireEvent.scroll(el);
};

describe('AnnouncementKiosk', () => {
  it('aucune diapo → accroche générique + nom du club, pas de flèches', () => {
    wrap([]);
    expect(screen.getByText('Padel Arena')).toBeInTheDocument();
    expect(screen.getByText('Réservez, jouez, retrouvez-vous.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Annonce précédente/ })).not.toBeInTheDocument();
  });

  it('une annonce → titre + corps ; pas de segments ni flèches (diapo unique)', () => {
    wrap([ann({ title: 'Créneaux du matin', body: 'Dès 8h' })]);
    expect(screen.getByText('Créneaux du matin')).toBeInTheDocument();
    expect(screen.getByText('Dès 8h')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Annonce suivante/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Annonce 1 sur/ })).not.toBeInTheDocument();
  });

  it('chip du type (TOURNAMENT → Tournoi) ; INFO → aucune chip de type', () => {
    const { unmount } = wrap([ann({ kind: 'TOURNAMENT' })]);
    expect(screen.getByText('Tournoi')).toBeInTheDocument();
    unmount();
    wrap([ann({ kind: 'INFO' })]);
    expect(screen.queryByText('Tournoi')).not.toBeInTheDocument();
  });

  it('couverture générée : motif de la nature + kicker + pilule d action', () => {
    const { container } = wrap([ann({ kind: 'TOURNAMENT', title: 'Open P100', linkUrl: 'https://ex.fr/i' })]);
    expect(container.querySelector('[data-motif="bracket"]')).toBeInTheDocument();
    expect(screen.getByText(/Padel Arena/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Je m'inscris/ })).toBeInTheDocument();
  });

  it('la pilule d action parle la langue de la nature (offre → J en profite)', () => {
    wrap([ann({ kind: 'OFFER', linkUrl: 'https://ex.fr/i' })]);
    expect(screen.getByRole('link', { name: /J'en profite/ })).toBeInTheDocument();
  });

  it('sans lien, aucune pilule (rien à ouvrir)', () => {
    wrap([ann({ kind: 'TOURNAMENT', linkUrl: null })]);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('pinned → chip « à ne pas manquer » (invisible côté joueur jusqu ici)', () => {
    const { unmount } = wrap([ann({ pinned: true })]);
    expect(screen.getByText(/à ne pas manquer/i)).toBeInTheDocument();
    unmount();
    wrap([ann({ pinned: false })]);
    expect(screen.queryByText(/à ne pas manquer/i)).not.toBeInTheDocument();
  });

  // Ce test garde le RACCORD : la diapo passe bien son propre id à `coverFor`. L'attendu est
  // dérivé du module (source de vérité) et non écrit en dur — deux ids choisis à la main
  // pourraient partager la même inclinaison (1 chance sur 13) et faire échouer un test
  // pourtant satisfait. La variation elle-même est déjà couverte par announcementCover.test.ts.
  it('chaque diapo tire sa couverture de SON id (variation par annonce)', () => {
    const { container } = wrap([
      ann({ id: 'aaa', kind: 'TOURNAMENT' }),
      ann({ id: 'zzz', kind: 'TOURNAMENT' }),
    ]);
    const gs = Array.from(container.querySelectorAll('[data-motif="bracket"] > g'));
    expect(gs).toHaveLength(2);
    expect(gs[0].getAttribute('transform')).toContain(`rotate(${coverFor({ id: 'aaa', kind: 'TOURNAMENT' }).rotate}`);
    expect(gs[1].getAttribute('transform')).toContain(`rotate(${coverFor({ id: 'zzz', kind: 'TOURNAMENT' }).rotate}`);
  });

  // Décision renversée sciemment (spec 2026-07-30) : l'affiche devient le sujet de la diapo.
  // La garantie de lisibilité passe du lavis au VOILE — exactement ce que fait ClubShowcase sur
  // des photos de club dont on ne connaît pas les couleurs non plus.
  it('affiche → voile bas + encre blanche ; le lavis reste le fond des diapos SANS affiche', () => {
    const { container, unmount } = wrap([ann({ imageUrl: '/uploads/announcements/x.jpg' })]);
    expect(container.innerHTML).toContain('rgba(10,14,24,0.74)');
    expect(container.querySelector('[data-poster]')).toBeInTheDocument();
    unmount();

    const plain = wrap([ann({ imageUrl: null })]);
    expect(plain.container.innerHTML).not.toContain('rgba(10,14,24,0.74)');
  });

  it('affiche → fond flouté de la même image, pour ne JAMAIS recadrer une affiche portrait', () => {
    const { container } = wrap([ann({ imageUrl: '/uploads/announcements/x.jpg' })]);
    const blur = container.querySelector('[data-poster-blur]') as HTMLElement;
    expect(blur).toBeInTheDocument();
    expect(blur.style.filter).toContain('blur');
    expect(container.querySelector<HTMLImageElement>('[data-poster] img')!.style.objectFit).toBe('contain');
  });

  it('image en erreur → repli sur la couverture générée, jamais de cadre vide', () => {
    const { container } = wrap([ann({ kind: 'TOURNAMENT', imageUrl: '/uploads/announcements/x.jpg' })]);
    expect(container.querySelector('[data-motif]')).not.toBeInTheDocument();
    fireEvent.error(container.querySelector('[data-poster] img')!);
    expect(container.querySelector('[data-motif="bracket"]')).toBeInTheDocument();
    expect(container.querySelector('[data-poster]')).not.toBeInTheDocument();
  });

  it('offre datée → billet : talon « jusqu au »', () => {
    const { container } = wrap([ann({
      kind: 'OFFER', title: 'Créneaux de l’après-midi', body: '−20 % sur les indoor',
      validUntil: '2026-09-12T23:59:59.999Z',
    })]);
    expect(container.querySelector('[data-ticket]')).toBeInTheDocument();
    expect(screen.getByText(/jusqu/i)).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText(/sept/i)).toBeInTheDocument();
  });

  it('event daté → billet : talon « le » (jamais « jusqu au »)', () => {
    wrap([ann({ kind: 'EVENT', title: 'Soirée mix', eventAt: '2026-09-12T12:00:00.000Z' })]);
    expect(screen.getByText(/^le$/i)).toBeInTheDocument();
    expect(screen.queryByText(/jusqu/i)).not.toBeInTheDocument();
  });

  it('event SANS date → pas de billet, couverture générée', () => {
    const { container } = wrap([ann({ kind: 'EVENT', eventAt: null })]);
    expect(container.querySelector('[data-ticket]')).not.toBeInTheDocument();
    expect(container.querySelector('[data-motif="grid"]')).toBeInTheDocument();
  });

  it('l ombre du billet est une ombre de RAIL (un scroller tranche une ombre profonde)', () => {
    const { container } = wrap([ann({ kind: 'OFFER', validUntil: '2026-09-12T23:59:59.999Z' })]);
    const card = container.querySelector<HTMLElement>('[data-ticket]')!;
    expect(card.style.boxShadow).toContain('var(--pl-card-shadow');
  });

  it('le lavis est porté par le cadre, pas par chaque diapo (sinon couture visible en plein balayage)', () => {
    const { container } = wrap([ann({ id: 'a1' }), ann({ id: 'a2', imageUrl: '/uploads/announcements/x.jpg' })]);
    expect(screen.getByTestId('clubhouse-kiosk').getAttribute('style')).toContain(`color-mix(in srgb, ${ACCENTS.blue}`);
    // Requête indépendante du type de balise (div non interactive / div=bouton / a=lien selon
    // l'action de CHAQUE diapo) : `.kio-slide` est posé inconditionnellement par toutes.
    const slides = container.querySelectorAll<HTMLElement>('.kio-slide');
    expect(slides).toHaveLength(2);
    for (const s of Array.from(slides)) expect(s.getAttribute('style')).not.toContain('background');
  });

  it('validUntil proche + now fourni → chip compte à rebours ; now null → pas de countdown', () => {
    const soon = new Date(Date.now() + 24 * 3600e3).toISOString();
    const { unmount } = wrap([ann({ validUntil: soon })], new Date());
    expect(screen.getByText(/Plus que/)).toBeInTheDocument();
    unmount();
    wrap([ann({ validUntil: soon })], null);
    expect(screen.queryByText(/Plus que/)).not.toBeInTheDocument();
  });

  it('plusieurs diapos → toutes montées dans le défileur + un segment par annonce', () => {
    wrap([ann({ id: 'a1', title: 'Un' }), ann({ id: 'a2', title: 'Deux' }), ann({ id: 'a3', title: 'Trois' })]);
    // Le défileur monte les 3 diapos d'un coup : c'est ce qui rend le balayage possible.
    expect(screen.getByText('Un')).toBeInTheDocument();
    expect(screen.getByText('Trois')).toBeInTheDocument();
    expect(rail().children).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: /Annonce \d sur 3/ })).toHaveLength(3);
  });

  it('clic sur un segment → le défileur saute à cette annonce', () => {
    wrap([ann({ id: 'a1', title: 'Un' }), ann({ id: 'a2', title: 'Deux' }), ann({ id: 'a3', title: 'Trois' })]);
    positionRail(0);
    scrollTo.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Annonce 3 sur 3' }));
    expect(scrollTo).toHaveBeenCalledWith({ left: 600, behavior: 'smooth' });
  });

  it('le segment actif suit la position réelle du défileur', () => {
    wrap([ann({ id: 'a1', title: 'Un' }), ann({ id: 'a2', title: 'Deux' }), ann({ id: 'a3', title: 'Trois' })]);
    expect(screen.getByRole('button', { name: 'Annonce 1 sur 3' })).toHaveAttribute('aria-current', 'true');
    positionRail(1);
    expect(screen.getByRole('button', { name: 'Annonce 2 sur 3' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: 'Annonce 1 sur 3' })).not.toHaveAttribute('aria-current');
  });

  it('flèches : aucune tant que le défileur est mesuré à zéro, puis règle des extrémités', () => {
    wrap([ann({ id: 'a1', title: 'Un' }), ann({ id: 'a2', title: 'Deux' }), ann({ id: 'a3', title: 'Trois' })]);
    expect(screen.queryByRole('button', { name: 'Annonce suivante' })).not.toBeInTheDocument();
    positionRail(0);
    // En tête de rail : rien à gauche, donc pas de flèche gauche (plus de bouclage).
    expect(screen.queryByRole('button', { name: 'Annonce précédente' })).not.toBeInTheDocument();
    scrollTo.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Annonce suivante' }));
    expect(scrollTo).toHaveBeenCalledWith({ left: 300, behavior: 'smooth' });
    // Les flèches partent de la diapo réellement en vue, pas d'un index figé.
    positionRail(1);
    scrollTo.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Annonce suivante' }));
    expect(scrollTo).toHaveBeenCalledWith({ left: 600, behavior: 'smooth' });
    positionRail(2);
    expect(screen.getByRole('button', { name: 'Annonce précédente' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Annonce suivante' })).not.toBeInTheDocument();
  });

  it('le segment actif se remplit sur la durée de l intervalle', () => {
    const { container } = render(
      <ThemeProvider><AnnouncementKiosk clubName="Padel Arena" slides={[ann({ id: 'a' }), ann({ id: 'b' })]} now={null} intervalSeconds={9} /></ThemeProvider>,
    );
    const segs = container.querySelectorAll<HTMLElement>('.kio-seg');
    expect(segs).toHaveLength(2);
    expect(segs[0]).toHaveAttribute('data-on', '1');
    expect(segs[1]).not.toHaveAttribute('data-on', '1');
    expect(segs[0].style.getPropertyValue('--kio-dur')).toBe('9s');
  });

  it('mode manuel (intervalSeconds 0) → segment plein, aucune animation', () => {
    const { container } = render(
      <ThemeProvider><AnnouncementKiosk clubName="Padel Arena" slides={[ann({ id: 'a' }), ann({ id: 'b' })]} now={null} intervalSeconds={0} /></ThemeProvider>,
    );
    expect(container.querySelector('.kio-seg[data-on="1"]')).toHaveAttribute('data-still', '1');
  });

  it('le doigt posé fige le remplissage avec le chrono', () => {
    wrap([ann({ id: 'a' }), ann({ id: 'b' })]);
    const frame = screen.getByTestId('clubhouse-kiosk');
    expect(frame.className).not.toContain('kio-paused');
    fireEvent.pointerDown(frame);
    expect(frame.className).toContain('kio-paused');
    fireEvent.pointerUp(frame);
    expect(frame.className).not.toContain('kio-paused');
  });

  it('les segments restent des boutons nommés et cliquables (accessibilité inchangée)', () => {
    wrap([ann({ id: 'a' }), ann({ id: 'b' })]);
    expect(screen.getByRole('button', { name: 'Annonce 1 sur 2' })).toHaveAttribute('aria-current', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Annonce 2 sur 2' }));
    expect(scrollTo).toHaveBeenCalled();
  });

  it('clic sur une diapo image → lightbox (dialog) avec l image entière', () => {
    wrap([ann({ imageUrl: '/uploads/announcements/x.jpg' })]);
    fireEvent.click(screen.getByRole('button', { name: /Ouvrir l'annonce/ }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('img')).toBeTruthy();
  });

  // Décision d'Emil (2026-07-30) : UNE seule action par annonce. Sans affiche, la diapo ENTIÈRE
  // est le lien (plus de pilule imbriquée dans un `<a>` séparé — invalide en HTML de toute façon).
  // Libellé renversé sciemment (Task 6) : l'action varie selon la nature (« Je m'inscris » /
  // « J'en profite » / « En savoir plus »), donc `${actionLabel} : ${titre}` — sans « sur ».
  it('sans affiche, linkUrl → la diapo ENTIÈRE est le lien (un seul rôle link, pas de dialog)', () => {
    wrap([ann({ linkUrl: 'https://club.fr/x' })]);
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', 'https://club.fr/x');
    expect(links[0]).toHaveAttribute('target', '_blank');
    fireEvent.click(links[0]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('linkUrl hostile (javascript:) → pas de lien rendu (XSS), diapo non interactive', () => {
    wrap([ann({ linkUrl: "javascript:alert(1)" })]);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ouvrir l'annonce/ })).not.toBeInTheDocument();
  });

  // L'affiche gagne le clic SUR LA DIAPO (pas de pilule imbriquée dans le lien racine), mais le
  // lien réapparaît DANS la lightbox — sinon une offre avec affiche perd tout accès à son lien
  // (bug signalé par Emil le 2026-08-03, corrigé le jour même).
  it('affiche ET lien tous les deux : l affiche gagne le clic sur la diapo, le lien reste atteignable dans la lightbox', () => {
    wrap([ann({ imageUrl: '/uploads/announcements/x.jpg', linkUrl: 'https://club.fr/x', kind: 'OFFER' })]);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ouvrir l'annonce/ }));
    const link = screen.getByRole('link', { name: /J'en profite/ });
    expect(link).toHaveAttribute('href', 'https://club.fr/x');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('ni affiche ni lien : la diapo n est pas interactive (pas de feuille de secours)', () => {
    const { container } = wrap([ann({ body: 'Ligne 1\nLigne 2 bien cachée' })]);
    expect(screen.queryByRole('button', { name: /Ouvrir l'annonce/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    fireEvent.click(container.querySelector('.kio-slide')!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('auto-défilement : le défileur avance d une diapo après intervalSeconds', () => {
    jest.useFakeTimers();
    try {
      render(<ThemeProvider><AnnouncementKiosk clubName="X" now={null} intervalSeconds={4}
        slides={[ann({ id: 'a1', title: 'Un' }), ann({ id: 'a2', title: 'Deux' })]} /></ThemeProvider>);
      act(() => { positionRail(0); });
      scrollTo.mockClear();
      act(() => { jest.advanceTimersByTime(4000); });
      expect(scrollTo).toHaveBeenCalledWith({ left: 300, behavior: 'smooth' });
    } finally { jest.useRealTimers(); }
  });

  it('auto-défilement : depuis la dernière diapo, retour au début en saut sec', () => {
    jest.useFakeTimers();
    try {
      render(<ThemeProvider><AnnouncementKiosk clubName="X" now={null} intervalSeconds={4}
        slides={[ann({ id: 'a1', title: 'Un' }), ann({ id: 'a2', title: 'Deux' })]} /></ThemeProvider>);
      act(() => { positionRail(1); });
      scrollTo.mockClear();
      act(() => { jest.advanceTimersByTime(4000); });
      expect(scrollTo).toHaveBeenCalledWith({ left: 0, behavior: 'auto' });
    } finally { jest.useRealTimers(); }
  });

  it('intervalSeconds = 0 (manuel) → aucun défilement automatique', () => {
    jest.useFakeTimers();
    try {
      render(<ThemeProvider><AnnouncementKiosk clubName="X" now={null} intervalSeconds={0}
        slides={[ann({ id: 'a1', title: 'Un' }), ann({ id: 'a2', title: 'Deux' })]} /></ThemeProvider>);
      act(() => { positionRail(0); });
      scrollTo.mockClear();
      act(() => { jest.advanceTimersByTime(30000); });
      expect(scrollTo).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
  });

  it('neutralise une imageUrl hostile (quotes/parenthèses retirées du CSS)', () => {
    wrap([ann({ imageUrl: "https://x/a.jpg'),url('javascript:alert(1)" })]);
    const kiosk = screen.getByTestId('clubhouse-kiosk');
    expect(kiosk.innerHTML).not.toContain('alert(1)');
    expect(kiosk.innerHTML).not.toContain("')");
  });
});
