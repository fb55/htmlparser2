const { fromCodePoint } = String;

import Tokenizer, { type Callbacks, QuoteType } from "./Tokenizer.js";

const formTags = new Set([
    "input",
    "option",
    "optgroup",
    "select",
    "datalist",
    "textarea",
]);
const pTag = new Set(["p"]);
const headingTags = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p"]);
const tableSectionTags = new Set([
    "colgroup",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "td",
    "th",
    "p",
]);
const liTags = new Set(["li", "p"]);
const ddtTags = new Set(["dd", "dt", "p"]);
const rtpTags = new Set(["rt", "rp"]);

/**
 * HTML elements in the "special" category of the HTML Standard, without void
 * elements, `address`, `div` and `p`, and the roots of SVG and MathML. A new
 * `li`, `dd` or `dt` closes the previous one only if that is the innermost of
 * these.
 */
const specialElements = new Set([
    "applet",
    "article",
    "aside",
    "bgsound",
    "blockquote",
    "body",
    "button",
    "caption",
    "center",
    "colgroup",
    "dd",
    "details",
    "dir",
    "dl",
    "dt",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "frameset",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "head",
    "header",
    "hgroup",
    "html",
    "iframe",
    "li",
    "listing",
    "main",
    "marquee",
    "math",
    "menu",
    "nav",
    "noembed",
    "noframes",
    "noscript",
    "object",
    "ol",
    "plaintext",
    "pre",
    "script",
    "search",
    "section",
    "select",
    "style",
    "summary",
    "svg",
    "table",
    "tbody",
    "td",
    "template",
    "textarea",
    "tfoot",
    "th",
    "thead",
    "title",
    "tr",
    "ul",
    "xmp",
]);

const openImpliesClose = new Map<string, Set<string>>([
    ["colgroup", new Set(["colgroup"])],
    ["tr", new Set(["colgroup", "tr", "th", "td", "p"])],
    ["th", new Set(["th", "td", "p"])],
    ["td", new Set(["thead", "th", "td", "p"])],
    ["body", new Set(["head", "link", "script"])],
    ["a", new Set(["a"])],
    ["li", liTags],
    ["p", pTag],
    ["h1", headingTags],
    ["h2", headingTags],
    ["h3", headingTags],
    ["h4", headingTags],
    ["h5", headingTags],
    ["h6", headingTags],
    ["select", formTags],
    ["input", formTags],
    ["button", new Set(["button"])],
    ["datalist", formTags],
    ["textarea", formTags],
    ["option", new Set(["option"])],
    ["optgroup", new Set(["optgroup", "option"])],
    ["dd", ddtTags],
    ["dt", ddtTags],
    ["address", pTag],
    ["article", pTag],
    ["aside", pTag],
    ["blockquote", pTag],
    ["center", pTag],
    ["details", pTag],
    ["dialog", pTag],
    ["dir", pTag],
    ["div", pTag],
    ["dl", pTag],
    ["fieldset", pTag],
    ["figcaption", pTag],
    ["figure", pTag],
    ["footer", pTag],
    ["form", pTag],
    ["header", pTag],
    ["hgroup", pTag],
    ["hr", new Set(["p", "option", "optgroup"])],
    ["listing", pTag],
    ["main", pTag],
    ["menu", pTag],
    ["nav", pTag],
    ["ol", pTag],
    ["plaintext", pTag],
    ["pre", pTag],
    ["search", pTag],
    ["section", pTag],
    ["summary", pTag],
    ["table", pTag],
    ["ul", pTag],
    ["xmp", pTag],
    ["rt", rtpTags],
    ["rp", rtpTags],
    ["thead", tableSectionTags],
    ["tbody", tableSectionTags],
    ["tfoot", tableSectionTags],
]);

const DOCUMENT_TYPE = "doctype";

const voidElements = new Set([
    "area",
    "base",
    "basefont",
    "br",
    "col",
    "command",
    "embed",
    "frame",
    "hr",
    "img",
    "input",
    "isindex",
    "keygen",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
]);

const foreignContextElements = new Set(["math", "svg"]);

/**
 * Elements that can be used to integrate HTML content within foreign namespaces (e.g., SVG or MathML).
 *
 * Entries must use the SVG-adjusted casing (e.g. "foreignObject" not
 * "foreignobject") since they are compared against adjusted tag names.
 */
