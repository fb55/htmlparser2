import { describe, expect, it, vi } from "vitest";
import { Parser, Tokenizer } from "./index.js";
import type { Handler } from "./Parser.js";

const arrayIndex = /^\d+$/;

// Count indexed reads, including the moves made by shift/unshift/splice.
function countArrayReads(parser: Parser, key: string, run: () => void): number {
    const arrays = parser as unknown as Record<string, string[]>;
    let reads = 0;
    arrays[key] = new Proxy(arrays[key], {
        get(target, property, receiver) {
            if (typeof property === "string" && arrayIndex.test(property)) {
                reads++;
            }
            return Reflect.get(target, property, receiver);
        },
    });
    run();
    return reads;
}

// Record open and close tag events in the order they are emitted.
function tagEvents(html: string): string[] {
    const events: string[] = [];
    new Parser({
        onopentagname(name) {
            events.push(`<${name}>`);
        },
        onclosetag(name) {
            events.push(`</${name}>`);
        },
    }).end(html);
    return events;
}

// Record tag, text and end events in the order they are emitted.
function recordEvents(events: string[]): Partial<Handler> {
    return {
        onopentagname(name) {
            events.push(`opentagname ${name}`);
        },
        onopentag(name, attribs) {
            events.push(`opentag ${name} ${JSON.stringify(attribs)}`);
        },
        onclosetag(name, isImplied) {
            events.push(`closetag ${name} ${isImplied}`);
        },
        ontext(text) {
            events.push(`text ${text}`);
        },
        onend() {
            events.push("end");
        },
    };
}

