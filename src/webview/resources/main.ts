import '../lib/l10n';
import { t } from '../../l10n';
import { fontSizeOf, validateResourceName } from '../../services/manifestModel';
import {
    BuildPlatform, ProjectResource, ResourceType, ResourceView, ResourcesWebviewInbound, ResourcesWebviewOutbound,
} from '../../types/shared';
import { ChipGroup } from '../lib/components';
import { byId, Segment } from '../lib/dom';
import { connectToHost } from '../lib/host';

type Filter = 'all' | 'image' | 'font' | 'raw';

const host = connectToHost<ResourcesWebviewOutbound, ResourcesWebviewInbound>();

let resources: ResourceView[] = [];
let selected: string | undefined;
let filter: Filter = 'all';
let query = '';

const isImage = (type: ResourceType) => type !== 'font' && type !== 'raw';
const kindOf  = (type: ResourceType): Filter => isImage(type) ? 'image' : type === 'font' ? 'font' : 'raw';
const current = () => resources.find(r => r.name === selected);


const loadedFonts = new Map<string, string>();
function fontFamily(r: ResourceView): string | undefined {
    if (r.type !== 'font' || !r.previewUri) { return undefined; }
    let family = loadedFonts.get(r.previewUri);
    if (!family) {
        family = `resource-font-${loadedFonts.size}`;
        loadedFonts.set(r.previewUri, family);
        new FontFace(family, `url("${r.previewUri}")`).load()
            .then(face => { document.fonts.add(face); })
            .catch(() => undefined);
    }
    return family;
}


function renderGallery(): void {
    const visible = resources.filter(r =>
        (filter === 'all' || kindOf(r.type) === filter)
        && (!query || `${r.name} ${r.file}`.toLowerCase().includes(query)));

    byId('gallery').replaceChildren(...visible.map(tile));
    byId('gallery-empty').hidden   = resources.length > 0;
    byId('search').hidden          = resources.length === 0;
    byId('type-filter').hidden     = resources.length === 0;
    byId('gallery-nomatch').hidden = resources.length === 0 || visible.length > 0;
}

function tile(r: ResourceView): HTMLElement {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `tile${r.missing ? ' missing' : ''}`;
    el.setAttribute('role', 'option');
    el.setAttribute('aria-selected', String(r.name === selected));
    el.addEventListener('click', () => select(r.name));

    const preview = document.createElement('span');
    preview.className = `tile-preview kind-${kindOf(r.type)}`;
    fillPreview(preview, r, 'Aa');

    const name = document.createElement('span');
    name.className = 'tile-name';
    name.textContent = r.name;

    const meta = document.createElement('span');
    meta.className = 'tile-meta';
    meta.textContent = r.missing ? t('resources.manager.tileMissing') : r.file;

    el.append(preview, name, meta);
    return el;
}

function fillPreview(target: HTMLElement, r: ResourceView, fontSample: string): void {
    target.replaceChildren();
    if (r.missing) {
        target.append(text(t('resources.manager.previewMissing'), 'preview-label'));
    } else if (isImage(r.type) && r.previewUri) {
        const img = document.createElement('img');
        img.src = r.previewUri;
        img.alt = '';
        img.addEventListener('load', () => upscale(img, target));
        img.addEventListener('error', () => img.replaceWith(text(extension(r.file), 'preview-label')));
        target.append(img);
    } else if (r.type === 'font') {
        const sample = text(fontSample, 'font-sample');
        sample.style.fontFamily = `"${fontFamily(r)}", serif`;
        target.append(sample);
    } else {
        target.append(text(extension(r.file), 'preview-label'));
    }
}

function upscale(img: HTMLImageElement, box: HTMLElement): void {
    const room  = Math.min(box.clientWidth, box.clientHeight) * 0.8;
    const scale = Math.max(1, Math.min(4, Math.floor(room / Math.max(img.naturalWidth, img.naturalHeight))));
    img.style.width = `${img.naturalWidth * scale}px`;
}

function text(content: string, className: string): HTMLElement {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = content;
    return span;
}

const extension = (file: string) => file.includes('.') ? file.split('.').pop()!.toUpperCase() : 'DATA';


const nameInput  = byId<HTMLInputElement>('f-name');
const typeSelect = byId<HTMLSelectElement>('f-type');
const menuIcon   = byId<HTMLInputElement>('f-menuIcon');
const selects    = (['memoryFormat', 'storageFormat', 'spaceOptimization'] as const)
    .map(key => [key, byId<HTMLSelectElement>(`f-${key}`)] as const);
const charRegex  = byId<HTMLInputElement>('f-characterRegex');
const platforms  = new ChipGroup<BuildPlatform>(byId('platform-chips'), () => commit());

function select(name: string | undefined): void {
    selected = name;
    renderGallery();
    renderInspector();
}

