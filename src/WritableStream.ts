/*
 * NOTE: If either of these two imports produces a type error,
 * please update your @types/node dependency!
 */
// oxlint-disable-next-line import/no-nodejs-modules, no-restricted-imports -- This stream is for Node.js.
import { Writable } from "node:stream";
// oxlint-disable-next-line import/no-nodejs-modules, no-restricted-imports -- This stream is for Node.js.
import { StringDecoder } from "node:string_decoder";

import { type Handler, Parser, type ParserOptions } from "./Parser.js";

/**
 * WritableStream makes the `Parser` interface available as a NodeJS stream.
 * @see Parser
 */
export class WritableStream extends Writable {
    private readonly _parser: Parser;
    private readonly _decoder = new StringDecoder();

    constructor(cbs: Partial<Handler>, options?: ParserOptions) {
        super({ decodeStrings: false });
        this._parser = new Parser(cbs, options);
    }

    override _write(
        chunk: string | Buffer,
        encoding: string,
        callback: () => void,
    ): void {
        if (encoding === "buffer") {
            this._parser.write(this._decoder.write(chunk));
        } else {
            // oxlint-disable-next-line typescript/restrict-plus-operands, typescript/strict-boolean-expressions -- Here, the chunk is a string, which can be empty.
            this._parser.write((chunk ? this._decoder.end() : "") + chunk);
        }
        callback();
    }

    override _final(callback: () => void): void {
        this._parser.end(this._decoder.end());
        callback();
    }
}
