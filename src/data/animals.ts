import type {
  AccessoryId,
  AnimalSpecies,
  BatterId,
  CustomerProfile,
  OrderSpec,
  PersonalityType,
  SyrupId,
  ToppingId,
} from '../types';

export interface SpeciesMeta {
  species: AnimalSpecies;
  label: string;
  bodyColor: number;
  snoutColor: number;
  accentColor: number;
  earStyle: 'round' | 'pointy' | 'floppy' | 'beak' | 'frog' | 'pigeon';
  favPersonality: PersonalityType;
  names: string[];
  quotes: string[];
}

export const SPECIES_DATA: Record<AnimalSpecies, SpeciesMeta> = {
  capybara: {
    species: 'capybara',
    label: 'Capybara',
    bodyColor: 0xa47c55,
    snoutColor: 0x86613e,
    accentColor: 0x62462d,
    earStyle: 'round',
    favPersonality: 'zen',
    names: ['Barnaby', 'Yuzu', 'Puddle', 'Mochi'],
    quotes: [
      'No rush. Time is a warm waffle.',
      'Just vibing until butter arrives.',
      'I bring serenity. And hunger.',
    ],
  },
  cat: {
    species: 'cat',
    label: 'Cat',
    bodyColor: 0xe69f5c,
    snoutColor: 0xfff1de,
    accentColor: 0xbe6d35,
    earStyle: 'pointy',
    favPersonality: 'dramatic',
    names: ['Duchess', 'Biscuit', 'Waffles', 'Marmalade'],
    quotes: [
      'Do NOT burn it. I have paws.',
      'One crisp waffle. My patience is velvet.',
      'Impress me or the plate gets it.',
    ],
  },
  pigeon: {
    species: 'pigeon',
    label: 'Pigeon',
    bodyColor: 0x7c8694,
    snoutColor: 0x5c6673,
    accentColor: 0x59a684,
    earStyle: 'pigeon',
    favPersonality: 'trash_lover',
    names: ['Det. Coo', 'Crumbs', 'Agent Beak', 'Pebble'],
    quotes: [
      'Act normal. Slide the waffle over.',
      'Burnt edges? Even better, chief.',
      'Heard you run a clean crumb operation.',
    ],
  },
  frog: {
    species: 'frog',
    label: 'Frog',
    bodyColor: 0x6ea665,
    snoutColor: 0x99cc8a,
    accentColor: 0xe08e99,
    earStyle: 'frog',
    favPersonality: 'gym_bro',
    names: ['Biceps', 'Sprout', 'Ribbit', 'Toady'],
    quotes: [
      'Bulk season. Stack it tall, chef!',
      'Carbs are just joy squats.',
      'Need waffle fuel for lily-pad PRs.',
    ],
  },
  goose: {
    species: 'goose',
    label: 'Goose',
    bodyColor: 0xf4f0e6,
    snoutColor: 0xe88930,
    accentColor: 0xd9cbb8,
    earStyle: 'beak',
    favPersonality: 'critic',
    names: ['Jean-Honk', 'Madame Honk', 'Brie', 'Pâté'],
    quotes: [
      'I review waffles for Le Honk Times.',
      'Artisan balance only, please.',
      'Show me elegance. Not chaos.',
    ],
  },
  shiba: {
    species: 'shiba',
    label: 'Shiba',
    bodyColor: 0xd89347,
    snoutColor: 0xfcf1dc,
    accentColor: 0xa66127,
    earStyle: 'pointy',
    favPersonality: 'sweet_tooth',
    names: ['Miso', 'Kinako', 'Nugget', 'Yuki'],
    quotes: [
      'OMG WAFFLES! extra syrup pls!!',
      'I smelled syrup from three blocks away!',
      'Zoomies activated! Hit me with sweets!',
    ],
  },
  bear: {
    species: 'bear',
    label: 'Bear',
    bodyColor: 0x7b563c,
    snoutColor: 0xc9a788,
    accentColor: 0x523622,
    earStyle: 'round',
    favPersonality: 'sweet_tooth',
    names: ['Clover', 'Honeydew', 'Bruno', 'Bramble'],
    quotes: [
      'Just woke up. Require maple immediately.',
      'Cozy morning needs a plump grid.',
      'Please tell me you have syrup.',
    ],
  },
  bunny: {
    species: 'bunny',
    label: 'Bunny',
    bodyColor: 0xe8dcd1,
    snoutColor: 0xfaf5ef,
    accentColor: 0xe8a5ac,
    earStyle: 'floppy',
    favPersonality: 'critic',
    names: ['Pippin', 'Marshmallow', 'Thistle', 'Daisy'],
    quotes: [
      'Something soft, sweet, and photogenic!',
      'Berries make my ears wiggle.',
      'One tiny masterpiece, please.',
    ],
  },
  fox: {
    species: 'fox',
    label: 'Fox',
    bodyColor: 0xd96e3c,
    snoutColor: 0xfaf0e2,
    accentColor: 0x452d25,
    earStyle: 'pointy',
    favPersonality: 'dramatic',
    names: ['Rusty', 'Saffron', 'Copper', 'Juniper'],
    quotes: [
      'Make it sly. And golden.',
      'No sloppy throws near the whiskers.',
      'I expect top-shelf griddle craft.',
    ],
  },
};

