export type KPNode = KPBox | KPGlue | KPPenalty;

export interface KPBox {
  type: "box";
  width: number;
  text: string;
  data?: unknown;
}

export interface KPGlue {
  type: "glue";
  width: number;
  stretch: number;
  shrink: number;
}

export interface KPPenalty {
  type: "penalty";
  width: number;
  penalty: number;
  flagged?: boolean;
  text?: string;
}

export interface KPBreakpoint {
  position: number;
  demerits: number;
  line: number;
  fitnessClass: number;
  previous: KPBreakpoint | null;
}

interface ActiveBreakpoint extends KPBreakpoint {
  breakIndex: number;
  flagged: boolean;
}

interface PrefixSums {
  width: number[];
  stretch: number[];
  shrink: number[];
}

export function buildPrefixSums(nodes: KPNode[]): PrefixSums {
  const width = new Array<number>(nodes.length + 1).fill(0);
  const stretch = new Array<number>(nodes.length + 1).fill(0);
  const shrink = new Array<number>(nodes.length + 1).fill(0);

  for (let i = 0; i < nodes.length; i++) {
    width[i + 1] = width[i];
    stretch[i + 1] = stretch[i];
    shrink[i + 1] = shrink[i];

    const node = nodes[i];
    if (node.type === "box") {
      width[i + 1] += node.width;
    } else if (node.type === "glue") {
      width[i + 1] += node.width;
      stretch[i + 1] += node.stretch;
      shrink[i + 1] += node.shrink;
    }
  }

  return { width, stretch, shrink };
}

function widthBetween(prefix: PrefixSums, start: number, end: number): number {
  return prefix.width[end] - prefix.width[start];
}

function stretchBetween(
  prefix: PrefixSums,
  start: number,
  end: number,
): number {
  return prefix.stretch[end] - prefix.stretch[start];
}

function shrinkBetween(prefix: PrefixSums, start: number, end: number): number {
  return prefix.shrink[end] - prefix.shrink[start];
}

function isLegalBreakpoint(nodes: KPNode[], i: number): boolean {
  const node = nodes[i];
  if (!node) return false;

  if (node.type === "glue") {
    return i > 0 && nodes[i - 1]?.type === "box";
  }

  if (node.type === "penalty") {
    return node.penalty < Number.POSITIVE_INFINITY;
  }

  return false;
}

function computeAdjustmentRatio(
  prefix: PrefixSums,
  nodes: KPNode[],
  start: number,
  end: number,
  lineWidth: number,
): number {
  const endNode = nodes[end];
  let width = widthBetween(prefix, start, end);

  if (endNode?.type === "penalty") {
    width += endNode.width;
  }

  const diff = lineWidth - width;

  if (diff > 0) {
    const stretch = stretchBetween(prefix, start, end);
    if (stretch <= 0) return Number.POSITIVE_INFINITY;
    return diff / stretch;
  }

  if (diff < 0) {
    const shrink = shrinkBetween(prefix, start, end);
    if (shrink <= 0) return Number.POSITIVE_INFINITY;
    return diff / shrink;
  }

  return 0;
}

function computeBadness(ratio: number): number {
  const badness = 100 * Math.abs(ratio) ** 3;
  return Math.min(10000, badness);
}

function getFitnessClass(ratio: number): number {
  if (ratio < -0.5) return 0;
  if (ratio <= 0.5) return 1;
  if (ratio <= 1) return 2;
  return 3;
}

export function knuthPlassBreaks(
  nodes: KPNode[],
  lineWidth: number,
  options?: {
    tolerance?: number;
    linePenalty?: number;
    fitnessPenalty?: number;
    flaggedPenalty?: number;
    maxTolerance?: number;
    emergencyPass?: boolean;
  },
): number[] {
  const tolerance = options?.tolerance ?? 3;
  const linePenalty = options?.linePenalty ?? 10;
  const fitnessPenalty = options?.fitnessPenalty ?? 100;
  const flaggedPenalty = options?.flaggedPenalty ?? 100;
  const maxTolerance = options?.maxTolerance ?? 8;
  const emergencyPass = options?.emergencyPass ?? true;

  const prefix = buildPrefixSums(nodes);

  const runPass = (passTolerance: number): ActiveBreakpoint | null => {
    let active: ActiveBreakpoint[] = [
      {
        position: 0,
        breakIndex: -1,
        demerits: 0,
        line: 0,
        fitnessClass: 1,
        flagged: false,
        previous: null,
      },
    ];

    for (let i = 0; i < nodes.length; i++) {
      if (!isLegalBreakpoint(nodes, i)) continue;

      const node = nodes[i];
      const forcedBreak = node.type === "penalty" && node.penalty === -Infinity;
      const candidatesByLineAndFitness = new Map<string, ActiveBreakpoint>();
      const nextActive: ActiveBreakpoint[] = [];

      for (const bp of active) {
        const ratio = computeAdjustmentRatio(
          prefix,
          nodes,
          bp.position,
          i,
          lineWidth,
        );

        const tooTight = ratio < -1;
        const tooLoose = ratio > passTolerance;

        if (!tooTight && !forcedBreak) {
          nextActive.push(bp);
        }

        if (tooTight) {
          continue;
        }

        if (tooLoose && !forcedBreak) {
          continue;
        }

        if (!Number.isFinite(ratio)) {
          continue;
        }

        const badness = computeBadness(ratio);
        const fitnessClass = getFitnessClass(ratio);

        let demerits = (linePenalty + badness) ** 2;

        if (node.type === "penalty") {
          if (node.penalty >= 0) {
            demerits += node.penalty ** 2;
          } else if (node.penalty !== -Infinity) {
            demerits -= node.penalty ** 2;
          }

          if (node.flagged && bp.flagged) {
            demerits += flaggedPenalty;
          }
        }

        if (Math.abs(fitnessClass - bp.fitnessClass) > 1) {
          demerits += fitnessPenalty;
        }

        demerits += bp.demerits;

        const candidate: ActiveBreakpoint = {
          position: i + 1,
          breakIndex: i,
          demerits,
          line: bp.line + 1,
          fitnessClass,
          flagged: node.type === "penalty" && Boolean(node.flagged),
          previous: bp,
        };

        const key = `${candidate.line}:${candidate.fitnessClass}`;
        const existing = candidatesByLineAndFitness.get(key);

        if (!existing || candidate.demerits < existing.demerits) {
          candidatesByLineAndFitness.set(key, candidate);
        }
      }

      if (candidatesByLineAndFitness.size > 0) {
        nextActive.push(...candidatesByLineAndFitness.values());
      }

      active = nextActive;
      if (active.length === 0) {
        break;
      }
    }

    let best: ActiveBreakpoint | null = null;
    for (const bp of active) {
      if (bp.position !== nodes.length) continue;
      if (!best || bp.demerits < best.demerits) {
        best = bp;
      }
    }

    return best;
  };

  let best: ActiveBreakpoint | null = runPass(tolerance);

  if (!best && emergencyPass) {
    let passTolerance = Math.max(tolerance + 1, 4);

    while (!best && passTolerance <= maxTolerance) {
      best = runPass(passTolerance);
      passTolerance += 1;
    }
  }

  if (!best) {
    throw new Error("No feasible line breaks found.");
  }

  const breaks: number[] = [];
  let current: KPBreakpoint | null = best;

  while (current && current.previous) {
    breaks.push(current.position);
    current = current.previous;
  }

  breaks.reverse();
  return breaks;
}
