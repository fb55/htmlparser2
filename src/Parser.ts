const { fromCodePoint } = String;

import Tokenizer, { type Callbacks, QuoteType } from "./Tokenizer.js";

const formTags = new Set([
    "input",
    "option",
    "optgroup",
    "select",
    "button",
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
]);
const ddtTags = new Set(["dd", "dt", "p"]);
const rtpTags = new Set(["rt", "rp"]);

const openImpliesClose = new Map<string, Set<string>>([
    ["colgroup", new Set(["colgroup"])],
    ["tr", new Set(["colgroup", "tr", "th", "td"])],
    ["th", new Set(["th", "td"])],
    ["td", new Set(["thead", "th", "td"])],
    ["body", new Set(["head", "link", "script"])],
    ["a", new Set(["a"])],
    ["li", new Set(["li", "p"])],
    ["p", pTag],
    ["h1", headingTags],
    ["h2", headingTags],
    ["h3", headingTags],
    ["h4", headingTags],
    ["h5", headingTags],
    ["h6", headingTags],
    ["select", formTags],
    ["input", formTags],
    ["button", formTags],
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
     * NOTE: If xmlMode is set to `true` then self-closing tags will always be recognized.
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
    onattribute(
        name: string,
        value: string,
        quote?: string | undefined | null,
    ): void;
    onopentag(
        name: string,
        attribs: { [s: string]: string },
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
    /**
     * Store the start index of the current open tag,
     * so we can update the start index for attributes.
     */
    private openTagStart = 0;

    private tagname = "";
    /**
     * Whether the pending start tag (`tagname`) has been pushed onto
     * `stack`. It is not pushed yet while implied closes fire, so a
     * same-named ancestor must not be mistaken for the pending tag.
     */
    private pendingTagPushed = false;
    /**
     * Whether a callback for the pending start tag (`onopentagname` or
     * `onattribute`) is currently running. Such a callback runs before
     * it is known whether the start tag token will complete, so an
     * `end()` from one defers `onend` (see `deferredEnd`).
     */
    private inStartTagCallback = false;
    /**
     * Whether `onend` was deferred because the parser was ended from a
     * start-tag callback. It is flushed once the pending token completes
     * (`endOpenTag`, so the tag is closed after its `onopentag`) or the
     * input runs out first (`write`/`resume` returning, so the unfinished
     * tag is dropped like one left unfinished at EOF).
     */
    private deferredEnd = false;
    private attribname = "";
    private attribvalue = "";
    private attribs: null | { [key: string]: string } = null;
    private readonly stack: string[] = [];
    /**
     * How many elements of each name `stack` holds, kept once the stack is
     * deeper than `STACK_SCAN_LIMIT`. Asking whether a name is open is then
     * one lookup instead of a scan of every open element.
     */
    private openCounts: Map<string, number> | null = null;
    private readonly foreignContext: ForeignContext[];
    private readonly cbs: Partial<Handler>;
    private readonly lowerCaseTagNames: boolean;
    private readonly lowerCaseAttributeNames: boolean;
    private readonly recognizeSelfClosing: boolean;
    /** We are parsing HTML. Inverse of the `xmlMode` option. */
    private readonly htmlMode: boolean;
    private readonly tokenizer: Tokenizer;

    private readonly buffers: string[] = [];
    private bufferOffset = 0;
    /** The index of the last written buffer. Used when resuming after a `pause()`. */
    private writeIndex = 0;
    /** Indicates whether the parser has finished running / `.end` has been called. */
    private ended = false;
    /**
     * How many times EOF has actually been emitted (`emitEnd` ran).
     * This lags `ended` while input queued behind a `pause()` is still
     * draining: that input is parsed normally, so only an emitted end
     * suppresses synthesizing implicit elements for buffered close
     * tags. A count, like `resets`, so a callback emitting EOF can be
     * detected by comparison.
     */
    private endsEmitted = 0;
    /**
     * Start index of the `</br>` token whose synthetic `br` is being
     * emitted, or -1. A callback that pauses, ends and resumes
     * re-enters `onclosetag` for the same token before the tokenizer
     * has advanced past it; that re-entrant call must not synthesize
     * it again. A distinct token drained by the same resume has a
     * different start index and is synthesized normally.
     */
    private synthesizingBrAt = -1;
    /** Counts `reset()` calls, so a callback's reset can be detected. */
    private resets = 0;
    /** The start index of the last event. */
    startIndex = 0;
    /** The end index of the last event. */
    endIndex = 0;

    constructor(
        cbs?: Partial<Handler> | null,
        private readonly options: ParserOptions = {},
    ) {
        this.cbs = cbs ?? {};
        this.htmlMode = !this.options.xmlMode;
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

    private emitOpenTag(name: string) {
        this.openTagStart = this.startIndex;
        this.tagname = name;
        this.pendingTagPushed = false;

        /*
         * The spec ignores a second <form> when one is already open.
         * Setting tagname to "" suppresses all downstream effects: attribs
         * stays null so endOpenTag is a no-op, and closeCurrentTag can't
         * match "" on the stack.
         */
        if (
            this.htmlMode &&
            name === "form" &&
            (this.openCounts
                ? this.openCounts.has("form")
                : this.stack.includes("form"))
        ) {
            this.tagname = "";
            return;
        }

        const { resets } = this;
        const impliesClose = this.htmlMode && openImpliesClose.get(name);

        if (impliesClose) {
            while (
                this.stack.length > 0 &&
                impliesClose.has(this.stack[this.stack.length - 1]) &&
                // The HTML table rule doesn't apply to an SVG or MathML `colgroup`.
                !(
                    this.stack[this.stack.length - 1] === "colgroup" &&
                    this.isInForeignContext()
                ) &&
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
            this.pendingTagPushed = true;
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
                if (name === "svg") {
                    this.foreignContext.push(ForeignContext.Svg);
                } else if (name === "math") {
                    this.foreignContext.push(ForeignContext.MathML);
                } else if (htmlIntegrationElements.has(name)) {
                    this.foreignContext.push(ForeignContext.None);
                }
            }
        }
        const wasInStartTagCallback = this.inStartTagCallback;
        this.inStartTagCallback = true;
        try {
            this.cbs.onopentagname?.(name);
        } finally {
            this.inStartTagCallback = wasInStartTagCallback;
        }
        if (this.cbs.onopentag && this.resets === resets) this.attribs = {};
    }

    private endOpenTag(isImplied: boolean) {
        this.startIndex = this.openTagStart;

        /*
         * The tag token is complete at this point. Clear `tagname` before
         * invoking callbacks so that a callback ending the parser does not
         * make `onend` mistake this tag for one left unfinished at EOF.
         */
        const name = this.tagname;
        this.tagname = "";
        this.pendingTagPushed = false;
        const { resets } = this;

        if (this.attribs) {
            this.cbs.onopentag?.(name, this.attribs, isImplied);
            // A callback may have reset the parser and started a new tag.
            if (this.resets === resets) this.attribs = null;
        }
        if (
            this.resets === resets &&
            this.cbs.onclosetag &&
            this.isVoidElement(name)
        ) {
            this.cbs.onclosetag(name, true);
        }
        // The token completed, so a deferred end can close the tag now.
        if (this.resets === resets) this.flushDeferredEnd();
    }

    /**
     * Pop the top element off the stack, emit a close event, and maintain
     * the open-name counts and the foreign context stack.
     * @param isImplied Whether this close is implied (not from an explicit end tag).
     * @param shouldEmitClose Whether to emit the close event. `false` drops an
     * unfinished start tag at EOF without an event.
     */
    private popElement(isImplied: boolean, shouldEmitClose = true): void {
        // biome-ignore lint/style/noNonNullAssertion: The element is guaranteed to exist.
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
        if (shouldEmitClose) this.cbs.onclosetag?.(element, isImplied);
    }

    private closeCurrentTag(isOpenImplied: boolean) {
        const name = this.tagname;
        const { resets } = this;
        this.endOpenTag(isOpenImplied);

        /*
         * Self-closing tags will be on the top of the stack, unless a
         * callback ended the parser and `onend` already closed (and
         * popped) it, or reset the parser.
         */
        if (
            this.resets === resets &&
            this.stack[this.stack.length - 1] === name
        ) {
            this.popElement(!isOpenImplied);
        }
    }

    /** Flush an `onend` deferred by a start-tag callback, if any. */
    private flushDeferredEnd(): void {
        /*
         * Still inside the callback, completion is not known yet; a
         * pause holds the end until `resume`.
         */
        if (
            !this.deferredEnd ||
            this.inStartTagCallback ||
            !this.tokenizer.running
        ) {
            return;
        }
        this.deferredEnd = false;
        this.emitEnd();
    }

    private emitEnd(): void {
        // A trailing callback can reset or pause the parser before cleanup.
        if (this.ended && this.tokenizer.running && this.writeIndex > 1) {
            // Keep the current tokenizer chunk and any chunks queued for resume().
            const released = this.buffers.splice(0, this.writeIndex - 1);
            for (const chunk of released) {
                this.bufferOffset += chunk.length;
            }
            this.writeIndex = 1;
        }
        this.endsEmitted++;
        // Set the end index for all remaining tags
        this.endIndex = this.startIndex;
        const { resets } = this;
        /*
         * Close (and pop) every remaining element, so that a callback
         * that ended the parser re-entrantly does not close an element
         * a second time when it returns.
         */
        while (this.stack.length > 0) {
            // A callback may have reset the parser.
            if (this.resets !== resets) break;
            /*
             * A start tag that never finished (EOF inside the tag, e.g.
             * in a quoted attribute value) is already on the stack, but
             * its `onopentag` never fired. Don't emit a close event for
             * it; the unfinished tag is dropped, as at EOF in a tag in
             * the HTML spec. Only a pending tag that was actually pushed
             * can be that entry: while implied closes fire it is not on
             * the stack yet, so a same-named ancestor is still closed.
             * Void elements are never pushed, so a pending void tag must
             * not suppress its parent's close.
             */
            const shouldDropPending =
                this.pendingTagPushed &&
                this.stack[this.stack.length - 1] === this.tagname;
            if (shouldDropPending) this.pendingTagPushed = false;
            this.popElement(true, !shouldDropPending);
        }
        this.cbs.onend?.();
    }

    private getInstructionName(value: string) {
        const index = value.search(reNameEnd);
        let name = index < 0 ? value : this.detach(value.substr(0, index));

        if (this.lowerCaseTagNames) {
            name = name.toLowerCase();
        }

        return name;
    }

    private getSlice(start: number, end: number) {
        if (start === end) {
            return "";
        }

        while (start - this.bufferOffset >= this.buffers[0].length) {
            this.shiftBuffer();
        }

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

    private detach(slice: string) {
        // V8 copies slices shorter than 13 characters; slicing a prefixed copy detaches longer ones from their source.
        return slice.length < 13 || this.options.detachStrings === false
            ? slice
            : ` ${slice}`.slice(1);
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
        const data = this.getSlice(start, endIndex);
        this.endIndex = endIndex - 1;
        this.cbs.ontext?.(data);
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

    /** @internal */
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
        const { resets } = this;
        this.endOpenTag(false);

        // Set `startIndex` for next node, unless a callback reset the parser.
        if (this.resets === resets) this.startIndex = endIndex + 1;
    }

    /**
     * @param start Start index for the current parser event.
     * @param endIndex End index for the current parser event.
     * @internal
     */
    onclosetag(start: number, endIndex: number): void {
        this.endIndex = endIndex;
        const name = this.readTagName(start, endIndex);
        const { resets, endsEmitted } = this;

        if (!this.isVoidElement(name)) {
            const pos =
                this.openCounts && !this.openCounts.has(name)
                    ? -1
                    : this.stack.lastIndexOf(name);
            if (pos !== -1) {
                // A callback may have reset the stack.
                while (this.resets === resets && this.stack.length > pos + 1) {
                    this.popElement(true);
                }
                if (this.resets === resets && this.stack.length === pos + 1) {
                    this.popElement(false);
                }
            } else if (this.htmlMode && name === "p" && endsEmitted === 0) {
                /*
                 * Implicit open before close. Not once EOF has been
                 * emitted (a reentrant `end()` already popped the
                 * matching element, so a buffered `</p>` must not
                 * synthesize a new one after `onend`); input still
                 * draining after a pause has not reached EOF yet.
                 */
                this.emitOpenTag("p");
                if (this.resets === resets) this.closeCurrentTag(true);
            }
        } else if (
            this.htmlMode &&
            name === "br" &&
            endsEmitted === 0 &&
            this.synthesizingBrAt !== start
        ) {
            // We can't use `emitOpenTag` for implicit open, as `br` would be implicitly closed.
            const { synthesizingBrAt } = this;
            this.synthesizingBrAt = start;
            try {
                this.cbs.onopentagname?.("br");
                // A callback may have ended (and emitted EOF) or reset.
                if (
                    this.resets === resets &&
                    this.endsEmitted === endsEmitted
                ) {
                    this.cbs.onopentag?.("br", {}, true);
                }
                if (
                    this.resets === resets &&
                    this.endsEmitted === endsEmitted
                ) {
                    this.cbs.onclosetag?.("br", false);
                }
            } finally {
                if (this.resets === resets) {
                    this.synthesizingBrAt = synthesizingBrAt;
                }
            }
        }

        // Set `startIndex` for next node, unless a callback reset the parser.
        if (this.resets === resets) this.startIndex = endIndex + 1;
    }

    /**
     * @param endIndex End index for the current parser event.
     * @internal
     */
    onselfclosingtag(endIndex: number): void {
        this.endIndex = endIndex;
        if (this.recognizeSelfClosing || this.isInForeignContext()) {
            const { resets } = this;
            this.closeCurrentTag(false);

            // Set `startIndex` for next node, unless a callback reset the parser.
            if (this.resets === resets) this.startIndex = endIndex + 1;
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

        const wasInStartTagCallback = this.inStartTagCallback;
        this.inStartTagCallback = true;
        try {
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
        } finally {
            this.inStartTagCallback = wasInStartTagCallback;
        }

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
            const name = this.getInstructionName(value);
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
        /*
         * Ended from a start-tag callback (`onopentagname`/
         * `onattribute`): whether the pending token completes is not
         * known yet, so defer until it does (`endOpenTag`) or the input
         * runs out (`write`/`resume` returning).
         */
        if (this.inStartTagCallback) {
            this.deferredEnd = true;
            return;
        }
        this.emitEnd();
    }

    /**
     * Resets the parser to a blank state, ready to parse a new HTML document
     */
    reset(): void {
        this.resets++;
        this.cbs.onreset?.();
        this.tokenizer.reset();
        this.tagname = "";
        this.pendingTagPushed = false;
        this.inStartTagCallback = false;
        this.deferredEnd = false;
        this.attribname = "";
        this.attribvalue = "";
        this.attribs = null;
        this.stack.length = 0;
        this.openCounts = null;
        this.startIndex = 0;
        this.endIndex = 0;
        this.cbs.onparserinit?.(this);
        this.buffers.length = 0;
        this.foreignContext.length = 0;
        this.foreignContext.unshift(ForeignContext.None);
        this.bufferOffset = 0;
        this.writeIndex = 0;
        this.ended = false;
        this.endsEmitted = 0;
        this.synthesizingBrAt = -1;
    }

    /**
     * Resets the parser, then parses a complete document and
     * pushes it to the handler.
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
            /*
             * A start-tag callback may have ended the parser and
             * deferred `onend`; the input has now run out without the
             * pending token completing, so flush it (dropping the
             * unfinished tag). A pause holds it until `resume`.
             */
            this.flushDeferredEnd();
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
        // Flush an end deferred by a start-tag callback that also paused.
        this.flushDeferredEnd();
    }
}
