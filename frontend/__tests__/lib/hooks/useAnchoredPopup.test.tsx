// __tests__/lib/hooks/useAnchoredPopup.test.tsx
import { render, screen, fireEvent } from '@testing-library/react';
import { useRef } from 'react';
import { useAnchoredPopup } from '../../../lib/hooks/useAnchoredPopup';

function Host({
  open, onRequestClose, withPanel = false, panelHeightEstimate = 320, panelWidth,
}: {
  open: boolean; onRequestClose: () => void; withPanel?: boolean; panelHeightEstimate?: number; panelWidth?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pos = useAnchoredPopup(ref, open, onRequestClose, panelHeightEstimate, withPanel ? panelRef : undefined, panelWidth);
  return (
    <div>
      <div ref={ref}>trigger</div>
      {withPanel && <div ref={panelRef} data-testid="panel">panel content</div>}
      <div data-testid="pos">{pos ? JSON.stringify(pos) : 'null'}</div>
    </div>
  );
}

describe('useAnchoredPopup', () => {
  it('ne calcule aucune position tant que open est faux', () => {
    render(<Host open={false} onRequestClose={jest.fn()} />);
    expect(screen.getByTestId('pos')).toHaveTextContent('null');
  });

  it('place le panneau sous le déclencheur quand la place ne manque pas en dessous', () => {
    render(<Host open onRequestClose={jest.fn()} />);
    const pos = JSON.parse(screen.getByTestId('pos').textContent!);
    expect(pos.placement).toBe('below');
    expect(typeof pos.top).toBe('number');
  });

  it('place le panneau au-dessus quand la place manque en dessous', () => {
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    // Espionné AVANT le prototype : sinon jest réutilise le même espion pour les deux.
    const bodySpy = jest.spyOn(document.body, 'getBoundingClientRect').mockReturnValue({ left: 0 } as DOMRect);
    const rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 700, bottom: 740, left: 20, right: 120, width: 100, height: 40, x: 20, y: 700, toJSON: () => {},
    } as DOMRect);
    render(<Host open onRequestClose={jest.fn()} />);
    const pos = JSON.parse(screen.getByTestId('pos').textContent!);
    expect(pos.placement).toBe('above');
    expect(pos.left).toBe(20);
    expect(pos.bottom).toBe(108); // 800 - 700 + 8
    bodySpy.mockRestore();
    rectSpy.mockRestore();
    Object.defineProperty(window, 'innerHeight', { value: originalInnerHeight, configurable: true });
  });

  it('se décale vers la gauche quand le panneau sortirait à droite de l\'écran', () => {
    const widthSpy = jest.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(768);
    // Espionné AVANT le prototype : sinon jest réutilise le même espion pour les deux.
    const bodySpy = jest.spyOn(document.body, 'getBoundingClientRect').mockReturnValue({ left: 15 } as DOMRect);
    const rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 90, bottom: 124, left: 560, right: 710, width: 150, height: 34, x: 560, y: 90, toJSON: () => {},
    } as DOMRect);
    render(<Host open onRequestClose={jest.fn()} panelWidth={296} />);
    // 768 - 15 (marge réservée) - 296 - 8 = 449 à l'écran, soit 434 depuis le bord du body.
    expect(JSON.parse(screen.getByTestId('pos').textContent!).left).toBe(434);
    bodySpy.mockRestore();
    rectSpy.mockRestore();
    widthSpy.mockRestore();
  });

  it('ferme au scroll et au resize (ne recalcule pas, ferme)', () => {
    const onRequestClose = jest.fn();
    render(<Host open onRequestClose={onRequestClose} />);
    fireEvent.scroll(window);
    expect(onRequestClose).toHaveBeenCalledTimes(1);
    fireEvent(window, new Event('resize'));
    expect(onRequestClose).toHaveBeenCalledTimes(2);
  });

  it('ne ferme PAS quand le scroll vient de l\'intérieur du popup lui-même (panelRef)', () => {
    const onRequestClose = jest.fn();
    render(<Host open onRequestClose={onRequestClose} withPanel />);
    fireEvent.scroll(screen.getByTestId('panel'));
    expect(onRequestClose).not.toHaveBeenCalled();
  });
});
