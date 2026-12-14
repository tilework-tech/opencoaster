import {expect,test} from '@playwright/test';
import {wildlifePark} from '../src/sim/integration/wildlife-award-fixture';
import {BarrierId} from '../src/sim/zoo/barriers';
import {placeAnimal} from '../src/sim/zoo/animal-placement';
import {LandMaterial} from '../src/sim/map/styles';
import {serialize} from '../src/save/save';
import {writeFileSync} from 'node:fs';
for (const renderer of ['WebGL2','Canvas2D']) test(renderer + ' shared fence', async ({page:p})=>{
  const sim=wildlifePark(false),w=sim.world;
  w.map.terrain.fill(LandMaterial.SavannaGrass);
  for(let y=3;y<=7;y++) sim.enqueue({type:'zoo',action:{type:'placeBarrier',x:5,y,edge:0,barrierId:BarrierId.ChainLink}});
  sim.applyPendingCommands();
  for(const [slot,name] of ['West paddock','East paddock'].entries()){
    const tile=w.map.index(5+slot,5),id=w.exhibits.exhibitOf(tile);
    w.exhibitMetadata.get(id)!.name=name;
    placeAnimal(w,slot,id,tile);
  }
  const btn=(name:string)=>p.getByRole('button',{name,exact:true});
  if(renderer==='Canvas2D') await p.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(id,...args){return id==='webgl2'?null:get.call(this,id,...args)};
  });
  await p.goto('/',{waitUntil:'networkidle'});
  const [file]=await Promise.all([p.waitForEvent('filechooser'),btn('Import save file').click()]);
  await file.setFiles({name:'Divided.ocsave',mimeType:'application/octet-stream',buffer:Buffer.from(serialize(w))});
  await p.waitForFunction(()=>window.__sim?.latest?.zoo?.exhibits.length===2);
  await p.evaluate(()=>{window.__sim.setPaused(true);Object.assign(window.__camera,{x:0,y:112,zoom:2.4,rotation:0});});
  expect(await p.evaluate(()=>window.__renderer.backend)).toBe(renderer);
  await btn('Zoo tools').click();
  await btn('West paddock').click();
  await btn('Habitat features').click();
  await btn('Shade canopy, $12.00').click();
  const capacities=()=>p.evaluate(()=>Object.fromEntries(window.__sim.latest.zoo.exhibits.map(e=>[e.name,e.composition.shelterCapacity])));
  const records=[];
  const root='.local/shade-canopy/shared-'+renderer;
  for(const [side,owner] of ['West paddock','East paddock'].entries()){
    if(side) for(let i=0;i<2;i++)await btn('Rotate scenery piece').click();
    const x=720+side*76.8,y=475+side*38.4;
    await p.mouse.move(x,y);
    const label=p.locator('.placement-label:visible');
    await expect(label).toContainText(owner);
    const hover=await label.innerText();
    expect(hover).not.toContain(side?'West paddock':'East paddock');
    await p.screenshot({path:root+'-'+side+'-hover.png'});
    const before=await capacities();
    await p.mouse.click(x,y);
    await p.mouse.move(1140,700);
    await expect.poll(capacities).toEqual({'West paddock':side?0:4,'East paddock':side?4:0});
    await p.waitForTimeout(500);
    records.push({renderer,anchor:owner,hover,before,after:await capacities()});
    await p.screenshot({path:root+'-'+side+'-placed.png'});
    await p.keyboard.press('Control+z');
    await expect.poll(capacities).toEqual({'West paddock':0,'East paddock':0});
  }
  writeFileSync(root+'.json',JSON.stringify(records,null,2)+'\n');
});
