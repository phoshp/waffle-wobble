export type BatterId = 'vanilla' | 'chocolate' | 'matcha';

export type SyrupId = 'maple' | 'chocolate' | 'berry';

export type ToppingId =
  | 'butter'
  | 'strawberry'
  | 'whipped_cream'
  | 'blueberry'
  | 'banana'
  | 'ice_cream'
  | 'fried_egg'
  | 'cheese_wedge'
  | 'mystery_sprinkles';

export type UpgradeId = 'fast_iron' | 'burn_ding' | 'sticky_plate' | 'mega_syrup';

export type DecorId = 'fairy_lights' | 'potted_plant' | 'lucky_cat' | 'lofi_radio';

export type DonenessState = 'raw' | 'golden' | 'crispy' | 'burnt';

export type PourQuality = 'tiny' | 'perfect' | 'mega';

export type IronState = 'empty' | 'pouring' | 'ready_to_close' | 'cooking' | 'popped';

export type GamePhase =
  | 'title'
  | 'playing'
  | 'reacting'
  | 'receipt'
  | 'shop'
  | 'paused';

export type CameraMode = 'overview' | 'iron' | 'plate' | 'reaction';

export type AnimalSpecies =
  | 'capybara'
  | 'cat'
  | 'pigeon'
  | 'frog'
  | 'goose'
  | 'shiba'
  | 'bear'
  | 'bunny'
  | 'fox';

export type AccessoryId =
  | 'none'
  | 'beret'
  | 'trench_collar'
  | 'sunglasses'
  | 'tiny_crown'
  | 'scarf'
  | 'party_hat'
  | 'sprout'
  | 'bowtie';

export type PersonalityType =
  | 'zen'
  | 'dramatic'
  | 'critic'
  | 'trash_lover'
  | 'sweet_tooth'
  | 'gym_bro';

export type ReactionAnim =
  | 'reactHappy'
  | 'reactZen'
  | 'reactCatBat'
  | 'reactDisgust'
  | 'reactPigeonFeast';

export type ActiveTool =
  | { kind: 'none' }
  | { kind: 'syrup'; id: SyrupId }
  | { kind: 'topping'; id: ToppingId };

export interface BatterDef {
  id: BatterId;
  name: string;
  emoji: string;
  price: number;
  colors: {
    raw: number;
    golden: number;
    crispy: number;
    burnt: number;
  };
  liquidHex: number;
  swatchHex: string;
  desc: string;
}

export interface SyrupDef {
  id: SyrupId;
  name: string;
  emoji: string;
  price: number;
  color: number;
  bottleColor: number;
  capColor: number;
  desc: string;
}

export interface ToppingDef {
  id: ToppingId;
  name: string;
  emoji: string;
  price: number;
  wildcard?: boolean;
  mass: number;
  restitution: number;
  radius: number;
  height: number;
  primaryColor: number;
  accentColor: number;
  desc: string;
}

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  emoji: string;
  price: number;
  desc: string;
}

export interface DecorDef {
  id: DecorId;
  name: string;
  emoji: string;
  price: number;
  desc: string;
}

export interface OrderSpec {
  batter: BatterId;
  syrup: SyrupId | null;
  toppings: ToppingId[];
  wantsCrispy?: boolean;
}

export interface CustomerProfile {
  id: string;
  name: string;
  species: AnimalSpecies;
  accessory: AccessoryId;
  personality: PersonalityType;
  quote: string;
  order: OrderSpec;
  patienceSeconds: number;
}

export interface ServedWaffleReport {
  batter: BatterId;
  pourQuality: PourQuality;
  doneness: DonenessState;
  syrupDropsOnWaffle: Record<SyrupId, number>;
  syrupDropsMissed: number;
  toppingsOnWaffle: ToppingId[];
  toppingsMissed: number;
  maxStackHeight: number;
  faceBonks: number;
  patienceRatio: number; // 0..1 remaining
}

export interface ReviewEntry {
  author: string;
  species: AnimalSpecies;
  stars: number;
  text: string;
}

export interface CustomerReaction {
  stars: number;
  baseCoins: number;
  tipCoins: number;
  reactionAnim: ReactionAnim;
  reactionLine: string;
  comedyTags: Array<{ label: string; good?: boolean }>;
  isDisaster: boolean;
  review: ReviewEntry;
}

export interface DaySummary {
  day: number;
  servedCount: number;
  salesCoins: number;
  tipCoins: number;
  faceBonks: number;
  disasters: number;
  starSum: number;
  reviews: ReviewEntry[];
}

export interface SaveData {
  day: number;
  coins: number;
  unlockedBatters: BatterId[];
  unlockedSyrups: SyrupId[];
  unlockedToppings: ToppingId[];
  upgrades: UpgradeId[];
  decor: DecorId[];
  sfxEnabled: boolean;
  bgmEnabled: boolean;
  hintsEnabled: boolean;
  completedFirstOrder: boolean;
  totalServed: number;
}
