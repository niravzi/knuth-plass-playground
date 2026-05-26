import { useEffect, useMemo, useState } from "react";
import { measureNaturalWidth, prepareWithSegments } from "@chenglou/pretext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { knuthPlassBreaks, type KPNode } from "@/lib/knuth-plass";
import {
  shapedTokensToKPNodes,
  type ShapedToken,
} from "@/lib/pretext-to-knuth-plass-adapter";
import { cn } from "./lib/utils";

const SAMPLE_TEXT =
  "Мой блог уже по­крыл­ся пылью: не бы­ло ни но­во­год­не­го пос­та, ни гнев­ных вы­се­ров на ме­лоч­ные про­бле­мы, а ран­дом­ные чет­вер­ги за­бы­лись да­же са­мы­ми за­яд­лы­ми их фа­на­та­ми. Это не по­то­му, что не о чем пи­сать, а по­то­му что пи­сать нет вре­ме­ни и вдох­но­ве­ния. Не­ко­то­рые те­мы, ко­неч­но, да­ют вдох­но­ве­ния черк­нуть гнев­ный вы­сер на па­ру эк­ра­нов, но по­том я са­жусь, ду­маю об этом и по­ни­маю, что ни­ко­го не хо­чу оби­деть и луч­ше про­мол­чу. Мо­жет так и на­до — я пы­та­юсь, ста­ра­юсь оста­вать­ся в пре­де­лах аде­кват­нос­ти, и по­рой прос­то что-то при­нять как дан­ное и не вы­бле­вы­вать не­га­тив на пуб­ли­ку, это вер­ный спо­соб не из­ме­нять этим прин­ци­пам. Но я все же хо­тел бы что-то на­пи­сать, по­то­му как вре­мя труд­ное… А ког­да оно труд­ное, зна­чит нуж­но най­ти ча­сик на кон­чен­ный по­стик, ко­то­рый по­том, мо­жет че­рез па­ру лет, бу­ду пе­ре­чи­ты­вать и бла­го­да­рить об­сто­я­тельст­ва за то, что они сло­жи­лись в по­зи­тив­ную сто­ро­ну. Если ко­неч­но, они сло­жат­ся в та­кую сто­ро­ну. Хо­тя по­ка, ко­неч­но, ни­че­го на это не на­ме­ка­ет.";

type RenderToken = {
  id: string;
  type: "box" | "space";
  text: string;
  width: number;
};

type JustifiedLine = {
  id: string;
  width: number;
  isLast: boolean;
  text: string;
  tokens: RenderToken[];
  spaceWidth: number;
};

const SOFT_HYPHEN = "\u00AD";

function isSpaceKind(kind: string): boolean {
  return (
    kind === "space" ||
    kind === "preserved-space" ||
    kind === "tab" ||
    kind === "glue"
  );
}

function isSoftHyphenKind(kind: string): boolean {
  return kind === "soft-hyphen";
}

function classifyTokenKind(text: string): "word" | "punct" {
  return /[\p{L}\p{N}]/u.test(text) ? "word" : "punct";
}

function buildParagraphTokens(
  prepared: ReturnType<typeof prepareWithSegments>,
): ShapedToken[][] {
  const paragraphs: ShapedToken[][] = [];
  let current: ShapedToken[] = [];
  const discretionaryHyphenWidth = prepared.discretionaryHyphenWidth ?? 0;

  for (let i = 0; i < prepared.segments.length; i++) {
    const kind = prepared.kinds[i];
    const text = prepared.segments[i];
    const width = prepared.widths[i];

    if (kind === "hard-break") {
      paragraphs.push(current);
      current = [];
      continue;
    }

    if (isSoftHyphenKind(kind)) {
      current.push({
        kind: "soft-hyphen",
        text: "-",
        width: discretionaryHyphenWidth,
      });
      continue;
    }

    if (!text) continue;

    if (isSpaceKind(kind)) {
      current.push({ kind: "space", text, width });
      continue;
    }

    current.push({
      kind: classifyTokenKind(text),
      text,
      width,
    });
  }

  paragraphs.push(current);
  return paragraphs;
}

