import { beams, signals, type Lighting } from './lamps';
import { envs, type EnvDef } from './environments';

export type Quality = 'Ultra' | 'High' | 'Performance';

export type Effects = {
  bloom:boolean; portrait:boolean; polish:boolean; ev:number; fog:number;
  height:number; volume:boolean; mist:boolean; key:number;
};

export function sceneDefaults(id:string, light:boolean): Effects {
  const base = {bloom:!light, portrait:false, polish:false, ev:0, fog:0, height:1.2, volume:true, mist:false, key:100};
  switch (id) {
    case 'night': return {...base, fog:26, height:0.9, mist:!light, ev:0.5};
    case 'sunset': return {...base, fog:4, height:1.6, ev:0.4};
    case 'lot': return {...base, height:3.2, bloom:false, ev:0.5};
    default: return {...base, polish:!light, height:0.6};
  }
}

const icons:Record<string,string> = {
  night:'M20 14a9 9 0 1 1-10-11 8 8 0 0 0 10 11Z M17 3v5m-2.5-2.5h5',
  studio:'M3 5h18v10l-5 4H8l-5-4Z M3 15h18 M12 5v4 M9 9h6',
  sunset:'M2 16h20 M5 20h14 M6 16a6 6 0 0 1 12 0 M12 3v3 M3 7l2 2 M21 7l-2 2',
  lot:'M2 18l7-11 6 11H2Z M12 13l4-6 6 11h-7 M2 21h20 M3 5a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  off:'M12 2v9 M6 5a9 9 0 1 0 12 0',
  drl:'M11 5q12 0 12 7t-12 7Q7 12 11 5z M5 5l-3-2 M5 12H1 M5 19l-3 2',
  low:'M11 5q12 0 12 7t-12 7Q7 12 11 5z M6 7l-5 3m5 1-5 3m5 1-5 3',
  high:'M11 5q12 0 12 7t-12 7Q7 12 11 5z M6 6H1m5 4H1m5 4H1m5 4H1',
  left:'M10 4l-8 8 8 8v-5h11V9H10Z', right:'M14 4l8 8-8 8v-5H3V9h11Z',
  hazard:'M12 3 2 20h20Z M12 10v4 M12 17v.1',
};
export const icon=(id:string)=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[id]}"/></svg>`;
const toggle = (name:string,title:string,on:boolean) =>
  `<button class="light-option" data-effect="${name}" aria-pressed="${on}">${title}<i></i></button>`;

export function lightsPanel(bike:boolean, reverse:boolean, lamps:Lighting) {
  const modes = (name:string, values:readonly string[], titles:string[], selected:string) =>
    '<div class="modes">'+values.map((v,i)=>
      `<button data-${name}="${v}" aria-pressed="${v===selected}">${icon(v)}${titles[i]}</button>`).join('')+'</div>';
  const lampTitle = {off:'Off',drl:'Daytime running',low:'Low beam',high:'High beam'};
  return `<div class="lights-panel">
    <fieldset class="group"><legend>Headlights<span>${lampTitle[lamps.beam]}</span></legend>
      ${modes('beam',beams,['Off','DRL','Low','High'],lamps.beam)}
    </fieldset>
    <fieldset class="group"><legend>Indicators<span>From the ${bike?'rider’s':'driver’s'} seat</span></legend>
      ${modes('signal',signals,['Off','Left','Hazard','Right'],lamps.signal)}
    </fieldset>
    <div class="toggle-row">
      ${toggle('brake','Brake lights',lamps.brake)}
      ${reverse?toggle('reverse','Reverse',lamps.reverse):''}
    </div>
    <button class="scene-link" id="inspectBeam">${icon('high')} Inspect beam pattern <span>↗</span></button>
  </div>`;
}

const descriptions:Record<string,string> = {
  studio:'Softboxes and a seamless floor', night:'Cool rim light and low mist',
  lot:'Clear daylight and open sky', sunset:'Warm sunlight and long shadows'
};
export function scenePanel(env:EnvDef, fx:Effects, quality:Quality, backend:string, advanced:boolean) {
  const air = fx.volume && fx.fog>0;
  if (!advanced) return `<div class="scene-panel">
    <div class="group">
      <div class="env-grid" role="group" aria-label="Environment">${envs.map(e=>
        `<button data-env="${e.id}" aria-pressed="${e.id===env.id}">${icon(e.id)}<strong>${e.name}</strong><small>${descriptions[e.id]}</small></button>`).join('')}</div>
    </div>
  </div>`;
  return `<div class="scene-panel columns">
    <fieldset class="group"><legend>Atmosphere<button id="resetFx" aria-label="Reset ${env.name} settings">Reset</button></legend>
      <label class="ev">Fog density <input id="fog" type="range" min="0" max="100" step="1" value="${fx.fog}"><output id="fogValue">${fx.fog}%</output></label>
      <label class="ev">Fog height <input id="height" type="range" min="0.2" max="4" step="0.1" value="${fx.height}"><output id="heightValue">${fx.height.toFixed(1)} m</output></label>
      <div class="fx-grid">
        ${toggle('volume','Light beams',air)}
        ${toggle('mist','Mist',fx.mist&&air)}
      </div>
    </fieldset>
    <fieldset class="group"><legend>Light & camera</legend>
      <label class="ev">${env.bg?'Sunlight':'Key light'} <input id="key" type="range" min="0" max="180" step="1" value="${fx.key}"><output id="keyValue">${fx.key}%</output></label>
      <label class="ev">Exposure <input id="exposure" type="range" min="-1.5" max="1.5" step="0.1" value="${fx.ev}"><output id="ev">${fx.ev.toFixed(1)} EV</output></label>
      <div class="fx-grid">
        ${toggle('bloom','Lens glow',fx.bloom)}
        ${toggle('portrait','Depth of field',fx.portrait)}
      </div>
      ${env.bg?'':toggle('polish','Polished floor',fx.polish)}
    </fieldset>
    <fieldset class="group"><legend>Render quality<span>${backend}</span></legend>
      <div class="pills quality">${(['Ultra','High','Performance'] as const).map(q=>
        `<button data-quality="${q}" aria-pressed="${q===quality}">${q}<small>${q==='Ultra'?'Supersampled':q==='High'?'Native':'Fastest'}</small></button>`).join('')}</div>
    </fieldset>
  </div>`;
}
