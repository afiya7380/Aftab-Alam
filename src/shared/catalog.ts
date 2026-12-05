import type { GameSettings } from './types.ts';

export interface AvatarDef {
  id: string;
  name: string;
  image?: string;
  bgGradient: string;
  monogram: string;
}

export const AVATARS: AvatarDef[] = [
  {
    id: 'tactician',
    name: 'Gilded Fox',
    image: '/src/assets/images/avatar_tactician_1796418133496.jpg',
    bgGradient: 'from-amber-500/20 to-slate-900',
    monogram: 'GF',
  },
  {
    id: 'phoenix',
    name: 'Crimson Crest',
    image: '/src/assets/images/avatar_phoenix_1796418134374.jpg',
    bgGradient: 'from-rose-500/20 to-slate-900',
    monogram: 'CC',
  },
  {
    id: 'cipher',
    name: 'Cobalt Owl',
    image: '/src/assets/images/avatar_cipher_1796418135484.jpg',
    bgGradient: 'from-blue-500/20 to-slate-900',
    monogram: 'CO',
  },
  {
    id: 'emerald',
    name: 'Jade Wyrm',
    image: '/src/assets/images/avatar_emerald_1796418135562.jpg',
    bgGradient: 'from-emerald-500/20 to-slate-900',
    monogram: 'JW',
  },
  {
    id: 'prism',
    name: 'Prism Ace',
    bgGradient: 'from-amber-500/30 via-rose-500/20 to-blue-500/30',
    monogram: 'PA',
  },
  {
    id: 'obsidian',
    name: 'Obsidian Crown',
    bgGradient: 'from-slate-600/30 to-slate-950',
    monogram: 'OC',
  },
  {
    id: 'lion',
    name: 'Solar Lion',
    image: '/src/assets/images/avatar_lion_1796451679001.jpg',
    bgGradient: 'from-amber-500/25 to-slate-900',
    monogram: 'SL',
  },
  {
    id: 'wolf',
    name: 'Frost Wolf',
    image: '/src/assets/images/avatar_wolf_1796451680054.jpg',
    bgGradient: 'from-sky-500/25 to-slate-900',
    monogram: 'FW',
  },
  {
    id: 'panther',
    name: 'Shadow Panther',
    image: '/src/assets/images/avatar_panther_1796451680908.jpg',
    bgGradient: 'from-rose-700/25 to-slate-950',
    monogram: 'SP',
  },
  {
    id: 'falcon',
    name: 'Scarlet Falcon',
    image: '/src/assets/images/avatar_falcon_1796451680214.jpg',
    bgGradient: 'from-red-600/25 to-slate-900',
    monogram: 'SF',
  },
  {
    id: 'lotus',
    name: 'Verdant Crown',
    image: '/src/assets/images/avatar_lotus_1796451681404.jpg',
    bgGradient: 'from-emerald-500/25 to-slate-900',
    monogram: 'VC',
  },
  {
    id: 'joker',
    name: 'Grand Joker',
    image: '/src/assets/images/avatar_joker_1796451680656.jpg',
    bgGradient: 'from-amber-500/25 via-rose-500/20 to-blue-600/25',
    monogram: 'GJ',
  },
];

export interface CosmeticDef {
  id: string;
  category: 'card_back' | 'avatar_frame' | 'table_theme';
  name: string;
  description: string;
  cost: number;
  previewClass: string;
}

export const COSMETICS: CosmeticDef[] = [
  // Card Backs
  {
    id: 'classic_obsidian',
    category: 'card_back',
    name: 'Obsidian Geometry',
    description: 'Signature matte charcoal deck with inlaid brass diamond.',
    cost: 0,
    previewClass: 'bg-gradient-to-br from-slate-800 via-slate-900 to-black border-amber-400/50',
  },
  {
    id: 'royal_crimson',
    category: 'card_back',
    name: 'Royal Crimson',
    description: 'Velvet ruby card back with twin corner pips.',
    cost: 250,
    previewClass: 'bg-gradient-to-br from-rose-700 via-rose-900 to-slate-950 border-rose-300/50',
  },
  {
    id: 'cobalt_circuit',
    category: 'card_back',
    name: 'Cobalt Sovereign',
    description: 'Deep sapphire weave with geometric silver filigree.',
    cost: 400,
    previewClass: 'bg-gradient-to-br from-blue-700 via-indigo-950 to-slate-950 border-blue-300/50',
  },
  {
    id: 'emerald_guild',
    category: 'card_back',
    name: 'Emerald Guild',
    description: 'Tournament-grade forest emerald foil card back.',
    cost: 600,
    previewClass: 'bg-gradient-to-br from-emerald-700 via-emerald-950 to-slate-950 border-emerald-300/50',
  },
  // Avatar Frames
  {
    id: 'none',
    category: 'avatar_frame',
    name: 'Clean Slate',
    description: 'Minimalist hairline avatar border.',
    cost: 0,
    previewClass: 'ring-2 ring-slate-500/40',
  },
  {
    id: 'brass_ring',
    category: 'avatar_frame',
    name: 'Tactician Brass',
    description: 'Warm burnished gold ring for ranked competitors.',
    cost: 300,
    previewClass: 'ring-2 ring-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.35)]',
  },
  {
    id: 'crimson_halo',
    category: 'avatar_frame',
    name: 'Crimson Halo',
    description: 'Sharp ruby edge highlighting aggressive challengers.',
    cost: 450,
    previewClass: 'ring-2 ring-rose-500 shadow-[0_0_14px_rgba(244,63,94,0.4)]',
  },
  {
    id: 'grandmaster_prism',
    category: 'avatar_frame',
    name: 'Grandmaster Prism',
    description: 'Four-suit precision ring for elite Duplicate UNO masters.',
    cost: 800,
    previewClass: 'ring-2 ring-emerald-400 shadow-[0_0_16px_rgba(52,211,153,0.45)]',
  },
  // Table Themes
  {
    id: 'emerald_felt',
    category: 'table_theme',
    name: 'Classic Emerald Felt',
    description: 'Luxury woven green baize with brass trim.',
    cost: 0,
    previewClass: 'bg-[#0B2A22]',
  },
  {
    id: 'midnight_slate',
    category: 'table_theme',
    name: 'Midnight Obsidian',
    description: 'Deep charcoal tournament surface for zero-glare focus.',
    cost: 350,
    previewClass: 'bg-[#0D131F]',
  },
  {
    id: 'royal_mahogany',
    category: 'table_theme',
    name: 'Royal Mahogany',
    description: 'Warm burgundy parlor cloth with walnut undertones.',
    cost: 550,
    previewClass: 'bg-[#261117]',
  },
];

