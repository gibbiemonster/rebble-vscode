import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import {
    DebugSession, Handles, InitializedEvent, OutputEvent, Scope, Source, StackFrame, StoppedEvent, TerminatedEvent, Thread,
} from '@vscode/debugadapter';
import { DebugProtocol } from '@vscode/debugprotocol';

import { EmulatorService } from '../services/emulatorService';
import { readPackageJson } from '../services/projectManifest';
import { gdbArchitecture } from '../services/qemuCli';
import { EmulatorInfo, Platform } from '../types';
import { getSdkPersistDir, getSdkVersion } from '../utils';
import { EmulatorPanel } from '../views/panels/emulatorPanel';
import { GdbMi, MiTuple, miQuote } from './gdb/mi';
import { attachToPebble } from './gdb/pebble';
import { DEBUG_BUILD_TASK } from './taskProvider';
import { t } from '../l10n';

interface LaunchArgs extends DebugProtocol.LaunchRequestArguments {
    platform: Platform;
    logs?: boolean;
}

export interface SessionDeps {
    context: vscode.ExtensionContext;
    emulator: EmulatorService;
    folder?: vscode.WorkspaceFolder;
}

type VariableContainer =
    | { kind: 'locals'; frame: number; children: Map<string, string> }
    | { kind: 'varobj'; varobj: string; children: Map<string, string> };

const THREAD_ID    = 1;
const MAX_FRAMES   = 64;
const MAX_CHILDREN = 100;
const CRASH_FILTER = 'app_crashed';

export class RebbleDebugSession extends DebugSession {
    private static readonly _active = new Map<Platform, RebbleDebugSession>();

    private _platform?: Platform;
    private _gdb?: GdbMi;
    private _logs?: vscode.Disposable;
    private _ready   = false;
    private _running = false;
    private _internalStop?: () => void;
    private _exclusive: Promise<unknown> = Promise.resolve();
    private _unwatchEmulator?: () => void;

    private _endedBy?: string;
    private _teardown?: Promise<void>;

    private _configured!: () => void;
    private readonly _configuredPromise = new Promise<void>(r => this._configured = r);

    private readonly _containers = new Handles<VariableContainer>();
    private _varobjs: string[] = [];
    private readonly _lineBreakpoints = new Map<string, string[]>();
    private _functionBreakpoints: string[] = [];
    private _crashBreakpoint?: string;

    constructor(private readonly deps: SessionDeps) {
        super();
        this.setDebuggerLinesStartAt1(true);
        this.setDebuggerColumnsStartAt1(true);
    }


    protected initializeRequest(response: DebugProtocol.InitializeResponse): void {
        response.body = {
            supportsConfigurationDoneRequest: true,
            supportsFunctionBreakpoints:      true,
            supportsConditionalBreakpoints:   true,
            supportsEvaluateForHovers:        true,
            supportsSetVariable:              true,
            exceptionBreakpointFilters: [{
                filter:      CRASH_FILTER,
                label:       t('debug.crashFilter.label'),
                description: t('debug.crashFilter.description'),
                default:     true,
            }],
        };
        this.sendResponse(response);
    }

    protected async launchRequest(response: DebugProtocol.LaunchResponse, args: LaunchArgs): Promise<void> {
        const { context, emulator } = this.deps;
        const platform = this._platform = args.platform;
        const cwd = this.deps.folder?.uri.fsPath;
        if (!cwd) {
            this._fail(response, t('debug.error.noFolder'));
            return;
        }

        await RebbleDebugSession._active.get(platform)?._supersede();
        RebbleDebugSession._active.set(platform, this);

        try {
            await vscode.window.withProgress(
                { location: vscode.ProgressLocation.Notification, title: t('debug.progress.title', platform) },
                async progress => {
                    EmulatorPanel.createOrShow(context, emulator, platform);
                    if (!emulator.isRunning(platform)) {
                        progress.report({ message: t('debug.progress.startingEmulator') });
                        await emulator.start(platform);
                    }
                    this._watchEmulator(platform);

                    if (args.logs !== false) {
                        this._logs = emulator.streamLogs(platform, line => this._output(`${line}\n`, 'stdout'));
                    }
                    progress.report({ message: t('debug.progress.installing') });
                    await this._install(platform, cwd);
                    if (this._teardown) { return; }

                    if (!args.noDebug) {
                        progress.report({ message: t('debug.progress.attaching') });
                        await this._attach(platform, cwd);
                    }
                },
            );
        } catch (err) {
            this._endedBy ??= 'launch failed';
            await this._shutdown(false);
            this._fail(response, errorMessage(err));
            return;
        }

        this.sendEvent(new InitializedEvent());
        await this._configuredPromise;
        if (this._gdb && !this._teardown) {
            await this._gdb.send('-exec-continue').catch(err => this._output(`${errorMessage(err)}\n`, 'stderr'));
        }
        this.sendResponse(response);
    }

