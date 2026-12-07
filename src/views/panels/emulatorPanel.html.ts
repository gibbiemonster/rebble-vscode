import * as vscode from 'vscode';
import { HARDWARE_BUTTONS } from '../../data/buttons';
import { PLATFORMS } from '../../data/platforms';
import { HardwareButton, Platform } from '../../types';
import { escapeHtml } from './webview';
import { t } from '../../l10n';

export function emulatorPanelBody(platform: Platform): string {
    const { model, screen } = PLATFORMS[platform];
    const dims = screen.round
        ? t('emulator.panel.roundScreen', screen.w, screen.h)
        : `${screen.w}x${screen.h}`;

    return `
    <header class="panel-header">
        <span class="eyebrow">${platform} - ${model}</span>
        <span class="panel-header-dims muted">${escapeHtml(dims)}</span>
        <select class="frame-select" id="frame-select"></select>
        <button class="icon-btn" id="settings-btn" title="${escapeHtml(t('emulator.panel.settings'))}">⚙</button>
    </header>

    <div class="settings-drawer" id="settings-drawer">
        <div class="settings-inner">
            <div class="ctl-row">
                <label for="ctl-time">${escapeHtml(t('emulator.panel.time'))}</label>
                <input class="input input-sm" type="time" id="ctl-time" step="60">
                <button class="btn btn-secondary btn-sm" id="btn-set-time">${setLabel()}</button>
            </div>
            <div class="ctl-row">
                <label for="ctl-battery">${escapeHtml(t('emulator.panel.battery'))}</label>
                <input class="input input-sm input-battery" type="number" id="ctl-battery" min="0" max="100" value="80">
                <span class="muted">%</span>
                <span class="spacer"></span>
                <button class="btn btn-secondary btn-sm" id="btn-set-battery">${setLabel()}</button>
            </div>
            <div class="ctl-row">
                <label>${escapeHtml(t('emulator.panel.bluetooth'))}</label>
                <div class="segment segment-sm" id="bt-segment">
                    <button data-value="on">${escapeHtml(t('emulator.panel.bluetoothOn'))}</button>
                    <button data-value="off">${escapeHtml(t('emulator.panel.bluetoothOff'))}</button>
                </div>
            </div>
            <button class="btn btn-secondary btn-sm btn-block" id="btn-send-all">↗ ${escapeHtml(t('emulator.panel.sendToAll'))}</button>
        </div>
    </div>

    <main class="watch-area">
        <div class="watch-outer">
            <div class="side-buttons">
                ${hardwareButton('back')}
            </div>
            <div class="watch-wrap" id="watch-wrap">
                <img class="frame-img" id="frame-img" alt="">
                <canvas class="screen-canvas" id="screen-canvas"></canvas>
                <div class="screen-status" id="screen-status">
                    <span id="status-text">${escapeHtml(t('emulator.panel.waiting'))}</span>
                    <button class="reconnect-btn" id="btn-reconnect">${escapeHtml(t('emulator.panel.reconnect'))}</button>
                </div>
            </div>
            <div class="side-buttons">
                ${hardwareButton('up')}
                ${hardwareButton('select')}
                ${hardwareButton('down')}
            </div>
        </div>
    </main>`;
}

function setLabel(): string {
    return escapeHtml(t('emulator.panel.set'));
}

function hardwareButton(button: HardwareButton): string {
    const { key, glyph } = HARDWARE_BUTTONS[button];
    const title = t('emulator.panel.buttonTitle', buttonName(button), key.toUpperCase());
    return `<button class="hw-btn" data-button="${button}" title="${escapeHtml(title)}">${glyph}</button>`;
}

function buttonName(button: HardwareButton): string {
    switch (button) {
        case 'back':   return t('emulator.button.back');
        case 'up':     return t('emulator.button.up');
        case 'select': return t('emulator.button.select');
        case 'down':   return t('emulator.button.down');
    }
}