const htmlIntegrationElements = new Set([
    "mi",
    "mo",
    "mn",
    "ms",
    "mtext",
    "annotation-xml",
    "foreignObject",
    "desc",
    "title",
]);

const svgTagNameAdjustments = new Map<string, string>([
    ["altglyph", "altGlyph"],
    ["altglyphdef", "altGlyphDef"],
    ["altglyphitem", "altGlyphItem"],
    ["animatecolor", "animateColor"],
    ["animatemotion", "animateMotion"],
    ["animatetransform", "animateTransform"],
    ["clippath", "clipPath"],
    ["feblend", "feBlend"],
    ["fecolormatrix", "feColorMatrix"],
    ["fecomponenttransfer", "feComponentTransfer"],
    ["fecomposite", "feComposite"],
    ["feconvolvematrix", "feConvolveMatrix"],
    ["fediffuselighting", "feDiffuseLighting"],
    ["fedisplacementmap", "feDisplacementMap"],
    ["fedistantlight", "feDistantLight"],
    ["fedropshadow", "feDropShadow"],
    ["feflood", "feFlood"],
    ["fefunca", "feFuncA"],
    ["fefuncb", "feFuncB"],
    ["fefuncg", "feFuncG"],
    ["fefuncr", "feFuncR"],
    ["fegaussianblur", "feGaussianBlur"],
    ["feimage", "feImage"],
    ["femerge", "feMerge"],
    ["femergenode", "feMergeNode"],
    ["femorphology", "feMorphology"],
    ["feoffset", "feOffset"],
    ["fepointlight", "fePointLight"],
    ["fespecularlighting", "feSpecularLighting"],
    ["fespotlight", "feSpotLight"],
    ["fetile", "feTile"],
    ["feturbulence", "feTurbulence"],
    ["foreignobject", "foreignObject"],
    ["glyphref", "glyphRef"],
    ["lineargradient", "linearGradient"],
    ["radialgradient", "radialGradient"],
    ["textpath", "textPath"],
]);

// Keep ordinary shallow documents out of the per-name bookkeeping.
const STACK_SCAN_LIMIT = 64;

const enum ForeignContext {
    None,
    Svg,
    MathML,
}

/**
 * Options for the streaming HTML/XML parser.
 */
export interface ParserOptions {
    /**
     * Indicates whether special tags (`<script>`, `<style>`, and `<title>`) should get special treatment
     * and if "empty" tags (eg. `<br>`) can have children.  If `false`, the content of special tags
     * will be text only. For feeds and other XML content (documents that don't consist of HTML),
     * set this to `true`.
     * @default false
     */
    xmlMode?: boolean;

    /**
     * Decode entities within the document.
     * @default true
     */
    decodeEntities?: boolean;

    /**
     * If set to true, all tags will be lowercased.
     * @default !xmlMode
     */
    lowerCaseTags?: boolean;

    /**
     * If set to `true`, all attribute names will be lowercased. This has noticeable impact on speed.
     * @default !xmlMode
     */
    lowerCaseAttributeNames?: boolean;

    /**
     * If set to true, CDATA sections will be recognized as text even if the xmlMode option is not enabled.
     * NOTE: If xmlMode is set to `true` then CDATA sections will always be recognized as text.
     * @default xmlMode
     */
    recognizeCDATA?: boolean;

    /**
     * If set to `true`, self-closing tags will trigger the onclosetag event even if xmlMode is not set to `true`.
     * In xmlMode, self-closing tags are recognized unless this is explicitly set to `false`.
     * @default xmlMode
     */
    recognizeSelfClosing?: boolean;

    /**
     * Copy every string of 13 or more characters cut from the input chunk (tag and attribute names, text, attribute
     * values, comments, CDATA, declarations and processing instructions) out of it. V8 lets such a slice share the
     * chunk's memory, so keeping one would keep the whole chunk alive. The copy targets V8; JavaScriptCore and
     * SpiderMonkey also let slices share memory, and the copy may not detach them there.
     * Set to `false` to skip the copy when strings are not kept beyond the document.
     * @default true
     */
    detachStrings?: boolean;

