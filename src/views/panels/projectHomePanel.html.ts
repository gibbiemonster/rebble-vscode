import * as vscode from 'vscode';
import { BUILD_PLATFORM_SPECS, BUILD_PLATFORMS } from '../../data/platforms';
import { Capability, ProjectTextField } from '../../types';
import { escapeHtml } from './webview';
import { t } from '../../l10n';

function capabilityCopy(): Record<Capability, [string, string]> {
    return {
        configurable: [
            t('home.features.configurable'),
            t('home.features.configurableHelp'),
        ],
        location: [
            t('home.features.location'),
            t('home.features.locationHelp'),
        ],
        health: [
            t('home.features.health'),
            t('home.features.healthHelp'),
        ],
    };
}

function heroIcons(iconUris: string[]): string {
    return iconUris.map(uri => `<img src="${escapeHtml(uri)}" alt="">`).join('');
}

export function projectHomeBody(iconUris: string[] = []): string {
    return `
    <header class="hero">
        <div class="hero-icons" aria-hidden="true">${heroIcons(iconUris)}</div>
        <button class="hero-watch" id="hero-watch" type="button" title="${escapeHtml(t('home.hero.nextWatch'))}">
            <img class="hero-frame" id="hero-frame" alt="">
            <span class="hero-screen" id="hero-screen" aria-hidden="true">
                <img class="hero-icon" id="hero-icon" alt="">
            </span>
        </button>
        <div class="hero-text">
            <h1 id="hero-name">${escapeHtml(t('project.title'))}</h1>
            <p class="hero-summary" id="hero-summary"></p>
            <div class="hero-actions">
                <button class="btn btn-primary" data-command="run" title="${escapeHtml(t('home.action.runTooltip', 'Ctrl+F5'))}">${escapeHtml(t('home.action.run'))}</button>
                <button class="btn btn-secondary" data-command="debug" title="${escapeHtml(t('home.action.debugTooltip', 'F5'))}">${escapeHtml(t('home.action.debug'))}</button>
                <button class="btn btn-secondary" data-command="build">${escapeHtml(t('home.action.build'))}</button>
                <button class="btn btn-link" data-command="openPackageJson">${escapeHtml(t('home.action.editManifest', 'package.json'))}</button>
            </div>
            <p class="save-status" id="save-status" role="status" aria-live="polite"></p>
        </div>
    </header>

    <main class="board">
        <section class="panel panel-identity" aria-labelledby="h-identity">
            <h2 id="h-identity">${escapeHtml(t('home.identity.heading'))}</h2>
            ${field('displayName', t('home.identity.name'), t('home.identity.nameHelp'))}
            ${field('name',        t('home.identity.packageName'), t('home.identity.packageNameHelp'))}
            ${field('author',      t('home.identity.author'), t('home.identity.authorHelp'))}
            <div class="row-2">
                ${field('version', t('home.identity.version'), t('home.identity.versionHelp', '1.2'), 'narrow')}
                <div class="field">
                    <span class="field-label" id="l-sdk">${escapeHtml(t('home.identity.sdk'))}</span>
                    <div class="segment" id="sdk-segment" role="group" aria-labelledby="l-sdk">
                        <button type="button" data-value="3">3</button>
                        <button type="button" data-value="2">${escapeHtml(t('home.identity.sdkLegacy', 2))}</button>
                    </div>
                    <p class="field-help">${escapeHtml(t('home.identity.sdkHelp'))}</p>
                </div>
            </div>
            <div class="field">
                <span class="field-label">UUID</span>
                <div class="uuid-row">
                    <code id="uuid"></code>
                    <button type="button" class="btn btn-secondary btn-sm" id="copy-uuid">${escapeHtml(t('home.identity.copyUuid'))}</button>
                </div>
                <p class="field-help">${escapeHtml(t('home.identity.uuidHelp'))}</p>
            </div>
        </section>

        <section class="panel panel-kind" aria-labelledby="h-kind">
            <h2 id="h-kind">${escapeHtml(t('home.kind.heading'))}</h2>
            <div class="kind-options" id="kind-segment" role="radiogroup" aria-labelledby="h-kind">
                <button type="button" class="kind-option" data-value="watchapp" role="radio">
                    <span class="kind-title">${escapeHtml(t('home.kind.watchapp'))}</span>
                    <span class="kind-desc">${escapeHtml(t('home.kind.watchappHelp'))}</span>
                </button>
                <button type="button" class="kind-option" data-value="watchface" role="radio">
                    <span class="kind-title">${escapeHtml(t('home.kind.watchface'))}</span>
                    <span class="kind-desc">${escapeHtml(t('home.kind.watchfaceHelp'))}</span>
                </button>
            </div>
            <div class="field" id="visibility-field">
                <span class="field-label" id="l-visibility">${escapeHtml(t('home.visibility.label'))}</span>
                <div class="segment" id="visibility-segment" role="group" aria-labelledby="l-visibility">
                    <button type="button" data-value="visible">${escapeHtml(t('home.visibility.visible'))}</button>
                    <button type="button" data-value="communication">${escapeHtml(t('home.visibility.communication'))}</button>
                    <button type="button" data-value="hidden">${escapeHtml(t('home.visibility.hidden'))}</button>
                </div>
            </div>
            <p class="language" id="language"></p>
        </section>

        <section class="panel panel-platforms" aria-labelledby="h-platforms">
            <div class="panel-head">
                <h2 id="h-platforms">${escapeHtml(t('home.platforms.heading'))}</h2>
                <p class="panel-note" id="platforms-note"></p>
            </div>
            <div class="watch-row" id="platform-chips">
                ${BUILD_PLATFORMS.map(platformTile).join('')}
            </div>
        </section>

        <section class="panel panel-capabilities" aria-labelledby="h-capabilities">
            <h2 id="h-capabilities">${escapeHtml(t('home.features.heading'))}</h2>
            ${Object.entries(capabilityCopy()).map(([cap, [title, desc]]) => toggle(`cap-${cap}`, title, desc)).join('')}
            ${toggle('multi-js',
                t('home.features.multiJs'),
                t('home.features.multiJsHelp', 'src/pkjs', 'require()'))}
        </section>

        <section class="panel panel-resources" aria-labelledby="h-resources">
            <div class="panel-head">
                <h2 id="h-resources">${escapeHtml(t('resources.title'))}</h2>
                <p class="panel-note" id="resources-note"></p>
            </div>
            <div class="resource-strip" id="resource-strip"></div>
            <div class="panel-actions">
                <button type="button" class="btn btn-secondary" data-command="addResources">${escapeHtml(t('resources.add'))}</button>
                <button type="button" class="btn btn-link" data-command="openResources" id="open-resources">${escapeHtml(t('home.resources.open'))}</button>
            </div>
        </section>

        <section class="panel panel-keys" aria-labelledby="h-keys">
            <div class="panel-head">
                <h2 id="h-keys">${escapeHtml(t('home.keys.heading'))}</h2>
                <p class="panel-note" id="keys-note"></p>
            </div>
            <ul class="key-list" id="key-list"></ul>
            <p class="empty" id="keys-empty" hidden>
                ${escapeHtml(t('home.keys.empty'))}
                ${t('home.keys.emptyExample', '<code>Temperature</code>', '<code>MESSAGE_KEY_Temperature</code>')}
            </p>
            <div class="panel-actions">
                <button type="button" class="btn btn-secondary" data-command="addMessageKey">${escapeHtml(t('home.keys.add'))}</button>
                <span class="hint" id="keys-hint" hidden>${escapeHtml(t('home.keys.hint'))}</span>
            </div>
        </section>
    </main>`;
}