    protected configurationDoneRequest(response: DebugProtocol.ConfigurationDoneResponse): void {
        this._configured();
        this.sendResponse(response);
    }

    protected async disconnectRequest(
        response: DebugProtocol.DisconnectResponse,
        args: DebugProtocol.DisconnectArguments,
    ): Promise<void> {
        const stopEmulator = !args.restart && this._endedBy === undefined
            && vscode.workspace.getConfiguration('rebble').get<boolean>('stopEmulatorOnSessionEnd', true);
        await this._shutdown(stopEmulator);
        this.sendResponse(response);
    }

    private async _supersede(): Promise<void> {
        this._endedBy ??= 'superseded';
        this._output(`${t('debug.ended.superseded')}\n`, 'console');
        await this._shutdown(false);
        this.sendEvent(new TerminatedEvent());
    }

    private _end(reason: string): void {
        if (this._endedBy !== undefined || this._teardown) { return; }
        this._endedBy = reason;
        this._output(`${reason}\n`, 'console');
        this.sendEvent(new TerminatedEvent());
    }

    private _shutdown(stopEmulator: boolean): Promise<void> {
        return this._teardown ??= (async () => {
            const { emulator } = this.deps;
            const platform = this._platform;
            this._unwatchEmulator?.();
            this._configured();

            const gdb = this._gdb;
            this._gdb = undefined;
            if (gdb && !gdb.exited) {
                try {
                    if (this._running) { await this._interrupt(gdb, 2000); }
                    await gdb.send('-break-delete');
                    await gdb.send('-target-detach');
                } catch {}
                await gdb.exit();
            }

            this._logs?.dispose();
            this._logs = undefined;

            if (platform && RebbleDebugSession._active.get(platform) === this) {
                RebbleDebugSession._active.delete(platform);
            }
            if (stopEmulator && platform && emulator.isRunning(platform)) {
                await emulator.stop(platform);
            }
        })();
    }

    private _watchEmulator(platform: Platform): void {
        const { emulator } = this.deps;
        const onState = (info: EmulatorInfo) => {
            if (info.platform === platform && info.state === 'stopped') { this._end(t('debug.ended.emulatorStopped', platform)); }
        };
        emulator.on('stateChange', onState);
        this._unwatchEmulator = () => emulator.off('stateChange', onState);
    }


    private async _install(platform: Platform, cwd: string): Promise<void> {
        const pbw = findAppBundle(cwd);
        this._output(`${t('debug.install.installing', path.relative(cwd, pbw))}\n`, 'console');
        await this.deps.emulator.installApp(platform, pbw);
        this._output(`${t('debug.install.done')}\n`, 'console');
    }


