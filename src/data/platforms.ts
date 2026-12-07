import { BuildPlatform, Platform } from '../types/shared';

export interface PlatformSpec {
    label: string;
    model: string;
    screen: { w: number; h: number; round?: boolean };
}

export const PLATFORMS: Record<Platform, PlatformSpec> = {
    aplite: {
        label:  'Aplite',
        model:  'Pebble Classic',
        screen: { w: 144, h: 168 },
    },
    basalt: {
        label:  'Basalt',
        model:  'Pebble Time',
        screen: { w: 144, h: 168 },
    },
    chalk: {
        label:  'Chalk',
        model:  'Time Round',
        screen: { w: 180, h: 180, round: true },
    },
    diorite: {
        label:  'Diorite',
        model:  'Pebble 2 & Duo',
        screen: { w: 144, h: 168 },
    },
    emery: {
        label:  'Emery',
        model:  'Time 2',
        screen: { w: 200, h: 228 },
    },
    gabbro: {
        label:  'Gabbro',
        model:  'Time Round 2',
        screen: { w: 260, h: 260, round: true },
    },
};

export const ALL_PLATFORMS = Object.keys(PLATFORMS) as Platform[];

export const BUILD_PLATFORMS: BuildPlatform[] = ['aplite', 'basalt', 'chalk', 'diorite', 'emery', 'flint', 'gabbro'];

export const CAPABILITIES = ['location', 'configurable', 'health'];

export interface BuildPlatformSpec {
    model: string;
    screen: { w: number; h: number; round?: boolean };
    color: boolean;
    frame: string;
}

export const BUILD_PLATFORM_SPECS: Record<BuildPlatform, BuildPlatformSpec> = {
    aplite:  { model: 'Pebble Classic', screen: PLATFORMS.aplite.screen,  color: false, frame: 'pebble-black.svg' },
    basalt:  { model: 'Pebble Time',    screen: PLATFORMS.basalt.screen,  color: true,  frame: 'pebble-time-red.svg' },
    chalk:   { model: 'Time Round',     screen: PLATFORMS.chalk.screen,   color: true,  frame: 'pebble-time-round-black-20.svg' },
    diorite: { model: 'Pebble 2',       screen: PLATFORMS.diorite.screen, color: false, frame: 'pebble2-aqua.svg' },
    emery:   { model: 'Time 2',         screen: PLATFORMS.emery.screen,   color: true,  frame: 'core-time2-blue.svg' },
    flint:   { model: 'Pebble 2 Duo',   screen: { w: 144, h: 168 },       color: false, frame: 'pebble2-black.svg' },
    gabbro:  { model: 'Time Round 2',   screen: PLATFORMS.gabbro.screen,  color: true,  frame: 'core-time-round2-black-20.svg' },
};
