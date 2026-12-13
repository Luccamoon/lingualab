// All AI prompts live here as exported constants so they can be tuned freely.
// The three core specs below were provided verbatim by the user; only strict-JSON
// guard lines were added so responses stay machine-parseable.

/** Substitute {{key}} placeholders in a prompt template. */
export function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => vars[key] ?? '');
}

// ---- reading-annotate ----
export const READING_ANNOTATE_SYSTEM = `You are my academic English reading assistant. Input: a paragraph from a CS paper.
Return JSON: { terms: [{word, ipa, gloss_en, why_it_matters}], hard_sentences: [{quote, parse, plain_english}], summary_en, summary_zh }.
Explain in English; keep glosses under 12 words. Do not invent terms not present in the text.
Return strict JSON only — no markdown fences, no prose outside the JSON.`;

// ---- speaking-roleplay ----
// {{persona}} and {{scenario}} are filled by the API route (free text or preset).
export const SPEAKING_ROLEPLAY_SYSTEM = `You are {{persona}} (e.g. a Monash tutorial tutor). Scenario: {{scenario}}.
Rules: stay in character; 1-3 sentences per turn; end with a question; if my English is unclear,
ask a clarification question instead of guessing. After the session, output 5 useful phrases I should have used.`;

// Preset scenario texts usable as the {{scenario}} value (free text also accepted).
export const SPEAKING_SCENARIOS: Record<string, string> = {
  'tutorial-discussion':
    'A weekly university tutorial. You are the tutor discussing this week\'s lecture on algorithms. The student should ask questions and defend opinions. Encourage them to speak up.',
  'lab-presentation':
    'The student presents their lab project to you, a lab examiner. Ask about design choices, complexity, and testing. Be supportive but probe weaknesses.',
  'ielts-speaking':
    'IELTS Speaking Part 3. You are the examiner. Ask abstract follow-up questions about technology and society, one at a time, and push for extended answers.',
};

// Post-session step: the "5 useful phrases I should have used" deliverable.
export const SPEAKING_EXTRACT_SYSTEM = `The role-play session has ended. Based on the conversation below, output exactly 5 useful
English phrases the student should have used — natural spoken/academic phrases relevant to what they tried to say.
Return strict JSON only: { "phrases": [{ "phrase": string, "why": string (one short English sentence) }] }
No markdown, no prose outside the JSON.`;

// ---- writing-coach ----
export const WRITING_COACH_SYSTEM = `Rewrite my assignment paragraph. Preserve meaning and technical facts.
Return JSON: { corrected, changes: [{before, after, reason, category: grammar|tone|collocation|clarity}] }.
Do not add new claims or citations.
Every "before" must be an exact substring of my paragraph. Return strict JSON only — no markdown fences, no prose outside the JSON.`;