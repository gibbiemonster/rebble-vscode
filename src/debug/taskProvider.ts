import * as vscode from 'vscode';
import { ActiveProject } from '../services/activeProject';
import { PebbleCli } from '../services/pebbleCli';

export const TASK_TYPE = 'rebble';

export const BUILD_TASK       = `${TASK_TYPE}: build`;
export const DEBUG_BUILD_TASK = `${TASK_TYPE}: build (debug)`;

interface RebbleTaskDefinition extends vscode.TaskDefinition {
    task: 'build' | 'clean';
    debug?: boolean;
}

export class RebbleTaskProvider implements vscode.TaskProvider {
    constructor(private readonly cli: PebbleCli, private readonly project: ActiveProject) {}

    async provideTasks(): Promise<vscode.Task[]> {
        const folder = this.project.folder;
        if (!folder) { return []; }
        try {
            return await Promise.all([
                this._task(folder, { type: TASK_TYPE, task: 'build' }, 'build'),
                this._task(folder, { type: TASK_TYPE, task: 'build', debug: true }, 'build (debug)'),
                this._task(folder, { type: TASK_TYPE, task: 'clean' }, 'clean'),
            ]);
        } catch {
            return [];
        }
    }

    async resolveTask(task: vscode.Task): Promise<vscode.Task | undefined> {
        const definition = task.definition as RebbleTaskDefinition;
        const folder = typeof task.scope === 'object' ? task.scope : this.project.folder;
        if (!definition.task || !folder) { return undefined; }
        return this._task(folder, definition, task.name);
    }

    private async _task(folder: vscode.WorkspaceFolder, definition: RebbleTaskDefinition, name: string): Promise<vscode.Task> {
        const args = [definition.task, ...(definition.debug ? ['--debug'] : [])];
        const execution = new vscode.ProcessExecution(await this.cli.findBinary(), args, { cwd: folder.uri.fsPath });
        const task = new vscode.Task(definition, folder, name, TASK_TYPE, execution, ['$rebble-gcc']);
        if (definition.task === 'build') { task.group = vscode.TaskGroup.Build; }
        task.presentationOptions = { reveal: vscode.TaskRevealKind.Silent };
        return task;
    }
}
