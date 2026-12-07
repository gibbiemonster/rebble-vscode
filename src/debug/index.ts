import * as vscode from 'vscode';
import { ActiveProject } from '../services/activeProject';
import { EmulatorService } from '../services/emulatorService';
import { PebbleCli } from '../services/pebbleCli';
import { TargetPlatform } from '../views/targetPlatform';
import { DEBUG_TYPE, RebbleConfigurationProvider, RebbleDynamicConfigurationProvider } from './configProvider';
import { RebbleDebugSession } from './session';
import { RebbleTaskProvider, TASK_TYPE } from './taskProvider';

export function registerDebugging(
    context: vscode.ExtensionContext,
    cli: PebbleCli,
    emulator: EmulatorService,
    target: TargetPlatform,
    project: ActiveProject,
): vscode.Disposable[] {
    const adapterFactory: vscode.DebugAdapterDescriptorFactory = {
        createDebugAdapterDescriptor: session => new vscode.DebugAdapterInlineImplementation(
            new RebbleDebugSession({
                context,
                emulator,
                folder: session.workspaceFolder ?? project.folder,
            }),
        ),
    };

    return [
        vscode.debug.registerDebugConfigurationProvider(DEBUG_TYPE, new RebbleConfigurationProvider(target)),
        vscode.debug.registerDebugConfigurationProvider(
            DEBUG_TYPE,
            new RebbleDynamicConfigurationProvider(),
            vscode.DebugConfigurationProviderTriggerKind.Dynamic,
        ),
        vscode.debug.registerDebugAdapterDescriptorFactory(DEBUG_TYPE, adapterFactory),
        vscode.tasks.registerTaskProvider(TASK_TYPE, new RebbleTaskProvider(cli, project)),
    ];
}
