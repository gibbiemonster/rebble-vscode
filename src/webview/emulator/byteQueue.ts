export class ByteQueue {
    private _buf  = new Uint8Array(512 * 1024);
    private _head = 0;
    private _tail = 0;

    get size(): number {
        return this._tail - this._head;
    }

    has(n: number): boolean {
        return this.size >= n;
    }

    push(chunk: Uint8Array): void {
        if (this._tail + chunk.length > this._buf.length) {
            this._makeRoom(chunk.length);
        }
        this._buf.set(chunk, this._tail);
        this._tail += chunk.length;
    }

    u8(offset: number): number {
        return this._buf[this._head + offset];
    }

    u16(offset: number): number {
        const i = this._head + offset;
        return (this._buf[i] << 8) | this._buf[i + 1];
    }

    i32(offset: number): number {
        const i = this._head + offset;
        return (this._buf[i] << 24) | (this._buf[i + 1] << 16) | (this._buf[i + 2] << 8) | this._buf[i + 3];
    }

    u32(offset: number): number {
        return this.i32(offset) >>> 0;
    }

    take(n: number): Uint8Array {
        const view = this._buf.subarray(this._head, this._head + n);
        this.skip(n);
        return view;
    }

    skip(n: number): void {
        this._head += n;
        if (this._head === this._tail) {
            this._head = this._tail = 0;
        }
    }

    private _makeRoom(incoming: number): void {
        const size = this.size;
        if (size + incoming > this._buf.length) {
            const grown = new Uint8Array(Math.max(this._buf.length * 2, size + incoming));
            grown.set(this._buf.subarray(this._head, this._tail));
            this._buf = grown;
        } else {
            this._buf.copyWithin(0, this._head, this._tail);
        }
        this._head = 0;
        this._tail = size;
    }
}
