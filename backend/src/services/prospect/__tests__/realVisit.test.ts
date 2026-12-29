import { looksLikeRealVisit, SCANNER_WINDOW_MS, DEEP_ENOUGH, SPREAD_MS } from '../realVisit';

const d = (iso: string) => new Date(iso);

describe('looksLikeRealVisit', () => {
  // ⚠️ Fixture NON inventée : les quatre lignes lues en base de production le 04/09/2026.
  // C'est le seul jeu d'essai qui prouve quelque chose — les trois premières ont fait croire
  // pendant trois jours que trois clubs regardaient la démonstration.
  describe('les quatre lignes réelles de la prod (04/09/2026)', () => {
    it('USM Modèle : 2 pages en une seconde, 65 s après la relance → un scanner', () => {
      expect(looksLikeRealVisit({
        humanVisitCount: 2,
        firstHumanVisitAt: d('2026-09-01T12:27:36.662Z'),
        lastHumanVisitAt: d('2026-09-01T12:27:36.662Z'),
        sentAt: d('2026-08-20T09:25:00.588Z'),
        followUpAt: d('2026-09-01T12:26:31.391Z'),
      })).toBe(false);
    });

    it('Padel Exemple : 1 page, 84 s après la relance → un scanner', () => {
      expect(looksLikeRealVisit({
        humanVisitCount: 1,
        firstHumanVisitAt: d('2026-09-01T12:27:48.218Z'),
        lastHumanVisitAt: d('2026-09-01T12:27:48.218Z'),
        sentAt: d('2026-08-19T08:50:00.779Z'),
        followUpAt: d('2026-09-01T12:26:24.916Z'),
      })).toBe(false);
    });

    it('Ville-Exemple : 1 page, 87 s après la relance → un scanner', () => {
      expect(looksLikeRealVisit({
        humanVisitCount: 1,
        firstHumanVisitAt: d('2026-09-01T12:27:57.329Z'),
        lastHumanVisitAt: d('2026-09-01T12:27:57.329Z'),
        sentAt: d('2026-08-20T08:25:01.004Z'),
        followUpAt: d('2026-09-01T12:26:30.297Z'),
      })).toBe(false);
    });

    it('Padel Club des Érables : 31 pages sur quatre jours → une vraie navigation', () => {
      expect(looksLikeRealVisit({
        humanVisitCount: 31,
        firstHumanVisitAt: d('2026-09-01T11:26:28.535Z'),
        lastHumanVisitAt: d('2026-09-04T15:23:56.266Z'),
        sentAt: d('2026-08-19T09:50:00.563Z'),
        followUpAt: null,
      })).toBe(true);
    });
  });

  it('aucun battement → jamais un verdict positif', () => {
    expect(looksLikeRealVisit({
      humanVisitCount: 0, firstHumanVisitAt: null, lastHumanVisitAt: null,
      sentAt: d('2026-08-19T09:50:00Z'), followUpAt: null,
    })).toBe(false);
  });

  it('la profondeur l’emporte, même juste après l’envoi', () => {
    const at = d('2026-09-01T12:27:00Z');
    expect(looksLikeRealVisit({
      humanVisitCount: DEEP_ENOUGH,
      firstHumanVisitAt: at, lastHumanVisitAt: at,
      sentAt: null, followUpAt: d('2026-09-01T12:26:30Z'),
    })).toBe(true);
  });

  it('l’étalement l’emporte : 2 pages, mais à cinq minutes d’écart', () => {
    expect(looksLikeRealVisit({
      humanVisitCount: 2,
      firstHumanVisitAt: d('2026-09-01T12:27:00Z'),
      lastHumanVisitAt: d('2026-09-01T12:32:00Z'),
      sentAt: null, followUpAt: d('2026-09-01T12:26:30Z'),
    })).toBe(true);
  });

  it('juste sous le seuil d’étalement, et dans la fenêtre du scanner → refusé', () => {
    const first = d('2026-09-01T12:27:00Z');
    expect(looksLikeRealVisit({
      humanVisitCount: 2,
      firstHumanVisitAt: first,
      lastHumanVisitAt: new Date(first.getTime() + SPREAD_MS - 1000),
      sentAt: null, followUpAt: d('2026-09-01T12:26:30Z'),
    })).toBe(false);
  });

  it('une visite tardive est crue, même à une seule page', () => {
    const send = d('2026-09-01T12:26:30Z');
    expect(looksLikeRealVisit({
      humanVisitCount: 1,
      firstHumanVisitAt: new Date(send.getTime() + SCANNER_WINDOW_MS + 1000),
      lastHumanVisitAt: new Date(send.getTime() + SCANNER_WINDOW_MS + 1000),
      sentAt: null, followUpAt: send,
    })).toBe(true);
  });

  // ⚠️ Le point qui rend le verdict MONOTONE : c'est ce que garde ce test.
  it('une relance POSTÉRIEURE à la visite ne défait pas un verdict acquis', () => {
    const visit = d('2026-09-01T12:00:00Z');
    const facts = {
      humanVisitCount: 1,
      firstHumanVisitAt: visit,
      lastHumanVisitAt: visit,
      sentAt: d('2026-08-19T09:50:00Z'),
      followUpAt: null as Date | null,
    };
    expect(looksLikeRealVisit(facts)).toBe(true);
    // On envoie la relance une minute APRÈS la visite : le verdict ne doit pas retomber.
    expect(looksLikeRealVisit({ ...facts, followUpAt: d('2026-09-01T12:01:00Z') })).toBe(true);
  });

  it('une visite sans aucun envoi antérieur est crue (lien transmis, retrouvé plus tard)', () => {
    const visit = d('2026-09-01T12:00:00Z');
    expect(looksLikeRealVisit({
      humanVisitCount: 1, firstHumanVisitAt: visit, lastHumanVisitAt: visit,
      sentAt: null, followUpAt: null,
    })).toBe(true);
  });
});
