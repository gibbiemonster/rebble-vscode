import { FRAMES_BY_PLATFORM, FrameDef } from '../../data/frames';
import { PLATFORMS } from '../../data/platforms';
import { Platform } from '../../types/shared';

const DISPLAY_HEIGHT = 300;

export interface BezelElements {
    select: HTMLSelectElement;
    wrap: HTMLElement;
    img: HTMLImageElement;
    overlays: HTMLElement[];
}

export function setupBezel(platform: Platform, framesUri: string, el: BezelElements): void {
    const frames = FRAMES_BY_PLATFORM[platform];
    const screen = PLATFORMS[platform].screen;

    const apply = (frame: FrameDef) => {
        const scale = DISPLAY_HEIGHT / frame.svgH;
        const px    = (n: number) => `${Math.round(n * scale)}px`;

        const size = { width: px(frame.svgW), height: px(frame.svgH) };
        Object.assign(el.wrap.style, size);
        Object.assign(el.img.style, size);
        el.img.src = `${framesUri}/${frame.file}`;

        const screenBox = {
            left:   px(frame.screenX),
            top:    px(frame.screenY),
            width:  px(screen.w),
            height: px(screen.h),
        };
        for (const overlay of el.overlays) {
            Object.assign(overlay.style, screenBox);
            overlay.classList.toggle('round', !!screen.round);
        }
    };

    frames.forEach((frame, i) => el.select.add(new Option(frame.label, String(i))));
    el.select.addEventListener('change', () => apply(frames[Number(el.select.value)]));
    apply(frames[0]);
}
