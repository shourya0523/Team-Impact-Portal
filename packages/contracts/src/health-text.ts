/**
 * No health or diagnosis data is collected about anyone (PRD §6). Free text that people type for
 * others to read, such as a child's interests bio, is checked for it before it is saved, so it is
 * never stored and never shown. A guard against the obvious cases, not a classifier: it catches
 * conditions, diagnoses, medication and treatment, and errs towards asking the person to reword.
 */

/** What the person sees when their text looks like it holds health details. */
export const HEALTH_TEXT_MESSAGE =
  'Please leave out health details. Share what they’d like the team to know, like favourite positions, teams or hobbies.';

// Word stems, each matched as a whole word with an optional ending (`allerg` matches "allergy",
// "allergies", "allergic"). Kept to words that rarely mean anything else in a bio.

/** Conditions, diagnoses and medication: about someone's own health wherever they appear. */
const CONDITIONS = [
  'diagnos(?:is|es|ed|e)',
  'disorders?',
  'syndromes?',
  'diseases?',
  'illness(?:es)?',
  'chronic',
  'disabilit(?:y|ies)',
  'disabled',
  'epilep(?:sy|tic)',
  'seizures?',
  'diabet(?:es|ic)',
  'asthma(?:tic)?',
  'allerg(?:y|ies|ic)',
  'anaphyla(?:xis|ctic)',
  'adhd',
  'autis(?:m|tic)',
  'aspergers?',
  'dyslexi(?:a|c)',
  'dyspraxia',
  'anxiety',
  'depress(?:ion|ed)',
  'ocd',
  'ptsd',
  'bipolar',
  'cancer',
  'leuka?emia',
  'lymphoma',
  'tumou?rs?',
  'cerebral palsy',
  'cystic fibrosis',
  'sickle cell',
  'spina bifida',
  'muscular dystrophy',
  'heart (?:condition|defect|disease)',
  'concussions?',
  'medications?',
  'medicines?',
  'meds',
  'prescri(?:ption|bed)',
  'inhalers?',
  'epipens?',
  'insulin',
];

/**
 * Care and treatment. About a child they can only mean the child's own health, but on an Impact
 * Card they are also studies and jobs ("Physical therapy major", "Surgical unit intern").
 */
const CARE = [
  'medical',
  'medically',
  'chemo(?:therapy)?',
  'radiation therapy',
  'dialysis',
  'transplants?',
  'surger(?:y|ies)',
  'hospitali[sz](?:ed|ation)',
  'in (?:the )?hospital',
  'therap(?:y|ies|ist)',
];

const words = (stems: string[]) => new RegExp(`\\b(?:${stems.join('|')})\\b`, 'i');
const CONDITION_WORDS = words(CONDITIONS);
const HEALTH_WORDS = words([...CONDITIONS, ...CARE]);

/** True when `text` looks like it holds health or diagnosis details, care and treatment included. */
export const mentionsHealth = (text: string): boolean => HEALTH_WORDS.test(text);

/** True when `text` names a condition, diagnosis or medication: for career text such as a card. */
export const mentionsCondition = (text: string): boolean => CONDITION_WORDS.test(text);

/** What the athlete sees when card text names a condition. */
export const CARD_HEALTH_TEXT_MESSAGE =
  'Please leave out health details. Your card is about your sport, studies and career.';
