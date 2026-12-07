import '../lib/l10n';
import { t } from '../../l10n';
import { FRAMES_BY_PLATFORM, FrameDef } from '../../data/frames';
import { BUILD_PLATFORM_SPECS, BUILD_PLATFORMS } from '../../data/platforms';
import { messageKeyLabel, validateSettings } from '../../services/manifestModel';
import {
    AppKind, AppVisibility, BuildPlatform, Capability, ProjectSettings, ProjectSnapshot, ProjectTextField,
    ProjectWebviewInbound, ProjectWebviewOutbound, ResourceView,
} from '../../types/shared';
import { ChipGroup } from '../lib/components';
import { bodyData, byId, Segment } from '../lib/dom';
import { connectToHost } from '../lib/host';

const host      = connectToHost<ProjectWebviewOutbound, ProjectWebviewInbound>();
const framesUri = bodyData('framesUri');
const rocketUri = bodyData('rocketUri');
const CAPS: Capability[] = ['configurable', 'location', 'health'];
const SAVE_DELAY_MS = 800;
const HERO_HEIGHT   = 230;

let project: ProjectSnapshot | undefined;


const HERO_ICON_MIN_SIZE = 28;
const HERO_ICON_MAX_SIZE = 56;
const REACH = Math.SQRT1_2;
const HERO_ICON_TRIES = 30;
const HERO_ICON_BLEED = 14;

function scatterHeroIcons(): void {
    const hero  = document.querySelector<HTMLElement>('.hero');
    const icons = [...document.querySelectorAll<HTMLImageElement>('.hero-icons img')];
    if (!hero || icons.length === 0) { return; }

    const items = icons.map(icon => ({
        icon,
        size: HERO_ICON_MIN_SIZE + Math.random() * (HERO_ICON_MAX_SIZE - HERO_ICON_MIN_SIZE),
        angle: Math.floor(Math.random() * 360),
    }));
    for (const { icon, size } of items) {
        icon.style.width  = `${size}px`;
        icon.style.height = `${size}px`;
    }

    const layout = () => {
        const width  = hero.clientWidth  + HERO_ICON_BLEED * 2;
        const height = hero.clientHeight + HERO_ICON_BLEED * 2;
        const placed: { x: number, y: number, reach: number }[] = [];
        const spots = new Map<typeof items[number], { x: number, y: number }>();

        for (const item of [...items].sort((a, b) => b.size - a.size)) {
            const reach = item.size * REACH;
            let best: { x: number, y: number, room: number } | undefined;
            for (let n = 0; n < HERO_ICON_TRIES; n++) {
                const x = Math.random() * width;
                const y = Math.random() * height;
                const room = placed.reduce((min, p) => Math.min(min, Math.hypot(p.x - x, p.y - y) - p.reach - reach), Infinity);
                if (!best || room > best.room) { best = { x, y, room }; }
            }
            if (best && best.room >= 0) {
                placed.push({ x: best.x, y: best.y, reach });
                spots.set(item, best);
            }
        }

        for (const item of items) {
            const spot = spots.get(item);
            item.icon.hidden = !spot;
            if (!spot) { continue; }
            item.icon.style.left = `${spot.x - HERO_ICON_BLEED - item.size / 2}px`;
            item.icon.style.top  = `${spot.y - HERO_ICON_BLEED - item.size / 2}px`;
            item.icon.style.setProperty('--r', `${item.angle}deg`);
        }
    };
    layout();
    new ResizeObserver(layout).observe(hero);
}
scatterHeroIcons();
let heroIndex = Math.floor(Math.random() * BUILD_PLATFORMS.length);


function save(patch: Partial<ProjectSettings>): void {
    const invalid = validateSettings(patch);
    if (invalid) {
        showError(invalid.field, invalid.message);
        return;
    }
    for (const key of Object.keys(patch)) { showError(key); }
    setStatus(t('home.status.saving'), 'busy');
    host.post({ type: 'update', patch });
}

const textInputs = [...document.querySelectorAll<HTMLInputElement>('input[data-field]')];
for (const input of textInputs) {
    const field = input.dataset.field as ProjectTextField;
    let timer: number | undefined;
    const commit = () => {
        clearTimeout(timer);
        const value = input.value.trim();
        if (project && value !== project.settings[field]) { save({ [field]: value }); }
    };
    input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = window.setTimeout(commit, SAVE_DELAY_MS);
    });
    input.addEventListener('change', commit);
    input.addEventListener('keydown', e => {
        if (e.key === 'Escape' && project) {
            clearTimeout(timer);
            input.value = project.settings[field];
            showError(field);
        }
    });
}