function buildGreedyFallbackLines(
  paragraph: ShapedToken[],
  maxWidth: number,
  paragraphIndex: number,
): JustifiedLine[] {
  if (paragraph.length === 0) {
    return [
      {
        id: `paragraph-${paragraphIndex}-fallback-empty`,
        width: 0,
        isLast: true,
        text: "",
        tokens: [],
        spaceWidth: 0,
      },
    ];
  }

  const lines: JustifiedLine[] = [];
  let start = 0;

  while (start < paragraph.length) {
    let width = 0;
    let end = start;
    let lastBreak = -1;

    while (end < paragraph.length) {
      const token = paragraph[end];
      const tokenWidth = token.kind === "soft-hyphen" ? 0 : token.width;
      const nextWidth = width + tokenWidth;

      if (token.kind === "space") {
        lastBreak = end + 1;
      } else if (token.kind === "soft-hyphen") {
        lastBreak = end + 1;
      }

      if (nextWidth > maxWidth && end > start) {
        break;
      }

      width = nextWidth;
      end += 1;
    }

    if (end < paragraph.length && lastBreak > start) {
      end = lastBreak;
    } else if (end === start) {
      end = start + 1;
    }

    const nodes = shapedTokensToKPNodes(paragraph.slice(start, end));
    const lineNodes = nodes.slice(0, -1);

    lines.push(
      lineFromNodes(
        lineNodes,
        maxWidth,
        end >= paragraph.length,
        `paragraph-${paragraphIndex}-fallback-line-${lines.length}`,
      ),
    );

    start = end;
  }

  return lines;
}

function trimTrailingSpaces(nodes: KPNode[]): KPNode[] {
  let end = nodes.length;
  while (end > 0 && nodes[end - 1]?.type === "glue") {
    end -= 1;
  }
  return nodes.slice(0, end);
}

function coalesceAdjacentBoxes(tokens: RenderToken[]): RenderToken[] {
  const merged: RenderToken[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const prev = merged[merged.length - 1];

    if (token.type === "box" && prev?.type === "box") {
      prev.text += token.text;
      prev.width += token.width;
      continue;
    }

    merged.push({ ...token });
  }

  return merged;
}

function lineFromNodes(
  nodes: KPNode[],
  maxWidth: number,
  isLast: boolean,
  id: string,
): JustifiedLine {
  const trimmedNodes = trimTrailingSpaces(nodes);
  const rawTokens: RenderToken[] = [];

  for (let i = 0; i < trimmedNodes.length; i++) {
    const node = trimmedNodes[i];
    if (node.type === "box") {
      rawTokens.push({
        id: `${id}-box-${i}`,
        type: "box",
        text: node.text,
        width: node.width,
      });
      continue;
    }

    if (node.type === "glue") {
      rawTokens.push({
        id: `${id}-space-${i}`,
        type: "space",
        text: " ",
        width: node.width,
      });
      continue;
    }

    if (node.type !== "penalty") {
      continue;
    }

    const isLineEndPenalty = i === trimmedNodes.length - 1;

    if (isLineEndPenalty && node.text) {
      rawTokens.push({
        id: `${id}-penalty-${i}`,
        type: "box",
        text: node.text,
        width: node.width,
      });
      continue;
    }

    // Keep discretionary break markers in copy/paste text without changing layout.
    if (node.flagged) {
      rawTokens.push({
        id: `${id}-soft-hyphen-${i}`,
        type: "box",
        text: SOFT_HYPHEN,
        width: 0,
      });
    }
  }

  const tokens = coalesceAdjacentBoxes(rawTokens);

  const baseWidth = tokens.reduce((sum, token) => sum + token.width, 0);
  const spaceCount = tokens.filter((token) => token.type === "space").length;
  const extraPerSpace =
    !isLast && spaceCount > 0 ? (maxWidth - baseWidth) / spaceCount : 0;
  const spaceWidth = Math.max(0, extraPerSpace);

  return {
    id,
    width: baseWidth,
    isLast,
    text: tokens.map((token) => token.text).join(""),
    tokens,
    spaceWidth,
  };
}

