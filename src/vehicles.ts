// Vehicle catalogue: every option the UI shows and how it changes the 3D model.
export type Choice = { id: string; name: string; price: number; swatch?: string; value?: string };

export type Group = {
  id: string;
  section: 'Exterior' | 'Wheels' | 'Interior' | 'Accessories';
  label: string;
  /** What the group changes in the scene; see applyChoice in main.ts. */
  target:
    | { kind: 'color'; material: string }
    | { kind: 'finish'; material: string }
    | { kind: 'glass'; material: string }
    | { kind: 'accessory' };
  choices: Choice[];
};

export type Accessory = {
  file: string;
  /** Where on the vehicle, as fractions of its bounding box: x across, z along (-0.5..0.5). */
  at: [number, number];
  /** Longest side of the accessory as a fraction of vehicle length. */
  size: number;
  rotY?: number;
  lift?: number;
};

export type Vehicle = {
  id: 'car' | 'bike';
  name: string;
  tagline: string;
  basePrice: number;
  file: string;
  /** Rotation that turns the model's nose to +Z. */
  yaw: number;
  /** Real-world length in metres, used to normalise model scale. */
  length: number;
  /** Nodes whose material gets its own copy so it can be recoloured alone. */
  split: Record<string, string>;
  /** Corrections to the source materials (the downloads ship flat, untuned values). */
  tune: Record<string, { color?: string; roughness?: number; metalness?: number; clearcoat?: number }>;
  groups: Group[];
  accessories: Record<string, Accessory>;
  views: Record<string, { pos: [number, number, number]; target: [number, number, number] }>;
  specs: [string, string][];
};

const paints: Choice[] = [
  { id: 'red', name: 'Racing Red', price: 0, swatch: '#a3120f' },
  { id: 'yellow', name: 'Solar Yellow', price: 2900, swatch: '#f0b90b' },
  { id: 'blue', name: 'Deep Ocean Blue', price: 2900, swatch: '#13306e' },
  { id: 'green', name: 'Heritage Green', price: 3400, swatch: '#11402c' },
  { id: 'white', name: 'Glacier White', price: 1500, swatch: '#e9e9e6' },
  { id: 'grey', name: 'Titanium Grey', price: 1500, swatch: '#6f7378' },
  { id: 'black', name: 'Obsidian Black', price: 1500, swatch: '#0b0b0d' },
];

const finishes: Choice[] = [
  { id: 'gloss', name: 'Gloss', price: 0, value: 'gloss' },
  { id: 'metallic', name: 'Metallic', price: 1800, value: 'metallic' },
  { id: 'satin', name: 'Satin matte', price: 4200, value: 'satin' },
];

