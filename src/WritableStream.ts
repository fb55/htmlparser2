/*
 * NOTE: If either of these two imports produces a type error,
 * please update your @types/node dependency!
 */
import { Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { type Handler, Parser, type ParserOptions } from "./Parser.js";

/**
 * WritableStream makes the `Parser` interface available as a NodeJS stream.
 * @see Parser
 */
export class WritableStream extends Writable {
    private readonly _parser: Parser;
    private readonly _decoder = new StringDecoder();
    /** Whether nothing has been parsed yet, so the next bytes can start with a BOM. */
    private _atStart = true;

    constructor(cbs: Partial<Handler>, options?: ParserOptions) {
        super({ decodeStrings: false });
        this._parser = new Parser(cbs, options);
    }

    override _write(
        chunk: string | Buffer,
        encoding: string,
        callback: () => void,
    ): void {
        let text: string;
        if (encoding === "buffer") {
            text = this._decoder.write(chunk);
            // Unlike `TextDecoder`, `StringDecoder` keeps the BOM.
            if (this._atStart && text.startsWith("\u{FEFF}")) {
                this._atStart = false;
                text = text.slice(1);
            }
        } else {
            text = (chunk ? this._decoder.end() : "") + chunk;
        }
        if (text) this._atStart = false;
        this._parser.write(text);
        callback();
    }

    override _final(callback: () => void): void {
        this._parser.end(this._decoder.end());
        callback();
    }
}
