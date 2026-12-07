import * as cp from 'child_process';
import { access, constants as fsConstants } from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { getSdkPersistDir } from '../utils';
import { t } from '../l10n';

export class PebbleCliError extends Error {
    constructor(message: string, public readonly exitCode?: number) {
        super(message);
        this.name = 'PebbleCliError';
    }
}

export class PebbleCliNotFoundError extends PebbleCliError {
    constructor() {
        super(t('pebbleTool.notFound', 'rebble.pebbleToolPath'));
        this.name = 'PebbleCliNotFoundError';
    }
}

export interface RunResult {
    stdout: string;
    stderr: string;
    exitCode: number;
}

export class PebbleCli {
    private _binaryPath: string | undefined;

    async findBinary(): Promise<string> {
        if (this._binaryPath) {
            return this._binaryPath;
        }

        const configured = vscode.workspace.getConfiguration('rebble').get<string>('pebbleToolPath');
        if (configured) {
            this._binaryPath = configured;
            return configured;
        }

        const fromPath = await this._which('pebble');
        if (fromPath) {
            this._binaryPath = fromPath;
            return fromPath;
        }

        const home = process.env.HOME ?? process.env.USERPROFILE ?? '';
        const candidates = [
            path.join(home, '.local', 'bin', 'pebble'),
            path.join(getSdkPersistDir(), 'bin', 'pebble'),
            path.join(home, '.pebble-sdk', 'bin', 'pebble'),
            '/usr/local/bin/pebble',
            '/opt/homebrew/bin/pebble',
        ];
        for (const candidate of candidates) {
            if (await this._isExecutable(candidate)) {
                this._binaryPath = candidate;
                return candidate;
            }
        }

        throw new PebbleCliNotFoundError();
    }

    clearCache(): void {
        this._binaryPath = undefined;
    }

    async run(args: string[], cwd?: string): Promise<RunResult> {
        const bin = await this.findBinary();
        return new Promise<RunResult>((resolve, reject) => {
            const proc = cp.spawn(bin, args, {
                cwd: cwd ?? this._workspaceRoot(),
                env: process.env,
                shell: false,
            });
            proc.stdin.end();

            let stdout = '';
            let stderr = '';
            proc.stdout.on('data', (d: Buffer) => { stdout += d.toString(); });
            proc.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });

            proc.on('error', (err) => reject(new PebbleCliError(t('pebbleTool.spawnFailed', err.message))));
            proc.on('close', (code) => {
                const exitCode = code ?? 1;
                if (exitCode !== 0) {
                    reject(new PebbleCliError(`${t('pebbleTool.exited', `pebble ${args[0]}`, exitCode)}\n${stderr}`, exitCode));
                } else {
                    resolve({ stdout, stderr, exitCode });
                }
            });
        });
    }

    async spawn(args: string[], cwd?: string): Promise<cp.ChildProcess> {
        const bin = await this.findBinary();
        return cp.spawn(bin, args, {
            cwd: cwd ?? this._workspaceRoot(),
            env: process.env,
            shell: false,
        });
    }

    private _workspaceRoot(): string | undefined {
        return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    }

    private _which(name: string): Promise<string | undefined> {
        return new Promise((resolve) => {
            const cmd = process.platform === 'win32' ? 'where' : 'which';
            cp.exec(`${cmd} ${name}`, (err, stdout) => {
                resolve(err ? undefined : stdout.trim().split('\n')[0]);
            });
        });
    }

    private async _isExecutable(filePath: string): Promise<boolean> {
        return access(filePath, fsConstants.X_OK).then(() => true, () => false);
    }
}

export const pebbleCli = new PebbleCli();