export const vehicles: Record<'car' | 'bike', Vehicle> = {
  car: {
    id: 'car',
    name: 'GT Spider',
    tagline: 'Mid-engine V8 · retractable hardtop · 562 hp',
    basePrice: 229000,
    file: 'models/car.glb',
    yaw: Math.PI,
    length: 4.53,
    split: { rim_fl: 'rims', rim_fr: 'rims', rim_rl: 'rims', rim_rr: 'rims' },
    tune: {
      Carpet: { color: '#18181a', roughness: 0.3, metalness: 0.4, clearcoat: 1 }, // carbon-fibre parts
      Interior_light: { color: '#2a2a2c', roughness: 0.75, metalness: 0 },
      Interior_dark: { color: '#1a1a1b', roughness: 0.8, metalness: 0 },
      plastic_gray: { color: '#2b2b2d', roughness: 0.6, metalness: 0 },
      metal_gray: { roughness: 0.35, metalness: 1 },
      rims: { roughness: 0.28, metalness: 1, clearcoat: 1 },
      metal_chrome: { roughness: 0.05, metalness: 1 },
      Tires: { color: '#151515', roughness: 0.92, metalness: 0 },
      Leather: { roughness: 0.6, metalness: 0 },
      Leather_red: { roughness: 0.6, metalness: 0 },
      Taillight_Glass: { roughness: 0.05, metalness: 0, clearcoat: 1 },
      Projector_Glass: { roughness: 0.05, metalness: 0.8 },
      Ferrari_Yellow: { roughness: 0.3, metalness: 0.2, clearcoat: 1 },
    },
    groups: [
      { id: 'paint', section: 'Exterior', label: 'Paint', target: { kind: 'color', material: 'Body_Color' }, choices: paints },
      { id: 'finish', section: 'Exterior', label: 'Paint finish', target: { kind: 'finish', material: 'Body_Color' }, choices: finishes },
      {
        id: 'glass', section: 'Exterior', label: 'Window tint', target: { kind: 'glass', material: 'Glass_Gray' },
        choices: [
          { id: 'clear', name: 'Clear', price: 0, value: '0.25' },
          { id: 'tint', name: 'Tinted', price: 450, value: '0.6' },
          { id: 'privacy', name: 'Privacy', price: 900, value: '0.85' },
        ],
      },
      {
        id: 'rims', section: 'Wheels', label: 'Rim finish', target: { kind: 'color', material: 'rims' },
        choices: [
          { id: 'silver', name: 'Sterling Silver', price: 0, swatch: '#c8cacc' },
          { id: 'gunmetal', name: 'Gunmetal', price: 1200, swatch: '#3c3f44' },
          { id: 'black', name: 'Gloss Black', price: 1200, swatch: '#111113' },
          { id: 'bronze', name: 'Satin Bronze', price: 1900, swatch: '#8a6a3c' },
          { id: 'gold', name: 'Champagne Gold', price: 1900, swatch: '#c9a45c' },
        ],
      },
      {
        id: 'centre', section: 'Wheels', label: 'Centre caps', target: { kind: 'color', material: 'Ferrari_Yellow' },
        choices: [
          { id: 'yellow', name: 'Yellow', price: 0, swatch: '#f2c200' },
          { id: 'black', name: 'Black', price: 0, swatch: '#111111' },
          { id: 'red', name: 'Red', price: 250, swatch: '#b0151a' },
          { id: 'silver', name: 'Silver', price: 250, swatch: '#c8cacc' },
        ],
      },
      {
        id: 'leather', section: 'Interior', label: 'Leather', target: { kind: 'color', material: 'Leather' },
        choices: [
          { id: 'black', name: 'Nero', price: 0, swatch: '#151515' },
          { id: 'tan', name: 'Cognac', price: 3200, swatch: '#8b4a22' },
          { id: 'cream', name: 'Crema', price: 3200, swatch: '#d8c8a8' },
          { id: 'red', name: 'Bordeaux', price: 3200, swatch: '#5c0f14' },
        ],
      },
      {
        id: 'stitch', section: 'Interior', label: 'Contrast trim', target: { kind: 'color', material: 'Leather_red' },
        choices: [
          { id: 'red', name: 'Red', price: 0, swatch: '#a3120f' },
          { id: 'black', name: 'Black', price: 0, swatch: '#151515' },
          { id: 'yellow', name: 'Yellow', price: 600, swatch: '#f0b90b' },
          { id: 'blue', name: 'Blue', price: 600, swatch: '#1f4fa8' },
        ],
      },
      {
        id: 'deck', section: 'Accessories', label: 'Rear deck carrier', target: { kind: 'accessory' },
        choices: [
          { id: 'none', name: 'None', price: 0 },
          { id: 'case', name: 'Luggage rack + hard case', price: 1350 },
          { id: 'cooler', name: 'Rack-mounted cool box', price: 890 },
        ],
      },
      {
        id: 'cabin', section: 'Accessories', label: 'Passenger seat', target: { kind: 'accessory' },
        choices: [
          { id: 'none', name: 'Empty', price: 0 },
          { id: 'bag', name: 'Leather weekend bag', price: 1190 },
        ],
      },
    ],
    accessories: {
      case: { file: 'models/topcase.glb', at: [0, -0.3], size: 0.15 },
      cooler: { file: 'models/cooler.glb', at: [0, -0.3], size: 0.12 },
      bag: { file: 'models/backpack.glb', at: [-0.2, -0.02], size: 0.11 },
    },
    views: {
      Front: { pos: [4.6, 1.5, 5.8], target: [0, 0.5, 0] },
      Side: { pos: [8, 1.2, 0], target: [0, 0.5, 0] },
      Rear: { pos: [-4.4, 1.9, -6], target: [0, 0.5, 0] },
      Top: { pos: [0.01, 10, 0], target: [0, 0, 0] },
      Interior: { pos: [0.2, 1.0, -0.25], target: [-0.1, 0.85, 1.4] },
    },
    specs: [['Power', '562 hp'], ['0–100 km/h', '3.4 s'], ['Top speed', '325 km/h'], ['Weight', '1,485 kg']],
  },
  bike: {
    id: 'bike',
    name: 'Roadster 1200 Custom',
    tagline: 'V-twin · 86 hp · 108 Nm · hand-built chopper',
    basePrice: 16890,
    file: 'models/bike.glb',
    yaw: 0,
    length: 2.3,
    split: {},
    tune: {
      '19___Default': { color: '#141414', roughness: 0.9, metalness: 0 }, // tyres
      '13___Default': { roughness: 0.4, metalness: 0.5, clearcoat: 1 }, // frame
      '08___Default': { roughness: 0.08, metalness: 1 }, // chrome
      '21___Default': { roughness: 0.65, metalness: 0 }, // seat
      '02___Default': { roughness: 0.05, metalness: 0.6 }, // lamp
    },
    groups: [
      {
        id: 'paint', section: 'Exterior', label: 'Tank & fenders', target: { kind: 'color', material: '01___Default' },
        choices: [
          { id: 'yellow', name: 'Canary Yellow', price: 0, swatch: '#e9b10c' },
          { id: 'red', name: 'Candy Red', price: 450, swatch: '#9e0f18' },
          { id: 'orange', name: 'Blaze Orange', price: 450, swatch: '#e8640c' },
          { id: 'teal', name: 'Sea Foam', price: 450, swatch: '#3e8c86' },
          { id: 'blue', name: 'Midnight Blue', price: 450, swatch: '#16264f' },
          { id: 'black', name: 'Vivid Black', price: 650, swatch: '#0f0f11' },
        ],
      },
      { id: 'finish', section: 'Exterior', label: 'Paint finish', target: { kind: 'finish', material: '01___Default' }, choices: finishes.map((c) => ({ ...c, price: c.price / 5 })) },
      {
        id: 'frame', section: 'Exterior', label: 'Frame', target: { kind: 'color', material: '13___Default' },
        choices: [
          { id: 'graphite', name: 'Graphite', price: 0, swatch: '#3a3c40' },
          { id: 'black', name: 'Gloss Black', price: 0, swatch: '#111113' },
          { id: 'red', name: 'Oxide Red', price: 390, swatch: '#6d1a12' },
          { id: 'white', name: 'Bone White', price: 390, swatch: '#d9d4c7' },
        ],
      },
      {
        id: 'metal', section: 'Wheels', label: 'Hardware & spokes', target: { kind: 'color', material: '08___Default' },
        choices: [
          { id: 'chrome', name: 'Chrome', price: 0, swatch: '#e6e8ea' },
          { id: 'black', name: 'Black chrome', price: 690, swatch: '#2b2d31' },
          { id: 'brass', name: 'Brass', price: 890, swatch: '#b08d47' },
        ],
      },
      {
        id: 'seat', section: 'Interior', label: 'Seat', target: { kind: 'color', material: '21___Default' },
        choices: [
          { id: 'oxblood', name: 'Oxblood leather', price: 0, swatch: '#5a1012' },
          { id: 'black', name: 'Black leather', price: 0, swatch: '#141414' },
          { id: 'tan', name: 'Saddle tan', price: 320, swatch: '#8b5a2b' },
          { id: 'brown', name: 'Distressed brown', price: 320, swatch: '#4a2f1d' },
        ],
      },
      {
        id: 'luggage', section: 'Accessories', label: 'Rear luggage', target: { kind: 'accessory' },
        choices: [
          { id: 'none', name: 'None', price: 0 },
          { id: 'topcase', name: 'Hard top case', price: 420 },
          { id: 'cooler', name: 'Touring cool box', price: 260 },
        ],
      },
      {
        id: 'tankbag', section: 'Accessories', label: 'Tank bag', target: { kind: 'accessory' },
        choices: [
          { id: 'none', name: 'None', price: 0 },
          { id: 'backpack', name: 'Quick-lock tank bag', price: 180 },
        ],
      },
    ],
    accessories: {
      topcase: { file: 'models/topcase.glb', at: [0, -0.36], size: 0.22, rotY: 0 },
      cooler: { file: 'models/cooler.glb', at: [0, -0.36], size: 0.2, rotY: 0 },
      backpack: { file: 'models/backpack.glb', at: [0, -0.04], size: 0.11, rotY: Math.PI },
    },
    views: {
      Front: { pos: [2.6, 1.3, 3.3], target: [0, 0.5, 0] },
      Side: { pos: [4.6, 0.9, 0], target: [0, 0.5, 0] },
      Rear: { pos: [-2.4, 1.6, -3.4], target: [0, 0.5, 0] },
      Top: { pos: [0.01, 5.5, 0], target: [0, 0, 0] },
    },
    specs: [['Power', '86 hp'], ['Torque', '108 Nm'], ['Seat height', '690 mm'], ['Wet weight', '262 kg']],
  },
};