const sdk        = new Segment<string>(byId('sdk-segment'), v => save({ sdkVersion: v }));
const kind       = new Segment<AppKind>(byId('kind-segment'), v => save({ appKind: v }));
const visibility = new Segment<AppVisibility>(byId('visibility-segment'), v => save({ visibility: v }));
const platforms  = new ChipGroup<BuildPlatform>(byId('platform-chips'), v => save({ targetPlatforms: v }));

const capToggles = CAPS.map(cap => byId<HTMLInputElement>(`cap-${cap}`));
for (const toggle of capToggles) {
    toggle.addEventListener('change', () => save({ capabilities: CAPS.filter((_, i) => capToggles[i].checked) }));
}
const multiJs = byId<HTMLInputElement>('multi-js');
multiJs.addEventListener('change', () => save({ enableMultiJS: multiJs.checked }));

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-command]')) {
    btn.addEventListener('click', () => host.post({
        type: 'command',
        command: btn.dataset.command as Extract<ProjectWebviewOutbound, { type: 'command' }>['command'],
    }));
}
byId('copy-uuid').addEventListener('click', () => {
    if (project) { host.post({ type: 'copy', text: project.settings.uuid }); }
});

for (const img of document.querySelectorAll<HTMLImageElement>('img[data-frame]')) {
    img.src = `${framesUri}/${img.dataset.frame}`;
}


function render(p: ProjectSnapshot): void {
    project = p;
    const s = p.settings;

    for (const input of textInputs) {
        if (input !== document.activeElement) { input.value = s[input.dataset.field as ProjectTextField]; }
    }
    sdk.value        = s.sdkVersion;
    kind.value       = s.appKind;
    visibility.value = s.visibility;
    platforms.value  = s.targetPlatforms;
    capToggles.forEach((toggle, i) => { toggle.checked = s.capabilities.includes(CAPS[i]); });
    multiJs.checked  = s.enableMultiJS;
    byId('uuid').textContent = s.uuid || t('home.identity.noUuid');

    for (const option of document.querySelectorAll<HTMLElement>('.kind-option')) {
        option.setAttribute('aria-checked', String(option.dataset.value === s.appKind));
    }
    byId('visibility-field').hidden = s.appKind === 'watchface';
    byId('language').textContent    = `${languageOf(s.projectType)}`;
    byId('platforms-note').textContent = targetsAll(s.targetPlatforms)
        ? t('home.platforms.all')
        : t('home.platforms.count', s.targetPlatforms.length, BUILD_PLATFORMS.length);

    renderHero(p);
    renderResources(p.resources);
    renderKeys(p);
}

function targetsAll(platforms: BuildPlatform[]): boolean {
    return platforms.length === 0 || BUILD_PLATFORMS.every(p => platforms.includes(p));
}

function languageOf(projectType: string): string {
    switch (projectType) {
        case 'native':   return 'C';
        case 'rocky':    return 'Rocky.js';
        case 'moddable': return 'JavaScript';
        case 'package':  return t('home.language.package');
        default:         return `“${projectType}”`;
    }
}

function renderHero(p: ProjectSnapshot): void {
    const s = p.settings;
    const name = s.displayName || s.name || t('home.hero.untitled');
    byId('hero-name').textContent = name;

    const targets = s.targetPlatforms.length ? s.targetPlatforms : BUILD_PLATFORMS;
    byId('hero-summary').textContent = heroSummary(
        languageOf(s.projectType), s.appKind, targetsAll(s.targetPlatforms) ? undefined : targets.length);

    const platform = targets[heroIndex % targets.length];
    const spec     = BUILD_PLATFORM_SPECS[platform];
    const frame    = findFrame(spec.frame);
    const scale    = HERO_HEIGHT / frame.svgH;
    const px       = (n: number) => `${Math.round(n * scale)}px`;

    const watch = byId<HTMLButtonElement>('hero-watch');
    watch.style.width  = px(frame.svgW);
    watch.style.height = px(frame.svgH);
    watch.title = targets.length > 1 ? t('home.hero.watchTooltip', spec.model) : spec.model;
    byId<HTMLImageElement>('hero-frame').src = `${framesUri}/${frame.file}`;

    const screen = byId('hero-screen');
    Object.assign(screen.style, {
        left: px(frame.screenX), top: px(frame.screenY),
        width: px(spec.screen.w), height: px(spec.screen.h),
    });
    screen.classList.toggle('round', !!spec.screen.round);
    screen.classList.toggle('mono', !spec.color);

    const icon = p.resources.find(r => r.menuIcon && r.previewUri);
    byId<HTMLImageElement>('hero-icon').src = icon?.previewUri ?? rocketUri;
}

