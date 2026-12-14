import {wildlifePark} from '../src/sim/integration/wildlife-award-fixture';
import {serialize} from '../src/save/save';
import {LandMaterial} from '../src/sim/map/styles';
import {writeFileSync} from 'node:fs';
const sim=wildlifePark(false);
const w=sim.world
w.map.terrain.fill(LandMaterial.SavannaGrass);
writeFileSync('.local/Savanna.ocsave',serialize(w))
