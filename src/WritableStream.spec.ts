import { createReadStream } from "node:fs";
import * as fs from "node:fs/promises";
import { finished } from "node:stream/promises";
import { describe, expect, it, vi } from "vitest";
import * as helper from "./__fixtures__/testHelper.js";
import type { Handler, Parser, ParserOptions } from "./Parser.js";
import { WritableStream } from "./WritableStream.js";

describe("WritableStream", () => {
    it("should flush incomplete bytes before a string chunk", () => {
        const ontext = vi.fn();
        const stream = new WritableStream({ ontext });
        stream.write(Buffer.from([0xe2, 0x82]));
        stream.write("text");
        stream.end(Buffer.from([0xac]));
        expect(ontext.mock.calls.map(([text]) => text).join("")).toBe("�text�");
    });

    it("should decode fragmented unicode characters", () => {
        const ontext = vi.fn();
        const stream = new WritableStream({ ontext });

        stream.write(Buffer.from([0xe2, 0x82]));
        stream.write(Buffer.from([0xac]));
        stream.write("");
        stream.end();

        expect(ontext).toHaveBeenCalledWith("€");
    });

    it("should drop a BOM at the start of the bytes", () => {
        const bytes = Buffer.from("\u{FEFF}\u{FEFF}a\u{FEFF}");

        for (let split = 0; split <= bytes.length; split++) {
            const ontext = vi.fn();
            const stream = new WritableStream({ ontext });
            stream.write(bytes.subarray(0, split));
            stream.end(bytes.subarray(split));
            // Only the first one is a BOM, the others are content.
            expect(ontext.mock.calls.map(([text]) => text).join("")).toBe(
                "\u{FEFF}a\u{FEFF}",
            );
        }
    });

    it("should count positions from after the BOM", () => {
        const positions: unknown[] = [];
        let parser: Parser | undefined;
        const stream = new WritableStream({
            onparserinit(instance) {
                parser = instance;
            },
            onopentag() {
                positions.push([parser?.startIndex, parser?.endIndex]);
            },
        });
        stream.end(Buffer.from("\u{FEFF}<a><b>"));
        expect(positions).toEqual([
            [0, 2],
            [3, 5],
        ]);
    });

    it("should preserve a BOM when strings precede the first bytes", () => {
        const ontext = vi.fn();
        const stream = new WritableStream({ ontext });
        stream.write("x");
        stream.end(Buffer.from("\u{FEFF}a"));
        expect(ontext.mock.calls.map(([text]) => text).join("")).toBe(
            "x\u{FEFF}a",
        );
    });

    it("Basic html", () => testStream("Basic.html"));
    it("Attributes", () => testStream("Attributes.html"));
    it("SVG", () => testStream("Svg.html"));
    it("RSS feed", () => testStream("RSS_Example.xml", { xmlMode: true }));
    it("Atom feed", () => testStream("Atom_Example.xml", { xmlMode: true }));
    it("RDF feed", () => testStream("RDF_Example.xml", { xmlMode: true }));
});

function getPromiseEventCollector(): [
    handler: Partial<Handler>,
    promise: Promise<unknown>,
] {
    let handler: Partial<Handler> | undefined;
    const promise = new Promise<unknown>((resolve, reject) => {
        handler = helper.getEventCollector((error, events) => {
            if (error) {
                reject(error);
            } else {
                resolve(events);
            }
        });
    });

    if (!handler) {
        throw new Error("Failed to initialize event handler");
    }

    return [handler, promise];
}

async function testStream(
    file: string,
    options?: ParserOptions,
): Promise<void> {
    const filePath = new URL(`__fixtures__/Documents/${file}`, import.meta.url);

    const [streamHandler, eventsPromise] = getPromiseEventCollector();

    const fsStream = createReadStream(filePath).pipe(
        new WritableStream(streamHandler, options),
    );

    await finished(fsStream);

    const events = await eventsPromise;

    expect(events).toMatchSnapshot();

    const [singlePassHandler, singlePassPromise] = getPromiseEventCollector();

    const singlePassStream = new WritableStream(singlePassHandler, options).end(
        await fs.readFile(filePath),
    );

    await finished(singlePassStream);

    expect(await singlePassPromise).toStrictEqual(events);
}