function heroSummary(language: string, kind: AppKind, platforms?: number): string {
    if (kind === 'watchface') {
        return platforms === undefined ? t('home.hero.summary.watchface.all', language)
            : platforms === 1          ? t('home.hero.summary.watchface.one', language)
            :                            t('home.hero.summary.watchface.many', language, platforms);
    }
    return platforms === undefined ? t('home.hero.summary.watchapp.all', language)
        : platforms === 1          ? t('home.hero.summary.watchapp.one', language)
        :                            t('home.hero.summary.watchapp.many', language, platforms);
}

function findFrame(file: string): FrameDef {
    for (const frames of Object.values(FRAMES_BY_PLATFORM)) {
        const match = frames.find(f => f.file === file);
        if (match) { return match; }
    }
    return FRAMES_BY_PLATFORM.basalt[0];
}

byId('hero-watch').addEventListener('click', () => {
    heroIndex++;
    if (project) { renderHero(project); }
});

function renderResources(resources: ResourceView[]): void {
    const strip = byId('resource-strip');
    strip.replaceChildren(...resources.slice(0, 10).map(resourceThumb));
    byId('resources-empty').hidden = resources.length > 0;
    byId('open-resources').hidden  = resources.length === 0;

    const count = (n: number, one: string, many: string) => n ? [n === 1 ? one : many] : [];
    const images  = resources.filter(r => r.type !== 'font' && r.type !== 'raw').length;
    const fonts   = resources.filter(r => r.type === 'font').length;
    const data    = resources.filter(r => r.type === 'raw').length;
    const missing = resources.filter(r => r.missing).length;
    byId('resources-note').textContent = [
        ...count(images, t('home.resources.images.one'), t('home.resources.images.many', images)),
        ...count(fonts, t('home.resources.fonts.one'), t('home.resources.fonts.many', fonts)),
        ...count(data, t('home.resources.dataFiles.one'), t('home.resources.dataFiles.many', data)),
    ].join(', ') + (missing ? '. ' + (missing === 1 ? t('home.resources.missing.one') : t('home.resources.missing.many', missing)) : '');
}

function resourceThumb(r: ResourceView): HTMLElement {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = `thumb thumb-${r.type === 'font' || r.type === 'raw' ? r.type : 'image'}${r.missing ? ' missing' : ''}`;
    tile.title = r.missing ? t('home.resources.thumbMissing', r.name) : r.name;
    tile.addEventListener('click', () => host.post({ type: 'openResource', name: r.name }));

    if (r.type !== 'font' && r.type !== 'raw' && r.previewUri) {
        const img = document.createElement('img');
        img.src = r.previewUri;
        img.alt = r.name;
        img.addEventListener('error', () => img.replaceWith(label(r.file.split('.').pop()?.toUpperCase() ?? '?')));
        tile.append(img);
    } else {
        tile.append(label(r.missing ? '!' : r.type === 'font' ? 'Aa' : r.file.split('.').pop()?.toUpperCase() ?? 'BIN'));
    }
    return tile;
}

function label(text: string): HTMLElement {
    const span = document.createElement('span');
    span.textContent = text;
    return span;
}

function renderKeys(p: ProjectSnapshot): void {
    byId('key-list').replaceChildren(...p.messageKeys.map(k => {
        const li = document.createElement('li');
        const code = document.createElement('code');
        code.textContent = messageKeyLabel(k);
        li.append(code);
        li.title = `MESSAGE_KEY_${k.name}`;
        return li;
    }));
    byId('keys-empty').hidden = p.messageKeys.length > 0;
    byId('keys-note').textContent = p.messageKeys.length ? String(p.messageKeys.length) : '';
    byId('keys-hint').hidden = p.messageKeys.length === 0;
}


function showError(field: string, message?: string): void {
    const input = document.querySelector<HTMLInputElement>(`input[data-field="${field}"]`);
    const error = document.getElementById(`e-${field}`);
    input?.setAttribute('aria-invalid', String(!!message));
    if (error) {
        error.textContent = message ?? '';
        error.hidden = !message;
    }
    if (message) { setStatus(message, 'error'); }
}

let statusTimer: number | undefined;
function setStatus(text: string, state: 'busy' | 'saved' | 'error'): void {
    const el = byId('save-status');
    clearTimeout(statusTimer);
    el.textContent = text;
    el.classList.toggle('error', state === 'error');
    el.classList.remove('fade');
    if (state === 'saved') { statusTimer = window.setTimeout(() => el.classList.add('fade'), 1500); }
}

host.onMessage(msg => {
    switch (msg.type) {
        case 'load':  render(msg.project); break;
        case 'saved': setStatus(t('home.status.saved'), 'saved'); break;
        case 'error':
            if (msg.field) { showError(msg.field, msg.message); } else { setStatus(msg.message, 'error'); }
            break;
    }
});

host.post({ type: 'ready' });
