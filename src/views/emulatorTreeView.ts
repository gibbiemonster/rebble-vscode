import * as vscode from 'vscode';
import { EmulatorService } from '../services/emulatorService';
import { ALL_PLATFORMS, PLATFORMS } from '../data/platforms';
import { EmulatorInfo, EmulatorState, Platform } from '../types';
import { t } from '../l10n';

export class EmulatorTreeView implements vscode.TreeDataProvider<EmulatorTreeItem> {
    private _onDidChangeTreeData = new vscode.EventEmitter<EmulatorTreeItem | undefined | void>();
    readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

    constructor(private readonly emulator: EmulatorService) {
        emulator.on('stateChange', () => this._onDidChangeTreeData.fire());
    }

    getTreeItem(element: EmulatorTreeItem): vscode.TreeItem {
        return element;
    }

    getChildren(element?: EmulatorTreeItem): EmulatorTreeItem[] {
        if (element) { return []; }
        return ALL_PLATFORMS.map(p => new PlatformItem(this.emulator.getInfo(p)));
    }
}

export class PlatformItem extends vscode.TreeItem {
    constructor(public readonly info: EmulatorInfo) {
        super(info.platform, vscode.TreeItemCollapsibleState.None);

        this.description  = PLATFORMS[info.platform].label;
        this.contextValue = info.state === 'running' ? 'emulatorRunning' : 'emulatorStopped';
        this.tooltip      = `${info.platform} - ${stateLabel(info.state)}`;

        this.iconPath = this._icon();

        this.command = {
            command:   info.state === 'running' ? 'rebble.showEmulator' : 'rebble.startEmulator',
            title:     info.state === 'running' ? t('emulator.tree.show') : t('emulator.tree.start'),
            arguments: [this],
        };
    }

    private _icon(): vscode.ThemeIcon {
        switch (this.info.state) {
            case 'running':  return new vscode.ThemeIcon('vm-running', new vscode.ThemeColor('terminal.ansiGreen'));
            case 'starting': return new vscode.ThemeIcon('loading~spin');
            case 'stopping': return new vscode.ThemeIcon('loading~spin');
            case 'stopped':  return new vscode.ThemeIcon('vm');
        }
    }
}

function stateLabel(state: EmulatorState): string {
    switch (state) {
        case 'running':  return t('emulator.state.running');
        case 'starting': return t('emulator.state.starting');
        case 'stopping': return t('emulator.state.stopping');
        case 'stopped':  return t('emulator.state.stopped');
    }
}

type EmulatorTreeItem = PlatformItem;
