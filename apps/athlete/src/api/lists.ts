import type {
  CardWithContact,
  CreateListRequest,
  DeckDecision,
  DeckPage,
  RecruiterList,
  RecruiterListDetail,
  UpdateListRequest,
} from '@team-impact/contracts';
import { post, request } from './client';

const enc = encodeURIComponent;

/**
 * Recruiter lists and Quick review (open community §6). A list is a screening pipeline: its
 * filters decide which cards its deck shows, and each card is saved to it or passed for it.
 */
export const lists = {
  lists: () => request<RecruiterList[]>('/lists'),
  list: (id: string) => request<RecruiterListDetail>(`/lists/${enc(id)}`),
  createList: (body: CreateListRequest) => post<RecruiterList>('/lists', body),
  /** Name, colour, note or filters (filters replace the old ones as a whole). Owner only. */
  updateList: (id: string, body: UpdateListRequest) =>
    request<RecruiterList>(`/lists/${enc(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  /** The list's next cards to review: matching its filters, not on it and not passed for it. */
  deck: (id: string, cursor?: string) =>
    request<DeckPage>(`/lists/${enc(id)}/deck${cursor ? `?cursor=${enc(cursor)}` : ''}`),
  /** Swipe right (save to the list) or left (pass, for this list only). */
  decideDeck: (id: string, athleteId: string, decision: DeckDecision['decision']) =>
    post<void>(`/lists/${enc(id)}/deck/${enc(athleteId)}`, { decision } satisfies DeckDecision),
  /** Saves an athlete to a list from their card (the deck saves through `decideDeck`). */
  addToList: (id: string, athleteId: string) =>
    post<RecruiterListDetail>(`/lists/${enc(id)}/athletes/${enc(athleteId)}`),
  /** One athlete's card as a recruiter sees it (published, open to recruiting). */
  recruiterCard: (athleteId: string) => request<CardWithContact>(`/cards/${enc(athleteId)}`),
};
