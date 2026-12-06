import { pgEnum } from 'drizzle-orm/pg-core';

// Identity. Alumni is a status of an athlete (contracts `isAlumni`), not a type; `member` is the
// general adult account (open community, docs/open-community.md §1).
export const userType = pgEnum('user_type', [
  'athlete',
  'recruiter',
  'staff',
  'coach',
  'parent',
  'teen',
  'member',
]);
export const userStatus = pgEnum('user_status', ['active', 'suspended']);
export const channelPreference = pgEnum('channel_preference', ['push', 'email', 'both', 'none']);
export const contactScope = pgEnum('contact_scope', ['family', 'recruiter']);
export const contactChannel = pgEnum('contact_channel', ['phone', 'email', 'linkedin']);
export const devicePlatform = pgEnum('device_platform', ['ios', 'android', 'web']);

// Teams and communities
export const teamGender = pgEnum('team_gender', ['men', 'women', 'coed']);
// `invited`: made by staff, waiting on its first coach to accept (TI-148).
export const teamStatus = pgEnum('team_status', ['invited', 'live', 'archived']);
export const communityKind = pgEnum('community_kind', ['team', 'team_impact', 'interest']);
// What an interest community is about; a label only, the rules are the same (open community §5).
export const communityCategory = pgEnum('community_category', ['general', 'care_resources']);
export const membershipRole = pgEnum('membership_role', ['member', 'coach', 'admin']);
export const membershipSource = pgEnum('membership_source', [
  'signup',
  'join_request',
  'join_code',
  'coach_added',
  'coach_invite',
  'roster_import',
]);
export const joinRequestStatus = pgEnum('join_request_status', ['pending', 'approved', 'declined']);
export const qrCodeLifetime = pgEnum('qr_code_lifetime', ['tonight', 'day', 'week']);

// Card and media
export const cardStatus = pgEnum('card_status', ['draft', 'published', 'unclaimed', 'archived']);
export const mediaPurpose = pgEnum('media_purpose', [
  'card_photo',
  'child_photo',
  'post_image',
  'resume',
  'team_logo',
]);
// `pending` until the client confirms the upload landed; `taken_down` by staff, file deleted.
export const mediaStatus = pgEnum('media_status', ['pending', 'ready', 'taken_down']);
// Extracted resume text is untrusted: nothing in parsed_payload is shown until it is `confirmed`.
export const parseStatus = pgEnum('parse_status', ['pending', 'parsed', 'confirmed', 'failed']);
export const ingestedStatus = pgEnum('ingested_status', [
  'unmatched',
  'matched',
  'invited',
  'claimed',
  'rejected',
]);

// Community. Every post, comment and event starts `pending` and appears only once `approved`.
export const moderationStatus = pgEnum('moderation_status', [
  'pending',
  'approved',
  'rejected',
  'removed',
]);
export const postType = pgEnum('post_type', ['text', 'photo', 'announcement']);
export const reactionKind = pgEnum('reaction_kind', ['like', 'cheer', 'fire']);
export const rsvpState = pgEnum('rsvp_state', ['going', 'maybe', 'not_going']);
export const notificationKind = pgEnum('notification_kind', [
  'join_approved',
  'reply',
  'event',
  'announcement',
  'warning',
]);
export const notificationTarget = pgEnum('notification_target', ['post', 'event', 'community']);
// Where a notification's push is (src/push/outbox.ts): `pending` until the worker sends it
// (`sent`), decides not to (`skipped`: push switched off, nobody's phone, too old) or gives up
// after repeated provider failures (`failed`).
export const pushState = pgEnum('push_state', ['pending', 'sent', 'skipped', 'failed']);

// Employer side
export const orgTier = pgEnum('org_tier', ['standard', 'premium']);
export const orgStatus = pgEnum('org_status', ['active', 'suspended']);
export const shortlistEntryStatus = pgEnum('shortlist_entry_status', ['active', 'withdrawn']);

// Safety
export const targetType = pgEnum('target_type', [
  'user',
  'card',
  'post',
  'comment',
  'event',
  'community',
]);
export const reportState = pgEnum('report_state', ['open', 'actioned', 'dismissed']);
// A staff moderation ticket (PRD §9): reports on one item, or an item the screen held or blocked.
export const ticketStatus = pgEnum('ticket_status', ['open', 'resolved']);
export const ticketResolution = pgEnum('ticket_resolution', ['remove', 'dismiss']);
export const reportSeverity = pgEnum('report_severity', ['low', 'medium', 'high']);
// The staff log (contracts `ModerationAction`) writes `dismiss` for its `keep`, and `unsuspend`.
export const moderationAction = pgEnum('moderation_action', [
  'dismiss',
  'remove',
  'warn',
  'suspend',
  'appeal',
  'uphold',
  'overturn',
  'unsuspend',
]);
