import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import { Readable } from "node:stream";
import { finished, pipeline } from "node:stream/promises";

import { describe, expect, it, vi } from "vitest";

import { getEventCollector } from "./__fixtures__/testHelper.js";
import type { Handler, ParserOptions } from "./Parser.js";
import { WritableStream } from "./WritableStream.js";

describe(WritableStream, () => {
    const error = new Error("Rejected element");

    it.each([
        ["an error", error, error],
        ["null", null, expect.objectContaining({ cause: null })],
    ])(
        "should fail the write when a handler throws %s",
        async (_, thrown, expected) => {
            const callback = vi.fn<(error?: Error | null) => void>();
            const stream = new WritableStream({
                onopentag() {
                    // oxlint-disable-next-line typescript/only-throw-error -- A handler can throw anything.
                    throw thrown;
                },
            });
            const completion = finished(stream);

            expect(() => stream.write("<div>", callback)).not.toThrow();
            await expect(completion).rejects.toStrictEqual(expected);

            expect(callback).toHaveBeenCalledExactlyOnceWith(expected);
            expect(stream.closed).toBe(true);
        },
    );

    it("should reject a pipeline with the error that a handler throws", async () => {
        const stream = new WritableStream({
            onopentag() {
                throw error;
            },
        });

        const source = Readable.from([Buffer.from("<div>")]);

        await expect(pipeline(source, stream)).rejects.toBe(error);
    });

    it("should flush incomplete bytes before a string chunk", () => {
        const ontext = vi.fn<Handler["ontext"]>();
        const stream = new WritableStream({ ontext });
        stream.write(Buffer.from([0xe2, 0x82]));
        stream.write("text");
        stream.end(Buffer.from([0xac]));
        expect(ontext.mock.calls.map(([text]) => text).join("")).toBe("�text�");
    });

    it("should decode fragmented unicode characters", () => {
        const ontext = vi.fn<Handler["ontext"]>();
        const stream = new WritableStream({ ontext });

        stream.write(Buffer.from([0xe2, 0x82]));
        stream.write(Buffer.from([0xac]));
        stream.write("");
        stream.end();

        expect(ontext).toHaveBeenCalledWith("€");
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
        handler = getEventCollector((error, events) => {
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

    await expect(singlePassPromise).resolves.toStrictEqual(events);
}
