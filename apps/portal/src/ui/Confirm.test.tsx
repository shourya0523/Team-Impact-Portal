import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useAction } from '../forms';
import { Confirm } from '.';

afterEach(cleanup);

/** A confirm over a failing action, as every destructive page uses it. */
const Page = () => {
  const [open, setOpen] = useState(false);
  const action = useAction();
  return (
    <>
      <button onClick={() => setOpen(true)}>Ask</button>
      <Confirm
        open={open}
        title="Delete it?"
        confirmLabel="Delete"
        effects={[{ tone: 'lose', text: 'It goes.' }]}
        action={action}
        onCancel={() => setOpen(false)}
        onConfirm={() => void action.run(() => Promise.reject(new Error('Not allowed.')))}
      />
    </>
  );
};

describe('Confirm with an action', () => {
  it('shows the action error once', async () => {
    render(<Page />);
    fireEvent.click(screen.getByText('Ask'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await screen.findByRole('alert');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert').textContent).toBe('Not allowed.');
  });

  it.each([
    ['Cancel', () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['Esc', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['the scrim', () => fireEvent.click(screen.getByTestId('sheet-scrim'))],
  ])('forgets the error when closed with %s', async (_how, close) => {
    render(<Page />);
    fireEvent.click(screen.getByText('Ask'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await screen.findByRole('alert');

    close();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByText('Ask'));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
