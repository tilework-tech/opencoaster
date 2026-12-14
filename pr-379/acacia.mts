import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Simulation } from '../src/sim/core/simulation';
import { TICKS_PER_MONTH as month } from '../src/sim/economy/calendar';
import { LedgerCategory } from '../src/sim/economy/ledger';
import { prepareScenarioPark } from '../src/sim/scenario/scenario-layout';
import { parseScenarioFile } from '../src/sim/scenario/scenario-file';
import acacia from '../src/sim/scenario/scenarios/acacia-reserve.json' with {type:'json'};
import { ParkBuilder } from '../bench/strategy/builder';
import { withWildlifeTrail } from '../bench/strategy/zoo';
import { createSnapshot, writeSnapshot } from '../src/worker/snapshot';
import { serialize, deserialize } from '../src/save/save';
import { objectiveLines } from '../src/ui/objective';
import { PATH_DONATION_BOX } from '../src/sim/map/tile-map';
import { PathAddition } from '../src/sim/map/paths';
import { TILE_UNITS } from '../src/sim/core/constants';
const def = parseScenarioFile(acacia);
const fresh = new Simulation({seed:def.seed,width:def.mapWidth,height:def.mapHeight});
const w=fresh.world;
prepareScenarioPark(w,def);
withWildlifeTrail(()=>({step(){}}))(def).step(new ParkBuilder(fresh,def));
const x=w.park.entranceX,y=w.park.entranceY-5;
fresh.enqueue({type:'setPathAddition',x,y,addition:PathAddition.None});
fresh.enqueue({type:'setPathAddition',x,y,addition:PathAddition.DonationBox});
fresh.applyPendingCommands();
const tile=w.map.index(x,y);
assert.ok(w.map.elData[w.map.pathElement(tile,-1)] & PATH_DONATION_BOX);
const d=LedgerCategory.Donations;
const snap=createSnapshot({guests:16384,staff:512,vehicles:4096,litter:8192,animals:1024,mapTiles:4096,patrolAreas:w.patrolAreas.length,patrolWordsPerArea:w.patrolWordsPerArea});
console.log('Acacia Reserve seed',def.seed,'path box',x,y,'amounts in cents. No artificial credits.');
function read(sim,label){
 const {world}=sim;
 writeSnapshot(world,snap);
 const now=snap.economy.thisMonth[d],last=snap.economy.pastMonths[0][d],lifetime=snap.zoo.exhibits[0].donations;
 assert.equal(now,world.economy.monthlyTotals[d]);
 assert.equal(last,snap.scenario.metric);
 assert.equal(now+last,lifetime);
 console.log(label,world.tick,'guests',world.guests.count,'current',now,'last',last,'metric',snap.scenario.metric,'donationsLastMonth',snap.scenario.donationsLastMonth??'absent','exhibit',lifetime);
 if(world.tick===month*1.5) console.log((process.argv.includes('--before')?objectiveLines(snap.scenario,snap.park.loan,snap.tick):objectiveLines(snap)).join(' | '));
 return [now,last,lifetime];
}
function run(sim,until,label){
 const world=sim.world;
 let pops=0,total=0;
 while(world.tick<until){
  const before=world.exhibitMetadata.get(1)?.donationTotal??0;
  sim.step();
  const change=(world.exhibitMetadata.get(1)?.donationTotal??0)-before;
  if(change) {
   const pop=world.visualEvents.recent(world.tick).filter(e=>e.tick===world.tick-1&&e.kind==='cash'&&Math.floor(e.x/TILE_UNITS)===x&&Math.floor(e.y/TILE_UNITS)===y).reduce((s,e)=>s+e.value,0);
   assert.equal(pop,change);
   pops++;total+=pop;
  }
 }
 if(pops)console.log(label,pops,'guest payment ticks, cash pops = exhibit increments',total);
 return read(sim,label);
}
run(fresh,month/2,'fresh');
const mid=serialize(w);
const reload=new Simulation(deserialize(mid));
read(reload,'reload');
for(const at of [month,month+1,month*1.5]){
 const a=run(fresh,at,'fresh'),b=run(reload,at,'reload');
 assert.deepEqual(a,b);
 if(at===month) { assert.ok(a[0]>0); writeFileSync('.local/end.park',serialize(w)); }
 if(at===month+1) assert.equal(a[0],0);
}
writeFileSync('.local/mid.park',serialize(w));
read(new Simulation(deserialize(serialize(w))),'reload April');
