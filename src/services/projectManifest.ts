import * as vscode from 'vscode';
import { PackageJson } from './manifestModel';
import { t } from '../l10n';

export async function readPackageJson(uri: vscode.Uri): Promise<PackageJson> {
    const raw = await vscode.workspace.fs.readFile(uri);
    return JSON.parse(Buffer.from(raw).toString('utf8'));
}

export class ProjectManifest implements vscode.Disposable {
    private readonly _onDidChange = new vscode.EventEmitter<void>();
    readonly onDidChange = this._onDidChange.event;

    private readonly _disposables: vscode.Disposable[] = [];
    private _watcher?: vscode.FileSystemWatcher;
    private _queue: Promise<unknown> = Promise.resolve();
    private _changeTimer?: NodeJS.Timeout;

    constructor(private readonly _root: vscode.Uri) {
        this._watch();
        this._disposables.push(vscode.workspace.onDidChangeTextDocument(e => {
            if (e.document.uri.toString() === this.uri.toString()) { this._changed(); }
        }));
    }

    get root(): vscode.Uri { return this._root; }
    get uri(): vscode.Uri { return vscode.Uri.joinPath(this._root, 'package.json'); }
    get resourcesDir(): vscode.Uri { return vscode.Uri.joinPath(this._root, 'resources'); }

    async read(): Promise<PackageJson> {
        const open = vscode.workspace.textDocuments.find(d => d.uri.toString() === this.uri.toString());
        const text = open ? open.getText() : Buffer.from(await vscode.workspace.fs.readFile(this.uri)).toString('utf8');
        return parse(text);
    }

    update(mutate: (pkg: PackageJson) => void): Promise<void> {
        const run = async () => {
            const doc  = await vscode.workspace.openTextDocument(this.uri);
            const text = doc.getText();
            const pkg  = parse(text);
            mutate(pkg);

            const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? '  ';
            const next   = JSON.stringify(pkg, null, indent) + '\n';
            if (next === text) { return; }

            const edit = new vscode.WorkspaceEdit();
            edit.replace(this.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(text.length)), next);
            await vscode.workspace.applyEdit(edit);
            await doc.save();
        };
        const result = this._queue.then(run, run);
        this._queue = result.catch(() => undefined);
        return result;
    }

    dispose(): void {
        clearTimeout(this._changeTimer);
        this._watcher?.dispose();
        this._disposables.forEach(d => d.dispose());
        this._onDidChange.dispose();
    }

    private _watch(): void {
        this._watcher?.dispose();
        this._watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(this._root, 'package.json'));
        const changed = () => this._changed();
        this._watcher.onDidChange(changed);
        this._watcher.onDidCreate(changed);
        this._watcher.onDidDelete(changed);
    }

    private _changed(): void {
        clearTimeout(this._changeTimer);
        this._changeTimer = setTimeout(() => this._onDidChange.fire(), 150);
    }
}

function parse(text: string): PackageJson {
    try {
        return JSON.parse(text);
    } catch {
        throw new Error(t('project.error.manifestSyntax', 'package.json'));
    }
}