    /**
     * Allows the default tokenizer to be overwritten.
     */
    Tokenizer?: typeof Tokenizer;

    /**
     * Apply HTML's rules for implied and ignored tags. Set to `false` to turn these off:
     *
     * - A start tag closes the open elements it can't be nested in, such as `<p>` in an open `<p>`, `<li>` in an
     *   open `<li>` or `<td>` in an open `<td>`.
     * - A `<form>` inside an open `<form>` is ignored.
     * - `</p>` without an open `<p>`, and `</br>`, produce an empty `<p>` and a `<br>`.
     *
     * With `false`, an end tag still closes the elements left open inside its element, and the end of the input
     * still closes all open elements. Has no effect in `xmlMode`.
     * @default true
     */
    openImpliesClose?: boolean;
}

/**
 * Parser callback interface used by the tokenizer.
 */
export interface Handler {
    onparserinit(parser: Parser): void;

    /**
     * Resets the handler back to starting state
     */
    onreset(): void;

    /**
     * Signals the handler that parsing is done
     */
    onend(): void;
    onerror(error: Error): void;
    onclosetag(name: string, isImplied: boolean): void;
    onopentagname(name: string): void;
    /**
     *
     * @param name Name of the attribute
     * @param value Value of the attribute.
     * @param quote Quotes used around the attribute. `null` if the attribute has no quotes around the value, `undefined` if the attribute has no value.
     */
    onattribute(name: string, value: string, quote?: string | null): void;
    onopentag(
        name: string,
        attribs: Record<string, string>,
        isImplied: boolean,
    ): void;
    ontext(data: string): void;
    oncomment(data: string): void;
    oncdatastart(): void;
    oncdataend(): void;
    oncommentend(): void;
    onprocessinginstruction(name: string, data: string): void;
}

const reNameEnd = /\s|\//;

/**
 * Incremental parser implementation.
 */
export class Parser implements Callbacks {
    private readonly options: ParserOptions;
    /**
     * Store the start index of the current open tag,
     * so we can update the start index for attributes.
     */
    private openTagStart = 0;

    private tagname = "";
    private attribname = "";
    private attribvalue = "";
    private attribs: null | Record<string, string> = null;
    private readonly stack: string[] = [];
    /**
     * How many elements of each name `stack` holds, kept once the stack is
     * deeper than `STACK_SCAN_LIMIT`. Asking whether a name is open is then
     * one lookup instead of a scan of every open element.
     */
    private openCounts: Map<string, number> | null = null;
    private readonly foreignContext: ForeignContext[];
    /**
     * Positions in `stack` of the outermost open `li`, `dd` or `dt` and of the
     * special elements inside it. If the last one is an item, a new item of the
     * same kind closes it. The first entry is always -1, as V8 allocates again
     * for an array that was empty.
     */
    private readonly specialPositions: number[] = [-1];
    private readonly cbs: Partial<Handler>;
    private readonly lowerCaseTagNames: boolean;
    private readonly lowerCaseAttributeNames: boolean;
    private readonly recognizeSelfClosing: boolean;
    /** We are parsing HTML. Inverse of the `xmlMode` option. */
    private readonly htmlMode: boolean;
    /** HTML mode with the `openImpliesClose` option on. */
    private readonly impliesCloseEnabled: boolean;
    private readonly tokenizer: Tokenizer;

    private readonly buffers: string[] = [];
    private bufferOffset = 0;
    /** The index of the last written buffer. Used when resuming after a `pause()`. */
    private writeIndex = 0;
    /** Indicates whether the parser has finished running / `.end` has been called. */
    private ended = false;
    /** Counts `reset()` calls, so a callback's reset can be detected. */
    private resets = 0;
    /** The start index of the last event. */
    startIndex = 0;
    /** The end index of the last event. */
    endIndex = 0;

