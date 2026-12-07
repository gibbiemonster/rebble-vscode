import * as vscode from 'vscode';
import { BUILD_PLATFORMS } from '../../data/platforms';
import { escapeHtml } from './webview';
import { t } from '../../l10n';

function memoryFormats(): [string, string][] {
    return [
        ['',                t('resources.memoryFormat.automatic')],
        ['SmallestPalette', t('resources.memoryFormat.smallestPalette')],
        ['8Bit',            t('resources.memoryFormat.8Bit')],
        ['4BitPalette',     t('resources.memoryFormat.4BitPalette')],
        ['2BitPalette',     t('resources.memoryFormat.2BitPalette')],
        ['1BitPalette',     t('resources.memoryFormat.1BitPalette')],
        ['1Bit',            t('resources.memoryFormat.1Bit')],
    ];
}

export function resourceManagerBody(): string {
    const automatic = escapeHtml(t('resources.manager.automatic'));
    return `
    <header class="rm-header">
        <div>
            <h1>${escapeHtml(t('resources.manager.heading'))}</h1>
        </div>
        <div class="rm-tools">
            <input class="input rm-search" id="search" type="search" placeholder="${escapeHtml(t('resources.manager.filterPlaceholder'))}" aria-label="${escapeHtml(t('resources.manager.filterLabel'))}">
            <div class="segment segment-sm" id="type-filter" role="group" aria-label="${escapeHtml(t('resources.manager.typeFilterLabel'))}">
                <button type="button" data-value="all">${escapeHtml(t('resources.manager.filter.all'))}</button>
                <button type="button" data-value="image">${escapeHtml(t('resources.manager.filter.image'))}</button>
                <button type="button" data-value="font">${escapeHtml(t('resources.manager.filter.font'))}</button>
                <button type="button" data-value="raw">${escapeHtml(t('resources.manager.filter.raw'))}</button>
            </div>
            <button type="button" class="btn btn-primary" id="add-btn">${escapeHtml(t('resources.add'))}</button>
        </div>
    </header>

    <p class="rm-status" id="status" role="status" aria-live="polite"></p>

    <div class="rm-body">
        <main class="gallery-wrap">
            <div class="gallery" id="gallery" role="listbox" aria-label="${escapeHtml(t('resources.title'))}"></div>
            <div class="gallery-empty" id="gallery-empty" hidden>
                <p class="gallery-empty-title">${escapeHtml(t('resources.manager.empty'))}</p>
                <button type="button" class="btn btn-primary" id="add-empty-btn">${escapeHtml(t('resources.add'))}</button>
            </div>
            <p class="gallery-nomatch" id="gallery-nomatch" hidden>${escapeHtml(t('resources.manager.noMatch'))}</p>
        </main>

        <aside class="inspector" id="inspector" aria-label="${escapeHtml(t('resources.manager.inspectorLabel'))}" hidden>
            <div class="inspector-preview" id="preview"></div>
            <p class="preview-meta" id="preview-meta"></p>

            <div class="field">
                <label class="field-label" for="f-name">${escapeHtml(t('resources.manager.name'))}</label>
                <div class="name-input">
                    <span class="name-prefix" aria-hidden="true">RESOURCE_ID_</span>
                    <input class="input" id="f-name" type="text" spellcheck="false" aria-describedby="h-name">
                </div>
                <p class="field-help" id="h-name"></p>
            </div>

            <div class="field">
                <label class="field-label" for="f-type">${escapeHtml(t('resources.manager.type'))}</label>
                <select class="input" id="f-type">
                    <option value="bitmap">${escapeHtml(t('resources.type.bitmap'))}</option>
                    <option value="font">${escapeHtml(t('resources.type.font'))}</option>
                    <option value="raw">${escapeHtml(t('resources.type.raw'))}</option>
                    <option value="png" data-legacy>${escapeHtml(t('resources.type.png'))}</option>
                    <option value="pbi" data-legacy>${escapeHtml(t('resources.type.pbi'))}</option>
                    <option value="pbi8" data-legacy>${escapeHtml(t('resources.type.pbi8'))}</option>
                    <option value="png-trans" data-legacy>${escapeHtml(t('resources.type.pngTrans'))}</option>
                </select>
            </div>

            <div class="field">
                <span class="field-label">${escapeHtml(t('resources.manager.file'))}</span>
                <code class="file-path" id="file-path"></code>
                <p class="field-help" id="variants"></p>
                <div class="inline-actions">
                    <button type="button" class="btn btn-secondary btn-sm" id="reveal-btn">${escapeHtml(t('resources.manager.openFile'))}</button>
                    <button type="button" class="btn btn-secondary btn-sm" id="replace-btn">${escapeHtml(t('resources.manager.replaceFile'))}</button>
                </div>
            </div>

            <div class="field">
                <span class="field-label" id="l-platforms">${escapeHtml(t('resources.manager.platforms'))}</span>
                <div class="chips" id="platform-chips" role="group" aria-labelledby="l-platforms">
                    ${BUILD_PLATFORMS.map(p => `<button type="button" class="chip" data-value="${p}">${p}</button>`).join('')}
                </div>
                <p class="field-help" id="h-platforms"></p>
            </div>

            <div id="image-opts">
                <label class="toggle-row" for="f-menuIcon">
                    <span class="switch">
                        <input type="checkbox" id="f-menuIcon">
                        <span class="switch-track"></span>
                        <span class="switch-thumb"></span>
                    </span>
                    <span>
                        <span class="toggle-title">${escapeHtml(t('resources.manager.menuIcon'))}</span>
                        <span class="toggle-desc">${escapeHtml(t('resources.manager.menuIconHelp', '25x25'))}</span>
                    </span>
                </label>
                <div id="bitmap-opts">
                    <div class="field">
                        <label class="field-label" for="f-memoryFormat">${escapeHtml(t('resources.manager.memoryFormatLabel'))}</label>
                        <select class="input" id="f-memoryFormat">
                            ${memoryFormats().map(([v, l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="row-2">
                        <div class="field">
                            <label class="field-label" for="f-storageFormat">${escapeHtml(t('resources.manager.storageFormatLabel'))}</label>
                            <select class="input" id="f-storageFormat">
                                <option value="">${automatic}</option>
                                <option value="png">PNG</option>
                                <option value="pbi">PBI</option>
                            </select>
                        </div>
                        <div class="field">
                            <label class="field-label" for="f-spaceOptimization">${escapeHtml(t('resources.manager.spaceOptimizationLabel'))}</label>
                            <select class="input" id="f-spaceOptimization">
                                <option value="">${automatic}</option>
                                <option value="storage">${escapeHtml(t('resources.spaceOptimization.storage'))}</option>
                                <option value="memory">${escapeHtml(t('resources.spaceOptimization.memory'))}</option>
                            </select>
                        </div>
                    </div>
                </div>
            </div>

            <div id="font-opts" class="field">
                <label class="field-label" for="f-characterRegex">${escapeHtml(t('resources.manager.characterRegex'))}</label>
                <input class="input" id="f-characterRegex" type="text" spellcheck="false" placeholder="${escapeHtml(t('resources.manager.characterRegexPlaceholder'))}">
                <p class="field-help">${t('resources.manager.characterRegexHelp', '<code>[0-9:]</code>')}</p>
            </div>

            <div class="inspector-footer">
                <button type="button" class="btn btn-outline btn-danger" id="remove-btn">${escapeHtml(t('resources.manager.remove'))}</button>
            </div>
        </aside>
    </div>`;
}
