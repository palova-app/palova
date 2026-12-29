import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProspectionPage from '@/app/superadmin/prospection/page';
import { api } from '@/lib/api';

jest.mock('@/lib/hooks/useAuth', () => ({ useAuth: () => ({ token: 't', ready: true }) }));

jest.mock('@/lib/theme/ThemeProvider', () => ({
  useTheme: () => ({ th: {
    fontUI: '', fontDisplay: '', fontMono: '', fontTitle: '',
    text: '#000', textMute: '#555', textFaint: '#999', danger: '#c00', warning: '#c90',
    bg: '#fff', bgElev: '#fff', surface: '#fff', surface2: '#eee', line: '#eee',
    accent: '#06c', onAccent: '#fff',
  } }),
}));

const payload = {
  items: [
    // ⚠️ 3 clics mais AUCUNE vue humaine : c'est exactement le cas réel d'août 2026 — un
    // antivirus de messagerie qui suit le lien du mail. L'écran ne doit pas le donner à lire
    // comme un club qui s'intéresse.
    { id: 'p1', name: 'Padel Altitude', email: 'contact@pa.fr', city: 'Toulouse', region: null,
      code: 'K7M2QX', status: 'SENT', sentAt: '2026-08-07T09:00:00Z', followUpAt: null,
      visitCount: 3, firstVisitAt: '2026-08-07T20:00:00Z', lastVisitAt: '2026-08-07T21:04:00Z', note: null,
      lastUserAgent: 'Barracuda Link Protect', humanVisitCount: 0,
      firstHumanVisitAt: null, lastHumanVisitAt: null, realVisit: false,
      contactName: null, contactPhone: null, callbackAt: null,
      demoSlug: null },
    { id: 'p2', name: 'Padel Chez Jean', email: 'jean@gmail.com', city: null, region: null,
      code: 'B4N8TR', status: 'EXCLUDED', sentAt: null, followUpAt: null,
      visitCount: 0, firstVisitAt: null, lastVisitAt: null, note: null,
      lastUserAgent: null, humanVisitCount: 0, firstHumanVisitAt: null, lastHumanVisitAt: null,
      realVisit: false, contactName: null, contactPhone: null, callbackAt: null,
      demoSlug: null },
    { id: 'p3', name: 'Padel du Lac', email: 'contact@lac.fr', city: 'Annecy', region: null,
      code: 'C7X9PL', status: 'SENT', sentAt: '2026-08-07T09:00:00Z', followUpAt: '2026-08-18T09:00:00Z',
      visitCount: 2, firstVisitAt: '2026-08-07T20:00:00Z', lastVisitAt: '2026-08-07T21:04:00Z', note: null,
      lastUserAgent: 'Mozilla/5.0 (iPhone)', humanVisitCount: 11,
      firstHumanVisitAt: '2026-08-07T20:01:00Z', lastHumanVisitAt: '2026-08-07T20:22:00Z',
      realVisit: true, contactName: 'Marc Dubois', contactPhone: '05 61 00 00 00',
      callbackAt: '2026-08-01T12:00:00Z',
      demoSlug: null },
    // ⚠️ Le cas qui a trompé tout le monde le 01/09/2026 : DEUX battements humains, mais
    // arrivés 65 s après l'envoi, en un seul coup. Le serveur tranche (`realVisit: false`) —
    // l'écran ne doit ni le compter, ni le mettre en avant.
    { id: 'p4', name: 'USM Modèle Tennis', email: 'marc.dubois@modele.fr', city: 'Modèle', region: null,
      code: 'D2K5WQ', status: 'SENT', sentAt: '2026-08-20T09:25:00Z', followUpAt: '2026-09-01T12:26:31Z',
      visitCount: 2, firstVisitAt: '2026-09-01T12:27:36Z', lastVisitAt: '2026-09-01T12:27:36Z', note: null,
      lastUserAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/142', humanVisitCount: 2,
      firstHumanVisitAt: '2026-09-01T12:27:36Z', lastHumanVisitAt: '2026-09-01T12:27:36Z',
      realVisit: false, contactName: null, contactPhone: null, callbackAt: null,
      demoSlug: null },
  ],
  campaign: { running: false, dailyQuota: 20, suspendedAt: null, suspendedReason: null },
  sentToday: 0,
  ready: true,
};