    constructor(cbs?: Partial<Handler> | null, options: ParserOptions = {}) {
        this.options = options;
        this.cbs = cbs ?? {};
        this.htmlMode = !this.options.xmlMode;
        this.impliesCloseEnabled =
            this.htmlMode && (options.openImpliesClose ?? true);
        this.lowerCaseTagNames = options.lowerCaseTags ?? this.htmlMode;
        this.lowerCaseAttributeNames =
            options.lowerCaseAttributeNames ?? this.htmlMode;
        this.recognizeSelfClosing =
            options.recognizeSelfClosing ?? !this.htmlMode;
        this.tokenizer = new (options.Tokenizer ?? Tokenizer)(
            this.options,
            this,
        );
        this.foreignContext = [ForeignContext.None];
        this.cbs.onparserinit?.(this);
    }

    /**
     * Read a tag name from the buffer.
     *
     * When `lowerCaseTagNames` is enabled (the default in HTML mode), the name
     * is lowercased and may be adjusted for SVG casing or the `image` → `img`
     * alias.
     * @param start Start index of the tag name in the buffer.
     * @param endIndex End index of the tag name in the buffer.
     * @returns The name after these changes.
     */
    private readTagName(start: number, endIndex: number): string {
        const name = this.lowerCaseTagNames
            ? this.getSlice(start, endIndex).toLowerCase()
            : this.getSlice(start, endIndex);

        if (!(this.lowerCaseTagNames && this.htmlMode)) {
            return name;
        }

        if (
            this.foreignContext[this.foreignContext.length - 1] ===
            ForeignContext.Svg
        ) {
            return svgTagNameAdjustments.get(name) ?? name;
        }

        /*
         * Closing tags for SVG elements inside HTML integration points
         * (e.g. </foreignObject> while inside its own content) need case
         * adjustment so the name matches what was pushed to the stack.
         * `foreignContext.length > 1` means a foreign ancestor exists —
         * the base [None] entry plus at least one pushed context.
         */
        if (this.foreignContext.length > 1) {
            const adjusted = svgTagNameAdjustments.get(name);
            if (
                adjusted !== undefined &&
                (this.openCounts
                    ? this.openCounts.has(adjusted)
                    : this.stack.includes(adjusted))
            ) {
                return adjusted;
            }
        }

        if (!this.isInForeignContext()) {
            return name === "image" ? "img" : name;
        }

        return name;
    }

    // oxlint-disable-next-line complexity -- One check per rule of the HTML standard on what a start tag closes or ignores.
    private emitOpenTag(name: string): void {
        this.openTagStart = this.startIndex;
        this.tagname = name;

        /*
         * The spec ignores a second <form> when one is already open.
         * Setting tagname to "" suppresses all downstream effects: attribs
         * stays null so endOpenTag is a no-op, and closeCurrentTag can't
         * match "" on the stack.
         */
        if (
            this.impliesCloseEnabled &&
            name === "form" &&
            (this.openCounts
                ? this.openCounts.has("form")
                : this.stack.includes("form"))
        ) {
            this.tagname = "";
            return;
        }

        const { resets } = this;
        const impliesClose =
            this.impliesCloseEnabled && openImpliesClose.get(name);
        const isListItem = impliesClose === liTags || impliesClose === ddtTags;

        if (impliesClose) {
            if (isListItem && this.specialPositions.length > 1) {
                const position =
                    this.specialPositions[this.specialPositions.length - 1];

                // The previous item closes with everything in it.
                while (impliesClose.has(this.stack[position])) {
                    this.popElement(true);
                    // A callback may have reset the parser.
                    if (this.resets !== resets) return;
                }
            }
            while (
                this.stack.length > 0 &&
                impliesClose.has(this.stack[this.stack.length - 1]) &&
                // The HTML table rule doesn't apply to an SVG or MathML `colgroup`.
                !(
                    this.stack[this.stack.length - 1] === "colgroup" &&
                    this.isInForeignContext()
                ) &&
                // A table tag closes a `p` only directly in a cell.
                (this.stack[this.stack.length - 1] !== "p" ||
                    !impliesClose.has("td") ||
                    this.stack[this.stack.length - 2] === "td" ||
                    this.stack[this.stack.length - 2] === "th") &&
                // `hr` closes an `option` or `optgroup` only directly in a `select` or its `optgroup`.
                (name !== "hr" ||
                    this.stack[this.stack.length - 1] === "p" ||
                    this.stack[this.stack.length - 2] === "select" ||
                    (this.stack[this.stack.length - 2] === "optgroup" &&
                        this.stack[this.stack.length - 3] === "select"))
            ) {
                this.popElement(true);
                // A callback may have reset the parser.
                if (this.resets !== resets) return;
            }
        }
        if (!this.isVoidElement(name)) {
            this.stack.push(name);
            if (this.openCounts) {
                this.openCounts.set(name, (this.openCounts.get(name) ?? 0) + 1);
            } else if (this.stack.length > STACK_SCAN_LIMIT) {
                this.openCounts = new Map();
                for (const open of this.stack) {
                    this.openCounts.set(
                        open,
                        (this.openCounts.get(open) ?? 0) + 1,
                    );
                }
            }

            if (this.htmlMode) {
                if (
                    (isListItem || this.specialPositions.length > 1) &&
                    !this.isInForeignContext() &&
                    specialElements.has(name.toLowerCase())
                ) {
                    this.specialPositions.push(this.stack.length - 1);
                }

                if (name === "svg") {
                    this.foreignContext.push(ForeignContext.Svg);
                } else if (name === "math") {
                    this.foreignContext.push(ForeignContext.MathML);
                } else if (htmlIntegrationElements.has(name)) {
                    this.foreignContext.push(ForeignContext.None);
                }
            }
        }
        this.cbs.onopentagname?.(name);
        if (this.cbs.onopentag && this.resets === resets) this.attribs = {};
    }

