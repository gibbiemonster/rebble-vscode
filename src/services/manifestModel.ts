import { t } from '../l10n';
import { BUILD_PLATFORMS } from '../data/platforms';
import {
    AppVisibility, BuildPlatform, Capability, MessageKey, ProjectResource, ProjectSettings, ResourceType,
} from '../types/shared';

export type PackageJson = Record<string, any>;

const CAPABILITIES: Capability[] = ['configurable', 'location', 'health'];
const RESOURCE_TYPES: ResourceType[] = ['bitmap', 'font', 'raw', 'png', 'pbi', 'pbi8', 'png-trans'];

const IDENTIFIER  = /^[A-Za-z_]\w*$/;
const MESSAGE_KEY = /^([A-Za-z_]\w*)(?:\[(\d+)\])?$/;


export function toProjectSettings(pkg: PackageJson): ProjectSettings {
    const pebble   = pkg.pebble ?? {};
    const watchapp = pebble.watchapp ?? {};
    return {
        displayName:     pebble.displayName ?? '',
        name:            pkg.name ?? '',
        author:          typeof pkg.author === 'object' ? pkg.author?.name ?? '' : pkg.author ?? '',
        version:         pkg.version ?? '',
        sdkVersion:      String(pebble.sdkVersion ?? '3'),
        uuid:            pebble.uuid ?? '',
        projectType:     pebble.projectType ?? 'native',
        appKind:         watchapp.watchface === true ? 'watchface' : 'watchapp',
        visibility:      watchapp.hiddenApp ? 'hidden' : watchapp.onlyShownOnCommunication ? 'communication' : 'visible',
        enableMultiJS:   pebble.enableMultiJS ?? false,
        targetPlatforms: (pebble.targetPlatforms ?? []).filter((p: string) => (BUILD_PLATFORMS as string[]).includes(p)),
        capabilities:    (pebble.capabilities ?? []).filter((c: string) => (CAPABILITIES as string[]).includes(c)),
    };
}

export function validateSettings(patch: Partial<ProjectSettings>): { field: keyof ProjectSettings; message: string } | undefined {
    if (patch.displayName !== undefined && !patch.displayName.trim()) {
        return { field: 'displayName', message: t('project.validate.displayName') };
    }
    if (patch.name !== undefined && !/^[a-z0-9][a-z0-9._-]*$/.test(patch.name)) {
        return { field: 'name', message: t('project.validate.packageName') };
    }
    if (patch.version !== undefined && !/^\d+\.\d+(\.0)?$/.test(patch.version)) {
        return { field: 'version', message: t('project.validate.version') };
    }
    if (patch.sdkVersion !== undefined && !['2', '3'].includes(patch.sdkVersion)) {
        return { field: 'sdkVersion', message: t('project.validate.sdkVersion') };
    }
    return undefined;
}

export function applySettings(pkg: PackageJson, patch: Partial<ProjectSettings>): void {
    const pebble = pkg.pebble ??= {};
    const set = <K extends keyof ProjectSettings>(key: K, apply: (value: ProjectSettings[K]) => void) => {
        if (patch[key] !== undefined) { apply(patch[key] as ProjectSettings[K]); }
    };

    set('displayName', v => { pebble.displayName = v.trim(); });
    set('name',        v => { pkg.name = v; });
    set('author',      v => {
        if (typeof pkg.author === 'object' && pkg.author) { pkg.author.name = v; } else { pkg.author = v; }
    });
    set('version',     v => { pkg.version = v; });
    set('sdkVersion',  v => { pebble.sdkVersion = v; });
    set('enableMultiJS', v => { pebble.enableMultiJS = v; });
    set('targetPlatforms', v => { pebble.targetPlatforms = BUILD_PLATFORMS.filter(p => v.includes(p)); });
    set('capabilities', v => {
        const caps = CAPABILITIES.filter(c => v.includes(c));
        if (caps.length) { pebble.capabilities = caps; } else { delete pebble.capabilities; }
    });

    if (patch.appKind !== undefined || patch.visibility !== undefined) {
        const current  = toProjectSettings(pkg);
        const kind     = patch.appKind ?? current.appKind;
        const visible: AppVisibility = kind === 'watchface' ? 'visible' : patch.visibility ?? current.visibility;
        pebble.watchapp = {
            ...pebble.watchapp,
            watchface: kind === 'watchface',
        };
        delete pebble.watchapp.hiddenApp;
        delete pebble.watchapp.onlyShownOnCommunication;
        if (visible === 'hidden')        { pebble.watchapp.hiddenApp = true; }
        if (visible === 'communication') { pebble.watchapp.onlyShownOnCommunication = true; }
    }
}


export function readMessageKeys(pkg: PackageJson): MessageKey[] {
    const raw = pkg.pebble?.messageKeys ?? pkg.pebble?.appKeys;
    if (Array.isArray(raw)) {
        return raw.flatMap((entry: unknown): MessageKey[] => {
            if (typeof entry !== 'string') { return []; }
            const m = MESSAGE_KEY.exec(entry);
            return m ? [{ name: m[1], ...(m[2] ? { length: Number(m[2]) } : {}) }] : [{ name: entry }];
        });
    }
    if (raw && typeof raw === 'object') {
        return Object.entries(raw).map(([name, id]) => ({ name, id: Number(id) }));
    }
    return [];
}

