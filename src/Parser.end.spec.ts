import { describe, expect, it } from "vitest";
import { Parser, Tokenizer } from "./index.js";
import type { Handler } from "./Parser.js";

describe("end() from a callback", () => {
    it.each(["<p>x</p>y", "<script>x</script>y", "<title>a&amp;b</title>c"])(
        "should parse the rest of %s before onend when a callback calls end()",
        (input) => {
            const callbacks = ["onopentag", "ontext", "onclosetag"] as const;
            const record = (
                mode: "write" | "pause" | "queue",
                endIn?: (typeof callbacks)[number],
            ) => {
                const events: string[] = [];
                let shouldPause = mode === "pause";
                let shouldEnd = endIn !== undefined;
                const handler: Partial<Handler> = {
                    onend: () => events.push("end"),
                };
                const parser = new Parser(handler);
                for (const name of callbacks) {
                    handler[name] = (data: string) => {
                        events.push(`${name} ${data}`);
                        if (shouldPause && name === "ontext") {
                            shouldPause = false;
                            parser.pause();
                        }
                        if (shouldEnd && name === endIn) {
                            shouldEnd = false;
                            parser.end();
                        }
                    };
                }
                if (mode === "queue") {
                    parser.pause();
                    parser.write(input.slice(0, 3));
                    parser.write(input.slice(3));
                } else {
                    parser.write(input);
                }
                if (mode === "pause" || mode === "queue") parser.resume();
                if (!endIn) parser.end();
                return events;
            };

            for (const mode of ["write", "pause", "queue"] as const) {
                const expected = record(mode);
                for (const endIn of callbacks) {
                    expect(
                        record(mode, endIn),
                        `${mode} ${endIn}`,
                    ).toStrictEqual(expected);
                }
            }
        },
    );

    it.each([false, true])(
        "should end the document after a callback threw (paused: %s)",
        (paused) => {
            const events: string[] = [];
            let shouldThrow = true;
            const parser = new Parser({
                ontext() {
                    if (!shouldThrow) return;
                    shouldThrow = false;
                    throw new Error("thrown");
                },
                onend() {
                    events.push("end");
                },
            });
            if (paused) {
                parser.pause();
                parser.write("<p>x");
                parser.write("</p>y");
                expect(() => parser.resume()).toThrow("thrown");
            } else {
                expect(() => parser.write("<p>x</p>y")).toThrow("thrown");
            }
            parser.end();
            expect(events).toStrictEqual(["end"]);
        },
    );

    it("should finish an end() from a callback on resume() when a later callback throws", () => {
        const events: string[] = [];
        let shouldThrow = true;
        const parser = new Parser({
            onopentag: () => parser.end(),
            ontext(text) {
                if (shouldThrow) {
                    shouldThrow = false;
                    throw new Error("thrown");
                }
                if (text === "y") events.push(text);
            },
            onclosetag: (name) => events.push(`/${name}`),
            onend: () => events.push("end"),
        });
        expect(() => parser.write("<p>x</p>y")).toThrow("thrown");
        expect(events).toStrictEqual([]);
        parser.resume();
        expect(events).toStrictEqual(["/p", "y", "end"]);
    });

    it("should call onend last when end() comes during a resume() from a callback", () => {
        const events: string[] = [];
        let shouldResume = true;
        const parser = new Parser({
            onopentagname() {
                if (!shouldResume) return;
                shouldResume = false;
                parser.pause();
                parser.resume();
            },
            onopentag(name) {
                events.push(name);
                if (name === "i") parser.end();
            },
            ontext: (text) => events.push(text),
            onend() {
                events.push("end");
            },
        });
        parser.write("<p>x</p><i>w");
        expect(events).toContain("w");
        expect(events.filter((event) => event === "end")).toHaveLength(1);
        expect(events.at(-1)).toBe("end");
    });

    it("should send the chunks still queued after a nested resume() before onend", () => {
        const events: string[] = [];
        let calls = 0;
        const parser = new Parser({
            ontext(text) {
                calls++;
                if (calls === 1) {
                    parser.pause();
                    parser.resume();
                } else if (calls === 2) {
                    parser.end();
                    parser.pause();
                } else {
                    events.push(text);
                }
            },
            onend() {
                events.push("end");
            },
        });
        parser.pause();
        for (const chunk of ["a", "b", "c"]) parser.write(chunk);
        parser.resume();
        expect(events).toStrictEqual([]);
        parser.resume();
        expect(events).toStrictEqual(["c", "end"]);
    });

    it("should call a custom tokenizer's end() once without arguments when a callback ends the parser", () => {
        const calls: unknown[][] = [];
        class CustomTokenizer extends Tokenizer {
            override end(...given: []): void {
                calls.push(given);
                super.end();
            }
        }
        const parser = new Parser(
            { onopentag: () => parser.end() },
            { Tokenizer: CustomTokenizer },
        );
        parser.write("<p>x");
        expect(calls).toStrictEqual([[]]);
    });

    it("should not end the next document early after an end() from a callback and a reset", () => {
        const events: string[] = [];
        const parser = new Parser({
            onopentag(name) {
                if (name !== "a") return;
                parser.end();
                parser.pause();
            },
            ontext: (text) => events.push(text),
            onend: () => events.push("end"),
        });
        parser.write("<a>old");
        parser.reset();
        parser.write("<b>new");
        parser.end(" tail");
        expect(events).toStrictEqual(["new", " tail", "end"]);
    });
});