    private endOpenTag(isImplied: boolean): void {
        this.startIndex = this.openTagStart;

        if (this.attribs) {
            this.cbs.onopentag?.(this.tagname, this.attribs, isImplied);
            this.attribs = null;
        }
        if (this.cbs.onclosetag && this.isVoidElement(this.tagname)) {
            this.cbs.onclosetag(this.tagname, true);
        }

        this.tagname = "";
    }

    /**
     * Pop the top element off the stack, emit a close event, and maintain
     * the open-name counts and the foreign context stack.
     * @param isImplied Whether this close is implied (not from an explicit end tag).
     */
    private popElement(isImplied: boolean): void {
        // oxlint-disable-next-line typescript/no-non-null-assertion -- The element is guaranteed to exist.
        const element = this.stack.pop()!;
        if (this.openCounts) {
            const count = this.openCounts.get(element) ?? 0;
            if (count > 1) {
                this.openCounts.set(element, count - 1);
            } else {
                this.openCounts.delete(element);
            }
        }
        if (
            this.htmlMode &&
            (foreignContextElements.has(element) ||
                htmlIntegrationElements.has(element))
        ) {
            this.foreignContext.pop();
        }
        if (
            this.specialPositions[this.specialPositions.length - 1] ===
            this.stack.length
        ) {
            this.specialPositions.pop();
        }
        this.cbs.onclosetag?.(element, isImplied);
    }

    private closeCurrentTag(isOpenImplied: boolean): void {
        const name = this.tagname;
        this.endOpenTag(isOpenImplied);

        // Self-closing tags will be on the top of the stack
        if (this.stack[this.stack.length - 1] === name) {
            this.popElement(!isOpenImplied);
        }
    }

    private getInstructionName(value: string): string {
        const index = value.search(reNameEnd);
        let name = index < 0 ? value : this.detach(value.substr(0, index));

        if (this.lowerCaseTagNames) {
            name = name.toLowerCase();
        }

        return name;
    }

    private getSlice(start: number, end: number): string {
        if (start === end) {
            return "";
        }

        this.releaseBuffers(start);

        let slice = this.buffers[0].slice(
            start - this.bufferOffset,
            end - this.bufferOffset,
        );

        while (end - this.bufferOffset > this.buffers[0].length) {
            this.shiftBuffer();
            slice += this.buffers[0].slice(0, end - this.bufferOffset);
        }

        return this.detach(slice);
    }

    private detach(slice: string): string {
        // V8 copies slices shorter than 13 characters; slicing a prefixed copy detaches longer ones from their source.
        return slice.length < 13 || this.options.detachStrings === false
            ? slice
            : ` ${slice}`.slice(1);
    }

    /**
     * Drop the buffers that end before an index.
     * @param index Index of the first character that is still needed.
     */
    private releaseBuffers(index: number): void {
        while (index - this.bufferOffset >= this.buffers[0].length) {
            this.shiftBuffer();
        }
    }