export function validateMessageKey(entry: string, existing: MessageKey[], ignore?: string): string | undefined {
    const m = MESSAGE_KEY.exec(entry.trim());
    if (!m) { return t('project.validate.messageKeyName', 'Temperatures[7]'); }
    if (m[1] !== ignore && existing.some(k => k.name === m[1])) { return t('project.validate.messageKeyExists', m[1]); }
    return undefined;
}

export function parseMessageKey(entry: string): MessageKey {
    const m = MESSAGE_KEY.exec(entry.trim())!;
    return { name: m[1], ...(m[2] ? { length: Number(m[2]) } : {}) };
}

export function writeMessageKeys(pkg: PackageJson, keys: MessageKey[]): void {
    const pebble = pkg.pebble ??= {};
    const field  = pebble.messageKeys === undefined && pebble.appKeys !== undefined ? 'appKeys' : 'messageKeys';
    const asMap  = pebble[field] && !Array.isArray(pebble[field]) && typeof pebble[field] === 'object';

    if (asMap) {
        let next = Math.max(-1, ...keys.map(k => k.id ?? -1)) + 1;
        pebble[field] = Object.fromEntries(keys.map(k => [k.name, k.id ?? next++]));
    } else {
        pebble[field] = keys.map(k => k.length ? `${k.name}[${k.length}]` : k.name);
    }
}

export function messageKeyLabel(key: MessageKey): string {
    return key.length ? `${key.name}[${key.length}]` : key.name;
}


export function readResources(pkg: PackageJson): ProjectResource[] {
    const media = pkg.pebble?.resources?.media;
    if (!Array.isArray(media)) { return []; }
    return media
        .filter((r: any) => r && typeof r.name === 'string' && typeof r.file === 'string')
        .map((r: any) => ({ ...r, type: RESOURCE_TYPES.includes(r.type) ? r.type : 'raw' }));
}

export function validateResourceName(
    name: string, type: ResourceType, existing: ProjectResource[], ignore?: string,
): string | undefined {
    if (!IDENTIFIER.test(name)) { return t('resources.validate.name'); }
    if (name !== ignore && existing.some(r => r.name === name)) { return t('resources.validate.exists', name); }
    if (type === 'font' && fontSizeOf(name) === undefined) {
        return t('resources.validate.fontSize', 'FONT_ROBOTO_24');
    }
    return undefined;
}

export function fontSizeOf(name: string): number | undefined {
    const m = /_(\d+)$/.exec(name);
    return m ? Number(m[1]) : undefined;
}

export function writeResources(pkg: PackageJson, resources: ProjectResource[]): void {
    const pebble = pkg.pebble ??= {};
    pebble.resources ??= {};
    pebble.resources.media = resources.map(cleanResource);
}

function cleanResource(r: ProjectResource): ProjectResource {
    const out: ProjectResource = { type: r.type, name: r.name, file: r.file };
    const image = r.type !== 'font' && r.type !== 'raw';
    if (r.targetPlatforms?.length)                     { out.targetPlatforms = r.targetPlatforms; }
    if (image && r.menuIcon)                           { out.menuIcon = true; }
    if (r.type === 'bitmap' && r.memoryFormat)         { out.memoryFormat = r.memoryFormat; }
    if (r.type === 'bitmap' && r.storageFormat)        { out.storageFormat = r.storageFormat; }
    if (r.type === 'bitmap' && r.spaceOptimization)    { out.spaceOptimization = r.spaceOptimization; }
    if (r.type === 'font' && r.characterRegex?.trim()) { out.characterRegex = r.characterRegex.trim(); }
    return out;
}

const IMAGE_EXTS = ['.png', '.pbi', '.gif', '.jpg', '.jpeg', '.bmp'];
const FONT_EXTS  = ['.ttf', '.otf'];

export function inferResource(file: string, existing: ProjectResource[]): ProjectResource {
    const ext  = file.slice(file.lastIndexOf('.')).toLowerCase();
    const stem = file.slice(file.lastIndexOf('/') + 1, file.lastIndexOf('.'))
        .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase() || 'RESOURCE';
    const type: ResourceType = IMAGE_EXTS.includes(ext) ? 'bitmap' : FONT_EXTS.includes(ext) ? 'font' : 'raw';
    const base = type === 'bitmap' ? `IMAGE_${stem}` : type === 'font' ? `FONT_${stem}_24` : `DATA_${stem}`;
    const prefixed = /^\d/.test(base) ? `R_${base}` : base;

    let name = prefixed;
    for (let n = 2; existing.some(r => r.name === name); n++) {
        name = type === 'font' ? prefixed.replace(/_24$/, `_${n}_24`) : `${prefixed}_${n}`;
    }
    return { type, name, file };
}

export function stripPlatformTags(file: string): { file: string; tags: string[] } {
    const slash = file.lastIndexOf('/') + 1;
    const dot   = file.lastIndexOf('.');
    const stem  = file.slice(slash, dot > slash ? dot : undefined);
    const [base, ...tags] = stem.split('~');
    return { file: file.slice(0, slash) + base + (dot > slash ? file.slice(dot) : ''), tags };
}
