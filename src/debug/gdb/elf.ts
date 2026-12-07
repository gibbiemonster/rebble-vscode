import * as fs from 'fs';

const SHF_ALLOC = 0x2;

export interface ElfSection {
    name: string;
    addr: number;
    size: number;
    flags: number;
}

export function readElfSections(file: string): ElfSection[] {
    const b = fs.readFileSync(file);
    if (b.readUInt32BE(0) !== 0x7f454c46) { throw new Error(`${file} is not an ELF file`); }
    if (b[4] !== 1 || b[5] !== 1)         { throw new Error(`${file} is not a 32-bit little-endian ELF`); }

    const shoff     = b.readUInt32LE(0x20);
    const shentsize = b.readUInt16LE(0x2e);
    const shnum     = b.readUInt16LE(0x30);
    const shstrndx  = b.readUInt16LE(0x32);

    const header = (i: number) => shoff + i * shentsize;
    const strtab = b.readUInt32LE(header(shstrndx) + 16);
    const name   = (offset: number) => {
        const start = strtab + offset;
        return b.toString('latin1', start, b.indexOf(0, start));
    };

    const sections: ElfSection[] = [];
    for (let i = 1; i < shnum; i++) {
        const h = header(i);
        sections.push({
            name:  name(b.readUInt32LE(h)),
            flags: b.readUInt32LE(h + 8),
            addr:  b.readUInt32LE(h + 12),
            size:  b.readUInt32LE(h + 20),
        });
    }
    return sections;
}

export function allocatedSections(file: string): ElfSection[] {
    return readElfSections(file).filter(s => s.flags & SHF_ALLOC);
}