    private shiftBuffer(): void {
        this.bufferOffset += this.buffers[0].length;
        this.writeIndex--;
        this.buffers.shift();
    }

    // Tokenizer event handlers

    /**
     * @param start Start index for the current parser event.
     * @param endIndex End index for the current parser event.
     * @internal
     */
    ontext(start: number, endIndex: number): void {
        this.endIndex = endIndex - 1;
        if (this.cbs.ontext) {
            this.cbs.ontext(this.getSlice(start, endIndex));
        } else if (start !== endIndex) {
            // Keep only the chunk with the last character; empty text has none.
            this.releaseBuffers(this.endIndex);
        }
        this.startIndex = endIndex;
    }

    /**
     * @param cp Current Unicode code point.
     * @param endIndex End index for the current parser event.
     * @internal
     */
    ontextentity(cp: number, endIndex: number): void {
        this.endIndex = endIndex - 1;
        this.cbs.ontext?.(fromCodePoint(cp));
        this.startIndex = endIndex;
    }

    /**
     * @returns Whether the parser is in SVG or MathML content.
     * @internal
     */
    isInForeignContext(): boolean {
        return (
            this.foreignContext[this.foreignContext.length - 1] !==
            ForeignContext.None
        );
    }

    /**
     * Whether the current node is an SVG or MathML element. Unlike
     * `isInForeignContext`, this is also true for an HTML integration point
     * itself (e.g. `foreignObject`). It decides whether `<![CDATA[` starts a
     * CDATA section.
     * @returns Whether the current node is an SVG or MathML element.
     * @internal
     */
    isCurrentNodeForeign(): boolean {
        if (
            this.foreignContext.length > 1 &&
            htmlIntegrationElements.has(this.stack[this.stack.length - 1])
        ) {
            return (
                this.foreignContext[this.foreignContext.length - 2] !==
                ForeignContext.None
            );
        }
        return this.isInForeignContext();
    }

    /**
     * Checks if the current tag is a void element. Override this if you want
     * to specify your own additional void elements.
     * @param name Name of the pseudo selector.
     * @returns Whether the element is a void element.
     */
    protected isVoidElement(name: string): boolean {
        return this.htmlMode && voidElements.has(name);
    }

    /**
     * @param start Start index for the current parser event.
     * @param endIndex End index for the current parser event.
     * @internal
     */
    onopentagname(start: number, endIndex: number): void {
        this.endIndex = endIndex;
        this.emitOpenTag(this.readTagName(start, endIndex));
    }

    /**
     * @param endIndex End index for the current parser event.
     * @internal
     */
    onopentagend(endIndex: number): void {
        this.endIndex = endIndex;
        this.endOpenTag(false);

        // Set `startIndex` for next node
        this.startIndex = endIndex + 1;
    }

    /**
     * @param start Start index for the current parser event.
     * @param endIndex End index of the tag name.
     * @param tagEnd Index of the `>` that ends the tag.
     * @internal
     */
    onclosetag(
        start: number,
        endIndex: number,
        tagEnd: number = endIndex,
    ): void {
        this.endIndex = tagEnd;
        const name = this.readTagName(start, endIndex);

        if (!this.isVoidElement(name)) {
            const pos =
                this.openCounts && !this.openCounts.has(name)
                    ? -1
                    : this.stack.lastIndexOf(name);
            if (pos !== -1) {
                // A callback may have reset the stack.
                while (this.stack.length > pos + 1) {
                    this.popElement(true);
                }
                if (this.stack.length === pos + 1) this.popElement(false);
            } else if (this.impliesCloseEnabled && name === "p") {
                // Implicit open before close
                this.emitOpenTag("p");
                this.closeCurrentTag(true);
            }
        } else if (this.impliesCloseEnabled && name === "br") {
            // We can't use `emitOpenTag` for implicit open, as `br` would be implicitly closed.
            this.cbs.onopentagname?.("br");
            this.cbs.onopentag?.("br", {}, true);
            this.cbs.onclosetag?.("br", false);
        }

        // Set `startIndex` for next node
        this.startIndex = tagEnd + 1;
    }

