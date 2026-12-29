import { render, screen } from '@testing-library/react';
import { GroupChatEntryButton } from '@/components/chat/GroupChatEntryButton';
import { ThemeProvider } from '@/lib/theme/ThemeProvider';

const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

it("rien si le groupe n'existe pas encore", () => {
  wrap(<GroupChatEntryButton view={{ exists: false }} onOpen={jest.fn()} />);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('bouton "Groupe de discussion" si le groupe existe (ouvert)', () => {
  wrap(<GroupChatEntryButton view={{ exists: true, id: 'gc1', closed: false, closedByName: null, messages: [] }} onOpen={jest.fn()} />);
  expect(screen.getByRole('button', { name: /groupe de discussion/i })).toBeInTheDocument();
});

it('mention "fermé" si le groupe est clos', () => {
  wrap(<GroupChatEntryButton view={{ exists: true, id: 'gc1', closed: true, closedByName: 'Léa Girard', messages: [] }} onOpen={jest.fn()} />);
  expect(screen.getByText(/fermé/i)).toBeInTheDocument();
});
