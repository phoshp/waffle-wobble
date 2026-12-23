import { BATTERS, SYRUPS, TOPPINGS } from '../data/catalog';
import type {
  CustomerProfile,
  CustomerReaction,
  ReactionAnim,
  ServedWaffleReport,
  ToppingId,
  UpgradeId,
} from '../types';

export function evaluateServedWaffle(
  customer: CustomerProfile,
  report: ServedWaffleReport,
  upgrades: UpgradeId[],
  hasLuckyCat: boolean,
): CustomerReaction {
  const tags: Array<{ label: string; good?: boolean }> = [];
  let score = 100;
  let isDisaster = false;

  // Batter check
  if (report.batter !== customer.order.batter) {
    score -= 22;
    tags.push({ label: `Wrong Batter (${BATTERS[report.batter].name})` });
  }

  // Pour size check
  if (report.pourQuality === 'tiny') {
    score -= 18;
    tags.push({ label: 'Shrinkflation!' });
  } else if (report.pourQuality === 'mega') {
    if (customer.personality === 'gym_bro') {
      score += 8;
      tags.push({ label: 'Mega Gains!', good: true });
    } else {
      score -= 8;
      tags.push({ label: 'Mega Lumpy' });
    }
  } else {
    tags.push({ label: 'Plump Pour', good: true });
  }

  // Doneness check
  if (report.doneness === 'raw') {
    score -= 34;
    isDisaster = true;
    tags.push({ label: 'Raw & Floppy' });
  } else if (report.doneness === 'burnt') {
    if (customer.species === 'pigeon' || customer.personality === 'trash_lover') {
      score += 18;
      tags.push({ label: 'Pigeon Delicacy!', good: true });
    } else {
      score -= 48;
      isDisaster = true;
      tags.push({ label: 'Hockey Puck!' });
    }
  } else if (report.doneness === 'crispy') {
    if (customer.order.wantsCrispy) {
      score += 12;
      tags.push({ label: 'Crisp Perfection!', good: true });
    } else {
      score -= 6;
      tags.push({ label: 'Extra Toasty' });
    }
  } else {
    if (!customer.order.wantsCrispy) {
      score += 6;
      tags.push({ label: 'Golden Glow', good: true });
    }
  }

  // Syrup check
  const wantedSyrup = customer.order.syrup;
  const totalSyrupDrops =
    report.syrupDropsOnWaffle.maple +
    report.syrupDropsOnWaffle.chocolate +
    report.syrupDropsOnWaffle.berry;

  if (wantedSyrup) {
    if (report.syrupDropsOnWaffle[wantedSyrup] >= 2) {
      score += 4;
    } else if (totalSyrupDrops > 0) {
      score -= 14;
      tags.push({ label: `Wanted ${SYRUPS[wantedSyrup].name}` });
    } else {
      score -= 22;
      tags.push({ label: 'Dry Waffle!' });
    }
  } else if (totalSyrupDrops >= 5) {
    score -= 8;
    tags.push({ label: 'Surprise Syrup' });
  }

  // Topping matching (multiset count)
  const remaining = [...report.toppingsOnWaffle];
  let matched = 0;
  for (const needed of customer.order.toppings) {
    const idx = remaining.indexOf(needed);
    if (idx !== -1) {
      matched++;
      remaining.splice(idx, 1);
    }
  }
  const missing = customer.order.toppings.length - matched;
  if (missing > 0) {
    score -= missing * 16;
    tags.push({ label: `Missing ${missing} Topping${missing > 1 ? 's' : ''}` });
  }
  if (remaining.length >= 2) {
    if (customer.personality === 'gym_bro') {
      score += 5;
    } else {
      score -= 6;
      tags.push({ label: 'Rogue Toppings' });
    }
  }

  // Wildcard & Tower bonuses
  if (report.maxStackHeight >= 0.34) {
    score += 10;
    tags.push({ label: 'Tower Master!', good: true });
  }
  if (report.toppingsOnWaffle.includes('mystery_sprinkles' as ToppingId)) {
    score += 8;
    tags.push({ label: 'Sparkle Chaos!', good: true });
  }

  // Counter mess
  if (report.toppingsMissed >= 3 || report.syrupDropsMissed >= 8) {
    score -= 8;
    tags.push({ label: 'Messy Counter' });
  }

  // Face bonks!
  if (report.faceBonks > 0) {
    tags.push({ label: report.faceBonks > 1 ? `${report.faceBonks}x Face Bonk!` : 'Face Bonk!' });
    if (customer.species === 'capybara') {
      tags.push({ label: 'Still Zen', good: true });
    } else {
      score -= Math.min(24, report.faceBonks * 10);
      if (customer.species === 'cat') {
        isDisaster = true;
      }
    }
  }

  // Patience tip scaling (never fails harshly)
  const tipBonusPatience = Math.round(report.patienceRatio * 8);

  // Capybara zen floor
  if (customer.species === 'capybara') {
    score = Math.max(score, 62);
    isDisaster = false;
  }

  const stars =
    score >= 92 ? 5 : score >= 76 ? 4 : score >= 58 ? 3 : score >= 38 ? 2 : 1;

  // Base revenue + cozy tips
  let baseCoins = 10 + customer.order.toppings.length * 4 + (wantedSyrup ? 2 : 0);
  if (stars <= 1) baseCoins = Math.max(4, Math.round(baseCoins * 0.45));
  else if (stars === 2) baseCoins = Math.round(baseCoins * 0.7);

  let tipCoins = stars >= 4 ? Math.round((stars - 2) * 4 + tipBonusPatience) : stars === 3 ? Math.round(tipBonusPatience * 0.5) : 0;
  if (upgrades.includes('mega_syrup') && wantedSyrup && report.syrupDropsOnWaffle[wantedSyrup] >= 2) {
    tipCoins += Math.round(baseCoins * 0.2);
  }
  if (report.toppingsOnWaffle.includes('mystery_sprinkles')) {
    tipCoins += 5;
  }
  if (hasLuckyCat) {
    tipCoins += Math.ceil((baseCoins + tipCoins) * 0.15);
  }

  // Pick reaction animation & bespoke hilarious dialogue
  let reactionAnim: ReactionAnim = 'reactHappy';
  let reactionLine = 'Golden, cozy, wobble-licious!';
  let reviewText = 'Best waffle on the block. Will wobble back tomorrow.';

  if (customer.species === 'pigeon' && report.doneness === 'burnt') {
    reactionAnim = 'reactPigeonFeast';
    reactionLine = '*happy coo* Charred to perfection, chef!';
    reviewText = 'Finally a café that respects carbonized crumbs. 10/10.';
  } else if (customer.species === 'capybara' && report.faceBonks > 0) {
    reactionAnim = 'reactZen';
    reactionLine = 'I have become one with the berry.';
    reviewText = 'Free forehead garnish. Very peaceful energy.';
  } else if (customer.species === 'capybara') {
    reactionAnim = 'reactZen';
    reactionLine = stars >= 4 ? 'Pure inner griddle peace.' : 'All waffles teach patience.';
    reviewText = 'Sat in sunbeam. Ate waffle. Life is good.';
  } else if (customer.species === 'cat' && (isDisaster || stars <= 2)) {
    reactionAnim = 'reactCatBat';
    reactionLine = 'EXCUSE ME?! *bats plate into orbit*';
    reviewText = 'I gently knocked their plate into the stratosphere.';
  } else if (isDisaster || stars <= 2) {
    reactionAnim = 'reactDisgust';
    if (report.doneness === 'burnt') {
      reactionLine = 'Is this waffle or a hockey puck?!';
      reviewText = 'My teeth lost a fight with breakfast.';
    } else if (report.doneness === 'raw') {
      reactionLine = 'It just winked at me. It is liquid.';
      reviewText = 'Paid for a waffle, received warm soup.';
    } else {
      reactionLine = 'Well... that was certainly creative.';
      reviewText = `Got bonked ${report.faceBonks > 0 ? 'in the face' : 'by weird vibes'} before noon.`;
    }
  } else if (stars === 5) {
    reactionAnim = 'reactHappy';
    reactionLine =
      report.maxStackHeight >= 0.34
        ? 'OH! Look at that glorious wobble tower!'
        : 'Five stars! My heart is melting like butter!';
    reviewText = 'Waffle so fluffy I cried a single maple tear.';
  } else if (stars === 4) {
    reactionAnim = 'reactHappy';
    reactionLine = 'Mmm! Cozy, bouncy, and hit the spot!';
    reviewText = 'Minor counter chaos, major deliciousness.';
  } else {
    reactionAnim = 'reactZen';
    reactionLine = 'A little goofy, still kinda tasty.';
    reviewText = 'Slightly questionable execution, charming vibe.';
  }

  return {
    stars,
    baseCoins,
    tipCoins,
    reactionAnim,
    reactionLine,
    comedyTags: tags.slice(0, 3),
    isDisaster,
    review: {
      author: customer.name,
      species: customer.species,
      stars,
      text: reviewText,
    },
  };
}

export function formatToppingLabel(id: ToppingId): string {
  return TOPPINGS[id].name;
}