    /**
     * @param endIndex End index for the current parser event.
     * @internal
     */
    onselfclosingtag(endIndex: number): void {
        this.endIndex = endIndex;
        if (this.recognizeSelfClosing || this.isInForeignContext()) {
            this.closeCurrentTag(false);

            // Set `startIndex` for next node
            this.startIndex = endIndex + 1;
        } else {
            // Ignore the fact that the tag is self-closing.
            this.onopentagend(endIndex);
        }
    }

    /**
     * @param start Start index for the current parser event.
     * @param endIndex End index for the current parser event.
     * @internal
     */
    onattribname(start: number, endIndex: number): void {
        this.startIndex = start;
        const name = this.getSlice(start, endIndex);

        this.attribname = this.lowerCaseAttributeNames
            ? name.toLowerCase()
            : name;
    }

    /**
     * @param start Start index for the current parser event.
     * @param endIndex End index for the current parser event.
     * @internal
     */
    onattribdata(start: number, endIndex: number): void {
        this.attribvalue += this.getSlice(start, endIndex);
    }

    /**
     * @param cp Current Unicode code point.
     * @internal
     */
    onattribentity(cp: number): void {
        this.attribvalue += fromCodePoint(cp);
    }

    /**
     * @param quote Quote type used for the current attribute.
     * @param endIndex End index for the current parser event.
     * @internal
     */
    onattribend(quote: QuoteType, endIndex: number): void {
        this.endIndex = endIndex;

        // An empty tag name marks a nested form ignored by emitOpenTag.
        if (this.tagname === "") {
            this.attribvalue = "";
            return;
        }

        this.cbs.onattribute?.(
            this.attribname,
            this.attribvalue,
            quote === QuoteType.Double
                ? '"'
                : quote === QuoteType.Single
                  ? "'"
                  : quote === QuoteType.NoValue
                    ? undefined
                    : null,
        );

        if (this.attribs && !Object.hasOwn(this.attribs, this.attribname)) {
            if (this.attribname === "__proto__") {
                Object.defineProperty(this.attribs, this.attribname, {
                    value: this.attribvalue,
                    writable: true,
                    enumerable: true,
                    configurable: true,
                });
            } else {
                this.attribs[this.attribname] = this.attribvalue;
            }
        }
        this.attribvalue = "";
    }

    /**
     * @param start Start index for the current parser event.
     * @param endIndex End index for the current parser event.
     * @internal
     */
    ondeclaration(start: number, endIndex: number): void {
        this.endIndex = endIndex;
        const value = this.getSlice(start, endIndex);

        if (this.cbs.onprocessinginstruction) {
            /*
             * In HTML mode, ondeclaration is only reached for DOCTYPE
             * (the tokenizer routes everything else to bogus comments).
             */
            const name = this.htmlMode
                ? this.lowerCaseTagNames
                    ? DOCUMENT_TYPE
                    : value.slice(0, DOCUMENT_TYPE.length)
                : this.getInstructionName(value);
            this.cbs.onprocessinginstruction(`!${name}`, `!${value}`);
        }

        // Set `startIndex` for next node
        this.startIndex = endIndex + 1;
    }

    /**
     * @param start Start index for the current parser event.
     * @param endIndex End index for the current parser event.
     * @internal
     */
    onprocessinginstruction(start: number, endIndex: number): void {
        this.endIndex = endIndex;
        const value = this.getSlice(start, endIndex);

        if (this.cbs.onprocessinginstruction) {
            // The closing `?` of `?>` belongs to the data, not to the name.
            const name = this.getInstructionName(
                value.endsWith("?") ? value.slice(0, -1) : value,
            );
            this.cbs.onprocessinginstruction(`?${name}`, `?${value}`);
        }

        // Set `startIndex` for next node
        this.startIndex = endIndex + 1;
    }

    /**
     * @param start Start index for the current parser event.
     * @param endIndex End index for the current parser event.
     * @param offset Offset applied when computing parser indices.
     * @internal
     */
    oncomment(start: number, endIndex: number, offset: number): void {
        this.endIndex = endIndex;

        this.cbs.oncomment?.(this.getSlice(start, endIndex - offset));
        this.cbs.oncommentend?.();

        // Set `startIndex` for next node
        this.startIndex = endIndex + 1;
    }

