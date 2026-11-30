// Cosmetics v2 catalog: plants

import { defineItems, type ItemLook, type OfficeItem } from '../shopTypes';

const ORCHID_LOOKS: readonly ItemLook[] = [
  { id: 'pink', name: 'Pink', swatch: '#EFA9C4' },
  { id: 'sunny', name: 'Sunny', swatch: '#F4D56A' },
];
const TULIP_LOOKS: readonly ItemLook[] = [
  { id: 'red', name: 'Red', swatch: '#D6584E' },
  { id: 'pink', name: 'Pink', swatch: '#E8A0B4' },
  { id: 'yellow', name: 'Yellow', swatch: '#EFC24C' },
];
const RUBBER_LOOKS: readonly ItemLook[] = [{ id: 'burgundy', name: 'Burgundy leaves', swatch: '#5C2F38' }];
const TERRARIUM_LOOKS: readonly ItemLook[] = [{ id: 'desert', name: 'Desert', swatch: '#E5CFA0' }];

export const PLANTS_ITEMS: readonly OfficeItem[] = [
  ...defineItems('plants', [
    { id: 'monstera', name: 'Monstera on a moss pole', role: 'plant', kinds: ['floor'], minLevel: 4, price: 85, family: 'pot', round: true, moves: true, size: { w: 0.5, d: 0.5 }, height: 1.15, tags: ['green', 'tropical', 'leafy'] },
    { id: 'snakePlant', name: 'Snake plant', role: 'plant', kinds: ['floor'], minLevel: 4, price: 50, family: 'pot', round: true, size: { w: 0.38, d: 0.38 }, height: 1.1, tags: ['green', 'tough', 'tall'] },
    { id: 'bambooPot', name: 'Lucky bamboo bowl', role: 'plant', kinds: ['floor'], minLevel: 5, price: 70, family: 'pot', round: true, moves: true, size: { w: 0.44, d: 0.44 }, height: 1.4, tags: ['green', 'calm', 'tall'] },
    { id: 'arecaPalm', name: 'Areca palm', role: 'plant', kinds: ['floor'], minLevel: 6, price: 110, family: 'pot', round: true, moves: true, size: { w: 0.5, d: 0.5 }, height: 1.25, tags: ['green', 'tropical', 'feathery'] },
    { id: 'pampasVase', name: 'Pampas grass vase', role: 'plant', kinds: ['floor'], minLevel: 6, price: 90, family: 'pot', round: true, moves: true, size: { w: 0.5, d: 0.5 }, height: 1.5, tags: ['dried', 'cream', 'boho'] },
    { id: 'birdOfParadise', name: 'Bird of paradise', role: 'plant', kinds: ['floor'], minLevel: 7, price: 180, family: 'pot', round: true, moves: true, size: { w: 0.5, d: 0.5 }, height: 1.65, tags: ['tropical', 'orange', 'bold'] },
    { id: 'oliveTree', name: 'Olive tree', role: 'plant', kinds: ['floor'], minLevel: 8, price: 210, family: 'pot', round: true, moves: true, size: { w: 0.5, d: 0.5 }, height: 1.4, tags: ['mediterranean', 'silver', 'tree'] },
    { id: 'rubberPlant', name: 'Rubber plant', role: 'plant', kinds: ['floor'], minLevel: 5, price: 95, family: 'pot', looks: RUBBER_LOOKS, round: true, moves: true, size: { w: 0.5, d: 0.5 }, height: 1.3, tags: ['green', 'glossy', 'classic'] },
    { id: 'zzPlant', name: 'ZZ plant', role: 'plant', kinds: ['floor'], minLevel: 5, price: 60, family: 'pot', round: true, size: { w: 0.5, d: 0.5 }, height: 0.9, tags: ['green', 'glossy', 'tough'] },
    { id: 'cactusGarden', name: 'Cactus garden', role: 'plant', kinds: ['floor'], minLevel: 7, price: 105, family: 'pot', round: true, size: { w: 0.46, d: 0.46 }, height: 0.75, tags: ['desert', 'cactus', 'quirky'] },
    { id: 'orchid', name: 'Moth orchid', role: 'smallPlant', kinds: ['surface'], minLevel: 3, price: 60, looks: ORCHID_LOOKS, size: { w: 0.34, d: 0.26 }, height: 0.42, tags: ['flower', 'elegant', 'white'] },
    { id: 'succulentTrio', name: 'Succulent trio', role: 'smallPlant', kinds: ['surface'], minLevel: 2, price: 40, family: 'pot', size: { w: 0.36, d: 0.15 }, height: 0.16, tags: ['green', 'desert', 'cute'] },
    { id: 'basilPot', name: 'Basil pot', role: 'sillware', kinds: ['surface'], minLevel: 2, price: 20, family: 'pot', round: true, size: { w: 0.2, d: 0.18 }, height: 0.28, tags: ['herb', 'kitchen', 'green'] },
    { id: 'lavenderPot', name: 'Lavender window box', role: 'sillware', kinds: ['surface'], minLevel: 3, price: 35, family: 'pot', size: { w: 0.36, d: 0.14 }, height: 0.4, tags: ['herb', 'purple', 'calm'] },
    { id: 'aloeCup', name: 'Aloe in a cup', role: 'sillware', kinds: ['surface'], minLevel: 2, price: 28, family: 'pot', size: { w: 0.2, d: 0.19 }, height: 0.2, tags: ['succulent', 'cosy'] },
    { id: 'propagationJar', name: 'Propagation jar', role: 'sillware', kinds: ['surface'], minLevel: 2, price: 25, size: { w: 0.25, d: 0.16 }, height: 0.3, tags: ['glass', 'cuttings', 'green'] },
    { id: 'bonsaiTray', name: 'Bonsai in a tray', role: 'desktoy', kinds: ['surface'], minLevel: 4, price: 120, family: 'pot', size: { w: 0.3, d: 0.2 }, height: 0.33, tags: ['calm', 'zen', 'tree'] },
    { id: 'terrarium', name: 'Glass terrarium', role: 'desktoy', kinds: ['surface'], minLevel: 3, price: 75, round: true, looks: TERRARIUM_LOOKS, size: { w: 0.21, d: 0.21 }, height: 0.26, tags: ['glass', 'moss', 'mini'] },
    { id: 'tulipJar', name: 'Jar of tulips', role: 'desktoy', kinds: ['surface'], minLevel: 2, price: 30, round: true, looks: TULIP_LOOKS, size: { w: 0.3, d: 0.3 }, height: 0.4, tags: ['flower', 'spring', 'glass'] },
    { id: 'sunflowerJug', name: 'Sunflowers in a jug', role: 'desktoy', kinds: ['surface'], minLevel: 3, price: 45, family: 'pot', size: { w: 0.3, d: 0.26 }, height: 0.5, tags: ['flower', 'summer', 'sunny'] },
    { id: 'driedBunch', name: 'Dried flower vase', role: 'desktoy', kinds: ['surface'], minLevel: 3, price: 38, family: 'pot', round: true, size: { w: 0.22, d: 0.22 }, height: 0.5, tags: ['dried', 'boho', 'cosy'] },
    { id: 'macrameHanger', name: 'Macrame plant hanger', role: 'art', kinds: ['wall'], minLevel: 4, price: 95, family: 'pot', moves: true, size: { w: 0.36, d: 0.3 }, height: 0.68, tags: ['boho', 'hanging', 'green'] },
    { id: 'mossFrame', name: 'Living moss frame', role: 'art', kinds: ['wall'], minLevel: 5, price: 140, family: 'wood', size: { w: 0.72, d: 0.1 }, height: 0.5, tags: ['moss', 'green', 'natural'] },
  ]),
];
