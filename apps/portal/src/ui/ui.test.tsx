import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { colors, contrastRatio, onTeamColor } from '@team-impact/ui-tokens';
import { sampleTeams } from '../fixtures';
import { Avatar, Button, Drawer, Input, Logo, Pill, Select, TeamAvatar } from '.';

afterEach(cleanup);

describe('portal primitives', () => {
  it('Button fires onClick and respects disabled', () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button label="Go" onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(onClick).toHaveBeenCalledOnce();
    rerender(<Button label="Go" onClick={onClick} disabled />);
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('Button sizes and variants map to their classes', () => {
    render(<Button label="Clear" variant="ghost" size="sm" />);
    expect(screen.getByRole('button', { name: 'Clear' }).className).toBe(
      'ti-button ti-button--ghost ti-button--sm',
    );
  });

  it('Pill renders its tone', () => {
    render(<Pill label="Approved" tone="act" />);
    expect(screen.getByText('Approved').className).toBe('ti-pill ti-pill--act');
  });

  it('Drawer demotes the page primary while open', () => {
    const { unmount } = render(
      <Drawer open title="Hello" onClose={() => {}}>
        body
      </Drawer>,
    );
    expect(document.body.dataset.drawerOpen).toBe('true');
    unmount();
    expect(document.body.dataset.drawerOpen).toBeUndefined();
  });

  it('Avatar on a role colour keeps initials legible', () => {
    render(<Avatar name="Maya Chen" color={colors.role.staff} />);
    const el = screen.getByRole('img', { name: 'Maya Chen' });
    expect(el.textContent).toBe('MC');
    expect(el.style.background).not.toBe('');
    expect(contrastRatio(onTeamColor(colors.role.staff), colors.role.staff)).toBeGreaterThan(4.5);
  });

  it('Select labels the field', () => {
    render(
      <Select label="Region" defaultValue="">
        <option value="">Any</option>
      </Select>,
    );
    expect(screen.getByLabelText('Region').tagName).toBe('SELECT');
  });

  it('Input labels the field and announces errors', () => {
    render(<Input label="Email" error="Required" />);
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Required');
  });

  it('TeamAvatar shows the logo when the team has one, and initials on its colour without', () => {
    const { container, rerender } = render(
      <TeamAvatar
        name="Austin Hawks"
        teamColor={sampleTeams.hawks}
        logoUrl="http://api.test/logo"
      />,
    );
    expect(container.querySelector('img')?.getAttribute('src')).toBe('http://api.test/logo');
    rerender(<TeamAvatar name="Austin Hawks" teamColor={sampleTeams.hawks} logoUrl={null} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('AH');
  });

  it('TeamAvatar keeps initials legible on any team colour', () => {
    render(<TeamAvatar name="Austin Hawks" teamColor={sampleTeams.hawks} />);
    const el = screen.getByRole('img', { name: 'Austin Hawks' });
    expect(el.textContent).toBe('AH');
    expect(contrastRatio(colors.ink, sampleTeams.hawks)).toBeGreaterThan(4.5);
  });

  it('Logo is labelled and keeps the artwork aspect ratio', () => {
    render(<Logo size="lg" />);
    const img = screen.getByRole('img', { name: 'Team IMPACT' });
    expect(img.getAttribute('height')).toBe('96');
    expect(img.getAttribute('width')).toBe('84');
    expect(img.getAttribute('src')).toBe('/logo.svg');
  });

  it('Logo dark variant uses the keyline file', () => {
    render(<Logo variant="dark" />);
    expect(screen.getByRole('img', { name: 'Team IMPACT' }).getAttribute('src')).toBe(
      '/logo-dark.svg',
    );
  });

  it('Drawer closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <Drawer open title="Hello" onClose={onClose}>
        body
      </Drawer>,
    );
    expect(screen.getByRole('dialog', { name: 'Hello' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('Drawer leaves focus in the drawer on top when one under it closes', () => {
    const Stack = ({ lower, top }: { lower: boolean; top: boolean }) => (
      <>
        <button type="button">Outside</button>
        <Drawer open={lower} title="Lower" onClose={() => {}}>
          lower body
        </Drawer>
        <Drawer open={top} title="Top" onClose={() => {}}>
          <Input label="Name" />
        </Drawer>
      </>
    );
    const view = render(<Stack lower={false} top={false} />);
    screen.getByRole('button', { name: 'Outside' }).focus();
    view.rerender(<Stack lower top={false} />);
    view.rerender(<Stack lower top />);
    const input = screen.getByLabelText('Name');
    input.focus();
    view.rerender(<Stack lower={false} top />);
    expect(document.activeElement).toBe(input);
  });

  it('Drawer keeps focus in a field while typing, with an inline onClose', () => {
    // Pages pass `onClose={() => ...}`, a new function every render; each keystroke re-renders.
    const Harness = () => {
      const [open, setOpen] = useState(true);
      const [name, setName] = useState('');
      return (
        <Drawer open={open} title="New list" onClose={() => setOpen(false)}>
          <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        </Drawer>
      );
    };
    render(<Harness />);
    const input = screen.getByLabelText('Name') as HTMLInputElement;
    input.focus();
    for (const value of ['S', 'Su', 'Sum']) {
      fireEvent.change(input, { target: { value } });
      expect(document.activeElement).toBe(input);
    }
    expect(input.value).toBe('Sum');
    fireEvent.keyDown(document, { key: 'Escape' }); // still closes with the latest onClose
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('ui.css', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/ui/ui.css'), 'utf8');
  it('has no hardcoded hex colours', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
  it('has no raw px beyond 1px and 2px borders and rings', () => {
    const offenders = css.match(/(?<![\w.-])(?!1px|2px)[1-9]\d*(\.\d+)?px/g);
    expect(offenders).toBeNull();
  });
  it('uses only variables the generated tokens.css defines', () => {
    const tokens = readFileSync(
      resolve(process.cwd(), '../../packages/ui-tokens/src/tokens.css'),
      'utf8',
    );
    const defined = new Set(tokens.match(/--ti-[a-z0-9-]+(?=:)/g));
    // Set at runtime: scroll light, a team's colour.
    const runtime = new Set(['--ti-gx', '--ti-team']);
    const missing = [...new Set(css.match(/(?<=var\()--ti-[a-z0-9-]+/g))].filter(
      (v) => !defined.has(v) && !runtime.has(v),
    );
    expect(missing).toEqual([]);
  });
  it('sources are only tokens: no other css files slip in', () => {
    expect(readdirSync(resolve(process.cwd(), 'src')).filter((f) => f.endsWith('.css'))).toEqual(
      [],
    );
  });
});
