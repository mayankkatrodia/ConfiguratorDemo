// Vehicle catalogue: every option the UI shows and how it changes the 3D model.
export type Choice = { id: string; name: string; price: number; swatch?: string; value?: string };

export type Group = {
  id: string;
  section: 'Material' | 'Paint' | 'Wheels' | 'Body' | 'Seats';
  label: string;
  /** What the group changes in the scene; see applyChoice in main.ts. */
  target:
    | { kind: 'color'; material: string }
    | { kind: 'finish'; material: string }
    | { kind: 'glass'; material: string }
    | { kind: 'material' }
    | { kind: 'coat' }
    | { kind: 'accessory' };
  choices: Choice[];
};

export type Vehicle = {
  id: 'concept' | 'car' | 'bike' | 'sample';
  name: string;
  tagline: string;
  basePrice: number;
  file: string;
  /** Rotation that turns the model's nose to +Z. */
  yaw: number;
  length: number;
  /** Nodes or source materials that get their own named material, so it can be recoloured alone. */
  split: Record<string, string>;
  /** Corrections to the source materials (the downloads ship flat, untuned values). */
  tune: Record<string, { color?: string; roughness?: number; metalness?: number; clearcoat?: number; sheen?: number; sheenRoughness?: number; sheenColor?: string }>;
  /** Door nodes and how far each swings open around its hinge, in radians. */
  doors?: Record<string, number>;
  groups: Group[];
  reference: string;
  /** `inside` views put the camera at head height in the cabin and turn it on the spot. */
  views: Record<string, { pos: [number, number, number]; target: [number, number, number]; inside?: true }>;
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


const swatch = (id: string, name: string, swatch: string, price = 0): Choice => ({ id, name, swatch, price });
const rims = [
  swatch('graphite','Graphite','#373b42'), swatch('silver','Silver','#bbc0c5',450),
  swatch('bronze','Bronze','#a2794a',720), swatch('black','Black','#131517',260)
];
const glass = [
  { id:'clear', name:'Clear', price:0, value:'0.22' },
  { id:'smoke', name:'Smoke', price:180, value:'0.53' },
  { id:'dark', name:'Dark smoke', price:320, value:'0.82' }
];

function body(bike: boolean): Group[] {
  return [
    {id:'paint', section:'Paint', label:bike?'Fairing & tank':'Body paint', target:{kind:'color',material:'paint'},
      choices:bike ? paints.map(c=>({...c,price:c.price/5})) : paints},
    {id:'finish', section:'Paint', label:'Paint finish', target:{kind:'finish',material:'paint'},
      choices:bike ? finishes.map(c=>({...c,price:c.price/5})) : finishes},
    {id:'rims', section:'Wheels', label:'Wheel finish', target:{kind:'color',material:'rims'}, choices:rims}
  ];
}

export const vehicles: Record<Vehicle['id'], Vehicle> = {
  sample:{
    id:'sample',name:'Paint sample',tagline:'Speed shape  /  Finish library',basePrice:0,
    file:'',yaw:0,length:1.8,split:{},tune:{},reference:'',specs:[],
    groups:[
      {id:'material',section:'Material',label:'Material',target:{kind:'material'},choices:[
        {id:'metallic',name:'Metallic flake',price:0},{id:'pearl',name:'Pearl tri-coat',price:0},
        {id:'chameleon',name:'Colour-shift',price:0},{id:'candy',name:'Candy',price:0},
        {id:'crystal',name:'Crystal flake',price:0},{id:'carbon',name:'Carbon fibre',price:0},
        {id:'brushed',name:'Brushed aluminium',price:0},{id:'chrome',name:'Chrome',price:0},
        {id:'solid',name:'Solid',price:0}]},
      {id:'paint',section:'Paint',label:'Colour',target:{kind:'color',material:'paint'},choices:paints.map(c=>({...c,price:0}))},
      {id:'coat',section:'Paint',label:'Coating',target:{kind:'coat'},choices:[
        {id:'gloss',name:'Gloss clear',price:0},{id:'ceramic',name:'Ceramic',price:0},
        {id:'matte',name:'Matte film',price:0},{id:'bare',name:'No clear coat',price:0}]}
    ],
    views:{
      Front:{pos:[1.7,0.95,1.9],target:[0,0.2,0]}, Side:{pos:[2.9,0.62,0],target:[0,0.2,0]},
      Rear:{pos:[-1.6,0.9,-2],target:[0,0.2,0]},
      Beam:{pos:[5,2.2,5.2],target:[0,0.2,1.6]}
    }
  },
  concept: {
    id:'concept', name:'Concept Coupé', tagline:'Khronos  /  Showcase car', basePrice:128000,
    file:'models/concept.glb', yaw:0, length:4.36,
    split:{'Paint 1 Carmine':'paint','Paint 2 Carmine':'accent',Rim1:'rims','Interior 3 Carmine':'trim'},
    tune:{rims:{roughness:0.29,metalness:0.8}, accent:{roughness:0.3,metalness:0.2,clearcoat:1}},
    doors:{BodyDoorLColor1:-1.1,BodyDoorRColor1:1.1},
    groups:[
      ...body(false),
      {id:'accent',section:'Body',label:'Roof & lower body',target:{kind:'color',material:'accent'},
        choices:[swatch('black','Black','#101114'),swatch('graphite','Graphite','#373b42',900),swatch('silver','Silver','#bbc0c5',900),swatch('carmine','Dark carmine','#4a0a0c',1200)]},
      {id:'glass',section:'Body',label:'Window tint',target:{kind:'glass',material:'Glass'},choices:glass},
      {id:'brakes',section:'Wheels',label:'Brake calipers',target:{kind:'color',material:'Brake'},
        choices:[swatch('red','Red','#c91818'),swatch('blue','Blue','#14419c',280),swatch('gold','Gold','#e3a534',460)]},
      {id:'trim',section:'Seats',label:'Seats & trim',target:{kind:'color',material:'trim'},
        choices:[swatch('carmine','Carmine','#7f0f08'),swatch('black','Black','#17181b'),swatch('cream','Cream','#d9d0c0',1400),swatch('navy','Navy','#1b2b46',1400),swatch('tan','Tan','#8a5a33',1400)]}
    ],
    reference:'',
    views:{
      Front:{pos:[4.5,1.5,5.5],target:[0,0.5,0]}, Side:{pos:[7.4,1.15,0],target:[0,0.55,0]},
      Rear:{pos:[-4.4,1.65,-5.5],target:[0,0.55,0]}, Interior:{pos:[0,0.92,0.2],target:[0,0.68,0.9],inside:true},
      Beam:{pos:[9.5,4.6,10],target:[0,0.38,2.8]}
    },
    specs:[['Body','Coupé'],['Doors','2'],['Length','4.36 m']]
  },
  car: {
    id:'car', name:'M4 Competition', tagline:'BMW  /  G82 Coupé', basePrice:84200,
    file:'models/m4.glb', yaw:0, length:4.79,
    split:{Object_6:'paint',Object_7:'paint',Object_23:'paint',Object_33:'rims'},
    tune:{
      Meshespiggrill1Mtl:{color:'#42444b',metalness:0.45,roughness:0.39},
      Meshesm8rim0011Mtl:{color:'#222326',roughness:0.8,metalness:0},
      rims:{roughness:0.29,metalness:0.8}, Meshesheadlight51Mtl:{roughness:0.12},
      Meshesblack161Mtl:{color:'#191a1e',roughness:0.42}, Meshesblack151Mtl:{roughness:0.45}, Mesheswhite41Mtl:{color:'#191a1e',roughness:0.5}
    },
    groups:[
      ...body(false),
      {id:'glass',section:'Body',label:'Window tint',target:{kind:'glass',material:'Mesheswindows1Mtl'},choices:glass},
      {id:'brakes',section:'Wheels',label:'Brake calipers',target:{kind:'color',material:'Caliper1Mtl'},
        choices:[swatch('red','Red','#c91818'),swatch('blue','Blue','#14419c',280),swatch('gold','Gold','#e3a534',460)]},
      {id:'decals',section:'Body',label:'Motorsport graphics',target:{kind:'accessory'},
        choices:[{id:'none',name:'No decals',price:0},{id:'race',name:'Tricolour kit',price:650}]},
      {id:'trim',section:'Seats',label:'Seats & trim',target:{kind:'color',material:'Meshesblack151Mtl'},
        choices:[swatch('graphite','Graphite','#3a3d43'),swatch('silver','Silver','#a4a7ab'),swatch('red','Red','#7f0f08',1400),swatch('cream','Cream','#cfc6b6',1400),swatch('tan','Tan','#8a5a33',1400)]}
    ],
    reference:'https://www.bmw-m.com/en/topics/magazine-article-pool/bmw-m-performance-parts-bmw-m3-m4.html',
    views:{
      Front:{pos:[4.9,1.65,6],target:[0,0.61,0]}, Side:{pos:[8,1.25,0],target:[0,0.65,0]},
      Rear:{pos:[-4.8,1.75,-6],target:[0,0.65,0]}, Interior:{pos:[0.36,1.12,-0.12],target:[0.3,0.95,1],inside:true},
      Beam:{pos:[9.5,4.6,10],target:[0,0.38,2.8]}
    },
    specs:[['Engine','3.0 L I6'],['Body','Coupé'],['Gearbox','8-speed']]
  },
  bike:{
    id:'bike',name:'Panigale V4',tagline:'Ducati  /  Superbike',basePrice:25900,
    file:'models/pan.glb',yaw:Math.PI,length:2.1,
    split:{Object_155:'screen',Object_187:'rims',Object_200:'rims',Object_14:'seat'},
    tune:{Material_black_plastic:{color:'#23262c',metalness:0.15,roughness:0.46},'Material.035':{color:'#444850',roughness:0.33,metalness:0.68},rims:{metalness:0.75,roughness:0.35},rubber_tyre:{color:'#1b1c20',roughness:0.82},
      // Suede-like seat cover: fibres scatter at grazing angles (Charlie sheen) instead of a specular highlight.
      seat:{color:'#151619',roughness:0.78,metalness:0,sheen:1,sheenRoughness:0.5,sheenColor:'#3b3c42'}},
    groups:[
      ...body(true),
      {id:'rotor',section:'Wheels',label:'Disc finish',target:{kind:'color',material:'polish_matle'},
        choices:[swatch('steel','Steel','#cacaca'),swatch('titanium','Titanium','#77777b',180)]},
      {id:'screen',section:'Body',label:'Windscreen',target:{kind:'glass',material:'screen'},choices:glass}
    ],
    reference:'https://www.proveliberemoto.it/en/home/484-screen-race-alto-ducati-panigale-v4-2018-2019-4-5-cm-smoke-wrs.html',
    views:{
      Front:{pos:[2.6,1.1,2.65],target:[0,0.55,0]}, Side:{pos:[3.8,0.95,0],target:[0,0.55,0]},
      Rear:{pos:[0,0.94,-3.55],target:[0,0.55,0]},
      Beam:{pos:[7.6,3.1,7.3],target:[0,0.34,2.25]}
    },
    specs:[['Engine','V4'],['Capacity','1,103 cc'],['Gearbox','6-speed']]
  }
};
