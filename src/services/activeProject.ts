import * as vscode from 'vscode';
import { ProjectManifest, readPackageJson } from './projectManifest';

const PROJECT_KEY = 'rebble.isPebbleProject';
const LEGACY_KEY  = 'rebble.hasLegacyProject';

type FolderStatus = 'project' | 'legacy' | 'other' | 'unreadable';

export class ActiveProject implements vscode.Disposable {
    private readonly _onDidChange = new vscode.EventEmitter<void>();
    readonly onDidChange = this._onDidChange.event;

    private _folder?: vscode.WorkspaceFolder;
    private _legacyFolder?: vscode.WorkspaceFolder;
    private _manifest?: ProjectManifest;
    private _watchers: vscode.Disposable[] = [];
    private readonly _disposables: vscode.Disposable[] = [];
    private _checks = 0;
    private _checkTimer?: NodeJS.Timeout;

    static async create(): Promise<ActiveProject> {
        const project = new ActiveProject();
        await project._check();
        return project;
    }

    private constructor() {
        this._watchFolders();
        this._disposables.push(vscode.workspace.onDidChangeWorkspaceFolders(() => {
            this._watchFolders();
            this._scheduleCheck();
        }));
    }

    get folder(): vscode.WorkspaceFolder | undefined { return this._folder; }
    get manifest(): ProjectManifest | undefined { return this._manifest; }
    get legacyFolder(): vscode.WorkspaceFolder | undefined { return this._legacyFolder; }

    refresh(): Promise<void> {
        clearTimeout(this._checkTimer);
        return this._check();
    }

    dispose(): void {
        clearTimeout(this._checkTimer);
        this._watchers.forEach(w => w.dispose());
        this._disposables.forEach(d => d.dispose());
        this._manifest?.dispose();
        this._onDidChange.dispose();
    }

    private _watchFolders(): void {
        this._watchers.forEach(w => w.dispose());
        this._watchers = (vscode.workspace.workspaceFolders ?? []).map(folder => {
            const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, '{package.json,appinfo.json}'));
            const check = () => this._scheduleCheck();
            watcher.onDidCreate(check);
            watcher.onDidChange(check);
            watcher.onDidDelete(check);
            return watcher;
        });
    }

    private _scheduleCheck(): void {
        clearTimeout(this._checkTimer);
        this._checkTimer = setTimeout(() => void this._check(), 300);
    }

    private async _check(): Promise<void> {
        const check = ++this._checks;
        let found: vscode.WorkspaceFolder | undefined;
        let legacy: vscode.WorkspaceFolder | undefined;
        for (const folder of vscode.workspace.workspaceFolders ?? []) {
            const status = await folderStatus(folder.uri);
            if (status === 'project' || (status === 'unreadable' && sameFolder(folder, this._folder))) {
                found = folder;
                break;
            }
            if (status === 'legacy') { legacy ??= folder; }
        }
        if (found) { legacy = undefined; }
        if (check !== this._checks) { return; }

        await Promise.all([
            vscode.commands.executeCommand('setContext', PROJECT_KEY, found !== undefined),
            vscode.commands.executeCommand('setContext', LEGACY_KEY, legacy !== undefined),
        ]);
        const projectChanged = !sameFolder(found, this._folder);
        if (!projectChanged && sameFolder(legacy, this._legacyFolder)) { return; }

        this._legacyFolder = legacy;
        if (projectChanged) {
            this._folder = found;
            this._manifest?.dispose();
            this._manifest = found && new ProjectManifest(found.uri);
        }
        this._onDidChange.fire();
    }
}

function sameFolder(a?: vscode.WorkspaceFolder, b?: vscode.WorkspaceFolder): boolean {
    return a?.uri.toString() === b?.uri.toString();
}

async function folderStatus(dir: vscode.Uri): Promise<FolderStatus> {
    try {
        const pkg = await readPackageJson(vscode.Uri.joinPath(dir, 'package.json'));
        if (pkg.pebble && typeof pkg.pebble === 'object') { return 'project'; }
    } catch (err) {
        if (err instanceof SyntaxError) { return 'unreadable'; }
    }
    const appinfo = await vscode.workspace.fs.stat(vscode.Uri.joinPath(dir, 'appinfo.json')).then(() => true, () => false);
    return appinfo ? 'legacy' : 'other';
}