    private async _attach(platform: Platform, cwd: string): Promise<void> {
        const pkg = await readPackageJson(vscode.Uri.file(path.join(cwd, 'package.json'))).catch(() => undefined);
        const projectType = pkg?.pebble?.projectType ?? 'native';
        if (projectType !== 'native') {
            this._output(`${t('debug.attach.notNative', projectType)}\n`, 'console');
            return;
        }

        const gdbPort = this.deps.emulator.getInfo(platform).gdbPort;
        if (!gdbPort) { throw new Error(t('debug.error.noGdbPort', platform)); }

        const sdkVersion  = await getSdkVersion();
        const sdkDir      = path.join(getSdkPersistDir(), 'SDKs', 'current');
        const firmwareElf = path.join(sdkDir, 'sdk-core', 'pebble', platform, 'qemu', `${platform}_sdk_debug.elf`);
        const buildDir    = path.join(cwd, 'build', platform);
        const appElf      = path.join(buildDir, 'pebble-app.elf');
        if (!fs.existsSync(firmwareElf)) { throw new Error(t('debug.error.noDebugSymbols', sdkVersion, platform)); }
        if (!fs.existsSync(appElf))      { throw new Error(t('debug.error.noAppElf', appElf)); }
        if (!fs.existsSync(path.join(cwd, 'build', '.pebble_debug'))) {
            this._output(`${t('debug.attach.notDebugBuild', DEBUG_BUILD_TASK)}\n`, 'console');
        }

        const bundledGdb = path.join(sdkDir, 'toolchain', 'arm-none-eabi', 'bin', 'arm-none-eabi-gdb');
        const gdb = new GdbMi(fs.existsSync(bundledGdb) ? bundledGdb : 'arm-none-eabi-gdb', [firmwareElf]);
        this._gdb = gdb;
        gdb.on('exec', (cls: string, results: MiTuple) => this._onExec(cls, results));
        gdb.on('notify', (cls: string) => {
            if (cls === 'thread-group-exited' && this._gdb === gdb) { this._end(t('debug.ended.connectionClosed')); }
        });
        gdb.on('exit', (reason: string) => {
            if (this._gdb === gdb) { this._end(t('debug.ended.gdbExited', reason)); }
        });

        await attachToPebble(gdb, {
            gdbPort,
            architecture: gdbArchitecture(platform, sdkVersion),
            appElf,
            workerElf: path.join(buildDir, 'pebble-worker.elf'),
        });
        this._ready = true;
    }

    private _onExec(cls: string, results: MiTuple): void {
        if (cls === 'running') { this._running = true; return; }
        if (cls !== 'stopped') { return; }
        this._running = false;

        if (this._internalStop) {
            const resolve = this._internalStop;
            this._internalStop = undefined;
            resolve();
            return;
        }
        if (!this._ready) { return; }

        this._clearVariables();
        const reason = String(results.reason ?? '');
        if (reason.startsWith('exited')) { this._end(t('debug.ended.programExited')); return; }
        this.sendEvent(this._stoppedEvent(reason, results));
    }

    private _stoppedEvent(reason: string, results: MiTuple): StoppedEvent {
        switch (reason) {
            case 'breakpoint-hit':
                return results.bkptno === this._crashBreakpoint
                    ? new StoppedEvent('exception', THREAD_ID, t('debug.stopped.crashed'))
                    : new StoppedEvent('breakpoint', THREAD_ID);
            case 'end-stepping-range':
            case 'function-finished':
            case 'location-reached':
                return new StoppedEvent('step', THREAD_ID);
            case 'signal-received':
                return results['signal-name'] === 'SIGINT'
                    ? new StoppedEvent('pause', THREAD_ID)
                    : new StoppedEvent('exception', THREAD_ID, String(results['signal-meaning'] ?? results['signal-name']));
            default:
                return new StoppedEvent('pause', THREAD_ID);
        }
    }

