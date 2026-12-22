/**
 * Tasks and checks of the agreement metrics and target thresholds journeys
 * (iaa-metric-registry; design D9): task payloads by output type, the count of
 * sampling saves, and computed styles compared with the design tokens in both
 * themes, for what the prototype comparison script cannot reach. The content
 * is made up and holds no ground-truth answer (Hard Rule 6).
 */
import type { Locator, Page } from "@playwright/test";

import { expect } from "./fixtures/index.ts";
import { SINGLE_OUTPUT, settingsApi, type TaskPayload } from "./task-settings.ts";

/** The output types these journeys use, each with its category and a valid configuration. */
const OUTPUTS = {
  entity_recognition: {
    category: "sequence",
    config: {
      entities: [{ name: "target", color: "#EC4899" }],
      snap_unit: "character",
      allow_overlapping: true,
      allow_bypass: true,
    },
  },
  relation_identification: {
    category: "sequence",
    config: { relation_types: ["causes"], allow_bypass: true },
  },
  sequence_tagging: {
    category: "sequence",
    config: {
      entities: [{ name: "PER", color: "#6366F1" }],
      snap_unit: "character",
      allow_bypass: true,
    },
  },
  multi_dimension: {
    category: "regression",
    config: {
      dimensions: [
        { name: "valence", min: 1, max: 9, step: 1 },
        { name: "arousal", min: 1, max: 9, step: 1 },
      ],
      allow_bypass: true,
    },
  },
  free_text: {
    category: "generation",
    config: {
      input_instruction: "請閱讀以下內容",
      output_instruction: "請輸入回答",
      max_length: 512,
      allow_bypass: true,
    },
  },
} as const;

/** One output type of {@link OUTPUTS}. */
export type OutputKey = keyof typeof OUTPUTS;

/** A task with `outputTypes`, in that order. */
export function taskWithOutputs(...outputTypes: OutputKey[]): TaskPayload {
  const both =
    outputTypes.includes("entity_recognition") && outputTypes.includes("relation_identification");
  return {
    ...SINGLE_OUTPUT,
    name: "一致性指標標記",
    categories: [...new Set(outputTypes.map((key) => OUTPUTS[key].category))],
    outputTypes,
    config: {
      input_type: "single_item",
      outputs: outputTypes.map((key) => ({
        type: key,
        config: {
          ...OUTPUTS[key].config,
          ...(both && key === "relation_identification"
            ? { source_output: "entity_recognition" }
            : {}),
        },
      })),
    },
  };
}

/** Counts, from now on, the sampling saves `page` sends for `taskId`. */
export function countSamplingWrites(page: Page, taskId: string): () => number {
  let sent = 0;
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      new URL(request.url()).pathname === settingsApi(taskId, "task-sampling")
    ) {
      sent += 1;
    }
  });
  return () => sent;
}

/** What `expectStyle` compares: a CSS property and a value that may use `var(--token)`. */
export type ExpectedStyle = Record<string, string>;

/**
 * Checks `locator`'s computed style against `expected` in the light theme and
 * the dark one. A probe beside the element resolves each value, so a token
 * reads as what the browser made of it.
 */
export async function expectStyleInBothThemes(
  page: Page,
  locator: Locator,
  expected: ExpectedStyle,
): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    await expect
      .poll(
        () =>
          locator.evaluate((element, wanted) => {
            const probe = document.createElement("div");
            document.body.append(probe);
            const differences: string[] = [];
            for (const [property, value] of Object.entries(wanted)) {
              probe.style.cssText = `border: 0 solid; ${property}: ${value}`;
              const want = getComputedStyle(probe).getPropertyValue(property);
              const have = getComputedStyle(element).getPropertyValue(property);
              if (want !== have) differences.push(`${property}: ${have}, expected ${want}`);
            }
            probe.remove();
            return differences;
          }, expected),
        { message: `computed style, ${colorScheme}` },
      )
      .toEqual([]);
  }
  await page.emulateMedia({ colorScheme: "light", reducedMotion: null });
}
