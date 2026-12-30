import { createReadStream } from "node:fs";
import * as fs from "node:fs/promises";
import { Readable } from "node:stream";
import { finished, pipeline } from "node:stream/promises";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import * as helper from "./__fixtures__/testHelper.js";
import type { Handler, ParserOptions } from "./Parser.js";
import { WritableStream } from "./WritableStream.js";

describe("WritableStream", () => {
    it.each(["<div>", Buffer.from("<div>")])(
        "should report handler errors through the stream for %j",
        async (chunk) => {
            const error = new Error("Rejected element");
            const onend = vi.fn();
            const onerror = vi.fn();
            const callback = vi.fn();
            const stream = new WritableStream({
                onopentag() {
                    throw error;
                },
                onend,
            });
            stream.on("error", onerror);
            const completion = finished(stream);

            expect(() => stream.write(chunk, callback)).not.toThrow();
            await expect(completion).rejects.toBe(error);

            expect(callback).toHaveBeenCalledExactlyOnceWith(error);
            expect(onerror).toHaveBeenCalledExactlyOnceWith(error);
            expect(onend).not.toHaveBeenCalled();
            expect(stream.destroyed).toBe(true);
        },
    );

    it("should reject a pipeline when a handler throws", async () => {
        const error = new Error("Rejected element");
        const source = Readable.from(["<div>", "<span>"]);
        const onopentag = vi.fn(() => {
            throw error;
        });
        const stream = new WritableStream({ onopentag });

        await expect(pipeline(source, stream)).rejects.toBe(error);

        expect(onopentag).toHaveBeenCalledTimes(1);
        expect(source.destroyed).toBe(true);
        expect(stream.destroyed).toBe(true);
    });

    it("should preserve errors from another realm", async () => {
        const error = runInNewContext("new Error('Rejected element')") as Error;
        const stream = new WritableStream({
            onopentag() {
                throw error;
            },
        });

        await expect(pipeline(Readable.from(["<div>"]), stream)).rejects.toBe(
            error,
        );
    });

    it.each([null, undefined, false, 0, ""])(
        "should reject a pipeline when a handler throws %j",
        async (value) => {
            const source = Readable.from(["<div>"]);
            const stream = new WritableStream({
                onopentag() {
                    throw value;
                },
            });

            await expect(pipeline(source, stream)).rejects.toMatchObject({
                name: "Error",
                cause: value,
            });
            expect(stream.destroyed).toBe(true);
        },
    );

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
