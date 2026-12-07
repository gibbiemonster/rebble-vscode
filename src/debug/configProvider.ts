import * as vscode from 'vscode';
import { ALL_PLATFORMS } from '../data/platforms';
import { readPackageJson } from '../services/projectManifest';
import { Platform } from '../types';
import { TargetPlatform } from '../views/targetPlatform';
import { BUILD_TASK, DEBUG_BUILD_TASK } from './taskProvider';
import { t } from '../l10n';

export const DEBUG_TYPE = 'rebble';

export class RebbleConfigurationProvider implements vscode.DebugConfigurationProvider {
    constructor(private readonly target: TargetPlatform) {}

    provideDebugConfigurations(): vscode.DebugConfiguration[] {
        return [{ type: DEBUG_TYPE, request: 'launch', name: t('debug.config.default') }];
    }

    resolveDebugConfiguration(
        _folder: vscode.WorkspaceFolder | undefined,
        config: vscode.DebugConfiguration,
    ): vscode.DebugConfiguration | undefined {
        if (!config.type && !config.request && !config.name) {
            config.type    = DEBUG_TYPE;
            config.request = 'launch';
            config.name    = t('debug.config.default');
        }

        config.platform ??= this.target.platform;
        if (!ALL_PLATFORMS.includes(config.platform)) {
            vscode.window.showErrorMessage(t('debug.error.unknownPlatform', config.platform));
            return undefined;
        }

        if (config.preLaunchTask === undefined) {
            config.preLaunchTask = config.noDebug ? BUILD_TASK : DEBUG_BUILD_TASK;
        }
        return config;
    }
}

export class RebbleDynamicConfigurationProvider implements vscode.DebugConfigurationProvider {
    async provideDebugConfigurations(folder: vscode.WorkspaceFolder | undefined): Promise<vscode.DebugConfiguration[]> {
        if (!folder) { return []; }
        let targets: string[] = [];
        try {
            const pkg = await readPackageJson(vscode.Uri.joinPath(folder.uri, 'package.json'));
            targets = pkg.pebble?.targetPlatforms ?? [];
        } catch {
            return [];
        }
        const platforms: Platform[] = targets.length
            ? ALL_PLATFORMS.filter(p => targets.includes(p))
            : ALL_PLATFORMS;
        return platforms.map(platform => ({ type: DEBUG_TYPE, request: 'launch', name: t('debug.config.runOn', platform), platform }));
    }
}
