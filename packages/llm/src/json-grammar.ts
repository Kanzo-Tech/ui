/**
 * **A JSON Schema as the grammar of the one way to write its values** — `JSON.stringify(value, null, 2)`'s
 * layout, and nothing else: a newline and two spaces a level before each member and element, `": "`
 * after a key, and `{}` or `[]` when empty. The EBNF is XGrammar's, the dialect WebLLM's
 * `response_format: { type: "grammar" }` takes.
 *
 * Why not WebLLM's own `json_object`: it compiles the schema with XGrammar's `any_whitespace` on and
 * no bound on it, and the model then writes whitespace for as long as it is let. Measured on an Apple
 * M4 Pro with Qwen3-4B, Ask's own prompts: 2 of 7 calls wrote nothing but newlines from their fifth
 * member on, until the 2,000 tokens they were allowed ran out (80 s); unbounded, a call runs to the
 * end of the context, and a Task asks three times. Under this layout, 13 of Ask's calls all ended by themselves, in 6–42 s.
 * The layout is the one the model writes when nothing stops it, so it is held to its own habit, not
 * to a new one. What would reverse it: WebLLM taking XGrammar's `any_whitespace: false` (or a bound
 * on it) for `json_object`; then this module goes and the schema is passed as it is.
 *
 * **The keywords Kanzo's Tasks write, and no others.** `type` (one or a list), `properties`,
 * `required`, `additionalProperties: false`, `items`, `minItems`, `maxItems`, `enum`, `const`,
 * `anyOf`, `oneOf`, and an anchored `pattern` of literals, classes, groups and `* + ?`; `description`,
 * `title`, `default`, `$schema`, `minimum`, `maximum` and `format` say nothing the grammar holds. Any
 * other keyword is refused, by name, rather than read as something it is not. As XGrammar's strict
 * mode reads one, an object without `additionalProperties` admits no other member. A bound the grammar
 * does not hold — a number's range — is the schema's validation's, after the answer.
 */

type Schema = boolean | { readonly [keyword: string]: unknown };

/** Said of what the grammar holds; read and checked nowhere else. */
const IGNORED = new Set(["description", "title", "default", "$schema", "minimum", "maximum", "format", "examples"]);
const READ = new Set(["type", "properties", "required", "additionalProperties", "items", "minItems", "maxItems", "enum", "const", "anyOf", "oneOf", "pattern"]);

const unsupported = (at: string, what: string) => new TypeError(`A JSON Schema the local model cannot be held to, at ${at || "/"}: ${what}`);