beforeEach(() => {
  jest.spyOn(api, 'platformProspects').mockResolvedValue(payload as never);
  jest.spyOn(api, 'platformSetCampaign').mockResolvedValue({ running: true } as never);
});
afterEach(() => jest.restoreAllMocks());

describe('/superadmin/prospection', () => {
  it('liste les clubs avec leurs clics et leurs vues humaines', async () => {
    render(<ProspectionPage />);
    expect(await screen.findByText('Padel Altitude')).toBeInTheDocument();
    expect(screen.getByText('3 clics')).toBeInTheDocument();
    expect(screen.getByText('11')).toBeInTheDocument();
  });

  // ⚠️ La garde qui compte : trois clics d'un antivirus de messagerie ne doivent jamais se
  // lire comme trois visites. C'est cette confusion qui a fait croire, en août 2026, que
  // cinq clubs avaient ouvert la démonstration alors qu'aucun ne l'avait fait.
  it('un club qui n’a que des clics n’affiche aucune vue', async () => {
    render(<ProspectionPage />);
    await screen.findByText('Padel Altitude');
    const ligne = screen.getByText('Padel Altitude').closest('tr')!;
    expect(within(ligne).getByText('3 clics')).toBeInTheDocument();
    expect(within(ligne).queryByText('3', { exact: true })).toBeNull();
  });

  // ⚠️ « Rien ne s'est passé » se dit avec UN tiret, comme la colonne voisine — pas avec deux
  // zéros empilés, qui remplissent la cellule de bruit pour ne rien annoncer.
  it('un club sans clic ni vue n’affiche qu’un tiret', async () => {
    render(<ProspectionPage />);
    await screen.findByText('Padel Chez Jean');
    const ligne = screen.getByText('Padel Chez Jean').closest('tr')!;
    expect(within(ligne).queryByText(/clic/)).toBeNull();
    expect(within(ligne).queryByText('0')).toBeNull();
  });

  // ⚠️ Les deux lettres sont NOMMÉES : en dates nues, la colonne ne répondait pas à « qu'a reçu
  // ce club ? » — il fallait savoir qu'une date seule signifiait « premier envoi ».
  it('nomme les deux lettres reçues, avec leur date', async () => {
    render(<ProspectionPage />);
    await screen.findByText('Padel du Lac');
    const ligne = screen.getByText('Padel du Lac').closest('tr')!;
    expect(within(ligne).getByText(/1er mail/)).toBeInTheDocument();
    expect(within(ligne).getByText(/Relance/)).toBeInTheDocument();
  });

  it('ne nomme pas de relance sur un club qui n’en a pas reçu', async () => {
    render(<ProspectionPage />);
    await screen.findByText('Padel Altitude');
    const ligne = screen.getByText('Padel Altitude').closest('tr')!;
    expect(within(ligne).getByText(/1er mail/)).toBeInTheDocument();
    expect(within(ligne).queryByText(/Relance ·/)).not.toBeInTheDocument();
  });

  it('montre le lien codé, prêt à copier', async () => {
    render(<ProspectionPage />);
    await screen.findByText('Padel Altitude');
    expect(screen.getByRole('button', { name: /copier le lien — Padel Altitude/i })).toBeInTheDocument();
  });

  it('signale une adresse écartée et pourquoi', async () => {
    render(<ProspectionPage />);
    await screen.findByText('Padel Chez Jean');
    expect(screen.getByText(/écartée/i)).toBeInTheDocument();
  });

  // ⚠️ Le SEUL déclencheur d'envoi depuis le 2026-09-01 : plus aucun cron ne cadence la
  // prospection, c'est Emil qui décide quand. Ces lettres partent sous son nom.
  describe('envoi manuel', () => {
    it('demande confirmation avant d’envoyer, en annonçant le nombre', async () => {
      const envoi = jest.spyOn(api, 'platformSendProspects').mockResolvedValue(
        { requested: 5, sent: 5, followedUp: 0, bounced: 0, stoppedBy: 'COUNT' } as never,
      );
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');

      await userEvent.selectOptions(screen.getByLabelText(/combien de mails/i), '5');
      await userEvent.click(screen.getByRole('button', { name: /^envoyer$/i }));

      expect(envoi).not.toHaveBeenCalled();
      expect(await screen.findByText(/envoyer 5 mails/i)).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /^envoyer maintenant$/i }));
      await waitFor(() => expect(envoi).toHaveBeenCalledWith(5, 't'));
    });

    it('rend compte de ce qui est parti', async () => {
      jest.spyOn(api, 'platformSendProspects').mockResolvedValue(
        { requested: 5, sent: 3, followedUp: 1, bounced: 0, stoppedBy: 'DONE' } as never,
      );
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');
      await userEvent.click(screen.getByRole('button', { name: /^envoyer$/i }));
      await userEvent.click(screen.getByRole('button', { name: /^envoyer maintenant$/i }));

      expect(await screen.findByText(/3 premiers envois/i)).toBeInTheDocument();
      expect(screen.getByText(/1 relance/i)).toBeInTheDocument();
    });

    // ⚠️ Un rejet doit se voir : c'est le signal qui abîme la réputation du domaine.
    it('signale un rejet et l’arrêt du lot', async () => {
      jest.spyOn(api, 'platformSendProspects').mockResolvedValue(
        { requested: 5, sent: 1, followedUp: 0, bounced: 1, stoppedBy: 'BOUNCED' } as never,
      );
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');
      await userEvent.click(screen.getByRole('button', { name: /^envoyer$/i }));
      await userEvent.click(screen.getByRole('button', { name: /^envoyer maintenant$/i }));

      expect(await screen.findByText(/rejet/i)).toBeInTheDocument();
    });

    // ⚠️ Renversement du 2026-09-05 : un cron cadence de nouveau les envois. L'écran DOIT
    // dire lequel des deux états est en cours — sinon des lettres partent sous le nom d'Emil
    // pendant qu'il regarde ailleurs, et rien ne le lui dit.
    it('annonce l’état de la cadence, dans les deux sens', async () => {
      const { unmount } = render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');
      expect(screen.getByText(/campagne en pause/i)).toBeInTheDocument();
      unmount();

      jest.spyOn(api, 'platformProspects').mockResolvedValue({
        ...payload,
        campaign: { ...payload.campaign, running: true },
      } as never);
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');
      expect(screen.getByText(/campagne en cours/i)).toBeInTheDocument();
    });

    // ⚠️ Le bouton dit ce qu'il VA faire : « Démarrer » sur une campagne qui tourne se lit
    // comme un bouton mort.
    it('met la cadence en pause depuis l’écran', async () => {
      jest.spyOn(api, 'platformProspects').mockResolvedValue({
        ...payload,
        campaign: { ...payload.campaign, running: true },
      } as never);
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');

      await userEvent.click(screen.getByRole('button', { name: /mettre en pause/i }));
      await waitFor(() => expect(api.platformSetCampaign).toHaveBeenCalledWith('pause', 't'));
    });

    // ⚠️ La pause n'arme que le CRON : elle ne doit jamais refuser à Emil un envoi qu'il vient
    // de demander explicitement.
    it('laisse envoyer à la main campagne en pause', async () => {
      jest.spyOn(api, 'platformSendProspects').mockResolvedValue(
        { requested: 1, sent: 1, followedUp: 0, bounced: 0, stoppedBy: 'COUNT' } as never,
      );
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');
      expect(screen.getByText(/campagne en pause/i)).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /^envoyer$/i }));
      await userEvent.click(screen.getByRole('button', { name: /^envoyer maintenant$/i }));

      await waitFor(() => expect(api.platformSendProspects).toHaveBeenCalled());
    });
  });

  // ⚠️ La suspension automatique (rejets en série) arrête les DEUX chemins, la cadence comme
  // le bouton : elle doit se voir, et ne se lever qu'explicitement.
  it('affiche la suspension et propose de la lever', async () => {
    jest.spyOn(api, 'platformProspects').mockResolvedValue({
      ...payload,
      campaign: { ...payload.campaign, suspendedAt: '2026-08-30T09:00:00Z', suspendedReason: '3 rejets aujourd’hui' },
    } as never);
    render(<ProspectionPage />);
    await screen.findByText('Padel Altitude');

    expect(screen.getByText(/3 rejets/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /réactiver/i }));
    await waitFor(() => expect(api.platformSetCampaign).toHaveBeenCalledWith('start', 't'));
  });

  it('sans transport dédié configuré, l’envoi est refusé et expliqué', async () => {
    jest.spyOn(api, 'platformProspects').mockResolvedValue({ ...payload, ready: false } as never);
    render(<ProspectionPage />);
    await screen.findByText('Padel Altitude');
    expect(screen.getByRole('button', { name: /^envoyer$/i })).toBeDisabled();
    expect(screen.getByText(/CAMPAIGN_SMTP|compte d’envoi|compte d'envoi/i)).toBeInTheDocument();
  });

  // ⚠️ Avant ça, les gabarits n'étaient rendus QUE par l'envoi : Emil expédiait sous son nom,
  // à de vrais clubs, des lettres qu'aucun écran ne lui montrait — ni avant, ni après.
  describe('relire les mails', () => {
    const lettres = {
      first: { subject: 'Et si tout le padel de Padel du Lac…', html: '<p>premiere lettre</p>' },
      followUp: { subject: 'Je vous prépare une démo, Padel du Lac ?', html: '<p>la relance</p>' },
    };

    async function ouvrir(nom: string) {
      render(<ProspectionPage />);
      await userEvent.click(await screen.findByRole('button', { name: new RegExp(`Actions — ${nom}`) }));
      await userEvent.click(screen.getByRole('button', { name: /voir les mails/i }));
    }

    it('ouvre la lettre de CE club et affiche son sujet', async () => {
      const appel = jest.spyOn(api, 'platformProspectMails').mockResolvedValue(lettres as never);
      await ouvrir('Padel du Lac');

      await waitFor(() => expect(appel).toHaveBeenCalledWith('p3', 't'));
      expect(appel).toHaveBeenCalledTimes(1);
      expect(await screen.findByText(/Je vous prépare une démo, Padel du Lac/)).toBeInTheDocument();
    });

    // ⚠️ La question qu'on se pose en ouvrant est « qu'a-t-il reçu ? » : l'onglet par défaut est
    // donc la DERNIÈRE lettre partie. Padel du Lac porte une relance.
    it('ouvre par défaut la dernière lettre partie', async () => {
      jest.spyOn(api, 'platformProspectMails').mockResolvedValue(lettres as never);
      await ouvrir('Padel du Lac');

      expect(await screen.findByText(/Je vous prépare une démo/)).toBeInTheDocument();
      expect(screen.queryByText(/Et si tout le padel/)).not.toBeInTheDocument();
    });

    it('ouvre le 1er mail quand rien n’est encore parti, et le dit fidèle', async () => {
      jest.spyOn(api, 'platformProspects').mockResolvedValue({
        ...payload,
        items: [{ ...payload.items[0], id: 'q1', name: 'Padel Neuf', status: 'TO_SEND', sentAt: null, followUpAt: null }],
      } as never);
      jest.spyOn(api, 'platformProspectMails').mockResolvedValue(lettres as never);
      await ouvrir('Padel Neuf');

      expect(await screen.findByText(/Et si tout le padel/)).toBeInTheDocument();
      expect(screen.getByText(/exactement ce que ce club recevra/i)).toBeInTheDocument();
    });

    // ⚠️ L'aperçu rejoue le gabarit d'AUJOURD'HUI : sur une lettre déjà partie, il peut ne plus
    // correspondre à ce que le club a reçu, et l'écran doit le dire plutôt que de faire foi.
    it('avertit que l’aperçu d’une lettre déjà partie n’est pas une archive', async () => {
      jest.spyOn(api, 'platformProspectMails').mockResolvedValue(lettres as never);
      await ouvrir('Padel du Lac');

      expect(await screen.findByText(/si le texte a changé depuis/i)).toBeInTheDocument();
    });

    it('un échec de composition se lit DANS la modale', async () => {
      jest.spyOn(api, 'platformProspectMails').mockRejectedValue(new Error('boum'));
      await ouvrir('Padel du Lac');

      expect(await screen.findByText(/impossible de composer les lettres/i)).toBeInTheDocument();
    });
  });

  describe('recherche', () => {
    it('filtre sur le nom, et dit combien de clubs restent', async () => {
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');

      await userEvent.type(screen.getByLabelText(/rechercher un club/i), 'lac');

      expect(screen.getByText('Padel du Lac')).toBeInTheDocument();
      expect(screen.queryByText('Padel Altitude')).not.toBeInTheDocument();
      expect(screen.getByText('1 sur 4')).toBeInTheDocument();
    });

    it('filtre aussi sur l’adresse — un domaine entier d’un coup', async () => {
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');

      await userEvent.type(screen.getByLabelText(/rechercher un club/i), 'gmail');

      expect(screen.getByText('Padel Chez Jean')).toBeInTheDocument();
      expect(screen.queryByText('Padel du Lac')).not.toBeInTheDocument();
    });

    // ⚠️ Personne ne tape les accents dans un champ de recherche, et presque tous les noms de
    // clubs en portent.
    it('ignore les accents', async () => {
      jest.spyOn(api, 'platformProspects').mockResolvedValue({
        ...payload,
        items: [{ ...payload.items[0], id: 'a1', name: 'Padel des Érables' }],
      } as never);
      render(<ProspectionPage />);
      await screen.findByText('Padel des Érables');

      await userEvent.type(screen.getByLabelText(/rechercher un club/i), 'erables');
      expect(screen.getByText('Padel des Érables')).toBeInTheDocument();
    });

    // ⚠️ « Rien ne correspond » ≠ « la liste est vide » : confondus, on croit avoir perdu ses
    // clubs au lieu d'effacer sa recherche.
    it('distingue « aucun résultat » de « aucun club importé »', async () => {
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');

      await userEvent.type(screen.getByLabelText(/rechercher un club/i), 'zzzz');
      expect(screen.getByText(/aucun club ne correspond/i)).toBeInTheDocument();
      expect(screen.queryByText(/aucun club importé/i)).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /effacer/i }));
      expect(await screen.findByText('Padel Altitude')).toBeInTheDocument();
    });
  });

  // ⚠️ Le geste ciblé : envoyer À CE prospect précis, hors de l'ordre de la file — complète
  // le lot, qui suit toujours la file la plus ancienne d'abord.
  describe('envoi ciblé', () => {
    it('propose « Envoyer le 1er email » sur un club jamais écrit, jamais sur un club déjà écrit', async () => {
      render(<ProspectionPage />);
      await screen.findByText('Padel du Lac'); // SENT
      // Aucun club du jeu de données n'est TO_SEND : le bouton ne doit apparaître nulle part.
      expect(screen.queryByRole('button', { name: /envoyer le 1er email/i })).not.toBeInTheDocument();
    });

    it('propose « Envoyer la relance » sur un envoyé jamais relancé', async () => {
      jest.spyOn(api, 'platformProspects').mockResolvedValue({
        ...payload,
        items: [
          { ...payload.items[0], id: 'q1', name: 'Jamais relancé', status: 'SENT', followUpAt: null },
        ],
      } as never);
      render(<ProspectionPage />);
      await screen.findByText('Jamais relancé');
      expect(screen.getByRole('button', { name: /envoyer la relance/i })).toBeInTheDocument();
    });

    // ⚠️ Une relance attend au moins 10 jours, ici comme dans la file automatique (décision
    // d'Emil, 2026-09-05) : le geste ciblé choisit la CIBLE, jamais le délai. Et avant
    // l'échéance on montre la DATE, pas un bouton mort — le serveur refuserait de toute façon.
    it('ne propose pas la relance avant le délai, mais dit à partir de quand', async () => {
      const troisJours = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
      jest.spyOn(api, 'platformProspects').mockResolvedValue({
        ...payload,
        items: [
          { ...payload.items[0], id: 'q2', name: 'Écrit avant-hier', status: 'SENT', followUpAt: null, sentAt: troisJours },
        ],
      } as never);
      render(<ProspectionPage />);
      await screen.findByText('Écrit avant-hier');

      expect(screen.queryByRole('button', { name: /envoyer la relance/i })).not.toBeInTheDocument();
      expect(screen.getByText(/relance possible le/i)).toBeInTheDocument();
    });

    // Padel du Lac (payload par défaut) porte déjà une relance : pas de bouton pour lui.
    it('ne propose PAS de relance sur un club déjà relancé', async () => {
      render(<ProspectionPage />);
      const ligne = (await screen.findByText('Padel du Lac')).closest('tr')!;
      expect(within(ligne).queryByRole('button', { name: /envoyer la relance/i })).not.toBeInTheDocument();
    });

    it('demande confirmation puis envoie le premier email à CE club', async () => {
      const envoi = jest.spyOn(api, 'platformSendProspectTo').mockResolvedValue({ outcome: 'SENT' } as never);
      jest.spyOn(api, 'platformProspects').mockResolvedValue({
        ...payload,
        items: [{ ...payload.items[0], id: 'q1', name: 'Padel Neuf', status: 'TO_SEND', sentAt: null }],
      } as never);
      render(<ProspectionPage />);
      await screen.findByText('Padel Neuf');

      await userEvent.click(screen.getByRole('button', { name: /envoyer le 1er email/i }));
      expect(envoi).not.toHaveBeenCalled();
      // Le bouton de confirmation porte un libellé distinct du bouton du bandeau (« Envoyer »
      // tout court) : les deux restent affichés en même temps, ils ne doivent pas se confondre.
      await userEvent.click(screen.getByRole('button', { name: /^envoyer le premier email$/i }));
      await waitFor(() => expect(envoi).toHaveBeenCalledWith('q1', 'FIRST', 't'));
      expect(await screen.findByText(/Padel Neuf : premier email envoyé/i)).toBeInTheDocument();
    });

    it('un envoi ciblé refusé (quota) se lit dans le bandeau d’erreur', async () => {
      jest.spyOn(api, 'platformSendProspectTo').mockResolvedValue({ outcome: 'QUOTA_REACHED' } as never);
      jest.spyOn(api, 'platformProspects').mockResolvedValue({
        ...payload,
        items: [{ ...payload.items[0], id: 'q1', name: 'Padel Neuf', status: 'TO_SEND', sentAt: null }],
      } as never);
      render(<ProspectionPage />);
      await screen.findByText('Padel Neuf');

      await userEvent.click(screen.getByRole('button', { name: /envoyer le 1er email/i }));
      await userEvent.click(screen.getByRole('button', { name: /^envoyer le premier email$/i }));

      expect(await screen.findByText(/quota du jour est atteint/i)).toBeInTheDocument();
    });
  });

  // ⚠️ L'entonnoir est la seule surface qui répond à « où ça bloque ? ». Son chiffre le plus
  // important — « ont vraiment regardé » — ne lit PAS le compteur de battements : les bacs à
  // sable de détonation d'URL en produisent (01/09/2026, trois clubs à 65-87 s de l'envoi).
  describe('entonnoir', () => {
    const etape = (label: RegExp) => screen.getByRole('button', { name: label });

    it('compte les étapes sur la liste ENTIÈRE', async () => {
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');

      expect(etape(/^4 importés$/)).toBeInTheDocument();
      expect(etape(/^3 écrits$/)).toBeInTheDocument();
      expect(etape(/^2 relancés$/)).toBeInTheDocument();
      expect(etape(/^0 réponse$/)).toBeInTheDocument();
    });

    // La garde centrale : USM Modèle porte 2 battements humains et ne doit PAS être compté.
    it('« ont vraiment regardé » suit le verdict du serveur, pas le compteur de battements', async () => {
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');
      expect(etape(/^1 a vraiment regardé$/)).toBeInTheDocument();
    });

    it('cliquer une étape filtre le tableau, la recliquer la relâche', async () => {
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');

      await userEvent.click(etape(/^1 a vraiment regardé$/));
      expect(screen.getByText('Padel du Lac')).toBeInTheDocument();
      expect(screen.queryByText('USM Modèle Tennis')).not.toBeInTheDocument();
      expect(screen.getByText('1 sur 4')).toBeInTheDocument();

      await userEvent.click(etape(/^1 a vraiment regardé$/));
      expect(screen.getByText('USM Modèle Tennis')).toBeInTheDocument();
    });

    // ⚠️ Sans ça, on efface trois lettres, la liste reste courte, et rien ne dit pourquoi.
    it('« Effacer » relâche l’étape ET la recherche', async () => {
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');

      await userEvent.click(etape(/^3 écrits$/));
      await userEvent.type(screen.getByLabelText(/rechercher un club/i), 'lac');
      expect(screen.getByText('1 sur 4')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Effacer' }));
      expect(screen.getByText('4 clubs')).toBeInTheDocument();
      expect(screen.getByText('USM Modèle Tennis')).toBeInTheDocument();
    });

    it('les boîtes partagées se comptent et se signalent, sans couleur d’alerte', async () => {
      render(<ProspectionPage />);
      await screen.findByText('Padel Altitude');

      // contact@pa.fr et contact@lac.fr — pas marc.dubois@, ni jean@gmail.com.
      expect(etape(/^2 en boîte partagée$/)).toBeInTheDocument();
      const ligne = screen.getByText('USM Modèle Tennis').closest('tr')!;
      expect(within(ligne).queryByText(/boîte partagée/)).toBeNull();
    });

    it('un rappel dépassé remonte, avec le nom de qui appeler', async () => {
      render(<ProspectionPage />);
      await screen.findByText('Padel du Lac');

      expect(etape(/^1 à rappeler$/)).toBeInTheDocument();
      const ligne = screen.getByText('Padel du Lac').closest('tr')!;
      expect(within(ligne).getByText(/À rappeler .* Marc Dubois/)).toBeInTheDocument();
    });
  });

  describe('carnet', () => {
    // ⚠️ Timeout EXPLICITE : quatre gestes `userEvent` enchaînés, dont une frappe caractère par
    // caractère, dépassent les 5 s par défaut quand la suite complète tourne — vert isolé,
    // rouge en lot. Le test n'est pas lent en soi, c'est la machine qui est chargée.
    it('ouvre la fiche pré-remplie et enregistre les quatre champs d’un coup', async () => {
      const patch = jest.spyOn(api, 'platformUpdateProspect').mockResolvedValue({} as never);
      render(<ProspectionPage />);
      await userEvent.click(await screen.findByRole('button', { name: /Actions — Padel du Lac/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le carnet' }));

      expect(await screen.findByDisplayValue('Marc Dubois')).toBeInTheDocument();
      await userEvent.type(screen.getByLabelText(/ce qu’on sait/i), 'Après 18 h');
      await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

      await waitFor(() => expect(patch).toHaveBeenCalled());
      const body = patch.mock.calls[0][1] as Record<string, unknown>;
      expect(body.contactName).toBe('Marc Dubois');
      expect(body.note).toBe('Après 18 h');
      expect(body.callbackAt).toEqual(expect.any(String));
    }, 20000);

    // ⚠️ Le lien n'apparaît que sur un numéro DÉJÀ enregistré : appeler celui qu'on est en
    // train de taper n'a pas de sens.
    it('offre d’appeler en un tap quand le numéro est au carnet', async () => {
      render(<ProspectionPage />);
      await userEvent.click(await screen.findByRole('button', { name: /Actions — Padel du Lac/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le carnet' }));

      const lien = await screen.findByRole('link', { name: /Appeler 05 61 00 00 00/ });
      expect(lien).toHaveAttribute('href', 'tel:0561000000');
    });

    it('un club sans numéro n’offre pas de lien d’appel', async () => {
      render(<ProspectionPage />);
      await userEvent.click(await screen.findByRole('button', { name: /Actions — Padel Altitude/ }));
      await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le carnet' }));

      await screen.findByLabelText(/qui décroche/i);
      expect(screen.queryByRole('link', { name: /Appeler/ })).toBeNull();
    });
  });
});

describe('/superadmin/prospection — remise à neuf', () => {
  beforeEach(() => {
    jest.spyOn(api, 'platformProspects').mockResolvedValue({
      ...payload,
      items: [
        { ...payload.items[0], id: 'p1', name: 'Padel du Lac', demoSlug: 'demo-padel-du-lac' },
        { ...payload.items[1], id: 'p2', name: 'Club Sans Démo', status: 'SENT', demoSlug: null },
      ],
    } as never);
    jest.spyOn(api, 'platformResetDemo').mockResolvedValue({ ok: true } as never);
  });

  it('propose de remettre à neuf une démonstration préparée', async () => {
    render(<ProspectionPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Actions — Padel du Lac/ }));
    expect(screen.getByRole('button', { name: 'Remettre à neuf' })).toBeInTheDocument();
  });

  it('ne le propose PAS sur un prospect sans démonstration', async () => {
    render(<ProspectionPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Actions — Club Sans Démo/ }));
    expect(screen.queryByRole('button', { name: 'Remettre à neuf' })).not.toBeInTheDocument();
  });

  it('demande confirmation avant de remettre à neuf', async () => {
    // ⚠️ Le geste est destructeur (il efface les réservations prises pendant les visites) et lent
    // (~40 s) : sans confirmation ni état d'attente, on clique deux fois.
    render(<ProspectionPage />);
    await userEvent.click(await screen.findByRole('button', { name: /Actions — Padel du Lac/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Remettre à neuf' }));
    expect(await screen.findByText(/Remettre la démonstration à neuf/i)).toBeInTheDocument();
    expect(api.platformResetDemo).not.toHaveBeenCalled();
  });

  it('remet à neuf le club vitrine depuis l’en-tête', async () => {
    // Le club vitrine `demo` n'appartient à aucun prospect : sans cette porte, le club le plus
    // visité de tous est le seul qu'on ne peut pas rafraîchir à la main.
    render(<ProspectionPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Remettre à neuf la démo générique' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remettre à neuf' }));
    await waitFor(() => expect(api.platformResetDemo).toHaveBeenCalledWith('demo', 't'));
  });
});
