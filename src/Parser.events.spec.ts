import { describe, expect, it, vi } from "vitest";

import { getEventCollector } from "./__fixtures__/testHelper.js";
import { Parser, type ParserOptions } from "./Parser.js";

type EventCallback = Parameters<typeof getEventCollector>[0];

/**
 * Write to the parser twice, once a bytes, once as a single blob. Then check
 * that we received the expected events.
 * @internal
 * @param input Data to write.
 * @param options Parser options.
 * @returns Promise that resolves if the test passes.
 */
function runTest(input: string, options?: ParserOptions): Promise<void> {
    let firstResult: unknown[] | undefined;

    return new Promise<void>((resolve, reject) => {
        const handler = getEventCollector((error, actual) => {
            if (error) {
                reject(error);
                return;
            }

            if (firstResult) {
                expect(actual).toStrictEqual(firstResult);
                resolve();
            } else {
                firstResult = actual && [...actual];
                expect(actual).toMatchSnapshot();
            }
        });

        const parser = new Parser(handler, options);
        // First, try to run the test via chunks
        for (let index = 0; index < input.length; index++) {
            parser.write(input.charAt(index));
        }
        parser.end();
        // Then, parse everything
        parser.parseComplete(input);
    });
}

describe("Events", () => {
    it.each([
        [Number.NaN, 0],
        [0, Number.NaN],
        [2, 1],
    ])("should reject invalid event indices %s, %s", (startIndex, endIndex) => {
        const handler = getEventCollector(vi.fn<EventCallback>());
        const parser = new Parser(handler);
        parser.startIndex = startIndex;
        parser.endIndex = endIndex;

        expect(() => handler.ontext?.("test")).toThrow(
            "Invalid start/end index",
        );
    });

    it("simple", () => runTest("<h1 class=test>adsf</h1>"));

    it("Template script tags", () =>
        runTest(
            '<p><script type="text/template"><h1>Heading1</h1></script></p>',
        ));

    it("Lowercase tags", () =>
        runTest("<H1 class=test>adsf</H1>", { lowerCaseTags: true }));

    it("CDATA", () =>
        runTest("<tag><![CDATA[ asdf ><asdf></adsf><> fo]]></tag><![CD>", {
            xmlMode: true,
        }));

    it("CDATA (inside special)", () =>
        runTest(
            "<script>/*<![CDATA[*/ asdf ><asdf></adsf><> fo/*]]>*/</script>",
        ));

    it("leading lt", () => runTest(">a>"));

    it("end slash: void element ending with />", () =>
        runTest("<hr / ><p>Hold the line."));

    it("end slash: void element ending with >", () =>
        runTest("<hr   ><p>Hold the line."));

    it("end slash: void element ending with >, xmlMode=true", () =>
        runTest("<hr   ><p>Hold the line.", { xmlMode: true }));

    it("end slash: non-void element ending with />", () =>
        runTest("<xx / ><p>Hold the line."));

    it("end slash: non-void element ending with />, xmlMode=true", () =>
        runTest("<xx / ><p>Hold the line.", { xmlMode: true }));

    it("end slash: non-void element ending with />, recognizeSelfClosing=true", () =>
        runTest("<xx / ><p>Hold the line.", { recognizeSelfClosing: true }));

    it("end slash: special tag ending with />, recognizeSelfClosing=true", () =>
        runTest("<script/><b>x</b>", { recognizeSelfClosing: true }));

    it("end slash: plaintext tag ending with />, recognizeSelfClosing=true", () =>
        runTest("<plaintext/><b>x</b>", { recognizeSelfClosing: true }));

    it("end slash: as part of attrib value of void element", () =>
        runTest("<img src=gif.com/123/><p>Hold the line."));

    it("end slash: as part of attrib value of non-void element", () =>
        runTest("<a href=http://test.com/>Foo</a><p>Hold the line."));

    it("Implicit close tags", () =>
        runTest(
            "<ol><li class=test><div><table style=width:100%><tr><th>TH<td colspan=2><h3>Heading</h3><tr><td><div>Div</div><td><div>Div2</div></table></div><li><div><h3>Heading 2</h3></div></li></ol><p>Para<h4>Heading 4</h4><p><ul><li>Hi<li>bye</ul>",
        ));

    it("attributes (no white space, no value, no quotes)", () =>
        runTest(
            '<button class="test0"title="test1" disabled value=test2>adsf</button>',
        ));

    it("crazy attribute", () => runTest("<p < = '' FAIL>stuff</p><a"));

    it("Scripts creating other scripts", () =>
        runTest("<p><script>var str = '<script></'+'script>';</script></p>"));

    it("Long comment ending", () =>
        runTest("<meta id='before'><!-- text ---><meta id='after'>"));

    it("Long CDATA ending", () =>
        runTest("<before /><tag><![CDATA[ text ]]]></tag><after />", {
            xmlMode: true,
        }));

    it("Implicit open p and br tags", () =>
        runTest("<div>Hallo</p>World</br></ignore></div></p></br>"));

    it("lt followed by whitespace", () => runTest("a < b"));

    it("double attribute", () => runTest("<h1 class=test class=boo></h1>"));

    it("numeric entities", () =>
        runTest("&#x61;&#x62&#99;&#100&#x66g&#x;&#x68"));

    it("legacy entities", () => runTest("&AMPel&iacutee&ampeer;s&lter&sum"));

    it("named entities", () =>
        runTest("&amp;el&lt;er&CounterClockwiseContourIntegral;foo&bar"));

    it("xml entities", () =>
        runTest("&amp;&gt;&amp&lt;&uuml;&#x61;&#x62&#99;&#100&#101", {
            xmlMode: true,
        }));

    it("entity in attribute", () =>
        runTest(
            "<a href='http://example.com/p&#x61;#x61ge?param=value&param2&param3=&lt;val&; & &'>",
        ));

    it("double brackets", () =>
        runTest("<<princess-purpose>>testing</princess-purpose>"));

    it("legacy entities fail", () => runTest("M&M"));

    it("Special special tags", () =>
        runTest(
            "<tItLe><b>foo</b><title></TiTlE><sitle><b></b></sitle><ttyle><b></b></ttyle><sCriPT></scripter</soo</sCript><STyLE></styler</STylE><sCiPt><stylee><scriptee><soo>",
        ));

    it("Empty tag name", () => runTest("< ></ >"));

    it("Not quite closed", () => runTest("<foo /bar></foo bar>"));

    it("Entities in attributes", () =>
        runTest("<foo bar=&amp; baz=\"&amp;\" boo='&amp;' noo=>"));

    it("CDATA in HTML", () => runTest("<![CDATA[ foo ]]>"));
    it("CDATA in HTML ends at the first >", () => runTest("<![CDATA[x><b>"));

    it("Comment edge-cases", () => runTest("<!-foo><!-- --- --><!--foo"));

    it("CDATA edge-cases", () =>
        runTest("<![CDATA><![CDATA[[]]sdaf]]><![CDATA[foo", {
            recognizeCDATA: true,
        }));

    it("Comment false ending", () => runTest("<!-- a-b-> -->"));

    it("Short bang comment", () => runTest("<!--!>"));

    it("Abruptly closed comment", () => runTest("<!--->text"));

    it("Empty EOF comment", () => runTest("<!--"));

    it("HTML bogus comments", () => runTest("<?foo><!foo>"));

    it("Short HTML bogus comments", () => runTest("<!><!->"));

    it("Bogus comment after </ and whitespace", () => runTest("<div></ div>"));

    it("Empty closing tag", () => runTest("</>"));

    it("Empty closing tag, xmlMode=true", () =>
        runTest("</>", { xmlMode: true }));

    it("Doctype without whitespace", () => runTest("<!DOCTYPEhtml>"));

    it("Foreign CDATA in SVG", () => runTest("<svg><![CDATA[a<b]]></svg>"));

    it("Foreign CDATA in MathML", () =>
        runTest("<math><![CDATA[a<b]]></math>"));

    it("Foreign CDATA in an SVG integration point", () =>
        runTest("<svg><foreignObject><![CDATA[x><b>]]></foreignObject></svg>"));

    it("Unclosed foreign CDATA at EOF", () => runTest("<svg><![CDATA[x><b>"));

    it("SVG title is not HTML special", () =>
        runTest("<svg><title>&amp;<b>x</b></title></svg>"));

    it("SVG tag case adjustment", () =>
        runTest("<svg><foreignObject><b>x</b></foreignObject></svg>"));

    it("SVG integration point closing with unclosed child", () =>
        runTest("<svg><foreignObject><div>x</foreignObject></svg>after"));

    it("Content after SVG integration point", () =>
        runTest("<svg><foreignObject><b>x</b></foreignObject><rect/></svg>"));

    it("Stray </svg> does not break foreign context", () =>
        runTest("</svg><script><b>not a tag</b></script>"));

    it("Implicit close of nested foreign elements", () =>
        runTest("<svg><math><mi>text</svg><script><b>x</b></script>"));

    it("Self-closing foreign element with recognizeSelfClosing", () =>
        runTest("<svg/><script><b>x</b></script>", {
            recognizeSelfClosing: true,
        }));

    it("HTML image alias", () => runTest("<image></image>"));

    it("SVG image is not aliased", () => runTest("<svg><image></image></svg>"));

    it("EOF bogus comments", () => runTest("<!-"));

    it("EOF empty bogus comment", () => runTest("<!"));

    it("EOF partial doctype", () => runTest("<!DOC"));

    it("EOF complete doctype", () => runTest("<!DOCTYPE"));

    it("EOF incomplete doctype", () => runTest("<!DOCTYPE h"));

    it("EOF processing instruction", () => runTest("<?"));

    it("Partial CDATA match with >", () => runTest("<![CD>"));

    it("Unclosed CDATA at EOF", () => runTest("<![CDATA[foo"));

    it("Empty unclosed CDATA at EOF", () => runTest("<![CDATA["));

    it("Partial CDATA at EOF", () => runTest("<![C"));

    it("Scripts ending with <", () => runTest("<script><</script>"));

    it("Special end tags ending with /> in script", () =>
        runTest("<script>safe</script/><img>"));

    it("Special end tags ending with /> in style", () =>
        runTest("<style>safe</style/><img>"));

    it("Special end tags ending with /> in title", () =>
        runTest("<title>safe</title/><img>"));

    it("Special end tags ending with /> in textarea", () =>
        runTest("<textarea>safe</textarea/><img>"));

    it("CDATA more edge-cases", () =>
        runTest("<![CDATA[foo]bar]>baz]]>", { recognizeCDATA: true }));

    it("tag names are not ASCII alpha", () => runTest("<12>text</12>"));

    it("open-implies-close case of (non-br) void close tag in non-XML mode", () =>
        runTest("<select><input></select>", { lowerCaseAttributeNames: true }));

    it("entity in attribute (#276)", () =>
        runTest(
            '<img src="?&image_uri=1&&image;=2&image=3"/>?&image_uri=1&&image;=2&image=3',
        ));

    it("entity in title (#592)", () => runTest("<title>the &quot;title&quot"));

    it("entity in textarea", () => runTest("<textarea>&amp;</textarea>"));

    it("entity in title - decodeEntities=false (#592)", () =>
        runTest("<title>the &quot;title&quot;", { decodeEntities: false }));

    it("plaintext", () => runTest("<plaintext><b>hi</b>"));

    it("</title> in <script> (#745)", () =>
        runTest("<script>'</title>'</script>"));

    it("XML tags", () => runTest("<:foo><_bar>", { xmlMode: true }));

    it("Trailing legacy entity", () => runTest("&timesbar;&timesbar"));

    it("Trailing numeric entity", () => runTest("&#53&#53"));

    it("Multi-byte entity", () => runTest("&NotGreaterFullEqual;"));

    it("Start & end indices from domhandler", () =>
        runTest(
            "<!DOCTYPE html> <html> <title>The Title</title> <body class='foo'>Hello world <p></p></body> <!-- the comment --> </html> ",
        ));

    it("Self-closing indices (#941)", () =>
        runTest("<xml><a/><b/></xml>", { xmlMode: true }));

    it("Entity after <", () => runTest("<&amp;"));

    it("Attribute in XML (see #1350)", () =>
        runTest(
            '<Page\n    title="Hello world"\n    actionBarVisible="false"/>',
            { xmlMode: true },
        ));

    it("openImpliesClose=false: no implicit close via map", () =>
        runTest("<p>first<p>second</p></p>", { openImpliesClose: false }));

    it("openImpliesClose=false: no implicit p open before close", () =>
        runTest("<div>text</p></div>", { openImpliesClose: false }));

    it("openImpliesClose=false: no implicit br open before close", () =>
        runTest("<div>text</br></div>", { openImpliesClose: false }));

    it("openImpliesClose=false: keeps a form inside a form", () =>
        runTest("<form><form>text</form></form>", { openImpliesClose: false }));

    it("should let onparserinit write after a reset, as after construction", () => {
        const tags: string[] = [];
        const parser = new Parser({
            onparserinit: (p) => p.write("<p>"),
            onopentagname(name) {
                tags.push(name);
            },
        });
        parser.end();
        parser.reset();
        parser.end();
        expect(tags).toStrictEqual(["p", "p"]);
    });

    it.each(['<div><span title="x', '<div><br title="x'])(
        "should close only the finished tags at the end of %s",
        (input) => {
            const closed: string[] = [];
            new Parser({
                onclosetag(name) {
                    closed.push(name);
                },
            }).end(input);
            expect(closed).toStrictEqual(["div"]);
        },
    );
});

describe("Helper", () => {
    it("should handle errors", () => {
        const eventCallback = vi.fn<EventCallback>();
        const parser = new Parser(getEventCollector(eventCallback));

        parser.end();
        parser.write("foo");

        expect(eventCallback).toHaveBeenCalledTimes(2);
        expect(eventCallback).toHaveBeenNthCalledWith(1, null, []);
        expect(eventCallback).toHaveBeenLastCalledWith(
            new Error(".write() after done!"),
        );
    });
});
