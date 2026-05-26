import type { KPNode } from "./knuth-plass";

export interface ShapedToken {
  kind: "word" | "space" | "punct" | "soft-hyphen";
  text: string;
  width: number;
  data?: unknown;
}

export interface KPFromTokensOptions {
  spaceStretchFactor?: number;
  spaceShrinkFactor?: number;
  softHyphenPenalty?: number;
}

export function shapedTokensToKPNodes(
  tokens: ShapedToken[],
  options?: KPFromTokensOptions,
): KPNode[] {
  const spaceStretchFactor = options?.spaceStretchFactor ?? 0.5;
  const spaceShrinkFactor = options?.spaceShrinkFactor ?? 0.3;
  const softHyphenPenalty = options?.softHyphenPenalty ?? 50;

  const nodes: KPNode[] = [];

  for (const token of tokens) {
    if (token.kind === "space") {
      nodes.push({
        type: "glue",
        width: token.width,
        stretch: token.width * spaceStretchFactor,
        shrink: token.width * spaceShrinkFactor,
      });
    } else if (token.kind === "soft-hyphen") {
      nodes.push({
        type: "penalty",
        width: token.width,
        penalty: softHyphenPenalty,
        flagged: true,
        text: token.text || "-",
      });
    } else {
      nodes.push({
        type: "box",
        width: token.width,
        text: token.text,
        data: token.data,
      });
    }
  }

  nodes.push({
    type: "penalty",
    width: 0,
    penalty: -Infinity,
  });

  return nodes;
}
