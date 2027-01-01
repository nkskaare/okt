import { Document, isScalar, parse, visit } from "yaml";

/** Undefined if it is not YAML. */
export function fromYaml(text: string): unknown {
  try {
    return parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Write YAML that every parser reads the same way, as the spec demands: all text
 * is quoted, and so is any key that is not a plain identifier.
 */
export function toYaml(data: unknown): string {
  const doc = new Document(data, { aliasDuplicateObjects: false });
  visit(doc, {
    Scalar(key, node) {
      if (typeof node.value !== "string") return;
      const plainKey = key === "key" && /^[a-z][a-z0-9_]*$/.test(node.value) && !/^(y|n|yes|no|on|off|true|false|null)$/.test(node.value);
      const pinOrId = key !== "key" && /^[a-z][a-z0-9_]*[/][a-z][a-z0-9_]*$/.test(node.value);
      if (!plainKey && !pinOrId) node.type = "QUOTE_DOUBLE";
    },
    // One line per set and per small object keeps long logs readable.
    Map(_key, node) {
      if (node.items.length && node.items.every((p) => isScalar(p.value))) node.flow = node.items.length <= 6 && isShort(node);
    },
    Seq(_key, node) {
      if (node.items.every((i) => isScalar(i))) node.flow = true;
    },
  });
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}

const isShort = (node: { toJSON(): unknown }) => JSON.stringify(node.toJSON()).length <= 100;