function buildKnuthPlassLines(
  prepared: ReturnType<typeof prepareWithSegments>,
  maxWidth: number,
  options?: {
    tolerance?: number;
    linePenalty?: number;
    fitnessPenalty?: number;
    flaggedPenalty?: number;
    maxTolerance?: number;
    emergencyPass?: boolean;
  },
): JustifiedLine[] {
  const paragraphs = buildParagraphTokens(prepared);
  const allLines: JustifiedLine[] = [];

  for (let p = 0; p < paragraphs.length; p++) {
    const paragraph = paragraphs[p];

    if (paragraph.length === 0) {
      allLines.push({
        id: `paragraph-${p}-empty`,
        width: 0,
        isLast: true,
        text: "",
        tokens: [],
        spaceWidth: 0,
      });
      continue;
    }

    try {
      const nodes = shapedTokensToKPNodes(paragraph);
      const breaks = knuthPlassBreaks(nodes, maxWidth, options);
      let start = 0;

      for (let i = 0; i < breaks.length; i++) {
        const end = breaks[i];
        const lineNodes = nodes.slice(start, end);
        const isLast = i === breaks.length - 1;
        allLines.push(
          lineFromNodes(
            lineNodes,
            maxWidth,
            isLast,
            `paragraph-${p}-line-${i}`,
          ),
        );
        start = end;
      }
    } catch {
      allLines.push(...buildGreedyFallbackLines(paragraph, maxWidth, p));
    }
  }

  return allLines;
}

