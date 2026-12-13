import { describe, expect, it } from 'vitest';
import {
  fillTemplate,
  READING_ANNOTATE_SYSTEM,
  SPEAKING_ROLEPLAY_SYSTEM,
  WRITING_COACH_SYSTEM,
} from '../src/lib/prompts';

describe('fillTemplate', () => {
  it('substitutes persona and scenario placeholders', () => {
    const filled = fillTemplate(SPEAKING_ROLEPLAY_SYSTEM, {
      persona: 'a Monash tutorial tutor',
      scenario: 'weekly algorithm tutorial',
    });
    expect(filled).toContain('You are a Monash tutorial tutor');
    expect(filled).toContain('Scenario: weekly algorithm tutorial');
    expect(filled).not.toContain('{{');
  });

  it('leaves unknown placeholders empty rather than crashing', () => {
    expect(fillTemplate('Hello {{name}}!', {})).toBe('Hello !');
  });
});

describe('user prompt specs', () => {
  it('reading-annotate declares the required JSON shape', () => {
    expect(READING_ANNOTATE_SYSTEM).toContain('terms');
    expect(READING_ANNOTATE_SYSTEM).toContain('hard_sentences');
    expect(READING_ANNOTATE_SYSTEM).toContain('summary_en');
    expect(READING_ANNOTATE_SYSTEM).toContain('summary_zh');
    expect(READING_ANNOTATE_SYSTEM).toContain('under 12 words');
  });

  it('writing-coach declares corrected + changes with categories', () => {
    expect(WRITING_COACH_SYSTEM).toContain('corrected');
    expect(WRITING_COACH_SYSTEM).toContain('grammar|tone|collocation|clarity');
    expect(WRITING_COACH_SYSTEM).toContain('Do not add new claims or citations');
  });

  it('roleplay keeps the clarification rule and post-session phrases', () => {
    expect(SPEAKING_ROLEPLAY_SYSTEM).toContain('clarification question instead of guessing');
    expect(SPEAKING_ROLEPLAY_SYSTEM).toContain('5 useful phrases');
  });
});