export const ALL_SPECIES: AnimalSpecies[] = Object.keys(SPECIES_DATA) as AnimalSpecies[];

export const ALL_ACCESSORIES: AccessoryId[] = [
  'none',
  'beret',
  'trench_collar',
  'sunglasses',
  'tiny_crown',
  'scarf',
  'party_hat',
  'sprout',
  'bowtie',
];

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

let customerCounter = 1;

export function generateCustomer(
  day: number,
  orderIndexInDay: number,
  unlockedBatters: BatterId[],
  unlockedSyrups: SyrupId[],
  unlockedToppings: ToppingId[],
): CustomerProfile {
  // First-ever customer is always a friendly sleepy Capybara with a simple classic order
  if (day === 1 && orderIndexInDay === 0) {
    return {
      id: `cust_${customerCounter++}`,
      name: 'Barnaby',
      species: 'capybara',
      accessory: 'sprout',
      personality: 'zen',
      quote: 'No rush. Time is a warm waffle.',
      order: {
        batter: 'vanilla',
        syrup: 'maple',
        toppings: ['butter', 'strawberry'],
      },
      patienceSeconds: 70,
    };
  }

  // Second customer on Day 1 gives a hilarious Cat cameo
  const species: AnimalSpecies =
    day === 1 && orderIndexInDay === 1
      ? 'cat'
      : day === 1 && orderIndexInDay === 2
        ? 'pigeon'
        : pick(ALL_SPECIES);

  const meta = SPECIES_DATA[species];
  const accessory: AccessoryId =
    species === 'pigeon' && Math.random() < 0.75
      ? 'trench_collar'
      : species === 'goose' && Math.random() < 0.65
        ? 'beret'
        : pick(ALL_ACCESSORIES);

  // Use species favorite personality most of the time for stronger humor identity
  const personality: PersonalityType =
    Math.random() < 0.8
      ? meta.favPersonality
      : pick(['zen', 'dramatic', 'critic', 'trash_lover', 'sweet_tooth', 'gym_bro']);

  const batter = pick(unlockedBatters);
  const syrup: SyrupId | null =
    Math.random() < 0.88 ? pick(unlockedSyrups) : null;

  const maxToppings = Math.min(unlockedToppings.length, day === 1 ? 2 : day === 2 ? 3 : 4);
  const minToppings = day === 1 ? 1 : 2;
  const count = Math.max(1, minToppings + Math.floor(Math.random() * (maxToppings - minToppings + 1)));

  const toppings: ToppingId[] = [];
  for (let i = 0; i < count; i++) {
    // Allow duplicate toppings occasionally for silly tower orders on day 2+
    const candidate = pick(unlockedToppings);
    if (i === 0 || day >= 2 || !toppings.includes(candidate)) {
      toppings.push(candidate);
    } else {
      const others = unlockedToppings.filter((t) => !toppings.includes(t));
      toppings.push(others.length > 0 ? pick(others) : candidate);
    }
  }

  const order: OrderSpec = {
    batter,
    syrup,
    toppings,
    wantsCrispy: day >= 2 && Math.random() < 0.22,
  };

  let quote = pick(meta.quotes);
  if (order.wantsCrispy) {
    quote = 'Extra crispy today, please!';
  } else if (toppings.includes('fried_egg')) {
    quote = 'Put an egg on that waffle. Trust me.';
  } else if (toppings.includes('cheese_wedge')) {
    quote = 'Cheesy waffle. Do not judge my soul.';
  } else if (toppings.includes('mystery_sprinkles')) {
    quote = 'Hit me with the Mystery Sparkles!';
  }

  const patienceSeconds = Math.max(38, 64 - day * 2.5);

  return {
    id: `cust_${customerCounter++}`,
    name: pick(meta.names),
    species,
    accessory,
    personality,
    quote,
    order,
    patienceSeconds,
  };
}
