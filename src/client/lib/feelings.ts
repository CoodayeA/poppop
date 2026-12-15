/** Small, readable signals for what the creature is doing and how it feels. */

const ACT_EMOJI: Record<string, string> = {
  paint: '🎨',
  write: '✍️',
  build: '🔨',
  tend: '🌱',
  eat: '🍓',
  play: '✨',
  think: '💭',
};

// Moods are free text from the model, so match on word stems rather than exact values.
const MOOD_EMOJI: [RegExp, string][] = [
  [/sleep|tired|drows|weary|yawn/, '😪'],
  [/sad|lonel|melanchol|blue|grie|forlorn|homesick/, '🥺'],
  [/anx|worr|nerv|uneas|restless|afraid|scared|fret/, '😟'],
  [/grump|cross|annoy|irrit|frustrat|sulk/, '😤'],
  [/excit|thrill|eager|giddy|elat|delight|ecsta|radiant/, '🤩'],
  [/lov|tender|fond|grateful|thankful|affection|warm/, '🥰'],
  [/play|mischie|silly|cheek|whims/, '😜'],
  [/curious|wonder|intrigu|puzzl|inquisit|nosy/, '🤔'],
  [/focus|absorb|determin|busy|intent|diligent|industri/, '🧐'],
  [/proud|bold|ambiti|grand|confident|brave/, '😎'],
  [/dream|wistful|far.?away|nostalg|pensive|thought/, '☁️'],
  [/calm|content|peace|seren|quiet|still|settled|cozy|cosy|gentle/, '😌'],
  [/happy|bright|joy|glad|cheer|sunny|light|hope/, '😊'],
];

export function moodEmoji(mood: string | null | undefined): string {
  const text = (mood ?? '').toLowerCase();
  if (!text) return '🙂';
  for (const [pattern, emoji] of MOOD_EMOJI) {
    if (pattern.test(text)) return emoji;
  }
  return '🙂';
}

/** What to float above the creature: the activity when it is busy, otherwise how it feels. */
export function feelingEmoji(mood: string | null | undefined, actType: string | null | undefined): string {
  return (actType && ACT_EMOJI[actType]) || moodEmoji(mood);
}
