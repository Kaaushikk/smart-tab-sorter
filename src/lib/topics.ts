import type { Tab } from './types';

const topics = [
  { name: 'Jobs & careers', words: ['jobs', 'job', 'careers', 'career', 'hiring', 'internship', 'resume', 'interview', 'recruiting', 'salary'] },
  { name: 'AI & machine learning', words: ['ai', 'artificial intelligence', 'machine learning', 'deep learning', 'llm', 'chatgpt', 'claude', 'openai', 'neural', 'transformer', 'generative ai'] },
  { name: 'Programming', words: ['programming', 'javascript', 'typescript', 'python', 'react', 'coding', 'debugging', 'algorithm', 'algorithms', 'dsa', 'compiler', 'microservices', 'system design'] },
  { name: 'Food & cooking', words: ['recipe', 'recipes', 'cooking', 'baking', 'pasta', 'bread', 'meal prep', 'cuisine', 'restaurant'] },
  { name: 'Health & fitness', words: ['fitness', 'workout', 'exercise', 'nutrition', 'skincare', 'hair care', 'training', 'gym', 'health', 'sleep', 'strength'] },
  { name: 'Travel & outdoors', words: ['travel', 'flights', 'hotel', 'hotels', 'itinerary', 'hiking', 'camping', 'walking routes', 'tourism', 'vacation'] },
  { name: 'Money & investing', words: ['investing', 'investment', 'stocks', 'stock market', 'finance', 'budget', 'mortgage', 'banking', 'tax', 'retirement'] },
  { name: 'Shopping', words: ['shopping', 'checkout', 'buy', 'sale', 'discount', 'sneakers', 'headphones', 'price', 'coupon'] },
  { name: 'Entertainment', words: ['movie', 'movies', 'film', 'netflix', 'gaming', 'gameplay', 'comedy', 'trailer', 'anime'] },
  { name: 'Learning & research', words: ['research', 'course', 'lecture', 'tutorial', 'university', 'textbook', 'study', 'physics', 'biology', 'mathematics'] },
];
const ignored = new Set(('about after again also before being best browser channel complete could example first from full google guide have home into just know latest learn more most official online other page search should some that their them there these they this through tips title video videos watch website what when where which will with without world would your youtube').split(' '));

function words(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Deterministic topic hints from metadata. No page access or network requests. */
export function topicNames(tabs: Tab[]): Map<number, string> {
  const names = new Map<number, string>();
  const remaining: { tab: Tab; terms: Set<string> }[] = [];
  const frequency = new Map<string, number>();
  for (const tab of tabs) {
    const title = ' ' + words(tab.title) + ' ';
    let path = '';
    try { path = new URL(tab.url).pathname; } catch { /* Browser pages have no useful path. */ }
    const urlWords = ' ' + words(path) + ' ';
    let best = '', highest = 0;
    for (const topic of topics) {
      const score = topic.words.reduce((total, word) => total
        + (title.includes(' ' + word + ' ') ? 3 : 0)
        + (urlWords.includes(' ' + word + ' ') ? 1 : 0), 0);
      if (score > highest) { best = topic.name; highest = score; }
    }
    if (best) { names.set(tab.id, best); continue; }
    const terms = new Set(words(tab.title).split(' ').filter(term => term.length >= 4 && !ignored.has(term) && !/^\d+$/.test(term)));
    remaining.push({ tab, terms });
    for (const term of terms) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  }
  // Discover repeated subjects outside the built-in vocabulary.
  for (const { tab, terms } of remaining) {
    const shared = [...terms].filter(term => (frequency.get(term) ?? 0) >= 2)
      .sort((a, b) => (frequency.get(b) ?? 0) - (frequency.get(a) ?? 0) || a.localeCompare(b))[0];
    names.set(tab.id, shared ? shared[0].toUpperCase() + shared.slice(1) : 'Other');
  }
  return names;
}
