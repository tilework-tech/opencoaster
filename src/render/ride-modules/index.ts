import { DISTRICT_ART } from './district-tracks';
import { FLAT_ART } from './flat';
import { COASTER_ART } from './coasters';
import { TRANSPORT_ART } from './transport';
import { WATER_ART } from './water';

const trackedArt = [...COASTER_ART, ...WATER_ART, ...TRANSPORT_ART, ...DISTRICT_ART];

export const trackArtByRide = new Map(trackedArt.map((art) => [art.ride, art]));
export const trackArtByFamily = new Map(trackedArt.map((art) => [art.family, art]));

export const rideCellArtByRide = new Map(FLAT_ART);
