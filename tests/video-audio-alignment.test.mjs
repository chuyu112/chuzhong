import test from 'node:test';
import assert from 'node:assert/strict';
import { alignEnglishCues } from '../server/video-audio-alignment.mjs';

const words = (text, offset = 1) => text.split(' ').map((word, i) => ({ word, start: offset + i * .3, end: offset + i * .3 + .25, probability: .98 }));
const rejected = (cues, transcript) => assert.throws(() => alignEnglishCues(cues, transcript), { code: 'VIDEO_SPEECH_ALIGNMENT_FAILED' });

test('British spelling and a contextual ASR homophone keep original subtitles at actual speech times', () => {
  const cues = [{ text: 'I had practised more.' }, { text: 'Would plus the base verb.' }];
  const transcript = { duration: 30, words: [...words('I had practiced more.'), ...words('Would plus the bass verb.', 5)] };
  const aligned = alignEnglishCues(cues, transcript);
  assert.deepEqual(aligned.map(c => c.text), cues.map(c => c.text));
  assert.deepEqual(aligned.map(c => c.start), [1, 5]);
  assert.equal(aligned[1].words[3].word, 'bass');
  rejected([{ text: 'The base is here.' }], { duration: 30, words: words('The bass is here.') });
  rejected([{ text: 'Would plus the base verb.' }], { duration: 30, words: words('Would plus the basic verb.') });
});

test('a low-confidence zero-duration artifact does not block completed speech', () => {
  const cues = [{ text: 'I passed my last exam.' }];
  const spoken = words(cues[0].text, 26);
  const last = spoken.at(-1).end;
  const aligned = alignEnglishCues(cues, { duration: 30, words: [...spoken, { word: 'I', start: last, end: last, probability: .0295 }, { word: 'am.', start: last, end: last + .16, probability: .5013 }] });
  assert.equal(aligned[0].words.length, spoken.length);
  assert.equal(aligned[0].start, 26);
  assert.equal(aligned[0].end, last + .12);
  rejected(cues, { duration: 30, words: [...spoken, { word: 'I', start: last, end: last, probability: .98 }] });
});

test('normalization cannot hide missing negation, changed tense or an unheard required word', () => {
  rejected([{ text: 'I would not decide.' }], { duration: 30, words: words('I would decide.') });
  rejected([{ text: 'I had practised more.' }], { duration: 30, words: words('I practice more.') });
  const missing = words('I would decide.');
  missing.splice(2, 0, { word: 'not', start: 1.55, end: 1.55, probability: .02 });
  rejected([{ text: 'I would not decide.' }], { duration: 30, words: missing });
});