function App() {
  const [text, setText] = useState(SAMPLE_TEXT);
  const [maxWidth, setMaxWidth] = useState(420);
  const [lineHeight, setLineHeight] = useState(28);
  const [fontSize, setFontSize] = useState(18);
  const [tolerance, setTolerance] = useState(3);
  const [linePenalty, setLinePenalty] = useState(10);
  const [fitnessPenalty, setFitnessPenalty] = useState(100);
  const [flaggedPenalty, setFlaggedPenalty] = useState(100);
  const [maxTolerance, setMaxTolerance] = useState(8);
  const [emergencyPass, setEmergencyPass] = useState(true);

  const normalizeSliderValue = (
    value: number | readonly number[],
    fallback: number,
  ) => (Array.isArray(value) ? (value[0] ?? fallback) : value);

  const font = `${fontSize}px Lora`;
  const supportsFontLoadingApi =
    typeof document !== "undefined" && "fonts" in document;

  const [fontsReady, setFontsReady] = useState(() => !supportsFontLoadingApi);

  useEffect(() => {
    if (!supportsFontLoadingApi) {
      return;
    }

    let cancelled = false;

    Promise.allSettled([
      document.fonts.load("Lora"),
      document.fonts.ready,
    ]).finally(() => {
      if (!cancelled) {
        setFontsReady(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [supportsFontLoadingApi]);

  const result = useMemo(() => {
    if (!fontsReady) {
      return {
        error: null,
        lines: [],
        lineCount: 0,
        height: 0,
        maxLineWidth: 0,
        naturalWidth: 0,
      };
    }

    try {
      const prepared = prepareWithSegments(text, font);
      console.log("prepared", prepared);
      const lines = buildKnuthPlassLines(prepared, maxWidth, {
        tolerance,
        linePenalty,
        fitnessPenalty,
        flaggedPenalty,
        maxTolerance,
        emergencyPass,
      });
      const naturalWidth = measureNaturalWidth(prepared);
      const maxLineWidth = lines.reduce(
        (max, line) => Math.max(max, line.width),
        0,
      );

      return {
        error: null,
        lines,
        lineCount: lines.length,
        height: lines.length * lineHeight,
        maxLineWidth,
        naturalWidth,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      console.error(message);
      return {
        error: message,
        lines: [],
        lineCount: 0,
        height: 0,
        maxLineWidth: 0,
        naturalWidth: 0,
      };
    }
  }, [
    text,
    font,
    lineHeight,
    maxWidth,
    fontsReady,
    tolerance,
    linePenalty,
    fitnessPenalty,
    flaggedPenalty,
    maxTolerance,
    emergencyPass,
  ]);

  // result.lines.map((line) => {
  //   console.log(
  //     `hsl(7 88.8% ${(50 / Math.abs(result.maxLineWidth - maxWidth)) * Math.abs(line.width - maxWidth)}%)`,
  //   );
  // });

  const getLineHeatmap = (lineWidth: number) => {
    if (result.maxLineWidth <= maxWidth) {
      return 0;
    }

    if (lineWidth <= maxWidth) {
      return 0;
    }

    return (
      (50 / Math.abs(result.maxLineWidth - maxWidth)) *
      Math.abs(lineWidth - maxWidth)
    );
  };

  return (
    <main className="min-h-svh bg-linear-to-br from-zinc-50 via-stone-50 to-amber-50 p-4 md:p-8 lg:h-svh">
      <div className="grid w-full gap-6 lg:h-full lg:grid-cols-[30%_minmax(0,1fr)] lg:items-stretch">
        <Card className="border-zinc-300/70 shadow-md lg:h-full">
          <CardHeader>
            <CardTitle className="text-xl tracking-tight">
              Pretext Playground
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="sample">Sample text</Label>
              <Textarea
                id="sample"
                value={text}
                onChange={(event) => setText(event.target.value)}
                className="min-h-40"
                style={{ fontFamily: "Lora" }}
              />
            </div>

            <div className="grid grid-cols-1 gap-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="width">Max width (px)</Label>
                  <span className="text-sm text-zinc-600">{maxWidth}</span>
                </div>
                <Slider
                  id="width"
                  min={80}
                  max={900}
                  step={10}
                  value={maxWidth}
                  onValueChange={(value) =>
                    setMaxWidth(normalizeSliderValue(value, 80))
                  }
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="line-height">Line height (px)</Label>
                  <span className="text-sm text-zinc-600">{lineHeight}</span>
                </div>
                <Slider
                  id="line-height"
                  min={10}
                  max={80}
                  step={1}
                  value={lineHeight}
                  onValueChange={(value) =>
                    setLineHeight(normalizeSliderValue(value, 10))
                  }
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="font-size">Font size (px)</Label>
                  <span className="text-sm text-zinc-600">{fontSize}</span>
                </div>
                <Slider
                  id="font-size"
                  min={8}
                  max={72}
                  step={1}
                  value={fontSize}
                  onValueChange={(value) =>
                    setFontSize(normalizeSliderValue(value, 8))
                  }
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="tolerance">Tolerance</Label>
                  <span className="text-sm text-zinc-600">
                    {tolerance.toFixed(1)}
                  </span>
                </div>
                <Slider
                  id="tolerance"
                  min={0.5}
                  max={26}
                  step={0.1}
                  value={tolerance}
                  onValueChange={(value) =>
                    setTolerance(normalizeSliderValue(value, 3))
                  }
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="line-penalty">Line penalty</Label>
                  <span className="text-sm text-zinc-600">{linePenalty}</span>
                </div>
                <Slider
                  id="line-penalty"
                  min={0}
                  max={200}
                  step={1}
                  value={linePenalty}
                  onValueChange={(value) =>
                    setLinePenalty(normalizeSliderValue(value, 10))
                  }
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="fitness-penalty">Fitness penalty</Label>
                  <span className="text-sm text-zinc-600">
                    {fitnessPenalty}
                  </span>
                </div>
                <Slider
                  id="fitness-penalty"
                  min={0}
                  max={500}
                  step={1}
                  value={fitnessPenalty}
                  onValueChange={(value) =>
                    setFitnessPenalty(normalizeSliderValue(value, 100))
                  }
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="flagged-penalty">Flagged penalty</Label>
                  <span className="text-sm text-zinc-600">
                    {flaggedPenalty}
                  </span>
                </div>
                <Slider
                  id="flagged-penalty"
                  min={0}
                  max={500}
                  step={1}
                  value={flaggedPenalty}
                  onValueChange={(value) =>
                    setFlaggedPenalty(normalizeSliderValue(value, 100))
                  }
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="max-tolerance">Max tolerance</Label>
                  <span className="text-sm text-zinc-600">
                    {maxTolerance.toFixed(1)}
                  </span>
                </div>
                <Slider
                  id="max-tolerance"
                  min={0.5}
                  max={26}
                  step={0.1}
                  value={maxTolerance}
                  onValueChange={(value) =>
                    setMaxTolerance(normalizeSliderValue(value, 8))
                  }
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="emergency-pass">Emergency pass</Label>
                  <Button
                    id="emergency-pass"
                    type="button"
                    size="sm"
                    variant={emergencyPass ? "secondary" : "outline"}
                    onClick={() => setEmergencyPass((enabled) => !enabled)}
                  >
                    {emergencyPass ? "Enabled" : "Disabled"}
                  </Button>
                </div>
                <p className="text-xs text-zinc-500">
                  Retry with higher tolerance until max tolerance.
                </p>
              </div>
            </div>

            <Separator />

            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">Font: {font}</Badge>
              <Badge variant="secondary">
                Tolerance: {tolerance.toFixed(1)}
              </Badge>
              <Badge variant="secondary">Line penalty: {linePenalty}</Badge>
              <Badge variant="secondary">
                Fitness penalty: {fitnessPenalty}
              </Badge>
              <Badge variant="secondary">
                Flagged penalty: {flaggedPenalty}
              </Badge>
              <Badge variant="secondary">
                Max tolerance: {maxTolerance.toFixed(1)}
              </Badge>
              <Badge variant="secondary">
                Emergency pass: {emergencyPass ? "on" : "off"}
              </Badge>
              <Badge variant="secondary">
                Fonts: {fontsReady ? "ready" : "loading"}
              </Badge>
              <Badge variant="secondary">Lines: {result.lineCount}</Badge>
              <Badge variant="secondary">
                Height: {result.height.toFixed(1)} px
              </Badge>
              <Badge variant="secondary">
                Max line: {result.maxLineWidth.toFixed(1)} px
              </Badge>
              <Badge variant="secondary">
                Natural: {result.naturalWidth.toFixed(1)} px
              </Badge>
            </div>

            {result.error ? (
              <p className="text-sm text-red-600">
                Pretext error: {result.error}
              </p>
            ) : !fontsReady ? (
              <p className="text-sm text-zinc-600">Loading font metrics...</p>
            ) : null}
          </CardContent>
        </Card>

        <Card className="border-zinc-300/70 shadow-md lg:h-full">
          <CardHeader>
            <CardTitle className="text-xl tracking-tight">
              Materialized lines
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div
              className="overflow-auto rounded-lg border bg-white p-4"
              style={{ maxWidth: "100%" }}
            >
              <ol
                className="m-0 list-none space-y-2 p-0 text-sm"
                style={{
                  fontFamily: "Lora",
                  fontSize,
                }}
              >
                {result.lines.map((line, index) => (
                  <li key={line.id} className="flex w-full items-center gap-4">
                    <div className="w-9 text-right font-mono text-xs text-stone-400">
                      {(index + 1).toString().padStart(2, "0")}
                    </div>
                    <div
                      style={{
                        width: line.width,
                        minHeight: lineHeight,
                        lineHeight: `${lineHeight}px`,
                        display: "flex",
                        flexWrap: "nowrap",
                        alignItems: "baseline",
                        hyphens: "manual",
                        textAlign: "justify",
                        color: `hsl(7 88.8% ${getLineHeatmap(line.width)}%)`,
                      }}
                      className={cn({
                        // "text-red-400": line.width > maxWidth,
                      })}
                    >
                      {line.tokens.length === 0 ? (
                        <span className="inline-block w-full">&nbsp;</span>
                      ) : (
                        line.tokens.map((token) =>
                          token.type === "box" ? (
                            <span key={token.id} style={{ flexShrink: 0 }}>
                              {token.text}
                            </span>
                          ) : (
                            <span
                              key={token.id}
                              aria-hidden
                              style={{
                                display: "inline-block",
                                flexShrink: 0,
                                width: token.width + line.spaceWidth,
                                minWidth: 0,
                              }}
                            >
                              &nbsp;
                            </span>
                          ),
                        )
                      )}
                    </div>
                    <div
                      style={{
                        color: `hsl(7 ${getLineHeatmap(line.width) * 2}% 50%)`,
                      }}
                      className={cn(
                        "ml-auto w-20 text-right text-xs font-mono text-stone-400 font-light",
                      )}
                    >
                      | {line.width.toFixed(1)}px
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}

export default App;
