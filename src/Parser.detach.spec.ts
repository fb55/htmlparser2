import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

import { Parser, type ParserOptions } from "./Parser.js";

// V8 lets a slice of 13 or more characters share the string it was cut from.
// oxlint-disable-next-line vitest/require-hook -- The new V8 context needs the flag to expose its garbage collector.
setFlagsFromString("--expose-gc");
const collectGarbage = runInNewContext("gc") as () => void;

const chunks = 20;
const chunkLength = 1_000_000;

/**
 * Parses `chunks` large input chunks and keeps every attribute value and
 * processing instruction name from them.
 * @param options Parser options.
 * @param markup Builds the chunk with the given index around a large body.
 * @returns The growth of the heap after a full garbage collection.
 */
function retainedBytes(
    options: ParserOptions,
    markup: (index: number, body: string) => string,
): number {
    const kept: string[] = [];
    collectGarbage();
    const before = process.memoryUsage().heapUsed;
    for (let index = 0; index < chunks; index++) {
        new Parser(
            {
                onattribute(_name, value) {
                    kept.push(value);
                },
                onprocessinginstruction(name) {
                    kept.push(name);
                },
            },
            options,
        ).end(markup(index, "x".repeat(chunkLength)));
    }
    collectGarbage();
    expect(kept).toHaveLength(chunks);
    return process.memoryUsage().heapUsed - before;
}

function attribute(index: number, body: string): string {
    return `<a b="a value of 24 chars ${index}">${body}`;
}

function instruction(index: number, body: string): string {
    return `<?an-instruction-name-${index} ${body}?>`;
}

describe("detachStrings", () => {
    it("lets kept strings free their input chunk unless set to false", () => {
        expect(retainedBytes({}, attribute)).toBeLessThan(
            (chunks * chunkLength) / 4,
        );
        expect(
            retainedBytes({ detachStrings: false }, attribute),
        ).toBeGreaterThan((chunks * chunkLength) / 2);
    });

    it("lets kept instruction names free the instruction unless set to false", () => {
        expect(retainedBytes({ xmlMode: true }, instruction)).toBeLessThan(
            (chunks * chunkLength) / 4,
        );
        expect(
            retainedBytes({ xmlMode: true, detachStrings: false }, instruction),
        ).toBeGreaterThan((chunks * chunkLength) / 2);
    });
});