export interface AchievementCatalogItem {
  id: string;
  title: string;
  description: string;
  rewardCoins: number;
  rewardXp: number;
  icon: string;
}

export const ACHIEVEMENTS_CATALOG: AchievementCatalogItem[] = [
  {
    id: 'first_victory',
    title: 'First Victory',
    description: 'Win your very first match in any mode.',
    rewardCoins: 100,
    rewardXp: 75,
    icon: 'Trophy',
  },
  {
    id: 'uno_master',
    title: 'Duplicate UNO Master',
    description: 'Win a match after successfully calling UNO on your penultimate card.',
    rewardCoins: 150,
    rewardXp: 100,
    icon: 'Zap',
  },
  {
    id: 'wins_10',
    title: 'Rising Strategist',
    description: 'Reach 10 total victories.',
    rewardCoins: 250,
    rewardXp: 200,
    icon: 'Award',
  },
  {
    id: 'wins_50',
    title: 'Table Veteran',
    description: 'Reach 50 total victories.',
    rewardCoins: 600,
    rewardXp: 500,
    icon: 'Crown',
  },
  {
    id: 'wins_100',
    title: 'Centurion Legend',
    description: 'Reach 100 total victories.',
    rewardCoins: 1200,
    rewardXp: 1000,
    icon: 'Star',
  },
  {
    id: 'perfect_comeback',
    title: 'Clutch Comeback',
    description: 'Win a match after holding 10 or more cards earlier in the round.',
    rewardCoins: 300,
    rewardXp: 200,
    icon: 'Flame',
  },
  {
    id: 'win_streak_3',
    title: 'Hat Trick Streak',
    description: 'Win 3 consecutive matches without a loss.',
    rewardCoins: 220,
    rewardXp: 150,
    icon: 'TrendingUp',
  },
  {
    id: 'wild_expert',
    title: 'Wild Card Tactician',
    description: 'Play 25 Wild or Wild Draw Four cards across matches.',
    rewardCoins: 200,
    rewardXp: 150,
    icon: 'Sparkles',
  },
  {
    id: 'multiplayer_champ',
    title: 'Online Contender',
    description: 'Win an online Quick Match or Private Room game against real players.',
    rewardCoins: 350,
    rewardXp: 250,
    icon: 'Globe',
  },
];

export const QUICK_CHAT_MESSAGES = [
  'Good luck, everyone!',
  'Nice move!',
  'Watch out — almost empty!',
  'Wait for the Wild...',
  'Ouch, +4 hurt!',
  'Rematch?',
  'Well played!',
];

export const EMOTES_LIST = [
  { id: 'clap', label: 'Bravo', symbol: '👏' },
  { id: 'fire', label: 'On Fire', symbol: '🔥' },
  { id: 'laugh', label: 'Haha', symbol: '😄' },
  { id: 'shock', label: 'Whoa!', symbol: '😲' },
  { id: 'think', label: 'Thinking', symbol: '🤔' },
  { id: 'crown', label: 'Royal', symbol: '👑' },
];

export const DEFAULT_SETTINGS: GameSettings = {
  soundEnabled: true,
  voiceEnabled: true,
  musicEnabled: false,
  soundVolume: 0.75,
  voiceVolume: 0.85,
  musicVolume: 0.35,
  vibrationEnabled: true,
  animationIntensity: 'full',
  reducedMotion: false,
  language: 'en',
  showPlayableHints: true,
  allowFriendInvites: true,
  showOnlineStatus: true,
};