describe("API", () => {
    it("should preserve prototype-named attributes", () => {
        const onopentag = vi.fn<Handler["onopentag"]>();
        new Parser({ onopentag }).end(
            '<div __proto__="first" __proto__="second" constructor="third"></div>',
        );

        const expected = {
            ["__proto__"]: "first",
            constructor: "third",
        };
        expect(onopentag).toHaveBeenCalledWith("div", expected, false);
        const attributes = onopentag.mock.calls[0][1];
        expect(Object.keys(attributes)).toStrictEqual([
            "__proto__",
            "constructor",
        ]);
        expect(Object.getPrototypeOf(attributes)).toBe(Object.prototype);
    });

    it("should not emit a close tag for a start tag left unfinished at EOF", () => {
        for (const html of [
            '<p title="abc',
            "<p title='abc",
            "<p title=abc",
            "<p title",
            "<p ",
        ]) {
            const events: string[] = [];
            new Parser(recordEvents(events)).end(html);
            expect(events).toStrictEqual(["opentagname p", "end"]);
        }

        // Ancestors of the unfinished tag are still closed.
        const events: string[] = [];
        new Parser(recordEvents(events)).end('<div><span title="x');
        expect(events).toStrictEqual([
            "opentagname div",
            "opentag div {}",
            "opentagname span",
            "closetag div true",
            "end",
        ]);

        // A pending void element must not suppress its parent's close.
        const voidEvents: string[] = [];
        new Parser(recordEvents(voidEvents)).end('<div><br title="x');
        expect(voidEvents).toStrictEqual([
            "opentagname div",
            "opentag div {}",
            "opentagname br",
            "closetag div true",
            "end",
        ]);
    });

    it("should emit a close tag when onopentag ends the parser", () => {
        /*
         * The tag token is complete once onopentag fires, so ending the
         * parser from the callback must still close it (and its ancestors)
         * before onend.
         */
        const events: string[] = [];
        const handler = recordEvents(events);
        const parser = new Parser({
            ...handler,
            onopentag(name, attribs, isImplied) {
                handler.onopentag?.(name, attribs, isImplied);
                if (name === "span") parser.end();
            },
        });
        parser.write("<div><span>");
        expect(events).toStrictEqual([
            "opentagname div",
            "opentag div {}",
            "opentagname span",
            "opentag span {}",
            "closetag span true",
            "closetag div true",
            "end",
        ]);
    });

    it("should close a self-closing tag only once when onopentag ends the parser", () => {
        const events: string[] = [];
        const handler = recordEvents(events);
        const parser = new Parser(
            {
                ...handler,
                onopentag(name, attribs, isImplied) {
                    handler.onopentag?.(name, attribs, isImplied);
                    parser.end();
                },
            },
            { xmlMode: true },
        );
        parser.write("<item/>");
        expect(events).toStrictEqual([
            "opentagname item",
            "opentag item {}",
            "closetag item true",
            "end",
        ]);
    });

    it("should not suppress an ancestor's close when an implied close ends the parser", () => {
        /*
         * The incoming tag has not been pushed yet while implied closes
         * fire, so a same-named ancestor is not the pending tag and must
         * still be closed by onend. The incoming tag's own events after
         * `end` predate this change.
         */
        const events: string[] = [];
        const handler = recordEvents(events);
        const parser = new Parser({
            ...handler,
            onclosetag(name, isImplied) {
                handler.onclosetag?.(name, isImplied);
                if (name === "p") parser.end();
            },
        });
        parser.write("<div><p><div>");
        expect(events).toStrictEqual([
            "opentagname div",
            "opentag div {}",
            "opentagname p",
            "opentag p {}",
            "closetag p true",
            "closetag div true",
            "end",
            "opentagname div",
            "opentag div {}",
        ]);
    });

    it("should emit a close tag when onopentagname ends the parser", () => {
        /*
         * The pending-tag suppression is for a start tag left unfinished
         * at EOF, not for one whose onopentagname callback ends the
         * parser. The end is deferred until the token completes, so the
         * close events follow onopentag instead of preceding it.
         */
        const events: string[] = [];
        const handler = recordEvents(events);
        const parser = new Parser({
            ...handler,
            onopentagname(name) {
                handler.onopentagname?.(name);
                if (name === "span") parser.end();
            },
        });
        parser.write("<div><span>");
        expect(events).toStrictEqual([
            "opentagname div",
            "opentag div {}",
            "opentagname span",
            "opentag span {}",
            "closetag span true",
            "closetag div true",
            "end",
        ]);
    });

    it("should emit a close tag when onattribute ends the parser", () => {
        /*
         * Like onopentagname, an attribute callback runs while the start
         * tag token is still being read, but the tokenizer completes the
         * token and emits onopentag after the callback returns. Ending
         * the parser from onattribute must therefore still close the
         * tag, unlike a start tag left unfinished at EOF. The end is
         * deferred until the token completes, so the close events follow
         * onopentag instead of preceding it.
         */
        const events: string[] = [];
        const handler = recordEvents(events);
        const parser = new Parser({
            ...handler,
            onattribute(name, value) {
                events.push(`attribute ${name}=${value}`);
                parser.end();
            },
        });
        parser.write("<div><span id=x>");
        expect(events).toStrictEqual([
            "opentagname div",
            "opentag div {}",
            "opentagname span",
            "attribute id=x",
            'opentag span {"id":"x"}',
            "closetag span true",
            "closetag div true",
            "end",
        ]);
    });

    it("should not close an unfinished tag when a start-tag callback ends the parser", () => {
        /*
         * Ending the parser from onattribute/onopentagname does not by
         * itself complete the start tag: without the closing `>` the
         * token never finishes, no onopentag fires, and the pending tag
         * is dropped like one left unfinished at EOF. Ancestors are
         * still closed.
         */
        const attributeEvents: string[] = [];
        const attributeHandler = recordEvents(attributeEvents);
        const attributeParser = new Parser({
            ...attributeHandler,
            onattribute(name, value) {
                attributeEvents.push(`attribute ${name}=${value}`);
                attributeParser.end();
            },
        });
        attributeParser.write('<div><span id="x"');
        expect(attributeEvents).toStrictEqual([
            "opentagname div",
            "opentag div {}",
            "opentagname span",
            "attribute id=x",
            "closetag div true",
            "end",
        ]);

        const nameEvents: string[] = [];
        const nameHandler = recordEvents(nameEvents);
        const nameParser = new Parser({
            ...nameHandler,
            onopentagname(name) {
                nameHandler.onopentagname?.(name);
                if (name === "span") nameParser.end();
            },
        });
        nameParser.write("<div><span ");
        expect(nameEvents).toStrictEqual([
            "opentagname div",
            "opentag div {}",
            "opentagname span",
            "closetag div true",
            "end",
        ]);
    });

    it("should defer the end until resume when a start-tag callback pauses", () => {
        /*
         * Pausing after end() holds the deferred end until resume. The
         * finished tokenizer does not parse the rest of the buffer on
         * resume, so the pending tag never completes and is dropped
         * whether or not a `>` was still buffered.
         */
        for (const html of ['<div><span id="x">', '<div><span id="x"']) {
            const expected = [
                "opentagname div",
                "opentag div {}",
                "opentagname span",
                "attribute id=x",
                "closetag div true",
                "end",
            ];
            const events: string[] = [];
            const handler = recordEvents(events);
            const parser = new Parser({
                ...handler,
                onattribute(name, value) {
                    events.push(`attribute ${name}=${value}`);
                    parser.end();
                    parser.pause();
                },
            });
            parser.write(html);
            expect(events).toStrictEqual(expected.slice(0, 4));
            parser.resume();
            expect(events).toStrictEqual([...expected]);
        }
    });

    it("should preserve a reset in onend after a deferred end", () => {
        /*
         * The deferred end flushes while the tokenizer is still
         * completing the old start tag. If onend resets the parser for
         * reuse, the old token must not overwrite the reset state: the
         * next document's tags must still open.
         */
        const events: string[] = [];
        const handler = recordEvents(events);
        let hasEnded = false;
        const parser = new Parser({
            ...handler,
            onopentagname(name) {
                handler.onopentagname?.(name);
                if (name === "a" && !hasEnded) parser.end();
            },
            onend() {
                handler.onend?.();
                if (!hasEnded) {
                    hasEnded = true;
                    parser.reset();
                }
            },
        });
        parser.write("<a>");
        parser.write("<a>");
        parser.end("<b>x</b>");
        expect(events).toStrictEqual([
            "opentagname a",
            "opentag a {}",
            "closetag a true",
            "end",
            "opentagname a",
            "opentag a {}",
            "opentagname b",
            "opentag b {}",
            "text x",
            "closetag b false",
            "closetag a true",
            "end",
        ]);
    });

    it("should preserve a partial tag written after a reset in onend", () => {
        /*
         * Like the reset above, but onend also writes the start of the
         * next document. Completing that partial tag afterwards must
         * open it instead of losing it to the old token's state.
         */
        const events: string[] = [];
        const handler = recordEvents(events);
        let hasEnded = false;
        const parser = new Parser({
            ...handler,
            onopentagname(name) {
                handler.onopentagname?.(name);
                if (name === "span" && !hasEnded) parser.end();
            },
            onend() {
                handler.onend?.();
                if (!hasEnded) {
                    hasEnded = true;
                    parser.reset();
                    parser.write("<b");
                }
            },
        });
        parser.write("<div><span>");
        parser.end(">x</b>");
        expect(events).toStrictEqual([
            "opentagname div",
            "opentag div {}",
            "opentagname span",
            "opentag span {}",
            "closetag span true",
            "closetag div true",
            "end",
            "opentagname b",
            "opentag b {}",
            "text x",
            "closetag b false",
            "end",
        ]);
    });

    it("should preserve a reset in onend after a deferred self-closing end", () => {
        /*
         * The self-closing completion path flushes the deferred end
         * from inside the tokenizer as well.
         */
        const events: string[] = [];
        const handler = recordEvents(events);
        let hasEnded = false;
        const parser = new Parser(
            {
                ...handler,
                onopentagname(name) {
                    handler.onopentagname?.(name);
                    if (name === "span" && !hasEnded) parser.end();
                },
                onend() {
                    handler.onend?.();
                    if (!hasEnded) {
                        hasEnded = true;
                        parser.reset();
                    }
                },
            },
            { recognizeSelfClosing: true },
        );
        parser.write("<div><span/>");
        parser.write("<a>");
        parser.end("<b>x</b>");
        expect(events).toStrictEqual([
            "opentagname div",
            "opentag div {}",
            "opentagname span",
            "opentag span {}",
            "closetag span true",
            "closetag div true",
            "end",
            "opentagname a",
            "opentag a {}",
            "opentagname b",
            "opentag b {}",
            "text x",
            "closetag b false",
            "closetag a true",
            "end",
        ]);
    });

    it("should not reopen a paragraph after a reentrant end", () => {
        /*
         * Ending the parser from onopentag (or, deferred, from
         * onopentagname) pops the paragraph at EOF. The buffered
         * `</p>` must then not be treated as unmatched and synthesize
         * a second, implied paragraph after onend.
         */
        for (const endFrom of ["onopentag", "onopentagname"] as const) {
            const events: string[] = [];
            const handler = recordEvents(events);
            const parser = new Parser({
                ...handler,
                onopentagname(name) {
                    handler.onopentagname?.(name);
                    if (endFrom === "onopentagname" && name === "p") {
                        parser.end();
                    }
                },
                onopentag(name, attribs, isImplied) {
                    handler.onopentag?.(name, attribs, isImplied);
                    if (endFrom === "onopentag" && name === "p") {
                        parser.end();
                    }
                },
                onerror(error) {
                    events.push(`error ${error.message}`);
                },
            });
            parser.write("<p></p>");
            expect(events).toStrictEqual([
                "opentagname p",
                "opentag p {}",
                "closetag p true",
                "end",
            ]);
        }

        // A buffered `</br>` must not synthesize a `br` after EOF either.
        const events: string[] = [];
        const handler = recordEvents(events);
        const parser = new Parser({
            ...handler,
            onopentag(name, attribs, isImplied) {
                handler.onopentag?.(name, attribs, isImplied);
                if (name === "div") parser.end();
            },
        });
        parser.write("<div></br>");
        expect(events).toStrictEqual([
            "opentagname div",
            "opentag div {}",
            "closetag div true",
            "end",
        ]);
    });

    it("should synthesize implicit p/br while draining paused input", () => {
        /*
         * `end()` was requested while paused, but EOF has not been
         * emitted yet: the queued input drains on `resume()` and must
         * produce the same implicit elements as without pausing.
         */
        const events: string[] = [];
        const parser = new Parser(recordEvents(events));
        parser.pause();
        parser.end("</p></br>");
        parser.resume();
        expect(events).toStrictEqual([
            "opentagname p",
            "opentag p {}",
            "closetag p false",
            "opentagname br",
            "opentag br {}",
            "closetag br false",
            "end",
        ]);
    });

    it("should not emit a synthetic br after onopentagname ends the parser", () => {
        for (const endFrom of ["onopentagname", "onopentag"] as const) {
            const events: string[] = [];
            const handler = recordEvents(events);
            const parser = new Parser({
                ...handler,
                onopentagname(name) {
                    handler.onopentagname?.(name);
                    if (endFrom === "onopentagname") parser.end();
                },
                onopentag(name, attribs, isImplied) {
                    handler.onopentag?.(name, attribs, isImplied);
                    if (endFrom === "onopentag") parser.end();
                },
                onerror(error) {
                    events.push(`error ${error.message}`);
                },
            });
            parser.write("</br>");
            expect(events).toStrictEqual(
                endFrom === "onopentagname"
                    ? ["opentagname br", "end"]
                    : ["opentagname br", "opentag br {}", "end"],
            );
        }
    });

    it("should synthesize a second br drained by pause/resume in a callback", () => {
        /*
         * Resuming inside the first synthetic br's callback drains the
         * rest of the input before that callback returns. The guard
         * against re-entering for the same token must not swallow the
         * distinct second `</br>`.
         */
        const events: string[] = [];
        const handler = recordEvents(events);
        let hasResumed = false;
        const parser = new Parser({
            ...handler,
            onopentagname(name) {
                handler.onopentagname?.(name);
                if (!hasResumed) {
                    hasResumed = true;
                    parser.pause();
                    parser.resume();
                }
            },
        });
        parser.end("</br></br>");
        expect(events).toStrictEqual([
            "opentagname br",
            "opentagname br",
            "opentag br {}",
            "closetag br false",
            "opentag br {}",
            "closetag br false",
            "end",
        ]);
    });

    it("should work without callbacks", () => {
        const cbs: Partial<Handler> = { onerror: vi.fn() };
        const p = new Parser(cbs, {
            xmlMode: true,
            lowerCaseAttributeNames: true,
        });

        p.end("<a foo><bar></a><!-- --><![CDATA[]]]><?foo?><!bar><boo/>boohay");
        p.write("foo");

        // Check for an error
        p.end();
        p.write("foo");
        expect(cbs.onerror).toHaveBeenLastCalledWith(
            new Error(".write() after done!"),
        );
        p.end();
        expect(cbs.onerror).toHaveBeenLastCalledWith(
            new Error(".end() after done!"),
        );

        // Should ignore the error if there is no callback
        delete cbs.onerror;
        p.write("foo");

        p.reset();

        // Remove method
        cbs.onopentag = vi.fn();
        p.write("<a foo");
        delete cbs.onopentag;
        p.write(">");

        // Pause/resume
        const onText = vi.fn();
        cbs.ontext = onText;
        p.pause();
        p.write("foo");
        expect(onText).not.toHaveBeenCalled();
        p.resume();
        expect(onText).toHaveBeenLastCalledWith("foo");
        p.pause();
        expect(onText).toHaveBeenCalledTimes(1);
        p.resume();
        expect(onText).toHaveBeenCalledTimes(1);
        p.pause();
        p.end("bar");
        expect(onText).toHaveBeenCalledTimes(1);
        p.resume();
        expect(onText).toHaveBeenCalledTimes(2);
        expect(onText).toHaveBeenLastCalledWith("bar");
    });

    it("should back out of numeric entities (#125)", () => {
        const onend = vi.fn();
        let text = "";
        const p = new Parser({
            ontext(data) {
                text += data;
            },
            onend,
        });

        p.end("id=770&#anchor");

        expect(onend).toHaveBeenCalledTimes(1);
        expect(text).toBe("id=770&#anchor");

        p.reset();
        text = "";

        p.end("0&#xn");

        expect(onend).toHaveBeenCalledTimes(2);
        expect(text).toBe("0&#xn");
    });

    it("should not have the start index be greater than the end index", () => {
        const onopentag = vi.fn();
        const onclosetag = vi.fn();

        const p = new Parser({
            onopentag(tag) {
                expect(p.startIndex).toBeLessThanOrEqual(p.endIndex);
                onopentag(tag, p.startIndex, p.endIndex);
            },
            onclosetag(tag) {
                expect(p.startIndex).toBeLessThanOrEqual(p.endIndex);
                onclosetag(tag, p.endIndex);
            },
        });

        p.write("<p>");

        expect(onopentag).toHaveBeenLastCalledWith("p", 0, 2);
        expect(onclosetag).not.toHaveBeenCalled();

        p.write("Foo");

        p.write("<hr>");

        expect(onopentag).toHaveBeenLastCalledWith("hr", 6, 9);
        expect(onclosetag).toHaveBeenCalledTimes(2);
        expect(onclosetag).toHaveBeenNthCalledWith(1, "p", 9);
        expect(onclosetag).toHaveBeenNthCalledWith(2, "hr", 9);
    });

    it("should preserve declaration names outside of HTML mode", () => {
        const onprocessinginstruction = vi.fn();

        new Parser(
            {
                onprocessinginstruction,
            },
            { xmlMode: true },
        ).end("<!DOCTYPEhtml>");

        expect(onprocessinginstruction).toHaveBeenCalledWith(
            "!DOCTYPEhtml",
            "!DOCTYPEhtml",
        );
    });

    it("should preserve declaration casing when lowerCaseTags is disabled", () => {
        const onprocessinginstruction = vi.fn();

        new Parser(
            {
                onprocessinginstruction,
            },
            { lowerCaseTags: false },
        ).end("<!DOCTYPEhtml>");

        expect(onprocessinginstruction).toHaveBeenCalledWith(
            "!DOCTYPE",
            "!DOCTYPEhtml",
        );
    });

    it("should update the position when a single tag is spread across multiple chunks", () => {
        let isCalled = false;
        const p = new Parser({
            onopentag() {
                isCalled = true;
                expect(p.startIndex).toBe(0);
                expect(p.endIndex).toBe(12);
            },
        });

        p.write("<div ");
        p.write("foo=bar>");

        expect(isCalled).toBe(true);
    });

    it("should have the correct position for implied opening tags", () => {
        let isCalled = false;
        const p = new Parser({
            onopentag() {
                isCalled = true;
                expect(p.startIndex).toBe(0);
                expect(p.endIndex).toBe(3);
            },
        });

        p.write("</p>");
        expect(isCalled).toBe(true);
    });

    it("should parse <__proto__> (#387)", () => {
        const p = new Parser(null);

        // Should not throw
        p.write("<__proto__>");
    });

    it("should keep an output element inside its button", () => {
        const html = "<button>Count: <output>7</output></button>";
        expect(tagEvents(html)).toEqual([
            "<button>",
            "<output>",
            "</output>",
            "</button>",
        ]);
    });

    it("should keep an output element inside its option", () => {
        const html = "<select><option>A<output>7</output><option>B</select>";
        expect(tagEvents(html)).toEqual([
            "<select>",
            "<option>",
            "<output>",
            "</output>",
            "</option>",
            "<option>",
            "</option>",
            "</select>",
        ]);
    });

    it.each(["colgroup", "tbody", "tr"])(
        "should implicitly close <colgroup> when <%s> opens",
        (name) => {
            expect(
                tagEvents(`<table><colgroup><col><${name}></table>`),
            ).toEqual([
                "<table>",
                "<colgroup>",
                "<col>",
                "</col>",
                "</colgroup>",
                `<${name}>`,
                `</${name}>`,
                "</table>",
            ]);
        },
    );

    it("should implicitly close <option> and <optgroup> when <hr> opens", () => {
        expect(
            tagEvents(
                "<select><option>A<hr><optgroup><option>B<hr><option>C</select>",
            ),
        ).toEqual([
            "<select>",
            "<option>",
            "</option>",
            "<hr>",
            "</hr>",
            "<optgroup>",
            "<option>",
            "</option>",
            "</optgroup>",
            "<hr>",
            "</hr>",
            "<option>",
            "</option>",
            "</select>",
        ]);
    });

    it("should keep <hr> inside an <option> outside a <select>", () => {
        expect(tagEvents("<select></select><datalist><option>B<hr>")).toEqual([
            "<select>",
            "</select>",
            "<datalist>",
            "<option>",
            "<hr>",
            "</hr>",
            "</option>",
            "</datalist>",
        ]);
    });

    it("should close <option> for <hr> only directly in a <select>", () => {
        expect(
            tagEvents(
                "<select><template><option>A<hr><optgroup><option>B<hr></optgroup><select><option>C<hr></select></template></select>",
            ),
        ).toEqual([
            "<select>",
            "<template>",
            "<option>",
            "<hr>",
            "</hr>",
            "</option>",
            "<optgroup>",
            "<option>",
            "<hr>",
            "</hr>",
            "</option>",
            "</optgroup>",
            "<select>",
            "<option>",
            "</option>",
            "<hr>",
            "</hr>",
            "</select>",
            "</template>",
            "</select>",
        ]);
    });

    it.each(["svg", "math"])(
        "should keep a nested <colgroup> nested inside <%s>",
        (root) => {
            expect(
                tagEvents(
                    `<${root}><colgroup><colgroup></colgroup></colgroup>`,
                ),
            ).toEqual([
                `<${root}>`,
                "<colgroup>",
                "<colgroup>",
                "</colgroup>",
                "</colgroup>",
                `</${root}>`,
            ]);
        },
    );

    it("should implicitly close table sections when another section opens", () => {
        const onopentagname = vi.fn();
        const onclosetag = vi.fn();

        // <tbody> must auto-close <tfoot>
        new Parser({ onopentagname, onclosetag }).end(
            "<table><tfoot><tr><td>F<tbody><tr><td>B</table>",
        );

        expect(onclosetag).toHaveBeenCalledWith("tfoot", true);
        const tfootClose = onclosetag.mock.calls.findIndex(
            ([name]) => name === "tfoot",
        );
        const tbodyOpen = onopentagname.mock.calls.findIndex(
            ([name]) => name === "tbody",
        );
        expect(tfootClose).toBeLessThan(tbodyOpen);
    });

    it("should close an open <p> when a block element that implies closing starts", () => {
        const onopentag = vi.fn();
        const onclosetag = vi.fn();

        new Parser({ onopentag, onclosetag }).end(
            "<p>text<hgroup>inner</hgroup>",
        );

        expect(onclosetag).toHaveBeenCalledWith("p", true);
        const pClose = onclosetag.mock.calls.findIndex(
            ([name]) => name === "p",
        );
        const hgroupOpen = onopentag.mock.calls.findIndex(
            ([name]) => name === "hgroup",
        );
        expect(pClose).toBeLessThan(hgroupOpen);
    });

    it("should close an open <p> when <listing> starts", () => {
        expect(tagEvents("<p>text<listing>inner")).toEqual([
            "<p>",
            "</p>",
            "<listing>",
            "</listing>",
        ]);
    });

    it("should close an open <p> together with the previous list item", () => {
        expect(
            tagEvents("<ul><li><p>a<li>b</ul><dl><dt><p>c<dd>d</dl>"),
        ).toEqual([
            "<ul>",
            "<li>",
            "<p>",
            "</p>",
            "</li>",
            "<li>",
            "</li>",
            "</ul>",
            "<dl>",
            "<dt>",
            "<p>",
            "</p>",
            "</dt>",
            "<dd>",
            "</dd>",
            "</dl>",
        ]);
    });

    it("should implicitly close <tbody> when <thead> opens", () => {
        const onopentagname = vi.fn();
        const onclosetag = vi.fn();

        new Parser({ onopentagname, onclosetag }).end(
            "<table><tbody><tr><td>B<thead><tr><th>H</table>",
        );

        expect(onclosetag).toHaveBeenCalledWith("tbody", true);
        const tbodyClose = onclosetag.mock.calls.findIndex(
            ([name]) => name === "tbody",
        );
        const theadOpen = onopentagname.mock.calls.findIndex(
            ([name]) => name === "thead",
        );
        expect(tbodyClose).toBeLessThan(theadOpen);
    });

    it("should implicitly close <td> when <th> opens", () => {
        const onclosetag = vi.fn();
        const onopentagname = vi.fn();

        new Parser({ onclosetag, onopentagname }).end(
            "<table><tr><td>A<th>B</tr></table>",
        );

        // <th> must auto-close <td>, making them siblings per the HTML spec
        expect(onclosetag).toHaveBeenCalledWith("td", true);
        const tdClose = onclosetag.mock.calls.findIndex(
            ([name]) => name === "td",
        );
        const thOpen = onopentagname.mock.calls.findIndex(
            ([name]) => name === "th",
        );
        expect(tdClose).toBeLessThan(thOpen);
    });

    it.each(["div", "svg", "a"])(
        "should do linear stack work for nested %s elements",
        (name) => {
            const depth = 500;
            const parser = new Parser({}, { xmlMode: name === "a" });
            const input =
                `<${name}>`.repeat(depth) + `</${name}>`.repeat(depth);
            const reads = countArrayReads(parser, "stack", () =>
                parser.end(input),
            );
            expect(reads).toBeLessThan(depth * 10);
        },
    );

    it("should do linear work on the foreign context stack", () => {
        const depth = 500;
        const parser = new Parser({});
        const reads = countArrayReads(parser, "foreignContext", () =>
            parser.end("<svg>".repeat(depth) + "</svg>".repeat(depth)),
        );
        expect(reads).toBeLessThan(depth * 10);
    });

    it.each([
        ["end tags nobody opened", "<div>", "</span>"],
        ["repeated form tags", "<div>", "<form>"],
        ["SVG-cased names in an integration point", "<div>", "<clippath>"],
    ])("should do linear stack work for %s", (_, open, next) => {
        const depth = 500;
        const parser = new Parser({});
        const prefix = next === "<clippath>" ? "<svg><foreignObject>" : "";
        const input = prefix + open.repeat(depth) + next.repeat(depth);
        const reads = countArrayReads(parser, "stack", () => parser.end(input));
        expect(reads).toBeLessThan(depth * 10);
    });

    it("should stop closing elements when reset at the end of the input", () => {
        const closed: string[] = [];
        const parser = new Parser({
            onclosetag(name) {
                closed.push(name);
                if (name === "b") parser.reset();
            },
        });
        parser.end("<a><b><c>");
        expect(closed).toStrictEqual(["c", "b"]);
    });

    it.each(["abc", "<!--ab", "&amp"])(
        "should only handle the end of %s once after pause/resume",
        (input) => {
            const events: string[] = [];
            const parser = new Parser({
                ontext(data) {
                    events.push(data);
                    parser.pause();
                },
                oncomment(data) {
                    events.push(data);
                    parser.pause();
                },
                onend() {
                    events.push("end");
                },
            });
            parser.end(input);
            parser.resume();
            const first = [...events];
            parser.resume();
            expect(events).toStrictEqual(first);
            expect(events.filter((event) => event === "end")).toHaveLength(1);
            parser.reset();
            parser.end("next");
            parser.resume();
            expect(events.slice(first.length)).toStrictEqual(["next", "end"]);
        },
    );

    it("should not parse an entity suffix again after end", () => {
        const events: string[] = [];
        const parser = new Parser({
            ontext: (data) => {
                events.push(data);
            },
            onend: () => {
                events.push("end");
            },
        });
        parser.end("&timesbar");
        expect(events).toStrictEqual(["×", "bar", "end"]);
        parser.resume();
        expect(events).toStrictEqual(["×", "bar", "end"]);
    });

    it("should deliver queued text when an open tag callback ends the parser during resume", () => {
        const texts: string[] = [];
        const parser = new Parser({
            onopentagname() {
                parser.end();
            },
            ontext(data) {
                texts.push(data);
            },
        });
        parser.pause();
        parser.write("<p");
        parser.write(">inside");
        parser.write("one");
        parser.write("two");

        expect(() => parser.resume()).not.toThrow();
        expect(texts).toStrictEqual(["inside", "one", "two"]);
    });

    it("should release buffered chunks in linear work at end of input", () => {
        const parser = new Parser({});
        const state = parser as unknown as { buffers: string[] };
        const count = 32;
        for (let index = 0; index < count; index++) parser.write("");

        let reads = 0;
        state.buffers = new Proxy(state.buffers, {
            get(target, key, receiver) {
                reads++;
                return Reflect.get(target, key, receiver);
            },
        });
        parser.end();
        expect(reads).toBeLessThanOrEqual(3 * count);
        expect(state.buffers).toHaveLength(1);
    });

    it("should release the chunks of an unfinished processing instruction at the end", () => {
        const texts: string[] = [];
        const parser = new Parser(
            {
                ontext(data) {
                    texts.push(data);
                },
            },
            { xmlMode: true },
        );
        const { buffers } = parser as unknown as Record<string, string[]>;
        parser.write("a<?xml ");
        parser.write("data");
        parser.end("more");
        expect(texts).toStrictEqual(["a"]);
        expect(buffers).toStrictEqual(["more"]);
    });

    it.each([false, true])(
        "should keep the chunks written after a reset in a trailing callback (paused: %s)",
        (paused) => {
            const names: string[] = [];
            const parser = new Parser({
                onopentagname(name) {
                    names.push(name);
                },
                oncomment() {
                    parser.reset();
                    parser.write("<a");
                    parser.write("b");
                    if (paused) {
                        parser.pause();
                        parser.end(">");
                    }
                },
            });
            parser.end("<!--note");
            if (paused) parser.resume();
            else parser.end(">");
            expect(names).toStrictEqual(["ab"]);
        },
    );

    it("should parse chunks queued after reset in a callback", () => {
        const texts: string[] = [];
        const parser = new Parser({
            ontext(text) {
                texts.push(text);
                if (text === "first") parser.reset();
                else if (text === "second") parser.pause();
            },
        });
        parser.write("first");
        parser.write("second");
        parser.write("third");
        parser.resume();
        parser.end();
        expect(texts).toStrictEqual(["first", "second", "third"]);
    });

    it("should stop closing elements after reset in onclosetag", () => {
        const closed: string[] = [];
        const parser = new Parser({
            onclosetag(name) {
                closed.push(name);
                if (name === "c") parser.reset();
            },
        });
        parser.write("<a><b><c></a>");
        expect(closed).toStrictEqual(["c"]);
    });

    it("should drop the pending tag after reset in an implied close", () => {
        const events: string[] = [];
        const handler = recordEvents(events);
        const parser = new Parser({
            ...handler,
            onclosetag(name, isImplied) {
                handler.onclosetag?.(name, isImplied);
                if (name === "li") parser.reset();
            },
        });
        parser.write("<ul><li><li>");
        expect(events.at(-1)).toBe("closetag li true");

        const fresh: string[] = [];
        new Parser(recordEvents(fresh)).end("<b>x</b>");
        events.length = 0;
        parser.end("<b>x</b>");
        expect(events).toStrictEqual(fresh);
    });

    it.each([false, true])(
        "should drop the pending tag when an implied close resets and writes (paused: %s)",
        (paused) => {
            const events: string[] = [];
            const handler = recordEvents(events);
            let resets = 0;
            const parser = new Parser({
                ...handler,
                onclosetag(name, isImplied) {
                    handler.onclosetag?.(name, isImplied);
                    if (name !== "li" || resets++ > 0) return;
                    events.length = 0;
                    parser.reset();
                    if (paused) parser.pause();
                    parser.write("<li>x");
                },
            });
            parser.write("<ul><li><li>");
            if (paused) parser.resume();
            parser.end("</li>");

            const fresh: string[] = [];
            new Parser(recordEvents(fresh)).end("<li>x</li>");
            expect(events).toStrictEqual(fresh);
        },
    );

    it("should drop the pending tag when onopentagname resets and writes", () => {
        const events: string[] = [];
        const handler = recordEvents(events);
        const parser = new Parser({
            ...handler,
            onopentagname(name) {
                handler.onopentagname?.(name);
                if (name !== "a") return;
                events.length = 0;
                parser.reset();
                parser.write('<b id="1" ');
            },
        });
        parser.write("<a>");
        parser.end(">x</b>");

        const fresh: string[] = [];
        new Parser(recordEvents(fresh)).end('<b id="1" >x</b>');
        expect(events).toStrictEqual(fresh);
    });

    it("should keep the rest of a write paused after onopentagname resets", () => {
        const events: string[] = [];
        const handler = recordEvents(events);
        let wasPaused = false;
        const parser = new Parser({
            ...handler,
            onopentagname(name) {
                handler.onopentagname?.(name);
                if (name !== "a") return;
                events.length = 0;
                parser.reset();
                parser.write("<b>x</b><i>y</i>");
            },
            onclosetag(name, isImplied) {
                handler.onclosetag?.(name, isImplied);
                if (name === "b" && !wasPaused) {
                    wasPaused = true;
                    parser.pause();
                }
            },
        });
        parser.write("<a>");
        parser.resume();
        parser.end();

        const fresh: string[] = [];
        new Parser(recordEvents(fresh)).end("<b>x</b><i>y</i>");
        expect(events).toStrictEqual(fresh);
    });

    it.each(["<b>&foo", "&timesbar"])(
        "should not repeat trailing text when an implied close calls parseComplete(%s)",
        (next) => {
            const events: string[] = [];
            const handler = recordEvents(events);
            const parser = new Parser({
                ...handler,
                onclosetag(name, isImplied) {
                    handler.onclosetag?.(name, isImplied);
                    if (name !== "li") return;
                    events.length = 0;
                    parser.parseComplete(next);
                },
            });
            parser.write("<ul><li><li>");

            const fresh: string[] = [];
            new Parser(recordEvents(fresh)).end(next);
            expect(events).toStrictEqual(fresh);
        },
    );

    it("should support custom tokenizer", () => {
        class CustomTokenizer extends Tokenizer {}

        const p = new Parser(
            {
                onparserinit(parser: Parser) {
                    // @ts-expect-error Accessing private tokenizer here
                    expect(parser.tokenizer).toBeInstanceOf(CustomTokenizer);
                },
            },
            { Tokenizer: CustomTokenizer },
        );
        p.end();
    });
});
