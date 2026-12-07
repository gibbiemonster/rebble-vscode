import { Platform } from '../types/shared';

export interface BezelGeometry {
    svgW: number;
    svgH: number;
    screenX: number;
    screenY: number;
}

export interface FrameDef extends BezelGeometry {
    file: string;
    label: string;
}

const PEBBLE:        BezelGeometry = { svgW: 246,    svgH: 406, screenX: 51, screenY: 114 };
const PEBBLE_STEEL:  BezelGeometry = { svgW: 264.2,  svgH: 394, screenX: 59, screenY: 111 };
const TIME:          BezelGeometry = { svgW: 267.8,  svgH: 403, screenX: 62, screenY: 117 };
const TIME_ROUND:    BezelGeometry = { svgW: 291,    svgH: 426, screenX: 55, screenY: 123 };
const PEBBLE_2:      BezelGeometry = { svgW: 220.01, svgH: 403, screenX: 38, screenY: 119 };
const TIME_2:        BezelGeometry = { svgW: 293.29, svgH: 432, screenX: 47, screenY: 98  };
const TIME_ROUND_2:  BezelGeometry = { svgW: 330,    svgH: 460, screenX: 36, screenY: 100 };

export const FRAMES_BY_PLATFORM: Record<Platform, FrameDef[]> = {
    aplite: [
        { file: 'pebble-black.svg',              label: 'Pebble Black',                  ...PEBBLE },
        { file: 'pebble-white.svg',              label: 'Pebble White',                  ...PEBBLE },
        { file: 'pebble-gray.svg',               label: 'Pebble Gray',                   ...PEBBLE },
        { file: 'pebble-orange.svg',             label: 'Pebble Orange',                 ...PEBBLE },
        { file: 'pebble-red.svg',                label: 'Pebble Red',                    ...PEBBLE },
        { file: 'pebble-steel-black.svg',        label: 'Pebble Steel Black',            ...PEBBLE_STEEL },
        { file: 'pebble-steel-stainless.svg',    label: 'Pebble Steel Stainless',        ...PEBBLE_STEEL },
    ],
    basalt: [
        { file: 'pebble-time-black.svg',         label: 'Pebble Time Black',             ...TIME },
        { file: 'pebble-time-red.svg',           label: 'Pebble Time Red',               ...TIME },
        { file: 'pebble-time-white.svg',         label: 'Pebble Time White',             ...TIME },
    ],
    chalk: [
        { file: 'pebble-time-round-black-20.svg', label: 'Time Round Black (20mm)',      ...TIME_ROUND },
        { file: 'pebble-time-round-red-14.svg',   label: 'Time Round Red (14mm)',        ...TIME_ROUND },
    ],
    diorite: [
        { file: 'pebble2-black.svg',             label: 'Pebble 2 Black',                ...PEBBLE_2 },
        { file: 'pebble2-aqua.svg',              label: 'Pebble 2 Aqua',                 ...PEBBLE_2 },
        { file: 'pebble2-flame.svg',             label: 'Pebble 2 Flame',                ...PEBBLE_2 },
        { file: 'pebble2-lime.svg',              label: 'Pebble 2 Lime',                 ...PEBBLE_2 },
        { file: 'pebble2-white.svg',             label: 'Pebble 2 White',                ...PEBBLE_2 },
    ],
    emery: [
        { file: 'core-time2-blue.svg',           label: 'Time 2 Blue',                   ...TIME_2 },
        { file: 'core-time2-red.svg',            label: 'Time 2 Red',                    ...TIME_2 },
    ],
    gabbro: [
        { file: 'core-time-round2-black-20.svg',    label: 'Time Round 2 Black (20mm)',     ...TIME_ROUND_2 },
        { file: 'core-time-round2-rosegold-14.svg', label: 'Time Round 2 Rose Gold (14mm)', ...TIME_ROUND_2 },
    ],
};