function field(name: ProjectTextField, label: string, help: string, variant?: 'narrow'): string {
    return `
            <div class="field">
                <label class="field-label" for="f-${name}">${escapeHtml(label)}</label>
                <input class="input${variant === 'narrow' ? ' input-narrow' : ''}" type="text" id="f-${name}" data-field="${name}"
                       aria-describedby="e-${name} h-${name}" spellcheck="false">
                <p class="field-error" id="e-${name}" hidden></p>
                <p class="field-help" id="h-${name}">${escapeHtml(help)}</p>
            </div>`;
}

function toggle(id: string, title: string, desc: string): string {
    return `
            <label class="toggle-row" for="${id}">
                <span class="switch">
                    <input type="checkbox" id="${id}">
                    <span class="switch-track"></span>
                    <span class="switch-thumb"></span>
                </span>
                <span>
                    <span class="toggle-title">${escapeHtml(title)}</span>
                    <span class="toggle-desc">${escapeHtml(desc)}</span>
                </span>
            </label>`;
}

function platformTile(platform: keyof typeof BUILD_PLATFORM_SPECS): string {
    const { model, screen, color, frame } = BUILD_PLATFORM_SPECS[platform];
    const spec = escapeHtml(screen.round
        ? color ? t('home.platforms.roundColor', screen.w, screen.h) : t('home.platforms.roundMono', screen.w, screen.h)
        : color ? t('home.platforms.color', screen.w, screen.h) : t('home.platforms.mono', screen.w, screen.h));
    return `
                <button type="button" class="watch-tile" data-value="${platform}" title="${model}: ${spec}">
                    <img data-frame="${frame}" alt="">
                    <span class="watch-model">${model}</span>
                    <span class="watch-code">${platform}</span>
                    <span class="watch-spec">${spec}</span>
                </button>`;
}
