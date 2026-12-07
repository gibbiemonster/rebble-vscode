import { HardwareButton } from '../types/shared';

export interface ButtonSpec {
    key: string;
    glyph: string;
}

export const HARDWARE_BUTTONS: Record<HardwareButton, ButtonSpec> = {
    back:   { key: 'q', glyph: '↩' },
    up:     { key: 'w', glyph: '▲' },
    select: { key: 's', glyph: '●' },
    down:   { key: 'x', glyph: '▼' },
};
