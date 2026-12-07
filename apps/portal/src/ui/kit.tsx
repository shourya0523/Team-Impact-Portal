import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Loadable } from '../useApi';
import { IconButton } from './Button';
import { Card } from './Card';
import { Text } from './Text';

/**
 * Portal-level composites built on the Signing Day primitives: page header, data table and
 * loading states. Feature pages restyle through these, not inline values.
 */

/** The one display-face title of a page. `mark` puts the red accent on one word of it. */
export const PageHeader = ({
  title,
  mark,
  info,
  action,
}: {
  title: string;
  mark?: string;
  /** Rules and disclaimers, as `InfoPill`s: never a subtitle paragraph. */
  info?: ReactNode;
  action?: ReactNode;
}) => {
  const at = mark ? title.indexOf(mark) : -1;
  return (
    <header className="ti-page-head">
      <Text variant="display" size="md">
        {at < 0 || !mark ? (
          title
        ) : (
          <>
            {title.slice(0, at)}
            <span className="ti-mark">{mark}</span>
            {title.slice(at + mark.length)}
          </>
        )}
      </Text>
      {(info || action) && (
        <div className="ti-page-head__side">
          {info}
          {action}
        </div>
      )}
    </header>
  );
};

/** Heading of a second table or block on a page: small caps in the act blue, never the display face. */
export const SectionTitle = ({ children, count }: { children: string; count?: ReactNode }) => (
  <div className="ti-row ti-section">
    <Text as="h2" variant="eyebrow" color="act">
      {children}
    </Text>
    {count}
  </div>
);

export interface Column<Row> {
  header: string;
  cell: (row: Row) => ReactNode;
  width?: number | string;
  align?: 'left' | 'right';
  /** Let this column wrap (long free text). Cells are nowrap with an ellipsis otherwise. */
  wrap?: boolean;
}

const cellClass = <Row,>(c: Column<Row>) =>
  [c.align === 'right' && 'ti-cell--right', c.wrap && 'ti-cell--wrap'].filter(Boolean).join(' ') ||
  undefined;

export const Table = <Row,>({
  columns,
  rows,
  rowKey,
  empty = 'Nothing here yet.',
  label,
  toolbar,
  footer,
}: {
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  empty?: string;
  /** Accessible name of the table. */
  label?: string;
  /** Bar above the header row (filters, counts). */
  toolbar?: ReactNode;
  /** Bar under the last row (totals, paging). */
  footer?: ReactNode;
}) => (
  <Card flush lit rise={0}>
    {toolbar && <div className="ti-toolbar">{toolbar}</div>}
    <div className="ti-table-scroll">
      <table className="ti-table" aria-label={label}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.header} scope="col" className={cellClass(c)} style={{ width: c.width }}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="ti-cell--wrap ti-color--muted">
                {empty}
              </td>
            </tr>
          )}
          {rows.map((row, i) => (
            <tr key={rowKey(row)} className="ti-rise" style={{ '--i': i + 1 } as CSSProperties}>
              {columns.map((c) => (
                <td key={c.header} className={cellClass(c)}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    {footer && <div className="ti-footbar">{footer}</div>}
  </Card>
);

/** Renders loading and error states the same way on every page. */
export const Async = <T,>({
  state,
  children,
}: {
  state: Loadable<T>;
  children: (data: T) => ReactNode;
}) => {
  if (state.status === 'loading') {
    return (
      <Text role="status" color="muted">
        Loading…
      </Text>
    );
  }
  if (state.status === 'error') {
    return (
      <Text role="alert" color="attention">
        Couldn’t load this: {state.error.message}
      </Text>
    );
  }
  return <>{children(state.data)}</>;
};

/** Number of pages for `count` items, `size` to a page. An empty list still has one page. */
export const pageCount = (count: number, size: number) => Math.max(1, Math.ceil(count / size));

/**
 * Pages through a long list: back, "Page [n] of N", next. Typing a number jumps there on Enter or
 * when the box loses focus; out-of-range numbers land on the first or last page, Esc puts it back.
 */
export const Pager = ({
  page,
  pages,
  onPage,
  label,
}: {
  /** 1-based. */
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** Names the pager, e.g. "Reports pages". */
  label: string;
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  const go = (p: number) => onPage(Math.min(pages, Math.max(1, p)));
  const commit = () => {
    if (draft === null) return;
    const n = Number.parseInt(draft, 10);
    if (Number.isFinite(n)) go(n);
    setDraft(null);
  };
  return (
    <nav className="ti-pager" aria-label={label}>
      <IconButton
        icon="back"
        label="Previous page"
        disabled={page <= 1}
        onClick={() => go(page - 1)}
      />
      <span>Page</span>
      <input
        className="ti-input ti-pager__input"
        inputMode="numeric"
        aria-label={`Page number, of ${pages}`}
        value={draft ?? String(page)}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            setDraft(null);
          }
        }}
      />
      <span>of {pages}</span>
      <IconButton
        icon="next"
        label="Next page"
        disabled={page >= pages}
        onClick={() => go(page + 1)}
      />
    </nav>
  );
};

export const fullName = (p: { firstName: string; lastName: string }) =>
  `${p.firstName} ${p.lastName}`;

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
