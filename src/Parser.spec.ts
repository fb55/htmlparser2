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

    it("should include the whole closing tag in the position", () => {
        const cases = ["</b >", "</b\n>"].flatMap((closingTag) => [
            { closingTag, xmlMode: false },
            { closingTag, xmlMode: true },
        ]);

        for (const { closingTag, xmlMode } of cases) {
            const html = `<b>x${closingTag}y<i>`;

            for (let split = 0; split <= html.length; split++) {
                const sources: string[] = [];
                const handler: Partial<Handler> = {};
                const p = new Parser(handler, { xmlMode });
                const addSource = () => {
                    sources.push(html.slice(p.startIndex, p.endIndex + 1));
                };
                handler.onopentag = addSource;
                handler.ontext = addSource;
                handler.onclosetag = (_name, isImplied) => {
                    if (!isImplied) addSource();
                };

                p.write(html.slice(0, split));
                p.write(html.slice(split));
                p.end();

                expect(sources.slice(-3)).toEqual([closingTag, "y", "<i>"]);
            }
        }
    });

    it("should ignore a closing tag left unfinished at EOF", () => {
        const onclosetag = vi.fn();

        new Parser({ onclosetag }).end("<b>x</b ");

        // The element is closed by the end of the input instead.
        expect(onclosetag.mock.calls).toEqual([["b", true]]);
    });

    it("should keep HTML-only comment endings inside XML comments", () => {
        const comments: string[] = [];
        const texts: string[] = [];

        new Parser(
            {
                oncomment(data) {
                    comments.push(data);
                },
                ontext(data) {
                    texts.push(data);
                },
            },
            { xmlMode: true },
        ).end("<!--a--!>b-->c");

        expect(comments).toStrictEqual(["a--!>b"]);
        expect(texts).toStrictEqual(["c"]);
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

    it.each([
        [['<?xml version="1.0"?>a']],
        // The slice of the instruction spans two chunks.
        [['<?xml version="1.0"', "?>a"]],
    ])(
        "should keep the trailing `?` of processing instructions in %j (#2562)",
        (chunks) => {
            const events: unknown[] = [];
            const p = new Parser(
                {
                    onprocessinginstruction(name, data) {
                        events.push([name, data, p.startIndex, p.endIndex]);
                    },
                    ontext(data) {
                        events.push([data, p.startIndex, p.endIndex]);
                    },
                },
                { xmlMode: true },
            );

            for (const chunk of chunks) p.write(chunk);
            p.end();

            expect(events).toEqual([
                ["?xml", '?xml version="1.0"?', 0, 20],
                ["a", 21, 21],
            ]);
        },
    );

    it("should not include the closing `?` in processing instruction names", () => {
        const onprocessinginstruction = vi.fn();

        new Parser({ onprocessinginstruction }, { xmlMode: true }).end(
            "<?foo?><?bar baz?><?qux??>",
        );

        expect(onprocessinginstruction.mock.calls).toEqual([
            ["?foo", "?foo?"],
            ["?bar", "?bar baz?"],
            // Only the `?` of `?>` is left out of the name.
            ["?qux?", "?qux??"],
        ]);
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

    it("should not count an ignored `</>` as part of the next node", () => {
        const html = "a</>b</><i></>&amp;</i></><!--c-->";
        const nodes: string[] = [];
        const handler: Partial<Handler> = {};
        const parser = new Parser(handler);
        const add = () => {
            nodes.push(html.slice(parser.startIndex, parser.endIndex + 1));
        };
        handler.onopentag = add;
        handler.onclosetag = add;
        handler.ontext = add;
        handler.oncomment = add;

        for (const character of html) {
            parser.write(character);
        }
        parser.end();

        expect(nodes).toEqual(["a", "b", "<i>", "&amp;", "</i>", "<!--c-->"]);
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

    it.each([
        [
            "<button><input type=checkbox>Label</button>",
            ["<button>", "<input>", "</input>", "</button>"],
        ],
        [
            "<button><select><option>A</select>Label</button>",
            [
                "<button>",
                "<select>",
                "<option>",
                "</option>",
                "</select>",
                "</button>",
            ],
        ],
        [
            "<button><textarea>A</textarea>Label</button>",
            ["<button>", "<textarea>", "</textarea>", "</button>"],
        ],
        [
            "<button><datalist><option>A</datalist>Label</button>",
            [
                "<button>",
                "<datalist>",
                "<option>",
                "</option>",
                "</datalist>",
                "</button>",
            ],
        ],
    ])("should keep form controls inside their button: %s", (html, events) => {
        expect(tagEvents(html)).toEqual(events);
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

    it.each(["col", "colgroup", "thead", "tbody", "tfoot", "tr", "td", "th"])(
        "should implicitly close <caption> when <%s> opens",
        (name) => {
            expect(tagEvents(`<table><caption>cap<${name}></table>`)).toEqual([
                "<table>",
                "<caption>",
                "</caption>",
                `<${name}>`,
                `</${name}>`,
                "</table>",
            ]);
        },
    );

    it("should implicitly close <colgroup> when <caption> opens", () => {
        expect(tagEvents("<table><colgroup><col><caption>cap</table>")).toEqual(
            [
                "<table>",
                "<colgroup>",
                "<col>",
                "</col>",
                "</colgroup>",
                "<caption>",
                "</caption>",
                "</table>",
            ],
        );
    });

    it("should implicitly close a previous <caption>", () => {
        expect(tagEvents("<table><caption>a<caption>b</table>")).toEqual([
            "<table>",
            "<caption>",
            "</caption>",
            "<caption>",
            "</caption>",
            "</table>",
        ]);
    });

    it("should close through <caption> children when table content opens", () => {
        expect(tagEvents("<table><caption><span>cap<tbody></table>")).toEqual([
            "<table>",
            "<caption>",
            "<span>",
            "</span>",
            "</caption>",
            "<tbody>",
            "</tbody>",
            "</table>",
        ]);
    });

    it("should not close an outer <caption> for a nested table", () => {
        expect(
            tagEvents(
                "<table><caption><table><caption>in<tbody></table></table>",
            ),
        ).toEqual([
            "<table>",
            "<caption>",
            "<table>",
            "<caption>",
            "</caption>",
            "<tbody>",
            "</tbody>",
            "</table>",
            "</caption>",
            "</table>",
        ]);
    });

    it.each(["svg", "math"])(
        "should keep a nested <caption> nested inside <%s>",
        (root) => {
            expect(
                tagEvents(
                    `<${root}><caption><caption>x</caption>y</caption></${root}>`,
                ),
            ).toEqual([
                `<${root}>`,
                "<caption>",
                "<caption>",
                "</caption>",
                "</caption>",
                `</${root}>`,
            ]);
        },
    );

    it.each(["td", "th"])(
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

    it("should not close a <caption> across a <template>", () => {
        expect(
            tagEvents(
                "<table><caption><template><tr><td>x</td></tr></template>tail</caption></table>",
            ),
        ).toEqual([
            "<table>",
            "<caption>",
            "<template>",
            "<tr>",
            "<td>",
            "</td>",
            "</tr>",
            "</template>",
            "</caption>",
            "</table>",
        ]);
    });

    it.each(["TABLE", "TemPlate"])(
        "should not close a <caption> across a <%s> with lowerCaseTags off",
        (name) => {
            const onclosetag = vi.fn();

            new Parser({ onclosetag }, { lowerCaseTags: false }).write(
                `<table><caption><${name}><tr>`,
            );

            expect(onclosetag).not.toHaveBeenCalled();
        },
    );

    it("should close a <caption> through SVG and the HTML in it", () => {
        expect(
            tagEvents(
                "<table><caption><svg><caption><foreignObject><b>a<td>b</table>",
            ),
        ).toEqual([
            "<table>",
            "<caption>",
            "<svg>",
            "<caption>",
            "<foreignObject>",
            "<b>",
            "</b>",
            "</foreignObject>",
            "</caption>",
            "</svg>",
            "</caption>",
            "<td>",
            "</td>",
            "</table>",
        ]);
    });

    it("should close a <caption> in a table inside SVG", () => {
        expect(
            tagEvents(
                "<svg><desc><table><caption><desc>a<tbody></table></desc></svg>",
            ),
        ).toEqual([
            "<svg>",
            "<desc>",
            "<table>",
            "<caption>",
            "<desc>",
            "</desc>",
            "</caption>",
            "<tbody>",
            "</tbody>",
            "</table>",
            "</desc>",
            "</svg>",
        ]);
    });

    it("should close a <caption> after a nested table has closed", () => {
        expect(
            tagEvents("<table><caption><table></table><b>a<tr></table>"),
        ).toEqual([
            "<table>",
            "<caption>",
            "<table>",
            "</table>",
            "<b>",
            "</b>",
            "</caption>",
            "<tr>",
            "</tr>",
            "</table>",
        ]);
    });

    it("should keep a <caption> nested in an SVG <td>", () => {
        expect(tagEvents("<svg><td><caption></svg>")).toEqual([
            "<svg>",
            "<td>",
            "<caption>",
            "</caption>",
            "</td>",
            "</svg>",
        ]);
    });

    it("should keep a <td> nested in an SVG <caption>", () => {
        expect(tagEvents("<svg><caption><td></svg>")).toEqual([
            "<svg>",
            "<caption>",
            "<td>",
            "</td>",
            "</caption>",
            "</svg>",
        ]);
    });

    it("should forget an open <caption> on reset", () => {
        const onclosetag = vi.fn();
        const parser = new Parser({ onclosetag });

        parser.write("<table><caption><b>");
        parser.reset();
        parser.write("<svg><caption><foreignObject><tr>");

        expect(onclosetag).not.toHaveBeenCalled();
    });

    it("should close a <caption> across an HTML <desc>", () => {
        expect(tagEvents("<table><caption><desc><td></table>")).toEqual([
            "<table>",
            "<caption>",
            "<desc>",
            "</desc>",
            "</caption>",
            "<td>",
            "</td>",
            "</table>",
        ]);
    });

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

    it.each([
        [
            "<table><tr><th><p>a<td>b</table>",
            "<table><tr><th><p></p></th><td></td></tr></table>",
        ],
        [
            "<table><tr><td><p>a<th>b</table>",
            "<table><tr><td><p></p></td><th></th></tr></table>",
        ],
        [
            "<table><tr><td><p>a<tr></table>",
            "<table><tr><td><p></p></td></tr><tr></tr></table>",
        ],
        [
            "<table><tbody><tr><td><p>a<tbody></table>",
            "<table><tbody><tr><td><p></p></td></tr></tbody><tbody></tbody></table>",
        ],
        // The `<p>` around a nested table stays open.
        [
            "<table><tr><td><p><object><table><tr><td><p>a<td></table></object></table>",
            "<table><tr><td><p><object><table><tr><td><p></p></td><td></td></tr></table></object></p></td></tr></table>",
        ],
        // Outside a cell, table tags leave a `<p>` alone.
        ["<div><p>a<td>b</div>", "<div><p><td></td></p></div>"],
    ])("should close a <p> only in the current cell: %s", (html, tags) => {
        expect(tagEvents(html).join("")).toBe(tags);
    });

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

    it("should keep a <button> inside <select> open (customizable select)", () => {
        expect(
            tagEvents(
                "<select><button><selectedcontent></selectedcontent></button><option>A</option></select>",
            ),
        ).toEqual([
            "<select>",
            "<button>",
            "<selectedcontent>",
            "</selectedcontent>",
            "</button>",
            "<option>",
            "</option>",
            "</select>",
        ]);
    });

    it("should still close an open <button> when another <button> starts", () => {
        expect(tagEvents("<button>A<button>B")).toEqual([
            "<button>",
            "</button>",
            "<button>",
            "</button>",
        ]);
    });

    it.each(["option", "optgroup", "datalist"])(
        "should keep a <button> inside <%s>",
        (name) => {
            expect(tagEvents(`<${name}><button>A</button></${name}>`)).toEqual([
                `<${name}>`,
                "<button>",
                "</button>",
                `</${name}>`,
            ]);
        },
    );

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

    it.each(["script", "textarea"])(
        "should wait for resume before closing <%s> when ontext pauses",
        (tag) => {
            const input = `<${tag}>x</${tag}>y`;
            for (let split = 0; split <= input.length; split++) {
                const events: string[] = [];
                const parser = new Parser({
                    ontext(data) {
                        events.push(data);
                        if (data === "x") parser.pause();
                    },
                    onclosetag(name, isImplied) {
                        events.push(`close ${name} ${isImplied}`);
                    },
                    onend() {
                        events.push("end");
                    },
                });
                parser.write(input.slice(0, split));
                parser.end(input.slice(split));
                expect(events).toStrictEqual(["x"]);
                parser.resume();
                expect(events).toStrictEqual([
                    "x",
                    `close ${tag} false`,
                    "y",
                    "end",
                ]);
            }
        },
    );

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
