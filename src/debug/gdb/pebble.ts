import { t } from '../../l10n';
import * as fs from 'fs';
import { allocatedSections } from './elf';
import { GdbMi, MiError } from './mi';

export interface PebbleAttachOptions {
    gdbPort: number;
    architecture: string;
    appElf: string;
    workerElf?: string;
}

export function addSymbolFileCommand(elf: string, loadAddress: number): string {
    const sections = allocatedSections(elf);
    const text = sections.find(s => s.name === '.text');
    if (!text) { throw new Error(`${elf} has no .text section`); }

    const hex = (offset: number) => '0x' + (loadAddress + offset).toString(16);
    const others = sections
        .filter(s => s !== text)
        .map(s => ` -s ${s.name} ${hex(s.addr)}`)
        .join('');
    return `add-symbol-file "${elf}" ${hex(text.addr)}${others}`;
}

export async function attachToPebble(gdb: GdbMi, opts: PebbleAttachOptions): Promise<void> {
    await gdb.send('-gdb-set confirm off');
    await gdb.send('-gdb-set pagination off');
    await gdb.send('-gdb-set mi-async on');
    await gdb.send(`-gdb-set architecture ${opts.architecture}`);

    const connected = gdb.nextStop();
    await gdb.send(`-target-select remote localhost:${opts.gdbPort}`);
    await connected;

    const appBase = await readLoadAddress(gdb, 'g_app_load_address');
    if (!appBase) { throw new Error(t('debug.error.noRunningApp')); }
    await gdb.console(addSymbolFileCommand(opts.appElf, appBase));

    if (opts.workerElf && fs.existsSync(opts.workerElf)) {
        const workerBase = await readLoadAddress(gdb, 'g_worker_load_address');
        if (workerBase) { await gdb.console(addSymbolFileCommand(opts.workerElf, workerBase)); }
    }
}

async function readLoadAddress(gdb: GdbMi, symbol: string, attempts = 20): Promise<number> {
    for (let attempt = 1; ; attempt++) {
        try {
            const result = await gdb.send(`-data-evaluate-expression "*(void**)&${symbol}"`);
            const match = /0x[0-9a-f]+/i.exec(String(result.value));
            return match ? parseInt(match[0], 16) : 0;
        } catch (err) {
            if (!(err instanceof MiError) || !/Cannot access memory/.test(err.message) || attempt >= attempts) { throw err; }
        }
        await gdb.send('-exec-continue');
        await new Promise(r => setTimeout(r, 20 + attempt * 10));
        const stopped = gdb.nextStop();
        await gdb.send('-exec-interrupt');
        await stopped;
    }
}
