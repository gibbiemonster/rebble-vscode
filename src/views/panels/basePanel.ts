import * as vscode from 'vscode';

export abstract class BasePanel<Inbound, Outbound> implements vscode.Disposable {
    protected readonly panel: vscode.WebviewPanel;
    private readonly _disposables: vscode.Disposable[] = [];
    private _disposed = false;

    protected constructor(
        viewType: string,
        title: string,
        column: vscode.ViewColumn,
        protected readonly extensionUri: vscode.Uri,
        extraResourceRoots: vscode.Uri[] = [],
    ) {
        this.panel = vscode.window.createWebviewPanel(viewType, title, column, {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [extensionUri, ...extraResourceRoots],
        });
        this.panel.webview.onDidReceiveMessage(msg => this._dispatch(msg), undefined, this._disposables);
        this.panel.onDidDispose(() => this.dispose(), undefined, this._disposables);
    }

    reveal(): void {
        this.panel.reveal();
    }

    protected track(disposable: vscode.Disposable): void {
        this._disposables.push(disposable);
    }

    protected post(msg: Inbound): void {
        this.panel.webview.postMessage(msg);
    }

    protected abstract onMessage(msg: Outbound): void | Promise<void>;

    private async _dispatch(msg: Outbound): Promise<void> {
        try {
            await this.onMessage(msg);
        } catch (err) {
            vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
        }
    }

    dispose(): void {
        if (this._disposed) { return; }
        this._disposed = true;
        this.panel.dispose();
        this._disposables.forEach(d => d.dispose());
        this._disposables.length = 0;
    }
}