    private _interrupt(gdb: GdbMi, timeoutMs = 5000): Promise<void> {
        const stopped = new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(t('debug.error.pauseTimeout'))), timeoutMs);
            this._internalStop = () => { clearTimeout(timer); resolve(); };
        });
        return gdb.send('-exec-interrupt').then(() => stopped);
    }

    private _whileStopped<T>(gdb: GdbMi, fn: () => Promise<T>): Promise<T> {
        const run = async () => {
            if (!this._running) { return fn(); }
            await this._interrupt(gdb);
            try {
                return await fn();
            } finally {
                await gdb.send('-exec-continue').catch(() => undefined);
            }
        };
        const result = this._exclusive.then(run, run);
        this._exclusive = result.catch(() => undefined);
        return result;
    }


    protected async setBreakPointsRequest(
        response: DebugProtocol.SetBreakpointsResponse,
        args: DebugProtocol.SetBreakpointsArguments,
    ): Promise<void> {
        const requested = args.breakpoints ?? [];
        const file = args.source.path;
        const gdb  = this._gdb;
        if (!gdb || !file) {
            response.body = { breakpoints: requested.map(bp => ({ verified: false, line: bp.line })) };
            this.sendResponse(response);
            return;
        }

        const location = this._sourceLocation(file);
        response.body = {
            breakpoints: await this._whileStopped(gdb, async () => {
                await this._deleteBreakpoints(gdb, this._lineBreakpoints.get(file) ?? []);
                const ids: string[] = [];
                const breakpoints: DebugProtocol.Breakpoint[] = [];
                for (const bp of requested) {
                    const { id, breakpoint } = await this._insertBreakpoint(gdb, `${location}:${bp.line}`, bp.condition);
                    if (id) { ids.push(id); }
                    breakpoints.push({ ...breakpoint, line: breakpoint.line ?? bp.line });
                }
                this._lineBreakpoints.set(file, ids);
                return breakpoints;
            }),
        };
        this.sendResponse(response);
    }

    protected async setFunctionBreakPointsRequest(
        response: DebugProtocol.SetFunctionBreakpointsResponse,
        args: DebugProtocol.SetFunctionBreakpointsArguments,
    ): Promise<void> {
        const gdb = this._gdb;
        if (!gdb) {
            response.body = { breakpoints: args.breakpoints.map(() => ({ verified: false })) };
            this.sendResponse(response);
            return;
        }
        response.body = {
            breakpoints: await this._whileStopped(gdb, async () => {
                await this._deleteBreakpoints(gdb, this._functionBreakpoints);
                this._functionBreakpoints = [];
                const breakpoints: DebugProtocol.Breakpoint[] = [];
                for (const bp of args.breakpoints) {
                    const { id, breakpoint } = await this._insertBreakpoint(gdb, bp.name, bp.condition);
                    if (id) { this._functionBreakpoints.push(id); }
                    breakpoints.push(breakpoint);
                }
                return breakpoints;
            }),
        };
        this.sendResponse(response);
    }

    protected async setExceptionBreakPointsRequest(
        response: DebugProtocol.SetExceptionBreakpointsResponse,
        args: DebugProtocol.SetExceptionBreakpointsArguments,
    ): Promise<void> {
        const gdb = this._gdb;
        const wanted = args.filters.includes(CRASH_FILTER);
        if (gdb && wanted !== (this._crashBreakpoint !== undefined)) {
            await this._whileStopped(gdb, async () => {
                if (this._crashBreakpoint) {
                    await this._deleteBreakpoints(gdb, [this._crashBreakpoint]);
                    this._crashBreakpoint = undefined;
                } else {
                    this._crashBreakpoint = (await this._insertBreakpoint(gdb, 'app_crashed')).id;
                }
            });
        }
        this.sendResponse(response);
    }

    private _sourceLocation(file: string): string {
        const cwd = this.deps.folder?.uri.fsPath;
        const relative = cwd ? path.relative(cwd, file) : '';
        return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : file;
    }

    private async _insertBreakpoint(
        gdb: GdbMi,
        location: string,
        condition?: string,
    ): Promise<{ id?: string; breakpoint: DebugProtocol.Breakpoint }> {
        try {
            const cond = condition ? `-c ${miQuote(condition)} ` : '';
            const { bkpt } = await gdb.send(`-break-insert -f ${cond}${miQuote(location)}`) as { bkpt: MiTuple };
            const pending = bkpt.addr === '<PENDING>';
            return {
                id: String(bkpt.number),
                breakpoint: {
                    id:       Number(bkpt.number),
                    verified: !pending,
                    line:     bkpt.line ? Number(bkpt.line) : undefined,
                    message:  pending ? t('debug.breakpoint.pending') : undefined,
                },
            };
        } catch (err) {
            return { breakpoint: { verified: false, message: errorMessage(err) } };
        }
    }

    private async _deleteBreakpoints(gdb: GdbMi, ids: string[]): Promise<void> {
        if (ids.length) { await gdb.send(`-break-delete ${ids.join(' ')}`).catch(() => undefined); }
    }


    protected threadsRequest(response: DebugProtocol.ThreadsResponse): void {
        response.body = { threads: this._gdb ? [new Thread(THREAD_ID, this._platform ?? 'Pebble')] : [] };
        this.sendResponse(response);
    }

    protected continueRequest(response: DebugProtocol.ContinueResponse): Promise<void> {
        response.body = { allThreadsContinued: true };
        return this._exec(response, '-exec-continue');
    }

    protected nextRequest(response: DebugProtocol.NextResponse): Promise<void> {
        return this._exec(response, '-exec-next');
    }

    protected stepInRequest(response: DebugProtocol.StepInResponse): Promise<void> {
        return this._exec(response, '-exec-step');
    }

    protected stepOutRequest(response: DebugProtocol.StepOutResponse): Promise<void> {
        return this._exec(response, '-exec-finish');
    }

    protected pauseRequest(response: DebugProtocol.PauseResponse): Promise<void> {
        return this._exec(response, '-exec-interrupt');
    }

    private async _exec(response: DebugProtocol.Response, command: string): Promise<void> {
        try {
            await this._requireGdb().send(command);
            this.sendResponse(response);
        } catch (err) {
            this._fail(response, errorMessage(err));
        }
    }


    protected async stackTraceRequest(
        response: DebugProtocol.StackTraceResponse,
        args: DebugProtocol.StackTraceArguments,
    ): Promise<void> {
        try {
            const gdb    = this._requireGdb();
            const start  = args.startFrame ?? 0;
            const levels = args.levels || MAX_FRAMES;
            const { depth } = await gdb.send(`-stack-info-depth --thread ${THREAD_ID} ${MAX_FRAMES}`);
            const { stack } = await gdb.send(`-stack-list-frames --thread ${THREAD_ID} ${start} ${start + levels - 1}`);
            response.body = {
                stackFrames: (stack as MiTuple[]).map(f => this._stackFrame(f)),
                totalFrames: Number(depth),
            };
            this.sendResponse(response);
        } catch (err) {
            this._fail(response, errorMessage(err));
        }
    }

    private _stackFrame(f: MiTuple): DebugProtocol.StackFrame {
        const fullname = typeof f.fullname === 'string' ? f.fullname : undefined;
        const source   = fullname && fs.existsSync(fullname) ? new Source(path.basename(fullname), fullname) : undefined;
        const name     = f.func && f.func !== '??' ? String(f.func) : String(f.addr);
        const frame: DebugProtocol.StackFrame = new StackFrame(Number(f.level) + 1, name, source, source ? Number(f.line) : 0);
        frame.instructionPointerReference = String(f.addr);
        if (!source) { frame.presentationHint = 'subtle'; }
        return frame;
    }

    protected scopesRequest(response: DebugProtocol.ScopesResponse, args: DebugProtocol.ScopesArguments): void {
        const locals = this._containers.create({ kind: 'locals', frame: args.frameId - 1, children: new Map() });
        response.body = { scopes: [new Scope(t('debug.scope.locals'), locals, false)] };
        this.sendResponse(response);
    }

    protected async variablesRequest(
        response: DebugProtocol.VariablesResponse,
        args: DebugProtocol.VariablesArguments,
    ): Promise<void> {
        const container = this._containers.get(args.variablesReference);
        const gdb = this._gdb;
        if (!container || !gdb) {
            response.body = { variables: [] };
            this.sendResponse(response);
            return;
        }

        const variables: DebugProtocol.Variable[] = [];
        try {
            if (container.kind === 'locals') {
                const result = await gdb.send(`-stack-list-variables --thread ${THREAD_ID} --frame ${container.frame} --no-values`);
                for (const v of result.variables as MiTuple[]) {
                    const name = String(v.name);
                    try {
                        variables.push(await this._createVariable(gdb, name, container.frame, container));
                    } catch (err) {
                        variables.push({ name, value: `<${errorMessage(err)}>`, variablesReference: 0 });
                    }
                }
            } else {
                const result = await gdb.send(`-var-list-children --all-values ${container.varobj} 0 ${MAX_CHILDREN}`);
                for (const child of (result.children ?? []) as MiTuple[]) {
                    const name = String(child.exp);
                    container.children.set(name, String(child.name));
                    variables.push({
                        name,
                        value: String(child.value ?? ''),
                        type:  child.type !== undefined ? String(child.type) : undefined,
                        variablesReference: this._childReference(String(child.name), child.numchild),
                    });
                }
            }
            response.body = { variables };
            this.sendResponse(response);
        } catch (err) {
            this._fail(response, errorMessage(err));
        }
    }

    protected async setVariableRequest(
        response: DebugProtocol.SetVariableResponse,
        args: DebugProtocol.SetVariableArguments,
    ): Promise<void> {
        const varobj = this._containers.get(args.variablesReference)?.children.get(args.name);
        try {
            if (!varobj) { throw new Error(t('debug.error.readOnlyVariable', args.name)); }
            const result = await this._requireGdb().send(`-var-assign ${varobj} ${miQuote(args.value)}`);
            response.body = { value: String(result.value) };
            this.sendResponse(response);
        } catch (err) {
            this._fail(response, errorMessage(err));
        }
    }

    protected async evaluateRequest(
        response: DebugProtocol.EvaluateResponse,
        args: DebugProtocol.EvaluateArguments,
    ): Promise<void> {
        try {
            const gdb = this._requireGdb();
            const command = args.context === 'repl' ? /^-exec\s+(.*)$/s.exec(args.expression)?.[1] : undefined;
            if (command !== undefined) {
                response.body = { result: (await gdb.console(command)).trimEnd(), variablesReference: 0 };
            } else {
                const frame = args.frameId ? args.frameId - 1 : 0;
                const holder: VariableContainer = { kind: 'locals', frame, children: new Map() };
                const v = await this._createVariable(gdb, args.expression, frame, holder);
                response.body = { result: v.value, type: v.type, variablesReference: v.variablesReference };
            }
            this.sendResponse(response);
        } catch (err) {
            this._fail(response, errorMessage(err));
        }
    }

    private async _createVariable(
        gdb: GdbMi,
        expression: string,
        frame: number,
        container: VariableContainer,
    ): Promise<DebugProtocol.Variable> {
        const v = await gdb.send(`-var-create --thread ${THREAD_ID} --frame ${frame} - * ${miQuote(expression)}`);
        const varobj = String(v.name);
        this._varobjs.push(varobj);
        container.children.set(expression, varobj);
        return {
            name:               expression,
            value:              String(v.value ?? ''),
            type:               v.type !== undefined ? String(v.type) : undefined,
            evaluateName:       expression,
            variablesReference: this._childReference(varobj, v.numchild),
        };
    }

    private _childReference(varobj: string, numchild: unknown): number {
        return Number(numchild ?? 0) > 0
            ? this._containers.create({ kind: 'varobj', varobj, children: new Map() })
            : 0;
    }

    private _clearVariables(): void {
        const gdb = this._gdb;
        const varobjs = this._varobjs;
        this._varobjs = [];
        this._containers.reset();
        for (const v of varobjs) { gdb?.send(`-var-delete ${v}`).catch(() => undefined); }
    }


    private _requireGdb(): GdbMi {
        if (!this._gdb) { throw new Error(t('debug.error.notAttached')); }
        return this._gdb;
    }

    private _output(text: string, category: 'console' | 'stdout' | 'stderr'): void {
        this.sendEvent(new OutputEvent(text, category));
    }

    private _fail(response: DebugProtocol.Response, message: string): void {
        this.sendErrorResponse(response, { id: 1, format: message, showUser: true });
    }
}

function findAppBundle(cwd: string): string {
    const buildDir = path.join(cwd, 'build');
    const debug    = fs.existsSync(path.join(buildDir, '.pebble_debug'));
    const bundles  = fs.existsSync(buildDir) ? fs.readdirSync(buildDir).filter(f => f.endsWith('.pbw')) : [];
    const name     = path.basename(cwd);
    const pick = (debug ? [`${name}_debug.pbw`] : []).concat(`${name}.pbw`).find(f => bundles.includes(f))
        ?? bundles.find(f => f.endsWith('_debug.pbw') === debug)
        ?? bundles[0];
    if (!pick) { throw new Error(t('debug.error.noAppBundle')); }
    return path.join(buildDir, pick);
}

function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}
