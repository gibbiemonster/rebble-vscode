import * as vscode from 'vscode';

import { configureL10n }    from './l10n';
import { ActiveProject }    from './services/activeProject';
import { PebbleCli }        from './services/pebbleCli';
import { EmulatorService }  from './services/emulatorService';
import { registerCommands } from './commands/index';
import { registerDebugging } from './debug/index';
import { EmulatorTreeView } from './views/emulatorTreeView';
import { ProjectTreeView }  from './views/projectTreeView';
import { TargetPlatform }   from './views/targetPlatform';
import { offerProjectUpgrade } from './commands/upgradeProject';
import { ProjectHomePanel } from './views/panels/projectHomePanel';
import { ResourceManagerPanel } from './views/panels/resourceManagerPanel';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    configureL10n(vscode.l10n.bundle);

    const cli      = new PebbleCli();
    const emulator = new EmulatorService(context);
    const target   = new TargetPlatform(context);
    const project  = await ActiveProject.create();
    context.subscriptions.push(project);

    vscode.commands.executeCommand('setContext', 'rebble.anyEmulatorRunning', false);

    const updateRunningContext = () => {
        vscode.commands.executeCommand('setContext', 'rebble.anyEmulatorRunning', emulator.allRunning().length > 0);
    };
    emulator.on('stateChange', updateRunningContext);

    target.visible = project.folder !== undefined;
    context.subscriptions.push(project.onDidChange(() => {
        target.visible = project.folder !== undefined;
        ProjectHomePanel.close();
        ResourceManagerPanel.close();
    }));

    if (project.manifest) {
        ProjectHomePanel.show(context, project.manifest);
    }

    let offeredUpgrade = false;
    const offerUpgrade = () => {
        if (project.legacyFolder && !offeredUpgrade) {
            offeredUpgrade = true;
            void offerProjectUpgrade(context, project.legacyFolder);
        }
    };
    offerUpgrade();
    context.subscriptions.push(project.onDidChange(offerUpgrade));

    const projectTree = new ProjectTreeView(project);
    context.subscriptions.push(
        projectTree,
        vscode.window.createTreeView('rebble.project', {
            treeDataProvider: projectTree,
            showCollapseAll:  false,
        }),
    );

    const emulatorTree = new EmulatorTreeView(emulator);
    context.subscriptions.push(
        vscode.window.createTreeView('rebble.emulator', {
            treeDataProvider: emulatorTree,
            showCollapseAll:  false,
        }),
    );

    context.subscriptions.push(target);
    context.subscriptions.push(...registerCommands(context, emulator, target, project, cli));
    context.subscriptions.push(...registerDebugging(context, cli, emulator, target, project));
    context.subscriptions.push({ dispose: () => emulator.dispose() });
}

export function deactivate(): void {}