    /**
     * @param start Start index for the current parser event.
     * @param endIndex End index for the current parser event.
     * @param offset Offset applied when computing parser indices.
     * @internal
     */
    oncdata(start: number, endIndex: number, offset: number): void {
        this.endIndex = endIndex;
        const value = this.getSlice(start, endIndex - offset);

        if (!this.htmlMode || this.options.recognizeCDATA) {
            this.cbs.oncdatastart?.();
            this.cbs.ontext?.(value);
            this.cbs.oncdataend?.();
        } else if (this.isCurrentNodeForeign()) {
            this.cbs.ontext?.(value);
        } else {
            this.cbs.oncomment?.(`[CDATA[${value}]]`);
            this.cbs.oncommentend?.();
        }

        // Set `startIndex` for next node
        this.startIndex = endIndex + 1;
    }

    /** @internal */
    onend(): void {
        // A trailing callback can reset or pause the parser before cleanup.
        if (this.ended && this.tokenizer.running && this.writeIndex > 1) {
            // Keep the current tokenizer chunk and any chunks queued for resume().
            const released = this.buffers.splice(0, this.writeIndex - 1);
            for (const chunk of released) {
                this.bufferOffset += chunk.length;
            }
            this.writeIndex = 1;
        }

        if (this.cbs.onclosetag) {
            // Set the end index for all remaining tags
            this.endIndex = this.startIndex;
            for (let index = this.stack.length - 1; index >= 0; index--) {
                // A callback may have reset the parser.
                if (index >= this.stack.length) break;
                this.cbs.onclosetag(this.stack[index], true);
            }
        }
        this.cbs.onend?.();
    }

    /**
     * Resets the parser to a blank state, ready to parse a new HTML document.
     *
     * Call this only after `onend` has returned, or between `write()` calls to drop an unfinished document,
     * never from a handler callback. Otherwise, the old document's events can reach the new one, or parsing
     * can throw. `WritableStream` and `WebWritableStream` keep their decoder's state, so use a new stream per
     * document.
     */
    reset(): void {
        this.resets++;
        this.cbs.onreset?.();
        this.tokenizer.reset();
        this.tagname = "";
        this.attribname = "";
        this.attribvalue = "";
        this.attribs = null;
        this.stack.length = 0;
        this.openCounts = null;
        this.startIndex = 0;
        this.endIndex = 0;
        this.buffers.length = 0;
        this.specialPositions.length = 1;
        this.foreignContext.length = 0;
        this.foreignContext.unshift(ForeignContext.None);
        this.bufferOffset = 0;
        this.writeIndex = 0;
        this.ended = false;
        this.cbs.onparserinit?.(this);
    }

    /**
     * Resets the parser, then parses a complete document and
     * pushes it to the handler. Like `reset()`, don't call this
     * from inside a handler callback.
     * @param data Document to parse.
     */
    parseComplete(data: string): void {
        this.reset();
        this.end(data);
    }

    /**
     * Parses a chunk of data and calls the corresponding callbacks.
     * @param chunk Chunk to parse.
     */
    write(chunk: string): void {
        if (this.ended) {
            this.cbs.onerror?.(new Error(".write() after done!"));
            return;
        }

        this.buffers.push(chunk);
        if (this.tokenizer.running) {
            // Count the chunk first, as a callback may call `reset()`.
            this.writeIndex++;
            this.tokenizer.write(chunk);
        }
    }

    /**
     * Parses the end of the buffer and clears the stack, calls onend.
     * @param chunk Optional final chunk to parse.
     */
    end(chunk?: string): void {
        if (this.ended) {
            this.cbs.onerror?.(new Error(".end() after done!"));
            return;
        }

        if (chunk) this.write(chunk);
        this.ended = true;
        this.tokenizer.end();
    }

    /**
     * Pauses parsing. The parser won't emit events until `resume` is called.
     */
    pause(): void {
        this.tokenizer.pause();
    }

    /**
     * Resumes parsing after `pause` was called.
     */
    resume(): void {
        this.tokenizer.resume();

        while (
            this.tokenizer.running &&
            this.writeIndex < this.buffers.length
        ) {
            this.tokenizer.write(this.buffers[this.writeIndex++]);
        }

        if (this.ended) this.tokenizer.end();
    }
}
