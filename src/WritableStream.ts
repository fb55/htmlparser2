/*
 * NOTE: If either of these two imports produces a type error,
 * please update your @types/node dependency!
 */
import { Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";

import { type Handler, Parser, type ParserOptions } from "./Parser.js";

// Error.isError also recognizes errors from other realms on newer Node versions.
function isError(value: unknown): value is Error {
    const ctor = Error as ErrorConstructor & {
        isError?(input: unknown): input is Error;
    };
    return ctor.isError?.(value) ?? value instanceof Error;
}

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
                isError(error)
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
