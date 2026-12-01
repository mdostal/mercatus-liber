import type { LineCustomization, Money, Product } from "@mercatus-liber/core";
import { AgentInputError } from "./catalog-view.js";
import type { AgentCustomization, AgentCustomizationField, AgentCustomizationSpec, ShopperCartLine } from "./types.js";

/*
 * Turns @mercatus-liber/customization (finishes, colored regions, options, art styles,
 * measured settings and itemized pricing) into the agent `customization` hook. The shapes
 * below are the parts of that package this reads, written structurally so agent-commerce
 * doesn't depend on it: its CustomizationService and priceLine fit as they are.
 */

type Status = "active" | "discontinued" | "request";
type Condition = Record<string, string | string[]>;

interface SourceProductCustomization {
  id: string;
  finishIds: string[];
  regions: { id: string; label: string; when?: Record<string, string[]>; why?: string }[];
  options?: { id: string; label: string; when?: Condition; choices: { id: string; label: string; note?: string; status?: Status }[] }[];
  artStyleIds?: string[];
  measured?: {
    params: {
      id: string;
      label: string;
      kind: "number" | "choice" | "choice_list" | "number_list" | "lines";
      unit?: string;
      min?: number;
      max?: number;
      choices?: { id: string; label?: string }[];
      maxItems?: number;
      default: unknown;
      help?: string;
      when?: Record<string, string[]>;
    }[];
  };
  why?: string;
}

/** The read side of @mercatus-liber/customization's CustomizationService. */
export interface CustomizationSource {
  getProductCustomizationByProductId(productId: string): Promise<SourceProductCustomization | null>;
  listPalette(): Promise<{ id: string; label: string; status?: Status }[]>;
  listFinishTiers(): Promise<{ id: string; label: string; description: string; status?: Status }[]>;
  listArtStyles(): Promise<{ id: string; label: string; description: string; status?: Status }[]>;
  getRegionChoices(
    productCustomizationId: string,
    finishId: string,
    picks?: Record<string, string>,
  ): Promise<Record<string, { palette: { id: string; label: string; status?: Status }[]; freeColor: boolean; locked: boolean }>>;
}

/** What the package's LineInput carries. */
export interface CustomizationLineInput {
  finish: string;
  selection: Record<string, string>;
  picks?: Record<string, string>;
  artStyle?: string;
  name?: string;
  params?: Record<string, unknown>;
}

/** What the package's priceLine returns. */
export interface CustomizationPricedLine {
  line: LineCustomization;
  unitAmount: number;
  lines: { label: string; amount: number }[];
}

export interface CustomizationAgentOptions {
  source: CustomizationSource;
  /** Validates and prices choices: priceLine({ customization, pricing }, productCustomizationId, productId, input). */
  priceLine(productCustomizationId: string, productId: string, input: CustomizationLineInput): Promise<CustomizationPricedLine>;
  /** Adds the priced line to the cart, the way the store's product page does. */
  addLine(input: { cartId: string; skuId: string; quantity: number; priced: CustomizationPricedLine; currency: string }): Promise<void>;
  /** The variant a customized line is sold as when the agent gives none (usually the product's first). */
  defaultSkuId(product: Product): Promise<string | null>;
  currency: string;
  /**
   * The store's starting colors for a finish (the package's defaultSelection over its palette,
   * regions and finish). Colors the buyer doesn't choose take these. Without it, each region
   * takes its first offered color.
   */
  defaultSelection?(productCustomizationId: string, finishId: string): Promise<Record<string, string>>;
  /** Label for the personalization text, e.g. "Name to embroider". Omit when the product takes none. */
  nameLabel?: string | ((product: Product) => string | null);
  nameMaxLength?: number;
  /** Products that can't be bought without the site (an upload, say). */
  siteOnly?: (product: Product) => boolean;
}

const finishField = "finish";
const colorField = (key: string) => `color:${key}`;
const optionField = (id: string) => `option:${id}`;
const paramField = (id: string) => `param:${id}`;

