/*
 * NOTE: If either of these two imports produces a type error,
 * please update your @types/node dependency!
 */
import { Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { types } from "node:util";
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
        callback: (error?: Error | null) => void,
    ): void {
        try {
            if (encoding === "buffer") {
                this._parser.write(this._decoder.write(chunk));
            } else {
                this._parser.write((chunk ? this._decoder.end() : "") + chunk);
            }
        } catch (error) {
            callback(
                types.isNativeError(error)
                    ? error
                    : new Error("Parser handler threw a non-Error value", {
                          cause: error,
                      }),
            );
            return;
        }
        callback();
    }

    override _final(callback: () => void): void {
        this._parser.end(this._decoder.end());
        callback();
    }
}