function renderInspector(): void {
    const r = current();
    byId('inspector').hidden = !r;
    if (!r) { return; }

    const preview = byId('preview');
    preview.className = `inspector-preview kind-${kindOf(r.type)}`;
    fillPreview(preview, r, t('resources.manager.fontSample'));
    const size = fontSizeOf(r.name);
    const sample = preview.querySelector<HTMLElement>('.font-sample');
    if (sample && size) { sample.style.fontSize = `${size}px`; }
    describePreview(r, preview);

    if (nameInput !== document.activeElement) { nameInput.value = r.name; }
    setNameHelp(r.type === 'font'
        ? t('resources.manager.nameHelpFont', 'FONT_ROBOTO_24')
        : t('resources.manager.nameHelp'));

    for (const option of typeSelect.options) {
        option.hidden = option.dataset.legacy !== undefined && option.value !== r.type;
    }
    typeSelect.value = r.type;

    byId('file-path').textContent = `resources/${r.file}`;
    byId('variants').textContent  = r.variants.length
        ? t('resources.manager.variants', r.variants.join(', '))
        : r.missing ? t('resources.manager.fileMissing') : '';
    byId('variants').classList.toggle('warning', r.missing);
    byId<HTMLButtonElement>('reveal-btn').disabled = r.missing;

    platforms.value = r.targetPlatforms ?? [];
    byId('h-platforms').textContent = r.targetPlatforms?.length
        ? t('resources.manager.platformsHelp')
        : t('resources.manager.allPlatforms');

    byId('image-opts').hidden  = !isImage(r.type);
    byId('bitmap-opts').hidden = r.type !== 'bitmap';
    byId('font-opts').hidden   = r.type !== 'font';
    menuIcon.checked = !!r.menuIcon;
    for (const [key, el] of selects) { el.value = r[key] ?? ''; }
    if (charRegex !== document.activeElement) { charRegex.value = r.characterRegex ?? ''; }
}

function describePreview(r: ResourceView, preview: HTMLElement): void {
    const meta = byId('preview-meta');
    const size = r.size !== undefined ? formatBytes(r.size) : '';
    meta.textContent = size;
    const img = preview.querySelector('img');
    if (img) {
        const show = () => {
            meta.textContent = [t('resources.manager.dimensions', img.naturalWidth, img.naturalHeight), size].filter(Boolean).join(', ');
        };
        if (img.complete && img.naturalWidth) { show(); } else { img.addEventListener('load', show, { once: true }); }
    }
}

function formatBytes(n: number): string {
    if (n === 1)              { return t('resources.size.byte'); }
    if (n < 1024)             { return t('resources.size.bytes', n); }
    if (n < 1024 * 1024)      { return t('resources.size.kilobytes', (n / 1024).toFixed(1)); }
    return t('resources.size.megabytes', (n / 1048576).toFixed(1));
}

function setNameHelp(message: string, isError = false): void {
    const help = byId('h-name');
    help.textContent = message;
    help.classList.toggle('error', isError);
    nameInput.setAttribute('aria-invalid', String(isError));
}

function commit(): void {
    const r = current();
    if (!r) { return; }
    const name = nameInput.value.trim();
    const type = typeSelect.value as ResourceType;

    const problem = validateResourceName(name, type, resources, r.name);
    if (problem) {
        setNameHelp(problem, true);
        return;
    }

    const next: ProjectResource = {
        type,
        name,
        file:            r.file,
        targetPlatforms: platforms.value,
        menuIcon:        menuIcon.checked,
        characterRegex:  charRegex.value,
        ...Object.fromEntries(selects.map(([key, el]) => [key, el.value || undefined])),
    };
    host.post({ type: 'update', name: r.name, resource: next });
}

nameInput.addEventListener('change', commit);
nameInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { nameInput.blur(); }
    if (e.key === 'Escape') { nameInput.value = current()?.name ?? ''; nameInput.blur(); }
});
typeSelect.addEventListener('change', () => {
    if (typeSelect.value === 'font' && fontSizeOf(nameInput.value) === undefined) { nameInput.value += '_24'; }
    commit();
});
menuIcon.addEventListener('change', commit);
charRegex.addEventListener('change', commit);
for (const [, el] of selects) { el.addEventListener('change', commit); }

byId('reveal-btn').addEventListener('click', () => selected && host.post({ type: 'reveal', name: selected }));
byId('replace-btn').addEventListener('click', () => selected && host.post({ type: 'replaceFile', name: selected }));
byId('remove-btn').addEventListener('click', () => selected && host.post({ type: 'remove', name: selected }));
byId('add-btn').addEventListener('click', () => host.post({ type: 'add' }));
byId('add-empty-btn').addEventListener('click', () => host.post({ type: 'add' }));

const typeFilter = new Segment<Filter>(byId('type-filter'), v => { filter = v; renderGallery(); });
typeFilter.value = 'all';
byId<HTMLInputElement>('search').addEventListener('input', e => {
    query = (e.target as HTMLInputElement).value.trim().toLowerCase();
    renderGallery();
});


let statusTimer: number | undefined;
function setStatus(message: string): void {
    const el = byId('status');
    el.textContent = message;
    clearTimeout(statusTimer);
    statusTimer = window.setTimeout(() => { el.textContent = ''; }, 6000);
}

host.onMessage(msg => {
    switch (msg.type) {
        case 'load':
            resources = msg.resources;
            if (msg.select) { selected = msg.select; }
            if (!current()) { selected = resources[0]?.name; }
            renderGallery();
            renderInspector();
            break;
        case 'select':
            select(msg.name);
            break;
        case 'error':
            setStatus(msg.message);
            if (document.activeElement === nameInput || msg.field === 'name') { setNameHelp(msg.message, true); }
            break;
    }
});

host.post({ type: 'ready' });
