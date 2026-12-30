import { describe, expect, it } from "vitest";

import { Parser } from "./index.js";

// Records what the handler gets, and calls `react` after each event.
function setUp(react: (event: string) => void): {
    events: string[];
    parser: Parser;
} {
    const events: string[] = [];
    function record(event: string): void {
        events.push(event);
        react(event);
    }
    const parser = new Parser({
        onopentagname: (name) => record(`<${name}`),
        onopentag: () => record(">"),
        ontext: record,
        onclosetag: (name) => record(`</${name}>`),
        onend: () => record("[end]"),
    });
    return { events, parser };
}

describe("end() from a callback", () => {
    it("should parse the rest of the input before onend", () => {
        const { events, parser } = setUp((event) => {
            if (event === "</script>") parser.end();
        });
        parser.write("<script>x</script>y");
        expect(events.join("")).toBe("<script>x</script>y[end]");
    });

    it.each([
        [">", "<div></div>[end]"],
        ["</p>", "<div><p></p></div>[end]"],
    ])("should still end the document after %s threw", (thrower, expected) => {
        const { events, parser } = setUp((event) => {
            if (event === thrower) throw new Error("thrown");
        });
        parser.pause();
        for (const chunk of ["<div><p><div>x", "<b>y"]) parser.write(chunk);
        expect(() => parser.resume()).toThrow("thrown");
        parser.end();
        expect(events.join("")).toBe(expected);
    });

    it.each([
        ["x", "<p>xx</p>y[end]"],
        ["<p", "<p<p>x</p>y[end]"],
    ])("should end on resume() after %s threw", (thrower, expected) => {
        const { events, parser } = setUp((event) => {
            if (event === ">") parser.end();
            // The event comes again after the error.
            if (event === thrower && events.at(-2) !== thrower) {
                throw new Error("thrown");
            }
        });
        expect(() => parser.write("<p>x</p>y")).toThrow("thrown");
        parser.resume();
        expect(events.join("")).toBe(expected);
    });

    it.each<[string, (parser: Parser) => void, string]>([
        [
            "end() and resume()",
            (parser) => {
                parser.end();
                parser.resume();
            },
            "<p>|x</p>y[end]",
        ],
        [
            "pause(), write() and resume()",
            (parser) => {
                parser.pause();
                parser.write("z");
                parser.resume();
            },
            "<p>|x</p>yz",
        ],
        ["end(chunk)", (parser) => parser.end("z"), "<p>|x</p>yz[end]"],
    ])("should report each event once after %s", (_, react, expected) => {
        const { events, parser } = setUp((event) => {
            if (event !== ">") return;
            react(parser);
            events.push("|");
        });
        parser.write("<p>x</p>y");
        expect(events.join("")).toBe(expected);
    });

    it("should keep the queued chunks for resume() after end() and pause()", () => {
        const { events, parser } = setUp((event) => {
            if (event !== "a") return;
            parser.end();
            parser.pause();
        });
        parser.pause();
        for (const chunk of ["a", "b"]) parser.write(chunk);
        parser.resume();
        expect(events).toStrictEqual(["a"]);
        parser.resume();
        expect(events).toStrictEqual(["a", "b", "[end]"]);
    });
});
