import { Linking } from 'react-native';
import type { ContactSharing, SharedContact } from '@team-impact/contracts';
import { track } from '@/api';
import { Text, type IconName } from '@/ui';
import { LinkRow } from './me/parts';

/** `tel:` links want digits (and a leading +) only: "+1 (617) 555-0100" dials as "+16175550100". */
const dialable = (phone: string) => phone.replace(/[^+\d]/g, '');

/**
 * LinkedIn URLs may be saved without a scheme ("linkedin.com/in/jordan" passes `LinkedInUrl`), and
 * a URL without one doesn't open on native, so `https://` is added when it's missing.
 */
export const openableUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);

/**
 * Contact details someone chose to share, as tappable links: email opens the mail app, phone the
 * dialler, LinkedIn the browser. Renders only the channels present; the API leaves out anything
 * the viewer isn't meant to see, so there is nothing to filter here. Each tap logs `contact.viewed`
 * against `ownerId`, the person the details belong to.
 */
export function ContactLinks({ contact, ownerId }: { contact: SharedContact; ownerId: string }) {
  type Link = { channel: keyof ContactSharing; label: string; url: string };
  const links = [
    contact.email && { channel: 'email', label: contact.email, url: `mailto:${contact.email}` },
    contact.phone && {
      channel: 'phone',
      label: contact.phone,
      url: `tel:${dialable(contact.phone)}`,
    },
    contact.linkedinUrl && {
      channel: 'linkedin',
      label: 'LinkedIn',
      url: openableUrl(contact.linkedinUrl),
    },
  ].filter((l): l is Link => !!l);

  return links.map((l) => (
    <Text
      key={l.url}
      variant="small"
      color="ink"
      accessibilityRole="link"
      onPress={() => {
        track({ name: 'contact.viewed', properties: { channel: l.channel }, subjectId: ownerId });
        void Linking.openURL(l.url);
      }}
    >
      {l.label}
    </Text>
  ));
}

/** True when there is at least one channel to show. */
export const hasContact = (contact: SharedContact) =>
  !!(contact.email || contact.phone || contact.linkedinUrl);

/** A LinkedIn URL as people read it: "linkedin.com/in/samortiz", no scheme or "www.". */
const readableUrl = (url: string) =>
  url
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '');

const CHANNEL_ROW: Record<keyof ContactSharing, { icon: IconName; label: string }> = {
  email: { icon: 'mail', label: 'Email' },
  phone: { icon: 'bubble', label: 'Phone' },
  linkedin: { icon: 'briefcase', label: 'LinkedIn' },
};

/**
 * The same shared details as full-width rows (mock-up profile "Contact"): the value, what it is,
 * a chevron; a tap opens it and logs `contact.viewed`. Like `ContactLinks`, only what the API sent.
 */
export function ContactRows({ contact, ownerId }: { contact: SharedContact; ownerId: string }) {
  const rows = [
    contact.email && {
      channel: 'email' as const,
      value: contact.email,
      url: `mailto:${contact.email}`,
    },
    contact.phone && {
      channel: 'phone' as const,
      value: contact.phone,
      url: `tel:${dialable(contact.phone)}`,
    },
    contact.linkedinUrl && {
      channel: 'linkedin' as const,
      value: readableUrl(contact.linkedinUrl),
      url: openableUrl(contact.linkedinUrl),
    },
  ].filter((r): r is { channel: keyof ContactSharing; value: string; url: string } => !!r);
  return rows.map((r) => (
    <LinkRow
      key={r.channel}
      icon={CHANNEL_ROW[r.channel].icon}
      title={r.value}
      sub={CHANNEL_ROW[r.channel].label}
      accessibilityRole="link"
      onPress={() => {
        track({ name: 'contact.viewed', properties: { channel: r.channel }, subjectId: ownerId });
        void Linking.openURL(r.url);
      }}
    />
  ));
}
