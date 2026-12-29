import { render, screen, fireEvent } from '@testing-library/react';
import { PlayerLink } from '@/components/player/PlayerLink';

describe('PlayerLink', () => {
  it('pointe vers /joueurs/:id', () => {
    render(<PlayerLink userId="u2">Karim Bennali</PlayerLink>);
    expect(screen.getByRole('link', { name: 'Karim Bennali' })).toHaveAttribute('href', '/joueurs/u2');
  });

  it('stoppe la propagation du clic (souvent posé dans une carte cliquable)', () => {
    const onCardClick = jest.fn();
    render(
      <div onClick={onCardClick}>
        <PlayerLink userId="u2">Karim Bennali</PlayerLink>
      </div>,
    );
    fireEvent.click(screen.getByRole('link'));
    expect(onCardClick).not.toHaveBeenCalled();
  });
});
