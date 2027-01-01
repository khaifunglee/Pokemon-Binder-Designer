export type TourVisual =
  | 'none'
  | 'binderKinds'
  | 'checklist'
  | 'addCard'
  | 'stackVariants'
  | 'pageTools'
  | 'colourGroups'
  | 'stats'
  | 'moveList';

export interface TourPageCopy {
  key: string;
  icon: string;
  title: string;
  body: string;
  visual: TourVisual;
}

export const MAX_TITLE_LENGTH = 28;
// Keeps the longest page readable on a small phone before the body has to scroll.
export const MAX_BODY_LENGTH = 300;

// The gesture and menu-item names here were checked against the code (home header ⚙ / Checklists / ＋,
// the long-press binder-row menu, the binder header ％ and ⇅, the page-tools label, ⇪ PNG export,
// the pocket menu's "Colour group…", the checklist long-press variant menu). The Simulator pass
// confirms them on screen.
export const TOUR_PAGES: readonly TourPageCopy[] = [
  {
    key: 'welcome',
    icon: '📒',
    title: 'Welcome to Grail Pages',
    body: 'Design digital copies of your Pokémon card binders and keep track of your collection. The card catalogue is downloading in the background, so have a look around while you wait.',
    visual: 'none',
  },
  {
    key: 'binderKinds',
    icon: '🗂️',
    title: 'Two kinds of binders',
    body: 'Template binders are for master setters: pick a set, Pokédex range, artist or Pokémon, and it fills itself with what you own. Collection binders mirror your real binder: place any cards, owned or not, to find the design you like.',
    visual: 'binderKinds',
  },
  {
    key: 'checklists',
    icon: '☑️',
    title: 'Checklists',
    body: 'Tap Checklists on the home page and tick the cards you own, set by set. Template binders fill in as you go. Long-press a card row, then choose Add variant, for a variant the catalogue does not list, like Unlimited or Unlimited Holo.',
    visual: 'checklist',
  },
  {
    key: 'import',
    icon: '📥',
    title: 'Import a collection',
    body: 'Bring a CSV in from TCGplayer, pkmnbindr or Collectr. Import from the Checklists screen to mark cards owned, and template binders fill in. Or long-press a collection binder on the home page and choose Import CSV… to place the cards into that binder.',
    visual: 'none',
  },
  {
    key: 'addCard',
    icon: '➕',
    title: 'Add a card',
    body: 'Tap an empty pocket, pick the set, then pick the card. In the card list, long-press a card to choose its variant. That choice appears when the card has two or more variants; a plain tap places the default one.',
    visual: 'addCard',
  },
  {
    key: 'stackVariants',
    icon: '🧱',
    title: 'Stack variants',
    body: 'Turn on the Stack variants switch under a binder’s pages and all of a card’s variants share one pocket, shown with a badge, instead of taking a pocket each.',
    visual: 'stackVariants',
  },
  {
    key: 'pageTools',
    icon: '🛠️',
    title: 'Page tools and export',
    body: 'Tap the page label under the binder to move or delete a page. Tap the ⇪ button beside it to export the page as a PNG snapshot you can share.',
    visual: 'pageTools',
  },
  {
    key: 'colourGroups',
    icon: '🎨',
    title: 'Sorting and colour groups',
    body: 'Tap ⇅, pick a sort, check the preview, then Apply. A colour sort files cards by colour group. To fix one, tap a card, choose Colour group… and pick its group by hand.',
    visual: 'colourGroups',
  },
  {
    key: 'stats',
    icon: '📊',
    title: 'Stats and prices',
    body: 'Tap ％ in the binder header. A template binder shows owned against missing, with prices. A collection binder shows its owned cards with prices, an estimated total and a sort. Prices load only while this screen is open.',
    visual: 'stats',
  },
  {
    key: 'mirrorCapture',
    icon: '📷',
    title: 'Mirror your real binder',
    body: 'On the home page, long-press a collection binder and choose Mirror capture… to copy the layout of your physical binder into the app, pocket by pocket.',
    visual: 'none',
  },
  {
    key: 'physicalResort',
    icon: '🔀',
    title: 'Re-sort your real binder',
    body: 'Long-press a collection binder (or an artist or Pokémon template) on the home page and choose Physical re-sort… for a step-by-step move list that rearranges your real binder to match the app.',
    visual: 'moveList',
  },
  {
    key: 'backups',
    icon: '💾',
    title: 'Backups',
    body: 'Grail Pages works offline and keeps everything on this device only. Make and restore backups in Settings, under Backups, so a lost phone does not cost you your binders.',
    visual: 'none',
  },
  {
    key: 'settings',
    icon: '⚙️',
    title: 'Settings, and you’re set',
    body: 'Settings has the toggles, the collection CSV export and Replay app tour, whenever you want this again. Tap Done to start building.',
    visual: 'none',
  },
];