/** An EBNF string literal. */
const literal = (text: string) => `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;

/** A JSON value written whole, as `JSON.stringify` writes it — an `enum`'s or a `const`'s. */
const value = (v: unknown) => literal(JSON.stringify(v));

/** The characters of a JSON string, between its quotes (RFC 8259, section 7). */
const CHAR = `([^"\\\\\\x00-\\x1f] | "\\\\" (["\\\\/bfnrt] | "u" [0-9a-fA-F] [0-9a-fA-F] [0-9a-fA-F] [0-9a-fA-F]))`;
const NUMBER = `"-"? ("0" | [1-9] [0-9]*) ("." [0-9]+)? ([eE] [+\\-]? [0-9]+)?`;
const INTEGER = `"-"? ("0" | [1-9] [0-9]*)`;

/**
 * An anchored `pattern` as EBNF, inside a JSON string: literals, `\` escapes of punctuation, classes
 * (not negated), groups with `|`, and `* + ?`. Nothing it matches may need escaping in JSON — a quote,
 * a backslash or a control character — since the model writes the string's characters as they are.
 */
export function patternGrammar(pattern: string, at: string): string {
  if (!pattern.startsWith("^") || !pattern.endsWith("$") || pattern.endsWith("\\$")) {
    throw unsupported(at, `the pattern ${pattern} is not anchored at both ends`);
  }
  const source = pattern.slice(1, -1);
  let i = 0;
  const plain = (c: string) => {
    if (c === '"' || c === "\\" || c < " ") throw unsupported(at, `the pattern ${pattern} matches a character JSON escapes`);
    return c;
  };
  const alternatives = (): string[] => {
    const options = [sequence()];
    while (source[i] === "|") {
      i++;
      options.push(sequence());
    }
    return options;
  };
  const sequence = (): string => {
    const items: string[] = [];
    while (i < source.length && source[i] !== "|" && source[i] !== ")") {
      let atom: string;
      const c = source[i++]!;
      if (c === "(") {
        atom = `(${alternatives().join(" | ")})`;
        if (source[i++] !== ")") throw unsupported(at, `the pattern ${pattern} has an unclosed group`);
      } else if (c === "[") {
        if (source[i] === "^") throw unsupported(at, `the pattern ${pattern} has a negated class`);
        let body = "";
        while (i < source.length && source[i] !== "]") {
          const d = source[i++]!;
          if (d === "\\") body += `\\${plain(source[i++] ?? "")}`;
          else body += d === "-" ? "-" : plain(d);
        }
        if (source[i++] !== "]") throw unsupported(at, `the pattern ${pattern} has an unclosed class`);
        atom = `[${body}]`;
      } else if (c === "\\") {
        const d = source[i++] ?? "";
        if (/[A-Za-z0-9]/.test(d)) throw unsupported(at, `the pattern ${pattern} uses \\${d}`);
        atom = literal(plain(d));
      } else if ("^$.{}*+?".includes(c)) {
        throw unsupported(at, `the pattern ${pattern} uses ${c} where only a literal, a class or a group is read`);
      } else {
        atom = literal(plain(c));
      }
      const q = source[i];
      if (q === "*" || q === "+" || q === "?") {
        atom += q;
        i++;
      }
      // Literals side by side are one: `"name"`, not `"n" "a" "m" "e"`.
      const before = items.at(-1);
      if (before?.endsWith('"') && atom.startsWith('"') && atom.endsWith('"')) items[items.length - 1] = `${before.slice(0, -1)}${atom.slice(1)}`;
      else items.push(atom);
    }
    return items.length === 0 ? '""' : items.join(" ");
  };
  const options = alternatives();
  if (i !== source.length) throw unsupported(at, `the pattern ${pattern} closes a group it never opened`);
  return options.length === 1 ? options[0]! : `(${options.join(" | ")})`;
}

/**
 * `schema` as an XGrammar EBNF whose `root` is the value, written as `JSON.stringify(value, null, 2)`
 * writes it. Throws a `TypeError` naming the keyword and its JSON Pointer when the schema uses one the
 * grammar cannot hold.
 */
export function jsonGrammar(schema: Schema): string {
  const rules: string[] = [];
  let n = 0;
  const rule = (body: string) => {
    const name = `r${n++}`;
    rules.push(`${name} ::= ${body}`);
    return name;
  };
  /** The newline and indentation before something at `depth`. */
  const line = (depth: number) => literal(`\n${"  ".repeat(depth)}`);

  const node = (s: Schema, at: string, depth: number): string => {
    if (s === true) throw unsupported(at, "`true` admits any value");
    if (s === false) throw unsupported(at, "`false` admits no value");
    for (const key of Object.keys(s)) {
      if (!READ.has(key) && !IGNORED.has(key)) throw unsupported(at, `the keyword ${key}`);
    }
    if (s.const !== undefined) return value(s.const);
    if (Array.isArray(s.enum)) {
      if (!s.enum.length) throw unsupported(at, "an empty enum, which admits no value");
      return `(${s.enum.map(value).join(" | ")})`;
    }
    const options = (s.anyOf ?? s.oneOf) as Schema[] | undefined;
    if (options) {
      if (!options.length) throw unsupported(at, `an empty ${s.anyOf ? "anyOf" : "oneOf"}, which admits no value`);
      const rest = Object.fromEntries(Object.entries(s).filter(([key]) => key !== "anyOf" && key !== "oneOf"));
      // A case is read with the keywords beside `anyOf` — its `type`, say — as JSON Schema reads them together.
      return `(${options.map((o, k) => node(typeof o === "object" ? { ...rest, ...o } : o, `${at}/${s.anyOf ? "anyOf" : "oneOf"}/${k}`, depth)).join(" | ")})`;
    }
    const types = (Array.isArray(s.type) ? s.type : [s.type]) as (string | undefined)[];
    if (types.length > 1) return `(${types.map((type) => node({ ...s, type }, at, depth)).join(" | ")})`;
    switch (types[0]) {
      case "string":
        return rule(`"\\"" ${typeof s.pattern === "string" ? patternGrammar(s.pattern, `${at}/pattern`) : `${CHAR}*`} "\\""`);
      case "number":
        return rule(NUMBER);
      case "integer":
        return rule(INTEGER);
      case "boolean":
        return `("true" | "false")`;
      case "null":
        return `"null"`;
      case "array":
        return array(s, at, depth);
      case "object":
        return object(s, at, depth);
      default:
        throw unsupported(at, types[0] === undefined ? "a schema with no type" : `the type ${types[0]}`);
    }
  };

  const array = (s: { readonly [keyword: string]: unknown }, at: string, depth: number): string => {
    if (s.items === undefined || Array.isArray(s.items)) throw unsupported(`${at}/items`, "an array's items must be one schema");
    const min = (s.minItems as number | undefined) ?? 0;
    const max = s.maxItems as number | undefined;
    if (max !== undefined && max < min) throw unsupported(at, "maxItems is below minItems");
    const item = node(s.items as Schema, `${at}/items`, depth + 1);
    const first = `${line(depth + 1)} ${item}`;
    const next = `"," ${line(depth + 1)} ${item}`;
    // The first element, then those the minimum asks for, then the rest each optional, to the maximum.
    let more = max === undefined ? `(${next})*` : "";
    if (max !== undefined) for (let k = Math.max(min, 1); k < max; k++) more = `(${next} ${more})?`;
    const required = Array.from({ length: Math.max(min - 1, 0) }, () => next).join(" ");
    const filled = `"[" ${first} ${required} ${more} ${line(depth)} "]"`;
    if (max === 0) return `"[]"`;
    return rule(min === 0 ? `${filled} | "[]"` : filled);
  };

  const object = (s: { readonly [keyword: string]: unknown }, at: string, depth: number): string => {
    if (s.additionalProperties !== undefined && s.additionalProperties !== false) {
      throw unsupported(`${at}/additionalProperties`, "an object must list its members");
    }
    const properties = Object.entries((s.properties ?? {}) as Record<string, Schema>);
    const required = new Set((s.required ?? []) as string[]);
    for (const name of required) if (!properties.some(([key]) => key === name)) throw unsupported(`${at}/required`, `${name} is required and never described`);
    const member = properties.map(([key, sub]) => `${line(depth + 1)} ${literal(JSON.stringify(key))} ": " ${node(sub, `${at}/properties/${key}`, depth + 1)}`);
    // `after[k]`: the members from k on, once one is written — each behind a comma. `from[k]`: the
    // members from k on, none written yet. A required member cannot be passed over in either.
    const after: string[] = [];
    const from: (string | undefined)[] = [];
    after[properties.length] = '""';
    from[properties.length] = undefined;
    for (let k = properties.length - 1; k >= 0; k--) {
      const [key] = properties[k]!;
      const taken = `"," ${member[k]} ${after[k + 1]}`;
      after[k] = rule(required.has(key) ? taken : `${taken} | ${after[k + 1]}`);
      const first = `${member[k]} ${after[k + 1]}`;
      from[k] = rule(required.has(key) || from[k + 1] === undefined ? first : `${first} | ${from[k + 1]}`);
    }
    const filled = from[0] === undefined ? undefined : `"{" ${from[0]} ${line(depth)} "}"`;
    if (!filled) return `"{}"`;
    return rule(required.size === 0 ? `${filled} | "{}"` : filled);
  };

  const root = node(schema, "", 0);
  return [`root ::= ${root}`, ...rules].join("\n");
}
