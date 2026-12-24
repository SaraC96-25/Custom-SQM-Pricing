/**
 * Posizioni di stampa con sovrapprezzo a pezzo (prodotti con varianti normali).
 * Salvate nel metafield prodotto custom.ws_print_positions (JSON) e lette dallo
 * snippet del tema "ws-print-positions".
 */
export const PRINT_POSITIONS_NAMESPACE = "custom";
export const PRINT_POSITIONS_KEY = "ws_print_positions";

export type PrintPosition = {
  id: string;
  label: string;
  /** sovrapprezzo in euro per ogni pezzo */
  price: number;
  image?: string;
  default?: boolean;
};

export type PrintPositionsConfig = {
  enabled: boolean;
  title: string;
  selection: "single" | "multiple";
  required: boolean;
  helpText: string;
  positions: PrintPosition[];
};

export const EMPTY_PRINT_POSITIONS: PrintPositionsConfig = {
  enabled: true,
  title: "Posizione stampa",
  selection: "single",
  required: true,
  helpText: "",
  positions: [],
};

function slug(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function toPrice(value: unknown) {
  const number =
    typeof value === "number" ? value : Number(String(value ?? "").replace(",", "."));
  if (!Number.isFinite(number) || number < 0) return 0;
  return Math.round(number * 100) / 100;
}

export function normalizePrintPositions(input: unknown): PrintPositionsConfig {
  const source = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const selection = source.selection === "multiple" ? "multiple" : "single";
  const seen = new Set<string>();
  let hasDefault = false;

  const positions = (Array.isArray(source.positions) ? source.positions : [])
    .map((raw) => (raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}))
    .map((raw) => {
      const label = String(raw.label ?? "").trim().slice(0, 80);
      let id = slug(String(raw.id ?? "")) || slug(label) || "posizione";
      while (seen.has(id)) id = `${id}_2`;
      seen.add(id);
      const image = String(raw.image ?? "").trim();
      let isDefault = raw.default === true;
      if (isDefault && selection === "single") {
        if (hasDefault) isDefault = false;
        hasDefault = true;
      }
      const position: PrintPosition = { id, label, price: toPrice(raw.price) };
      if (/^https:\/\//i.test(image)) position.image = image;
      if (isDefault) position.default = true;
      return position;
    })
    .filter((position) => position.label);

  return {
    enabled: source.enabled !== false,
    title: String(source.title ?? "").trim().slice(0, 60) || "Posizione stampa",
    selection,
    required: source.required !== false,
    helpText: String(source.helpText ?? "").trim().slice(0, 200),
    positions,
  };
}
