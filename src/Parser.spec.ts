import { describe, expect, it, vi } from "vitest";

import { Parser, Tokenizer } from "./index.js";
import type { Handler } from "./Parser.js";

const arrayIndex = /^\d+$/u;

// Count indexed reads, including the moves made by shift/unshift/splice.
function countArrayReads(parser: Parser, key: string, run: () => void): number {
    const arrays = parser as unknown as Record<string, string[]>;
    let reads = 0;
    arrays[key] = new Proxy(arrays[key], {
        get(target, property, receiver) {
            if (typeof property === "string" && arrayIndex.test(property)) {
                reads++;
            }
            return Reflect.get(target, property, receiver) as unknown;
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
        const onattribute = vi.fn<Handler["onattribute"]>();
        const onopentag = vi.fn<Handler["onopentag"]>();
        new Parser({ onattribute, onopentag }).end(
            '<div __proto__="first" __proto__="second" constructor="third" class="a" class="b"></div>',
        );

        expect(onattribute.mock.calls.map(([, value]) => value)).toStrictEqual([
            "first",
            "second",
            "third",
            "a",
            "b",
        ]);

        // Of repeated attributes, the first one counts.
        const expected = {
            ["__proto__"]: "first",
            constructor: "third",
            class: "a",
        };
        expect(onopentag).toHaveBeenCalledWith("div", expected, false);
        const attributes = onopentag.mock.calls[0][1];
        expect(Object.keys(attributes)).toStrictEqual([
            "__proto__",
            "constructor",
            "class",
        ]);
        expect(Object.getPrototypeOf(attributes)).toBe(Object.prototype);
    });

    it("should skip attributes of ignored nested forms", () => {
        const onattribute = vi.fn<Handler["onattribute"]>();
        const parser = new Parser({ onattribute });
        parser.write('<form id="outer"><form hidden id="in&amp;');
        parser.end('ner"><input name="q"></form>');

        expect(onattribute.mock.calls).toStrictEqual([
            ["id", "outer", '"'],
            ["name", "q", '"'],
        ]);
    });

    it("should work without callbacks", () => {
        const cbs: Partial<Handler> = { onerror: vi.fn<Handler["onerror"]>() };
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
        const onopentag = vi.fn<Handler["onopentag"]>();
        cbs.onopentag = onopentag;
        p.write("<a foo");
        delete cbs.onopentag;
        p.write(">");

        // Pause/resume
        const onText = vi.fn<Handler["ontext"]>();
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
        const onend = vi.fn<Handler["onend"]>();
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
        const onopentag =
            vi.fn<(name: string, start: number, end: number) => void>();
        const onclosetag = vi.fn<(name: string, end: number) => void>();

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
                function addSource(): void {
                    sources.push(html.slice(p.startIndex, p.endIndex + 1));
                }
                handler.onopentag = addSource;
                handler.ontext = addSource;
                handler.onclosetag = (_name, isImplied) => {
                    if (!isImplied) addSource();
                };

                p.write(html.slice(0, split));
                p.write(html.slice(split));
                p.end();

                expect(sources.slice(-3)).toStrictEqual([
                    closingTag,
                    "y",
                    "<i>",
                ]);
            }
        }
    });

    it("should ignore a closing tag left unfinished at EOF", () => {
        const onclosetag = vi.fn<Handler["onclosetag"]>();

        new Parser({ onclosetag }).end("<b>x</b ");

        // The element is closed by the end of the input instead.
        expect(onclosetag.mock.calls).toStrictEqual([["b", true]]);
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
        const onprocessinginstruction =
            vi.fn<Handler["onprocessinginstruction"]>();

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

            expect(events).toStrictEqual([
                ["?xml", '?xml version="1.0"?', 0, 20],
                ["a", 21, 21],
            ]);
        },
    );

    it("should not include the closing `?` in processing instruction names", () => {
        const onprocessinginstruction =
            vi.fn<Handler["onprocessinginstruction"]>();

        new Parser({ onprocessinginstruction }, { xmlMode: true }).end(
            "<?foo?><?bar baz?><?qux??>",
        );

        expect(onprocessinginstruction.mock.calls).toStrictEqual([
            ["?foo", "?foo?"],
            ["?bar", "?bar baz?"],
            // Only the `?` of `?>` is left out of the name.
            ["?qux?", "?qux??"],
        ]);
    });

    it("should preserve declaration casing when lowerCaseTags is disabled", () => {
        const onprocessinginstruction =
            vi.fn<Handler["onprocessinginstruction"]>();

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
        function add(): void {
            nodes.push(html.slice(parser.startIndex, parser.endIndex + 1));
        }
        handler.onopentag = add;
        handler.onclosetag = add;
        handler.ontext = add;
        handler.oncomment = add;

        for (const character of html) {
            parser.write(character);
        }
        parser.end();

        expect(nodes).toStrictEqual([
            "a",
            "b",
            "<i>",
            "&amp;",
            "</i>",
            "<!--c-->",
        ]);
    });

    it("should parse <__proto__> (#387)", () => {
        const p = new Parser(null);

        expect(() => p.write("<__proto__>")).not.toThrow();
    });

    it.each([
        [
            "<button>Count: <output>7</output></button>",
            "<button><output></output></button>",
        ],
        [
            "<select><option>A<output>7</output><option>B</select>",
            "<select><option><output></output></option><option></option></select>",
        ],
        ["<button>A<button>B", "<button></button><button></button>"],
        [
            "<select><button><selectedcontent></selectedcontent></button><option>A</select>",
            "<select><button><selectedcontent></selectedcontent></button><option></option></select>",
        ],
        [
            "<option><button></button></option>",
            "<option><button></button></option>",
        ],
        [
            "<optgroup><button></button></optgroup>",
            "<optgroup><button></button></optgroup>",
        ],
        [
            "<datalist><button></button></datalist>",
            "<datalist><button></button></datalist>",
        ],
        // An <hr> only closes the <option> of a <select>.
        [
            "<select></select><datalist><option>B<hr>",
            "<select></select><datalist><option><hr></hr></option></datalist>",
        ],
        [
            "<tfoot><tr><td>F<tbody>",
            "<tfoot><tr><td></td></tr></tfoot><tbody></tbody>",
        ],
        ["<td>A<th>B", "<td></td><th></th>"],
        ["<p>A<hgroup>B", "<p></p><hgroup></hgroup>"],
        ["<p>A<listing>B", "<p></p><listing></listing>"],
    ])("should open and close the elements of %s", (html, tags) => {
        expect(tagEvents(html).join("")).toBe(tags);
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
        expect(tagEvents(html)).toStrictEqual(events);
    });

    it.each(["colgroup", "tbody", "tr"])(
        "should implicitly close <colgroup> when <%s> opens",
        (name) => {
            expect(
                tagEvents(`<table><colgroup><col><${name}></table>`),
            ).toStrictEqual([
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
        ).toStrictEqual([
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

    it("should close <option> for <hr> only directly in a <select>", () => {
        expect(
            tagEvents(
                "<select><template><option>A<hr><optgroup><option>B<hr></optgroup><select><option>C<hr></select></template></select>",
            ),
        ).toStrictEqual([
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
            ).toStrictEqual([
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

    it("should close an open <p> together with the previous list item", () => {
        expect(
            tagEvents("<ul><li><p>a<li>b</ul><dl><dt><p>c<dd>d</dl>"),
        ).toStrictEqual([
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
        const onopentagname = vi.fn<Handler["onopentagname"]>();
        const onclosetag = vi.fn<Handler["onclosetag"]>();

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
        [
            "<svg><foreignObject><foreignObject>hi</foreignObject>after</foreignObject></svg>",
            [
                "opentagname svg",
                "opentag svg {}",
                "opentagname foreignObject",
                "opentag foreignObject {}",
                "opentagname foreignobject",
                "opentag foreignobject {}",
                "text hi",
                "closetag foreignobject false",
                "text after",
                "closetag foreignObject false",
                "closetag svg false",
                "end",
            ],
        ],
        [
            "<svg><clipPath><foreignObject><clipPath>hi</clipPath>after</foreignObject></clipPath></svg>",
            [
                "opentagname svg",
                "opentag svg {}",
                "opentagname clipPath",
                "opentag clipPath {}",
                "opentagname foreignObject",
                "opentag foreignObject {}",
                "opentagname clippath",
                "opentag clippath {}",
                "text hi",
                "closetag clippath false",
                "text after",
                "closetag foreignObject false",
                "closetag clipPath false",
                "closetag svg false",
                "end",
            ],
        ],
        [
            "<svg><textPath><desc><textPath>hi</textPath></desc></textPath></svg>",
            [
                "opentagname svg",
                "opentag svg {}",
                "opentagname textPath",
                "opentag textPath {}",
                "opentagname desc",
                "opentag desc {}",
                "opentagname textpath",
                "opentag textpath {}",
                "text hi",
                "closetag textpath false",
                "closetag desc false",
                "closetag textPath false",
                "closetag svg false",
                "end",
            ],
        ],
        [
            "<svg><linearGradient><title><linearGradient>hi</linearGradient></title></linearGradient></svg>",
            [
                "opentagname svg",
                "opentag svg {}",
                "opentagname linearGradient",
                "opentag linearGradient {}",
                "opentagname title",
                "opentag title {}",
                "opentagname lineargradient",
                "opentag lineargradient {}",
                "text hi",
                "closetag lineargradient false",
                "closetag title false",
                "closetag linearGradient false",
                "closetag svg false",
                "end",
            ],
        ],
        [
            "<svg><foreignObject><math><foreignObject><script><b>x</b></script></foreignObject></math></foreignObject></svg>",
            [
                "opentagname svg",
                "opentag svg {}",
                "opentagname foreignObject",
                "opentag foreignObject {}",
                "opentagname math",
                "opentag math {}",
                "opentagname foreignobject",
                "opentag foreignobject {}",
                "opentagname script",
                "opentag script {}",
                "opentagname b",
                "opentag b {}",
                "text x",
                "closetag b false",
                "closetag script false",
                "closetag foreignobject false",
                "closetag math false",
                "closetag foreignObject false",
                "closetag svg false",
                "end",
            ],
        ],
        [
            "<clippath><svg>hi</clippath>after",
            [
                "opentagname clippath",
                "opentag clippath {}",
                "opentagname svg",
                "opentag svg {}",
                "text hi",
                "closetag svg true",
                "closetag clippath false",
                "text after",
                "end",
            ],
        ],
        [
            "<clippath><svg><clipPath>a</clipPath>b</svg></clippath>",
            [
                "opentagname clippath",
                "opentag clippath {}",
                "opentagname svg",
                "opentag svg {}",
                "opentagname clipPath",
                "opentag clipPath {}",
                "text a",
                "closetag clipPath false",
                "text b",
                "closetag svg false",
                "closetag clippath false",
                "end",
            ],
        ],
    ])(
        "should only adjust SVG tag case on start tags in SVG context: %s",
        (html, expected) => {
            const events: string[] = [];
            new Parser(recordEvents(events)).end(html);
            expect(events).toStrictEqual(expected);
        },
    );

    it.each([
        ["end tags nobody opened", "<div>", "</span>"],
        ["repeated form tags", "<div>", "<form>"],
        ["SVG-cased names in an integration point", "<div>", "<clippath>"],
        ["SVG-cased end tags in an integration point", "<div>", "</clippath>"],
    ])("should do linear stack work for %s", (_, open, next) => {
        const depth = 500;
        const parser = new Parser({});
        const prefix = next.includes("clippath") ? "<svg><foreignObject>" : "";
        const input = prefix + open.repeat(depth) + next.repeat(depth);
        const reads = countArrayReads(parser, "stack", () => parser.end(input));
        expect(reads).toBeLessThan(depth * 10);
    });

    it("should do linear stack work when closing lowercase elements inside an SVG-cased ancestor", () => {
        const depth = 500;
        const parser = new Parser({});
        const input = `<svg><clipPath><foreignObject>${"<div>".repeat(depth)}${"<clippath><span></clippath>".repeat(depth)}`;
        const reads = countArrayReads(parser, "stack", () => parser.end(input));
        expect(reads).toBeLessThan(depth * 10);
    });

    it.each([
        [
            "clippath",
            "<svg><clipPath>x</clipPath>after</svg>",
            ["clipPath", "#after", "svg"],
        ],
        [
            "clipPath",
            "<clippath><svg><clipPath></clipPath>after</svg></clippath>",
            ["clipPath", "#after", "svg", "clippath"],
        ],
    ])(
        "should check custom void elements with the spelling of their start tag (%s void)",
        (voidName, input, expected) => {
            // Close events, with `#after` marking when the `after` text came.
            const events: string[] = [];
            const parser = new Parser({
                onclosetag(name) {
                    events.push(name);
                },
                ontext(data) {
                    if (data === "after") events.push("#after");
                },
            });
            // Stand-in for a subclass overriding the documented hook.
            const hooks = parser as unknown as {
                isVoidElement(name: string): boolean;
            };
            const isVoid = hooks.isVoidElement.bind(parser);
            hooks.isVoidElement = (name) => name === voidName || isVoid(name);
            parser.end(input);
            expect(events).toStrictEqual(expected);
        },
    );

    it("should treat </image> as the void </img> in an HTML integration point", () => {
        const events: string[] = [];
        const parser = new Parser({
            onclosetag(name) {
                events.push(name);
            },
            ontext(data) {
                if (data === "after") events.push("#after");
            },
        });
        parser.end(
            "<svg><image><foreignObject><div><image></image>after</div></foreignObject></image></svg>",
        );
        // `</image>` is ignored, so `after` stays inside the `div`.
        expect(events).toStrictEqual([
            "img",
            "#after",
            "div",
            "foreignObject",
            "image",
            "svg",
        ]);
    });

    it("should do linear stack work for custom void SVG end tags inside a lowercase ancestor", () => {
        const depth = 500;
        const parser = new Parser({});
        // Stand-in for a subclass overriding the documented hook.
        const hooks = parser as unknown as {
            isVoidElement(name: string): boolean;
        };
        const isVoid = hooks.isVoidElement.bind(parser);
        hooks.isVoidElement = (name) => name === "clipPath" || isVoid(name);
        const input = `<clippath><svg>${"<g>".repeat(depth)}${"<clipPath></clipPath>".repeat(depth)}`;
        const reads = countArrayReads(parser, "stack", () => parser.end(input));
        expect(reads).toBeLessThan(depth * 10);
    });

    it("should do linear stack work when closing nested SVG-cased elements inside a lowercase ancestor", () => {
        const depth = 500;
        const parser = new Parser({});
        const input = `<clippath><svg>${"<clipPath>".repeat(depth)}${"</clipPath>".repeat(depth)}</svg></clippath>`;
        const reads = countArrayReads(parser, "stack", () => parser.end(input));
        expect(reads).toBeLessThan(depth * 10);
    });

    it("should do linear stack work when closing nested foreignObject elements inside a lowercase ancestor", () => {
        const depth = 500;
        const parser = new Parser({});
        const input = `<foreignobject>${"<svg><foreignObject>".repeat(depth)}${"</foreignObject></svg>".repeat(depth)}</foreignobject>`;
        const reads = countArrayReads(parser, "stack", () => parser.end(input));
        expect(reads).toBeLessThan(depth * 10);
    });

    it("should close each element once when a callback pauses and resumes", () => {
        const closed: string[] = [];
        const parser = new Parser({
            onclosetag(name) {
                closed.push(name);
                if (closed.length > 1) return;
                parser.pause();
                parser.resume();
            },
        });
        parser.end("<a><b><c></a>");
        expect(closed).toStrictEqual(["c", "b", "a"]);
    });

    it("should not close elements again after a callback resumes at the end", () => {
        const closed: string[] = [];
        const parser = new Parser({
            ontext: () => parser.end(),
            onclosetag(name) {
                closed.push(name);
                if (closed.length > 1) return;
                parser.pause();
                parser.resume();
            },
        });
        parser.pause();
        for (const chunk of ["<a><b>x", "</a>"]) parser.write(chunk);
        parser.resume();
        expect(closed).not.toContain(undefined);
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

    it("should keep only the last chunk of text without an `ontext` callback", () => {
        const parser = new Parser({});
        const { buffers } = parser as unknown as Record<string, string[]>;

        // The tokenizer reports `</sx` once it knows that this isn't an end tag.
        for (const chunk of ["<script>a<", "/s", "x"]) parser.write(chunk);
        expect(buffers).toStrictEqual(["x"]);
    });

    it("should accept empty text before a write and deliver it when subscribed", () => {
        const onend = vi.fn<Handler["onend"]>();
        const ontext = vi.fn<Handler["ontext"]>();
        const handler: Partial<Handler> = { onend };
        const parser = new Parser(handler);
        parser.ontext(0, 0);
        parser.write("abc");
        handler.ontext = ontext;
        parser.ontext(3, 3);
        parser.end();
        expect(ontext.mock.calls).toStrictEqual([[""]]);
        expect(onend).toHaveBeenCalledTimes(1);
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
                return Reflect.get(target, key, receiver) as unknown;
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

    it("should support custom tokenizer", () => {
        class CustomTokenizer extends Tokenizer {}

        let isCustomTokenizer = false;
        const p = new Parser(
            {
                onparserinit(current) {
                    isCustomTokenizer =
                        // @ts-expect-error Accessing private tokenizer here
                        current.tokenizer instanceof CustomTokenizer;
                },
            },
            { Tokenizer: CustomTokenizer },
        );
        p.end();

        expect(isCustomTokenizer).toBe(true);
    });
});
