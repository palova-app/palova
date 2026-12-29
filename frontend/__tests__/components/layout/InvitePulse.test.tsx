import { render, act } from '@testing-library/react';
import InvitePulse from '../../../components/layout/InvitePulse';

let pathname = '/';
jest.mock('next/navigation', () => ({ usePathname: () => pathname }));

describe('InvitePulse', () => {
  beforeEach(() => {
    pathname = '/';
    jest.useFakeTimers();
    global.fetch = jest.fn(async () => ({ ok: true }) as Response) as unknown as typeof fetch;
  });
  // ⚠️ Le rétablissement appartient au CYCLE, pas au corps des tests : un test à faux timers
  // qui meurt en cours de route les laisserait fuir sur tout le reste du fichier.
  afterEach(() => jest.useRealTimers());

  it('ne bat pas tout de suite — un scanner de messagerie ne reste pas', () => {
    render(<InvitePulse prospectId="p1" />);
    act(() => { jest.advanceTimersByTime(2000); });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('bat après le délai, vers /api/invite/seen, avec l’id du prospect', () => {
    render(<InvitePulse prospectId="p1" />);
    act(() => { jest.advanceTimersByTime(6000); });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(String(url)).toContain('/api/invite/seen');
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ prospectId: 'p1' });
  });

  it('ne rend rien à l’écran', () => {
    const { container } = render(<InvitePulse prospectId="p1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('démonté avant le délai : aucun battement', () => {
    const { unmount } = render(<InvitePulse prospectId="p1" />);
    unmount();
    act(() => { jest.advanceTimersByTime(6000); });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('un battement PAR PAGE vue : la navigation client en émet un nouveau', () => {
    const { rerender } = render(<InvitePulse prospectId="p1" />);
    act(() => { jest.advanceTimersByTime(6000); });
    expect(global.fetch).toHaveBeenCalledTimes(1);

    pathname = '/reserver';
    rerender(<InvitePulse prospectId="p1" />);
    act(() => { jest.advanceTimersByTime(6000); });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('un échec réseau ne remonte jamais', () => {
    global.fetch = jest.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    render(<InvitePulse prospectId="p1" />);
    expect(() => act(() => { jest.advanceTimersByTime(6000); })).not.toThrow();
  });
});