/** Thrown errors from the customization package name the bad choice; plain errors stay vague. */
function asAgentError(error: unknown): never {
  if (error instanceof AgentInputError) throw error;
  if (error instanceof Error && error.name !== "Error" && error.name !== "TypeError") throw new AgentInputError(error.message);
  throw error;
}

export function customizationAgentHooks(options: CustomizationAgentOptions): AgentCustomization {
  const { source } = options;
  const nameLabelFor = (product: Product) => (typeof options.nameLabel === "function" ? options.nameLabel(product) : (options.nameLabel ?? null));

  const describe = async (product: Product): Promise<AgentCustomizationSpec | null> => {
    const pc = await source.getProductCustomizationByProductId(product.id);
    if (!pc) return null;
    const [finishes, artStyles] = await Promise.all([source.listFinishTiers(), source.listArtStyles()]);
    const offered = pc.finishIds.map((id) => finishes.find((finish) => finish.id === id)).filter((f): f is NonNullable<typeof f> => f !== undefined);
    const fields: AgentCustomizationField[] = [
      {
        id: finishField,
        label: "Finish",
        type: "choice",
        required: true,
        ...(pc.why ? { description: pc.why } : {}),
        choices: offered.map((finish) => ({ id: finish.id, label: `${finish.label}: ${finish.description}`, available: finish.status !== "discontinued" })),
        ...(offered[0] ? { default: offered[0].id } : {}),
      },
    ];
    for (const option of pc.options ?? []) {
      const [whenKey, whenValue] = Object.entries(option.when ?? {})[0] ?? [];
      fields.push({
        id: optionField(option.id),
        label: option.label,
        type: "choice",
        ...(whenKey ? { when: { field: optionField(whenKey), values: ([] as string[]).concat(whenValue ?? []) } } : {}),
        choices: option.choices.map((choice) => ({
          id: choice.id,
          label: choice.status === "request" ? `${choice.label} (priced by hand)` : choice.label + (choice.note ? ` (${choice.note})` : ""),
          available: choice.status !== "discontinued",
        })),
        default: option.choices[0]?.id,
      });
    }
    if (pc.artStyleIds?.length) {
      fields.push({
        id: "artStyle",
        label: "Art style",
        type: "choice",
        choices: pc.artStyleIds
          .map((id) => artStyles.find((style) => style.id === id))
          .filter((s): s is NonNullable<typeof s> => s !== undefined)
          .map((style) => ({ id: style.id, label: `${style.label}: ${style.description}`, available: style.status !== "discontinued" })),
      });
    }
    // Colors: each region (or the whole piece) that takes its own color under some finish.
    const byKey = new Map<string, { finishes: string[]; colors: Map<string, string>; freeColor: boolean }>();
    // Which regions take a color can depend on the picks (a leather patch adds its stitching),
    // so try each option choice against the defaults for the rest.
    const basePicks = Object.fromEntries((pc.options ?? []).filter((o) => !o.when && o.choices[0]).map((o) => [o.id, o.choices[0]!.id]));
    const pickSets: Record<string, string>[] = [basePicks];
    for (const option of pc.options ?? []) for (const choice of option.choices.slice(1)) pickSets.push({ ...basePicks, [option.id]: choice.id });
    for (const finish of offered) {
      const merged: Record<string, { palette: { id: string; label: string; status?: Status }[]; freeColor: boolean; locked: boolean }> = {};
      for (const picks of pickSets) {
        const choices = await source.getRegionChoices(pc.id, finish.id, Object.keys(picks).length ? picks : undefined).catch(() => null);
        for (const [key, choice] of Object.entries(choices ?? {})) {
          const seen = merged[key];
          if (!seen || (seen.locked && !choice.locked)) merged[key] = choice;
        }
      }
      for (const [key, choice] of Object.entries(merged)) {
        if (choice.locked) continue;
        const entry = byKey.get(key) ?? { finishes: [], colors: new Map<string, string>(), freeColor: false };
        entry.finishes.push(finish.id);
        for (const color of choice.palette) if (color.status !== "discontinued") entry.colors.set(color.id, color.label);
        entry.freeColor ||= choice.freeColor;
        byKey.set(key, entry);
      }
    }
    for (const [key, entry] of byKey) {
      const region = pc.regions.find((r) => r.id === key);
      const regionWhen = Object.entries(region?.when ?? {})[0];
      const finishLimited = entry.finishes.length < offered.length;
      const notes = [
        region?.why,
        entry.freeColor ? "Any #rrggbb hex also works for this one." : null,
        regionWhen && finishLimited ? `Only when ${regionWhen[0]} is ${regionWhen[1].join(" or ")}.` : null,
      ].filter((n): n is string => Boolean(n));
      fields.push({
        id: colorField(key),
        label: key === "__all" ? "Color (whole piece)" : `${region?.label ?? key} color`,
        type: "color",
        choices: [...entry.colors].map(([id, label]) => ({ id, label })),
        ...(notes.length ? { description: notes.join(" ") } : {}),
        ...(finishLimited
          ? { when: { field: finishField, values: entry.finishes } }
          : regionWhen
            ? { when: { field: optionField(regionWhen[0]), values: regionWhen[1] } }
            : {}),
      });
    }
    const nameLabel = nameLabelFor(product);
    if (nameLabel) fields.push({ id: "name", label: nameLabel, type: "text", maxLength: options.nameMaxLength ?? 72 });
    for (const param of pc.measured?.params ?? []) {
      const [whenKey, whenValues] = Object.entries(param.when ?? {})[0] ?? [];
      const base = {
        id: paramField(param.id),
        label: param.label,
        default: param.default,
        ...(param.help ? { description: param.help } : {}),
        ...(param.unit ? { unit: param.unit } : {}),
        ...(param.min !== undefined ? { min: param.min } : {}),
        ...(param.max !== undefined ? { max: param.max } : {}),
        ...(whenKey && whenValues ? { when: { field: whenKey === "finish" ? finishField : paramField(whenKey), values: whenValues } } : {}),
      };
      const choices = param.choices?.map((choice) => ({ id: choice.id, label: choice.label ?? choice.id }));
      if (param.kind === "number") fields.push({ ...base, type: "number" });
      else if (param.kind === "choice") fields.push({ ...base, type: "choice", ...(choices ? { choices } : {}) });
      else if (param.kind === "choice_list") fields.push({ ...base, type: "multi-choice", ...(choices ? { choices } : {}) });
      else
        fields.push({
          ...base,
          type: "numbers",
          ...(param.kind === "lines" ? { description: `${param.help ? `${param.help} ` : ""}A list of lines, each [x1, y1, x2, y2].` } : {}),
        });
    }
    return {
      summary: `${product.title} is made to order. Choose a finish${byKey.size ? ", colors" : ""}${pc.options?.length ? " and options" : ""}${nameLabel ? `, and the ${nameLabel.toLowerCase()}` : ""}. Leave out anything the buyer doesn't care about and the store's defaults apply.`,
      fields,
      ...(options.siteOnly?.(product) ? { siteOnly: true } : {}),
    };
  };

  const toLineInput = async (product: Product, choices: Record<string, unknown>): Promise<{ pcId: string; input: CustomizationLineInput }> => {
    const pc = await source.getProductCustomizationByProductId(product.id);
    if (!pc) throw new AgentInputError(`${product.title} isn't personalized.`);
    const input: CustomizationLineInput = { finish: pc.finishIds[0] ?? "", selection: {} };
    const picks: Record<string, string> = {};
    const params: Record<string, unknown> = {};
    const text = (key: string, value: unknown) => {
      if (typeof value !== "string" || !value.trim()) throw new AgentInputError(`"${key}" must be text.`);
      return value.trim();
    };
    for (const [key, value] of Object.entries(choices)) {
      if (value === undefined || value === null || value === "") continue;
      if (key === finishField) input.finish = text(key, value);
      else if (key === "artStyle") input.artStyle = text(key, value);
      else if (key === "name") {
        if (!nameLabelFor(product)) throw new AgentInputError(`${product.title} doesn't take a name.`);
        const name = text(key, value);
        if (name.length > (options.nameMaxLength ?? 72)) throw new AgentInputError(`name: at most ${options.nameMaxLength ?? 72} characters.`);
        input.name = name;
      } else if (key.startsWith("color:")) input.selection[key.slice("color:".length)] = text(key, value);
      else if (key.startsWith("option:")) picks[key.slice("option:".length)] = text(key, value);
      else if (key.startsWith("param:")) params[key.slice("param:".length)] = value;
      else throw new AgentInputError(`Unknown choice "${key}". Use the field ids from get_customization_options.`);
    }
    // Colors the buyer didn't choose take the store's defaults for the finish.
    const defaults = options.defaultSelection
      ? await options.defaultSelection(pc.id, input.finish)
      : Object.fromEntries(
          Object.entries((await source.getRegionChoices(pc.id, input.finish, Object.keys(picks).length ? picks : undefined).catch(() => null)) ?? {})
            .filter(([, choice]) => !choice.locked && choice.palette[0])
            .map(([key, choice]) => [key, (choice.palette.find((c) => c.status !== "discontinued") ?? choice.palette[0])!.id]),
        );
    input.selection = { ...defaults, ...input.selection };
    // Options the buyer didn't choose take their first choice, as on the product page.
    for (const option of pc.options ?? []) if (!option.when && !(option.id in picks) && option.choices[0]) picks[option.id] = option.choices[0].id;
    if (Object.keys(picks).length) input.picks = picks;
    if (Object.keys(params).length) input.params = params;
    return { pcId: pc.id, input };
  };

  const priced = async (product: Product, choices: Record<string, unknown>) => {
    const { pcId, input } = await toLineInput(product, choices);
    try {
      return await options.priceLine(pcId, product.id, input);
    } catch (error) {
      return asAgentError(error);
    }
  };

  const money = (amount: number): Money => ({ amount, currency: options.currency });

  const summarize = async (line: ShopperCartLine): Promise<string | null> => {
    const custom = line.customization as { finish?: string; colors?: Record<string, string>; picks?: Record<string, string>; name?: string } | undefined;
    if (!custom || typeof custom !== "object") return null;
    const [finishes, palette] = await Promise.all([source.listFinishTiers(), source.listPalette()]);
    const label = (list: { id: string; label: string }[], id: string) => list.find((item) => item.id === id)?.label ?? id;
    const parts = [
      custom.finish ? `Finish: ${label(finishes, custom.finish)}` : null,
      ...Object.entries(custom.picks ?? {}).map(([key, value]) => `${key}: ${value}`),
      ...Object.entries(custom.colors ?? {}).map(([region, color]) => `${region === "__all" ? "color" : region}: ${color.startsWith("#") ? color : label(palette, color)}`),
      custom.name ? `Name: ${custom.name}` : null,
    ].filter((part): part is string => part !== null);
    return parts.length ? parts.join("; ") : null;
  };

  return {
    describe,
    async price({ product, choices }) {
      const result = await priced(product, choices);
      return {
        unitPrice: money(result.unitAmount),
        breakdown: result.lines.map((line) => ({ label: line.label, amount: money(line.amount) })),
        ...(result.line.quoteRequired ? { quoteRequired: true } : {}),
        ...(await summarize({ skuId: "", quantity: 1, customization: result.line }).then((summary) => (summary ? { summary } : {}))),
      };
    },
    async addToCart({ cartId, product, skuId, choices, quantity }) {
      const result = await priced(product, choices);
      if (result.line.quoteRequired) {
        throw new AgentInputError("These choices need a quote from the store, so they can't be ordered here. Change the choice marked 'priced by hand', or send the buyer to the product page.");
      }
      const sku = skuId ?? (await options.defaultSkuId(product));
      if (!sku) throw new AgentInputError(`${product.title} isn't available right now.`);
      await options.addLine({ cartId, skuId: sku, quantity, priced: result, currency: options.currency });
    },
    summarize,
  };
}
