import { t } from '../../l10n';
import * as cp from 'child_process';
import { EventEmitter } from 'events';

export type MiValue = string | MiTuple | MiValue[];
export interface MiTuple { [key: string]: MiValue }

export type MiRecord =
    | { kind: 'result'; token?: number; cls: string; results: MiTuple }
    | { kind: 'exec' | 'status' | 'notify'; cls: string; results: MiTuple }
    | { kind: 'console' | 'target' | 'log'; text: string };

export class MiError extends Error {
    constructor(message: string, public readonly command: string) {
        super(message);
        this.name = 'MiError';
    }
}

export function miQuote(s: string): string {
    return '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"';
}

export function parseMiLine(line: string): MiRecord | undefined {
    const m = /^(\d*)([\^*+=~@&])(.*)$/.exec(line);
    if (!m) { return undefined; }
    const [, token, prefix, rest] = m;
    const p = new MiParser(rest);

    switch (prefix) {
        case '~': return { kind: 'console', text: p.cstring() };
        case '@': return { kind: 'target',  text: p.cstring() };
        case '&': return { kind: 'log',     text: p.cstring() };
    }

    const cls     = p.word();
    const results = p.eat(',') ? p.results('') : {};
    if (prefix === '^') {
        return { kind: 'result', token: token ? Number(token) : undefined, cls, results };
    }
    const kind = prefix === '*' ? 'exec' : prefix === '+' ? 'status' : 'notify';
    return { kind, cls, results };
}

class MiParser {
    private i = 0;
    constructor(private readonly s: string) {}

    eat(ch: string): boolean {
        if (this.s[this.i] === ch) { this.i++; return true; }
        return false;
    }

    word(): string {
        const start = this.i;
        while (this.i < this.s.length && /[\w-]/.test(this.s[this.i])) { this.i++; }
        return this.s.slice(start, this.i);
    }

    results(close: string): MiTuple {
        const out: MiTuple = {};
        while (this.i < this.s.length && this.s[this.i] !== close) {
            const key = this.word();
            this.eat('=');
            out[key] = this.value();
            if (!this.eat(',')) { break; }
        }
        return out;
    }

    value(): MiValue {
        const ch = this.s[this.i];
        if (ch === '"') { return this.cstring(); }
        if (ch === '{') {
            this.i++;
            const tuple = this.results('}');
            this.eat('}');
            return tuple;
        }
        if (ch === '[') {
            this.i++;
            const list: MiValue[] = [];
            while (this.i < this.s.length && this.s[this.i] !== ']') {
                if (/[\w-]/.test(this.s[this.i])) {
                    this.word();
                    this.eat('=');
                }
                list.push(this.value());
                if (!this.eat(',')) { break; }
            }
            this.eat(']');
            return list;
        }
        return this.word();
    }

    cstring(): string {
        if (!this.eat('"')) { return this.s.slice(this.i); }
        let out = '';
        while (this.i < this.s.length) {
            const ch = this.s[this.i++];
            if (ch === '"') { break; }
            if (ch !== '\\') { out += ch; continue; }
            const esc = this.s[this.i++];
            switch (esc) {
                case 'n': out += '\n'; break;
                case 't': out += '\t'; break;
                case 'r': out += '\r'; break;
                case 'e': out += '\x1b'; break;
                default:
                    if (/[0-7]/.test(esc)) {
                        let oct = esc;
                        while (oct.length < 3 && /[0-7]/.test(this.s[this.i])) { oct += this.s[this.i++]; }
                        out += String.fromCharCode(parseInt(oct, 8));
                    } else {
                        out += esc;
                    }
            }
        }
        return out;
    }
}

interface Pending {
    command: string;
    resolve: (results: MiTuple) => void;
    reject: (err: Error) => void;
}

export class GdbMi extends EventEmitter {
    private readonly _proc: cp.ChildProcess;
    private readonly _pending = new Map<number, Pending>();
    private _token = 0;
    private _buffer = '';
    private _queue: Promise<unknown> = Promise.resolve();
    private _capture: string[] | undefined;
    private _exited = false;

