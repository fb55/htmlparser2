import { describe, expect, it, vi } from "vitest";

import { Parser, Tokenizer } from "./index.js";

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

    it("should still end the document after a callback threw", () => {
        const { events, parser } = setUp((event) => {
            if (event === ">") throw new Error("thrown");
        });
        parser.pause();
        for (const chunk of ["<p>", "x"]) parser.write(chunk);
        expect(() => parser.resume()).toThrow("thrown");
        parser.end();
        expect(events.at(-1)).toBe("[end]");
    });

    it("should end on resume() when a later callback throws", () => {
        const { events, parser } = setUp((event) => {
            if (event === ">") parser.end();
            // The text comes again after the error.
            if (event === "x" && events.at(-2) !== "x") {
                throw new Error("thrown");
            }
        });
        expect(() => parser.write("<p>x</p>y")).toThrow("thrown");
        parser.resume();
        expect(events.join("")).toBe("<p>xx</p>y[end]");
    });

    it.each<[string, (parser: Parser) => void, string]>([
        [
            "end() and resume()",
            (parser) => {
                parser.end();
                parser.resume();
            },
            "<p>x</p>y[end]",
        ],
        [
            "pause(), write() and resume()",
            (parser) => {
                parser.pause();
                parser.write("z");
                parser.resume();
            },
            "<p>x</p>yz",
        ],
        ["end(chunk)", (parser) => parser.end("z"), "<p>x</p>yz[end]"],
    ])("should report each event once after %s", (_, react, expected) => {
        const { events, parser } = setUp((event) => {
            if (event === ">") react(parser);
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

    it("should call the tokenizer's end() once, without arguments", () => {
        const end = vi.spyOn(Tokenizer.prototype, "end");
        const { parser } = setUp((event) => {
            if (event === ">") parser.end();
        });
        parser.write("<p>x");
        expect(end.mock.calls).toStrictEqual([[]]);
        end.mockRestore();
    });

    it("should not end the next document early after a reset", () => {
        const { events, parser } = setUp((event) => {
            if (event !== ">") return;
            parser.end();
            parser.pause();
        });
        parser.write("<a>old");
        parser.reset();
        events.length = 0;
        parser.write("new");
        parser.end("tail");
        expect(events).toStrictEqual(["new", "tail", "[end]"]);
    });
});
