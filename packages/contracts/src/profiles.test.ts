import { describe, expect, it } from 'vitest';
import {
  canBeOpenToRecruiting,
  ConfirmResumeRequest,
  CARD_HEALTH_TEXT_MESSAGE,
  HEALTH_TEXT_MESSAGE,
  mentionsCondition,
  mentionsHealth,
  UpdateCardRequest,
  Profile,
  ProfileCommunity,
  ResumeUploadRequest,
  UpdateChildRequest,
  UpdateMySettingsRequest,
} from './index';

const ID = '00000000-0000-4000-8000-000000000001';

describe('profiles contract', () => {
  it('has no medical kind to express on a profile', () => {
    expect(ProfileCommunity.safeParse({ id: ID, name: 'x', kind: 'medical' }).success).toBe(false);
    expect(ProfileCommunity.safeParse({ id: ID, name: 'x', kind: 'interest' }).success).toBe(true);
  });

  it('gives teen profiles no contact field', () => {
    const teen = Profile.parse({
      kind: 'teen',
      user: { id: ID, firstName: 'N', lastName: 'K', role: 'teen', avatarUrl: null },
      teams: [],
      contact: { email: 'leak@example.org' },
    });
    expect(teen).not.toHaveProperty('contact');
  });

  it('keeps child profiles under 13 and lets parents set only the child fields', () => {
    expect(UpdateChildRequest.safeParse({ age: 12 }).success).toBe(true);
    expect(UpdateChildRequest.safeParse({ age: 13 }).success).toBe(false);
    expect(UpdateChildRequest.safeParse({ openToRecruiting: true }).success).toBe(false);
    expect(UpdateChildRequest.safeParse({ birthDate: '2017-01-01' }).success).toBe(false);
  });

  it('refuses health details in a child bio, never in the bio as the team reads it', () => {
    for (const bio of [
      'Has epilepsy, takes medication at 3pm',
      'Type 1 diabetic, keep snacks nearby',
      'Allergic to peanuts',
      'Recovering from surgery this spring',
      'Diagnosed with ADHD',
      'Uses an inhaler before games',
      'Has a heart condition',
    ]) {
      const result = UpdateChildRequest.safeParse({ bio });
      expect(result.success, bio).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(HEALTH_TEXT_MESSAGE);
    }
    for (const bio of [
      'Loves goalkeeping drills and dinosaurs.',
      'Wants to be a doctor and a striker',
      'Favourite team: Arsenal. Loves medals and meeting the players.',
      'Big fan of penalty kicks, Pokémon and pancakes',
    ]) {
      expect(UpdateChildRequest.safeParse({ bio }).success, bio).toBe(true);
    }
    expect(UpdateChildRequest.safeParse({ bio: null }).success).toBe(true);
  });

  it('matches health words whole, not inside other words', () => {
    expect(mentionsHealth('Medals, meds')).toBe(true);
    expect(mentionsHealth('Loves the Meadowlands and medleys')).toBe(false);
    expect(mentionsHealth('Played in the Hospitality Cup')).toBe(false);
    expect(mentionsHealth('Was in hospital last month')).toBe(true);
  });

  it('refuses a condition in the athlete’s own card text, but not medical studies or jobs', () => {
    const refused = (fields: object) => {
      const result = UpdateCardRequest.safeParse(fields);
      return !result.success && result.error.issues[0]?.message === CARD_HEALTH_TEXT_MESSAGE;
    };
    // Athlete smoke test B2.
    expect(
      refused({ lookingFor: 'Finance internship, summer 2027. I manage type 1 diabetes.' }),
    ).toBe(true);
    expect(refused({ skills: ['Excel', 'Asthma management'] })).toBe(true);
    expect(refused({ position: 'Goalkeeper (epileptic)' })).toBe(true);
    // A career profile names medical studies and jobs: those stay.
    expect(
      UpdateCardRequest.safeParse({
        major: 'Pre-medical studies',
        position: 'Midfielder',
        skills: ['Physical therapy', 'Surgical scheduling', 'CPR'],
        lookingFor: 'Hospital administration internships in Boston',
        experience: [
          { role: 'Therapy aide', organization: 'Boston Medical Center', period: '2025' },
        ],
      }).success,
    ).toBe(true);
    expect(mentionsCondition('Physical therapy')).toBe(false);
    expect(mentionsHealth('Physical therapy')).toBe(true);
  });

  it('lets only card holders be open to recruiting', () => {
    expect(canBeOpenToRecruiting('athlete')).toBe(true);
    expect(canBeOpenToRecruiting('member')).toBe(false);
    expect(canBeOpenToRecruiting('coach')).toBe(false);
    expect(canBeOpenToRecruiting('teen')).toBe(false);
    expect(canBeOpenToRecruiting('parent')).toBe(false);
  });

  it('rejects unknown settings and oversized or unsupported uploads', () => {
    expect(UpdateMySettingsRequest.safeParse({ medical: false }).success).toBe(false);
    const upload = { fileName: 'cv.pdf', mimeType: 'application/pdf', sizeBytes: 1000 };
    expect(ResumeUploadRequest.safeParse(upload).success).toBe(true);
    expect(ResumeUploadRequest.safeParse({ ...upload, sizeBytes: 50_000_000 }).success).toBe(false);
    expect(ResumeUploadRequest.safeParse({ ...upload, mimeType: 'text/html' }).success).toBe(false);
    expect(ConfirmResumeRequest.safeParse({ draftId: ID, fields: { major: '' } }).success).toBe(
      false,
    );
  });
});