    constructor(gdbPath: string, args: string[], private readonly _trace?: (line: string) => void) {
        super();
        this._proc = cp.spawn(gdbPath, ['--interpreter=mi2', '-q', '-nx', ...args]);
        this._proc.stdout!.on('data', (d: Buffer) => this._onData(d.toString()));
        this._proc.stderr!.on('data', (d: Buffer) => this.emit('output', d.toString()));
        this._proc.on('error', err => this._onExit(err.message));
        this._proc.on('exit', code => this._onExit(`gdb exited with code ${code}`));
    }

    get exited(): boolean { return this._exited; }

    send(command: string): Promise<MiTuple> {
        return this._enqueue(() => this._write(command));
    }

    console(command: string): Promise<string> {
        return this._enqueue(async () => {
            const capture: string[] = this._capture = [];
            try {
                await this._write(`-interpreter-exec console ${miQuote(command)}`);
                return capture.join('');
            } finally {
                this._capture = undefined;
            }
        });
    }

    private _enqueue<T>(run: () => Promise<T>): Promise<T> {
        const result = this._queue.then(run, run);
        this._queue = result.catch(() => undefined);
        return result;
    }

    private _write(command: string): Promise<MiTuple> {
        return new Promise((resolve, reject) => {
            if (this._exited) { reject(new MiError('gdb is not running', command)); return; }
            const token = ++this._token;
            this._pending.set(token, { command, resolve, reject });
            this._trace?.(`>> ${token}${command}`);
            this._proc.stdin!.write(`${token}${command}\n`);
        });
    }

    nextStop(timeoutMs = 10000): Promise<MiTuple> {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.off('exec', onExec);
                reject(new Error(t('debug.error.stopTimeout')));
            }, timeoutMs);
            const onExec = (cls: string, results: MiTuple) => {
                if (cls !== 'stopped') { return; }
                clearTimeout(timer);
                this.off('exec', onExec);
                resolve(results);
            };
            this.on('exec', onExec);
        });
    }

    async exit(): Promise<void> {
        if (this._exited) { return; }
        const exited = new Promise<void>(r => this._proc.once('exit', () => r()));
        this.send('-gdb-exit').catch(() => undefined);
        const timer = setTimeout(() => this._proc.kill('SIGKILL'), 2000);
        await exited;
        clearTimeout(timer);
    }

    private _onData(chunk: string): void {
        this._buffer += chunk;
        let nl: number;
        while ((nl = this._buffer.indexOf('\n')) >= 0) {
            const line = this._buffer.slice(0, nl).replace(/\r$/, '');
            this._buffer = this._buffer.slice(nl + 1);
            if (line) { this._onLine(line.trimEnd()); }
        }
    }

    private _onLine(line: string): void {
        if (line === '(gdb)') { return; }
        this._trace?.(`<< ${line}`);
        const record = parseMiLine(line);
        if (!record) { return; }

        switch (record.kind) {
            case 'result': {
                const pending = record.token !== undefined ? this._pending.get(record.token) : undefined;
                if (!pending) { return; }
                this._pending.delete(record.token!);
                if (record.cls === 'error') {
                    pending.reject(new MiError(String(record.results.msg ?? 'gdb error'), pending.command));
                } else {
                    pending.resolve(record.results);
                }
                break;
            }
            case 'exec':
            case 'notify':
                this.emit(record.kind, record.cls, record.results);
                break;
            case 'console':
            case 'log':
                if (this._capture) { this._capture.push(record.text); }
                else if (record.kind === 'console') { this.emit('output', record.text); }
                break;
            case 'target':
                this.emit('output', record.text);
                break;
        }
    }

    private _onExit(reason: string): void {
        if (this._exited) { return; }
        this._exited = true;
        for (const p of this._pending.values()) { p.reject(new MiError(reason, p.command)); }
        this._pending.clear();
        this.emit('exit', reason);
    }
}
