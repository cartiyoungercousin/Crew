export interface CatalogLook {
  name: string;
  swatch: string;
}

export const CATALOG_LOOKS: Readonly<Record<string, Readonly<Record<string, CatalogLook>>>> = {
  nightstandLamp: {
    coral: { name: 'Coral lamp', swatch: '#F28B82' },
    sky: { name: 'Sky lamp', swatch: '#74B9E8' },
    lilac: { name: 'Lilac lamp', swatch: '#C19BE0' },
  },
  rugRunner: {
    sky: { name: 'Sky', swatch: '#74B9E8' },
    lilac: { name: 'Lilac', swatch: '#C19BE0' },
    terra: { name: 'Terracotta', swatch: '#E0906A' },
  },
  frameSquare: {
    dusk: { name: 'Dusk', swatch: '#CDB6EA' },
    peach: { name: 'Peach', swatch: '#F6C9B8' },
    mist: { name: 'Mist', swatch: '#D5DEF0' },
  },
  frameTall: {
    butter: { name: 'Butter', swatch: '#F2DC9B' },
    mint: { name: 'Mint', swatch: '#CDEBD9' },
    sky: { name: 'Sky', swatch: '#CFE6F5' },
  },
  frameWide: {
    dusk: { name: 'Dusk', swatch: '#D9C2EC' },
    autumn: { name: 'Autumn', swatch: '#F7E2BE' },
    mint: { name: 'Mint', swatch: '#D6EEDF' },
  },
  wallShelf: {
    white: { name: 'White', swatch: '#FFF9EE' },
    dark: { name: 'Dark wood', swatch: '#A9794F' },
    mint: { name: 'Mint', swatch: '#7CC9A2' },
  },
  memoBoard: {
    mint: { name: 'Mint frame', swatch: '#7CC9A2' },
    butter: { name: 'Butter frame', swatch: '#E8C547' },
  },
  corkBoard: {
    white: { name: 'White frame', swatch: '#FFF9EE' },
    sage: { name: 'Sage frame', swatch: '#8EAE8A' },
  },
  coatHooks: {
    sky: { name: 'Sky coat', swatch: '#74B9E8' },
    mint: { name: 'Mint coat', swatch: '#7CC9A2' },
  },
  floorCushions: {
    mellow: { name: 'Mellow', swatch: '#F6B26B' },
    dusk: { name: 'Dusk', swatch: '#8E9BEA' },
  },
  kitchenCounterDressed: {
    cream: { name: 'Cream', swatch: '#FFF9EE' },
    sage: { name: 'Sage', swatch: '#A9C4A4' },
    sky: { name: 'Sky', swatch: '#A9CCE6' },
  },
  quiltBasket: {
    rose: { name: 'Rose quilt', swatch: '#EE8FB8' },
    cool: { name: 'Cool quilt', swatch: '#8E9BEA' },
  },
};
