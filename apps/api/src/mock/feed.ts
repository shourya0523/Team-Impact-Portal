/**
 * Feed order and paging for the mock. The rules are shared with the database routes and live in
 * `src/feed/ranking.ts`; this module only re-exports them under their old home, so the mock, the
 * tuning script and their tests keep their imports.
 */
export {
  byRecency,
  type FeedPage,
  type FeedPageRequest,
  heuristic,
  type HeuristicParams,
  PILOT_RANKING,
  pageOf,
  rank,
  type Scorer,
} from '../feed/ranking';
