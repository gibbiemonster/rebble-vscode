import * as vscode from 'vscode';
import { EmulatorService } from '../services/emulatorService';
import { startEmulatorCommand, stopEmulatorCommand, showEmulatorCommand, runOnEmulatorCommand, selectTargetCommand } from './emulator';
import { PlatformItem } from '../views/emulatorTreeView';
import { TargetPlatform } from '../views/targetPlatform';
import {
    newCFileCommand,
    newHeaderCommand,
    newJsFileCommand,
    renameProjectItemCommand,
    deleteProjectItemCommand,
    openProjectCommand,
    addMessageKeyCommand,
    renameMessageKeyCommand,
    removeMessageKeyCommand,
    copyMessageKeyCommand,
    addResourceCommand,
    openResourcesCommand,
    removeResourceCommand,
    openResourceFileCommand,
    copyResourceIdCommand,
} from './project';
import { ActiveProject } from '../services/activeProject';
import { PebbleCli } from '../services/pebbleCli';
import { ProjectManifest } from '../services/projectManifest';
import { newProjectCommand } from './newProject';
import { upgradeProjectCommand } from './upgradeProject';
import {
    MessageKeyItem, ProjectFileItem, ProjectFolderItem, ProjectTreeItem, ResourceItem,
} from '../views/projectTreeView';
import { t } from '../l10n';

export function registerCommands(
    context: vscode.ExtensionContext,
    emulator: EmulatorService,
    target: TargetPlatform,
    project: ActiveProject,
    cli: PebbleCli,
): vscode.Disposable[] {
    const cmd = (id: string, fn: (...args: any[]) => any) =>
        vscode.commands.registerCommand(id, fn);
    const inProject = (id: string, fn: (manifest: ProjectManifest, ...args: any[]) => any) =>
        cmd(id, (...args: any[]) => project.manifest
            ? fn(project.manifest, ...args)
            : vscode.window.showErrorMessage(t('project.error.noFolder')));

    return [
        cmd('rebble.newProject',        ()                    => newProjectCommand(context, cli)),
        cmd('rebble.upgradeProject',    ()                    => upgradeProjectCommand(cli, project)),

        cmd('rebble.startEmulator',     (item?: PlatformItem) => startEmulatorCommand(emulator, context, item?.info.platform)),
        cmd('rebble.stopEmulator',      (item?: PlatformItem) => stopEmulatorCommand(emulator, item?.info.platform)),
        cmd('rebble.showEmulator',      (item?: PlatformItem) => showEmulatorCommand(emulator, context, item?.info.platform)),
        cmd('rebble.run',               (item?: PlatformItem) => runOnEmulatorCommand(project.folder, true,  item?.info.platform)),
        cmd('rebble.debug',             (item?: PlatformItem) => runOnEmulatorCommand(project.folder, false, item?.info.platform)),
        cmd('rebble.selectTarget',      ()                    => selectTargetCommand(target)),

        inProject('rebble.project.newCFile',  (m, item?: ProjectTreeItem)                   => newCFileCommand(m, item)),
        inProject('rebble.project.newHeader', (m, item?: ProjectTreeItem)                   => newHeaderCommand(m, item)),
        inProject('rebble.project.newJsFile', (m, item?: ProjectTreeItem)                   => newJsFileCommand(m, item)),
        cmd('rebble.project.rename',     (item: ProjectFileItem | ProjectFolderItem)      => renameProjectItemCommand(item)),
        cmd('rebble.project.delete',     (item: ProjectFileItem | ProjectFolderItem)      => deleteProjectItemCommand(item)),
        inProject('rebble.project.openSettings', m => openProjectCommand(context, m)),

        inProject('rebble.project.addMessageKey',    m                        => addMessageKeyCommand(m)),
        inProject('rebble.project.renameMessageKey', (m, item: MessageKeyItem) => renameMessageKeyCommand(m, item)),
        inProject('rebble.project.removeMessageKey', (m, item: MessageKeyItem) => removeMessageKeyCommand(m, item)),
        cmd('rebble.project.copyMessageKey',         (item: MessageKeyItem)    => copyMessageKeyCommand(item)),

        inProject('rebble.project.addResource',      m                         => addResourceCommand(context, m)),
        inProject('rebble.project.openResources',    (m, arg?: string | ResourceItem) =>
            openResourcesCommand(context, m, arg instanceof ResourceItem ? arg.resource.name : arg)),
        inProject('rebble.project.removeResource',   (m, item: ResourceItem)   => removeResourceCommand(m, item)),
        inProject('rebble.project.openResourceFile', (m, item: ResourceItem)   => openResourceFileCommand(m, item)),
        cmd('rebble.project.copyResourceId',       (item: ResourceItem)      => copyResourceIdCommand(item)),
    ];
}
