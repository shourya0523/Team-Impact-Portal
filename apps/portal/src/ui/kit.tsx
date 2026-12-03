import type { CSSProperties, ReactNode } from 'react';
import type { Loadable } from '../useApi';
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

export const fullName = (p: { firstName: string; lastName: string }) =>
  `${p.firstName} ${p.lastName}`;

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
