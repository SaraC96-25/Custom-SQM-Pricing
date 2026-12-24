import { useEffect, useMemo, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  Form,
  Link,
  useActionData,
  useLoaderData,
  useLocation,
  useNavigation,
  useRouteError,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { SectionTabs } from "../components/section-tabs";
import {
  EMPTY_PRINT_POSITIONS,
  PRINT_POSITIONS_KEY,
  PRINT_POSITIONS_NAMESPACE,
  normalizePrintPositions,
  type PrintPosition,
  type PrintPositionsConfig,
} from "../features/print-positions";

type ProductRow = {
  id: string;
  title: string;
  handle: string;
  status: string;
  configured: boolean;
  enabled: boolean;
};

type SelectedProduct = {
  id: string;
  title: string;
  handle: string;
  price: string | null;
  variantsCount: number;
  config: PrintPositionsConfig;
};

type ActionResult = {
  ok: boolean;
  message: string;
  copied?: string[];
  missing?: string[];
};

const PRODUCTS_QUERY = `#graphql
  query PrintPositionsProducts($query: String, $sortKey: ProductSortKeys!, $reverse: Boolean!) {
    products(first: 40, query: $query, sortKey: $sortKey, reverse: $reverse) {
      nodes {
        id
        title
        handle
        status
        metafield(namespace: "${PRINT_POSITIONS_NAMESPACE}", key: "${PRINT_POSITIONS_KEY}") {
          value
        }
      }
    }
  }
`;

const PRODUCT_QUERY = `#graphql
  query PrintPositionsProduct($id: ID!) {
    product(id: $id) {
      id
      title
      handle
      variantsCount {
        count
      }
      variants(first: 1) {
        nodes {
          price
        }
      }
      metafield(namespace: "${PRINT_POSITIONS_NAMESPACE}", key: "${PRINT_POSITIONS_KEY}") {
        value
      }
    }
  }
`;

const FIND_BY_HANDLE_QUERY = `#graphql
  query PrintPositionsFindHandle($query: String!) {
    products(first: 1, query: $query) {
      nodes {
        id
        handle
      }
    }
  }
`;

const METAFIELDS_SET_MUTATION = `#graphql
  mutation PrintPositionsSave($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      userErrors {
        field
        message
      }
    }
  }
`;

const METAFIELDS_DELETE_MUTATION = `#graphql
  mutation PrintPositionsDelete($metafields: [MetafieldIdentifierInput!]!) {
    metafieldsDelete(metafields: $metafields) {
      userErrors {
        field
        message
      }
    }
  }
`;

async function gql(admin: any, query: string, variables: Record<string, unknown>) {
  const response = await admin.graphql(query, { variables });
  const json = await response.json();
  if (json.errors?.length) {
    throw new Error(json.errors.map((e: { message: string }) => e.message).join(" "));
  }
  return json.data;
}

function parseConfig(value: unknown): PrintPositionsConfig | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    return normalizePrintPositions(JSON.parse(value));
  } catch {
    return null;
  }
}

function toProductGid(value: string | null) {
  if (!value) return null;
  if (value.startsWith("gid://")) return value;
  return /^\d+$/.test(value) ? `gid://shopify/Product/${value}` : null;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const url = new URL(request.url);
  const search = url.searchParams.get("q")?.trim() ?? "";
  const productId = toProductGid(url.searchParams.get("productId"));

  const listData = await gql(admin, PRODUCTS_QUERY, {
    query: search ? `title:*${search}* OR handle:*${search}*` : null,
    sortKey: search ? "TITLE" : "UPDATED_AT",
    reverse: !search,
  });

  const products: ProductRow[] = (listData?.products?.nodes ?? []).map((node: any) => {
    const config = parseConfig(node.metafield?.value);
    return {
      id: node.id,
      title: node.title,
      handle: node.handle,
      status: node.status,
      configured: Boolean(config),
      enabled: Boolean(config?.enabled && config.positions.length),
    };
  });

  let selected: SelectedProduct | null = null;
  if (productId) {
    const data = await gql(admin, PRODUCT_QUERY, { id: productId });
    const product = data?.product;
    if (product) {
      selected = {
        id: product.id,
        title: product.title,
        handle: product.handle,
        price: product.variants?.nodes?.[0]?.price ?? null,
        variantsCount: product.variantsCount?.count ?? 0,
        config: parseConfig(product.metafield?.value) ?? EMPTY_PRINT_POSITIONS,
      };
    }
  }

  return { search, products, selected };
};

function parseHandles(value: string) {
  return Array.from(
    new Set(
      value
        .split(/[\n,;]+/)
        .map((line) => {
          const trimmed = line.trim();
          const fromUrl = trimmed.match(/\/products\/([a-z0-9][a-z0-9-]*)/i);
          const fromParens = trimmed.match(/\(([a-z0-9][a-z0-9-]*)\)\s*$/i);
          return (fromUrl?.[1] ?? fromParens?.[1] ?? trimmed).toLowerCase();
        })
        .filter((handle) => /^[a-z0-9][a-z0-9-]*$/.test(handle)),
    ),
  );
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "save");
  const productId = toProductGid(String(form.get("productId") ?? ""));

  if (!productId) {
    return { ok: false, message: "Seleziona prima un prodotto." } satisfies ActionResult;
  }

  try {
    if (intent === "delete") {
      const data = await gql(admin, METAFIELDS_DELETE_MUTATION, {
        metafields: [
          { ownerId: productId, namespace: PRINT_POSITIONS_NAMESPACE, key: PRINT_POSITIONS_KEY },
        ],
      });
      const errors = data?.metafieldsDelete?.userErrors ?? [];
      if (errors.length) throw new Error(errors.map((e: any) => e.message).join(" "));
      return { ok: true, message: "Posizioni di stampa rimosse dal prodotto." } satisfies ActionResult;
    }

    let raw: unknown = null;
    try {
      raw = JSON.parse(String(form.get("config") ?? ""));
    } catch {
      return { ok: false, message: "Configurazione non valida." } satisfies ActionResult;
    }
    const config = normalizePrintPositions(raw);
    if (config.enabled && !config.positions.length) {
      return {
        ok: false,
        message: "Aggiungi almeno una posizione con un nome, oppure disattiva le posizioni.",
      } satisfies ActionResult;
    }

    const ownerIds = [productId];
    const copied: string[] = [];
    const missing: string[] = [];
    for (const handle of parseHandles(String(form.get("copyTo") ?? ""))) {
      const data = await gql(admin, FIND_BY_HANDLE_QUERY, { query: `handle:${handle}` });
      const node = data?.products?.nodes?.[0];
      if (node && node.handle === handle) {
        if (!ownerIds.includes(node.id)) ownerIds.push(node.id);
        copied.push(handle);
      } else {
        missing.push(handle);
      }
    }

    const value = JSON.stringify(config);
    for (let i = 0; i < ownerIds.length; i += 25) {
      const data = await gql(admin, METAFIELDS_SET_MUTATION, {
        metafields: ownerIds.slice(i, i + 25).map((ownerId) => ({
          ownerId,
          namespace: PRINT_POSITIONS_NAMESPACE,
          key: PRINT_POSITIONS_KEY,
          type: "json",
          value,
        })),
      });
      const errors = data?.metafieldsSet?.userErrors ?? [];
      if (errors.length) throw new Error(errors.map((e: any) => e.message).join(" "));
    }

    return {
      ok: true,
      message: copied.length
        ? `Salvato. Copiato anche su ${copied.length} prodott${copied.length === 1 ? "o" : "i"}.`
        : "Posizioni di stampa salvate.",
      copied,
      missing,
    } satisfies ActionResult;
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Salvataggio non riuscito.",
    } satisfies ActionResult;
  }
};

function formatEuro(value: number) {
  return value.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
}

/** Campo prezzo che accetta anche "6,50" o "6." mentre si scrive. */
function PriceInput({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(String(value).replace(".", ","));
  useEffect(() => {
    const current = Number(text.replace(",", "."));
    if (!Number.isFinite(current) || current !== value) {
      setText(String(value).replace(".", ","));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      inputMode="decimal"
      value={text}
      onChange={(event) => {
        const next = event.target.value.replace(/[^0-9.,]/g, "");
        setText(next);
        const number = Number(next.replace(",", "."));
        if (next !== "" && Number.isFinite(number) && number >= 0) {
          onChange(Math.round(number * 100) / 100);
        } else if (next === "") {
          onChange(0);
        }
      }}
      onBlur={() => setText(String(value).replace(".", ","))}
      placeholder="0"
    />
  );
}

function newPosition(index: number): PrintPosition {
  return { id: `posizione_${Date.now().toString(36)}_${index}`, label: "", price: 0 };
}

const PRESETS: Array<{ label: string; positions: Array<[string, number]> }> = [
  {
    label: "Abbigliamento base",
    positions: [
      ["Fronte", 0],
      ["Retro", 0],
      ["Fronte + Retro", 0],
    ],
  },
  {
    label: "Abbigliamento completo",
    positions: [
      ["Cuore", 0],
      ["Fronte", 0],
      ["Retro", 0],
      ["Manica destra", 0],
      ["Manica sinistra", 0],
    ],
  },
];

export default function PrintPositionsPage() {
  const { search, products, selected } = useLoaderData<typeof loader>();
  const actionData = useActionData() as ActionResult | undefined;
  const navigation = useNavigation();
  const location = useLocation();
  const shopify = useAppBridge();
  const isSaving = navigation.state === "submitting";

  const [config, setConfig] = useState<PrintPositionsConfig>(
    selected?.config ?? EMPTY_PRINT_POSITIONS,
  );
  const [copyTo, setCopyTo] = useState("");

  useEffect(() => {
    setConfig(selected?.config ?? EMPTY_PRINT_POSITIONS);
    setCopyTo("");
  }, [selected?.id, selected?.config]);

  useEffect(() => {
    if (actionData?.ok) shopify.toast.show(actionData.message);
  }, [actionData, shopify]);

  const keepParams = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const kept = new URLSearchParams();
    ["shop", "host", "embedded", "locale"].forEach((key) => {
      const value = params.get(key);
      if (value) kept.set(key, value);
    });
    return kept;
  }, [location.search]);

  const productHref = (id: string) => {
    const params = new URLSearchParams(keepParams);
    if (search) params.set("q", search);
    params.set("productId", id.split("/").pop() ?? id);
    return `?${params.toString()}`;
  };

  const basePrice = selected?.price ? Number(selected.price) : null;
  const updatePosition = (index: number, patch: Partial<PrintPosition>) =>
    setConfig((current) => ({
      ...current,
      positions: current.positions.map((p, i) => {
        if (i !== index) {
          return patch.default && current.selection === "single" ? { ...p, default: false } : p;
        }
        return { ...p, ...patch };
      }),
    }));
  const movePosition = (index: number, delta: number) =>
    setConfig((current) => {
      const next = [...current.positions];
      const target = index + delta;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...current, positions: next };
    });

  return (
    <s-page heading="Prezzi prodotto">
      <style>{styles}</style>
      <SectionTabs section="prezzi" />
      <div className="pp">
        <aside className="pp__card pp__list">
          <p className="pp__kicker">Prodotti</p>
          <Form method="get" className="pp__search">
            {Array.from(keepParams.entries()).map(([key, value]) => (
              <input key={key} type="hidden" name={key} value={value} />
            ))}
            <input name="q" defaultValue={search} placeholder="Cerca titolo o handle" />
            <button type="submit">Cerca</button>
          </Form>
          <p className="pp__muted">
            {search ? "Risultati della ricerca" : "Ultimi prodotti modificati"}
          </p>
          <ul>
            {products.map((product) => (
              <li key={product.id}>
                <Link
                  className={`pp__product${selected?.id === product.id ? " is-active" : ""}`}
                  to={productHref(product.id)}
                >
                  <strong>{product.title}</strong>
                  <span>{product.handle}</span>
                  {product.configured ? (
                    <em className={product.enabled ? "pp__tag pp__tag--on" : "pp__tag"}>
                      {product.enabled ? "Posizioni attive" : "Posizioni disattivate"}
                    </em>
                  ) : null}
                </Link>
              </li>
            ))}
            {!products.length ? <li className="pp__muted">Nessun prodotto trovato.</li> : null}
          </ul>
        </aside>

        <section className="pp__card">
          <p className="pp__kicker">Posizioni di stampa</p>
          <h1>Sovrapprezzo per posizione, moltiplicato per la quantità</h1>
          <p className="pp__muted">
            Per i prodotti con varianti normali (es. Colore e Taglia). Il cliente sceglie la
            posizione di stampa e il sovrapprezzo a pezzo si somma al prezzo della variante:
            totale = (prezzo variante + sovrapprezzo) × quantità.
          </p>

          {!selected ? (
            <div className="pp__empty">Scegli un prodotto dall elenco a sinistra.</div>
          ) : (
            <Form method="post">
              <input type="hidden" name="productId" value={selected.id} />
              <input type="hidden" name="config" value={JSON.stringify(config)} />

              <div className="pp__product-head">
                <div>
                  <h2>{selected.title}</h2>
                  <span>
                    {selected.handle} · {selected.variantsCount} varianti
                    {basePrice !== null ? ` · da ${formatEuro(basePrice)}` : ""}
                  </span>
                </div>
                <label className="pp__switch">
                  <input
                    type="checkbox"
                    checked={config.enabled}
                    onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                  />
                  <span>{config.enabled ? "Attive sul sito" : "Disattivate"}</span>
                </label>
              </div>

              <div className="pp__grid">
                <label className="pp__field">
                  <span>Titolo sul sito</span>
                  <input
                    value={config.title}
                    onChange={(e) => setConfig({ ...config, title: e.target.value })}
                    placeholder="Posizione stampa"
                  />
                </label>
                <label className="pp__field">
                  <span>Scelta</span>
                  <select
                    value={config.selection}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        selection: e.target.value === "multiple" ? "multiple" : "single",
                      })
                    }
                  >
                    <option value="single">Una sola posizione</option>
                    <option value="multiple">Più posizioni (i prezzi si sommano)</option>
                  </select>
                </label>
                <label className="pp__field pp__field--wide">
                  <span>Testo di aiuto (facoltativo)</span>
                  <input
                    value={config.helpText}
                    onChange={(e) => setConfig({ ...config, helpText: e.target.value })}
                    placeholder="es. Il prezzo della stampa si aggiunge a ogni capo"
                  />
                </label>
                <label className="pp__check pp__field--wide">
                  <input
                    type="checkbox"
                    checked={config.required}
                    onChange={(e) => setConfig({ ...config, required: e.target.checked })}
                  />
                  <span>Scelta obbligatoria prima di aggiungere al carrello</span>
                </label>
              </div>

              <div className="pp__table">
                <div className="pp__row pp__row--head">
                  <span>Posizione</span>
                  <span>€ a pezzo</span>
                  <span>Immagine (URL, facoltativa)</span>
                  <span>Preselezionata</span>
                  <span />
                </div>
                {config.positions.map((position, index) => (
                  <div className="pp__row" key={position.id}>
                    <input
                      value={position.label}
                      onChange={(e) => updatePosition(index, { label: e.target.value })}
                      placeholder="es. Fronte"
                    />
                    <PriceInput
                      value={position.price}
                      onChange={(price) => updatePosition(index, { price })}
                    />
                    <input
                      value={position.image ?? ""}
                      onChange={(e) => updatePosition(index, { image: e.target.value })}
                      placeholder="https://cdn.shopify.com/..."
                    />
                    <input
                      type="checkbox"
                      checked={Boolean(position.default)}
                      onChange={(e) => updatePosition(index, { default: e.target.checked })}
                      aria-label="Preselezionata"
                    />
                    <div className="pp__row-actions">
                      <button type="button" onClick={() => movePosition(index, -1)} aria-label="Sposta su">↑</button>
                      <button type="button" onClick={() => movePosition(index, 1)} aria-label="Sposta giù">↓</button>
                      <button
                        type="button"
                        className="pp__danger"
                        onClick={() =>
                          setConfig({
                            ...config,
                            positions: config.positions.filter((_, i) => i !== index),
                          })
                        }
                      >
                        Rimuovi
                      </button>
                    </div>
                  </div>
                ))}
                <div className="pp__add">
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        positions: [...config.positions, newPosition(config.positions.length)],
                      })
                    }
                  >
                    + Aggiungi posizione
                  </button>
                  {!config.positions.length
                    ? PRESETS.map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          className="pp__ghost"
                          onClick={() =>
                            setConfig({
                              ...config,
                              positions: preset.positions.map(([label, price], i) => ({
                                ...newPosition(i),
                                label,
                                price,
                              })),
                            })
                          }
                        >
                          Parti da: {preset.label}
                        </button>
                      ))
                    : null}
                </div>
              </div>

              {basePrice !== null && config.positions.some((p) => p.label) ? (
                <div className="pp__example">
                  <strong>Esempio con 10 pezzi</strong>
                  {config.positions
                    .filter((p) => p.label)
                    .map((p) => (
                      <span key={p.id}>
                        {p.label}: ({formatEuro(basePrice)} + {formatEuro(p.price)}) × 10 ={" "}
                        <b>{formatEuro((basePrice + p.price) * 10)}</b>
                      </span>
                    ))}
                </div>
              ) : null}

              <details className="pp__copy">
                <summary>Copia la stessa configurazione su altri prodotti</summary>
                <textarea
                  name="copyTo"
                  rows={4}
                  value={copyTo}
                  onChange={(e) => setCopyTo(e.target.value)}
                  placeholder={"handle-prodotto\nhttps://wowstampa.com/products/altro-prodotto"}
                />
              </details>

              {actionData && !actionData.ok ? (
                <div className="pp__error">{actionData.message}</div>
              ) : null}
              {actionData?.ok && actionData.missing?.length ? (
                <div className="pp__error">
                  Prodotti non trovati: {actionData.missing.join(", ")}
                </div>
              ) : null}

              <div className="pp__actions">
                <button
                  className="pp__primary"
                  type="submit"
                  name="intent"
                  value="save"
                  disabled={isSaving}
                >
                  {isSaving ? "Salvo..." : "Salva posizioni"}
                </button>
                {selected.config.positions.length ? (
                  <button
                    className="pp__danger"
                    type="submit"
                    name="intent"
                    value="delete"
                    disabled={isSaving}
                  >
                    Rimuovi dal prodotto
                  </button>
                ) : null}
              </div>
              <p className="pp__muted pp__note">
                Sul sito le posizioni compaiono nei prodotti con il modello di pagina
                “varianti”. Le varianti Shopify del prodotto non vengono modificate.
              </p>
            </Form>
          )}
        </section>
      </div>
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);

const styles = `
  .pp { display:grid; grid-template-columns:minmax(240px,.38fr) minmax(0,1fr); gap:22px; max-width:1180px; margin:0 auto; padding:22px; color:#1f2937; }
  .pp__card { border:1px solid #cfe4d7; border-radius:18px; background:linear-gradient(180deg,#fff 0%,#fbfffc 100%); box-shadow:0 18px 48px rgba(15,23,42,.08); padding:22px; }
  .pp__kicker, .pp__field > span, .pp__row--head span { margin:0 0 8px; color:#4b5563; font-size:12px; font-weight:900; letter-spacing:.08em; text-transform:uppercase; }
  .pp h1 { margin:0 0 6px; font-size:20px; }
  .pp h2 { margin:0; font-size:17px; }
  .pp__muted { color:#6b7280; font-size:13px; margin:6px 0 12px; }
  .pp__search { display:flex; gap:8px; }
  .pp input, .pp select, .pp textarea { width:100%; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:10px; padding:9px 10px; font:inherit; background:#fff; }
  .pp button { border:1px solid #cbd5e1; border-radius:10px; padding:8px 12px; background:#fff; font-weight:700; cursor:pointer; }
  .pp__list ul { list-style:none; margin:0; padding:0; display:grid; gap:8px; max-height:640px; overflow:auto; }
  .pp__product { display:grid; gap:2px; padding:10px 12px; border:1px solid #e5e7eb; border-radius:12px; color:inherit; text-decoration:none; }
  .pp__product span { color:#6b7280; font-size:12px; }
  .pp__product.is-active { border-color:#16a34a; background:#f0fdf4; }
  .pp__tag { justify-self:start; font-style:normal; font-size:11px; font-weight:800; padding:2px 8px; border-radius:999px; background:#f3f4f6; color:#4b5563; }
  .pp__tag--on { background:#dcfce7; color:#15803d; }
  .pp__empty { padding:30px; border:1px dashed #cbd5e1; border-radius:14px; text-align:center; color:#6b7280; }
  .pp__product-head { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:14px; margin:14px 0; border-radius:14px; background:#f8fafc; }
  .pp__product-head span { color:#6b7280; font-size:13px; }
  .pp__switch, .pp__check { display:flex; align-items:center; gap:8px; font-weight:700; white-space:nowrap; }
  .pp__switch input, .pp__check input, .pp__row input[type=checkbox] { width:18px; height:18px; }
  .pp__grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:16px; }
  .pp__field { display:grid; }
  .pp__field--wide { grid-column:1 / -1; }
  .pp__table { display:grid; gap:8px; }
  .pp__row { display:grid; grid-template-columns:1.2fr .55fr 1.3fr .5fr auto; gap:8px; align-items:center; }
  .pp__row--head span { margin:0; font-size:11px; }
  .pp__row-actions { display:flex; gap:4px; }
  .pp__row-actions button { padding:6px 9px; }
  .pp__add { display:flex; flex-wrap:wrap; gap:8px; margin-top:4px; }
  .pp__ghost { color:#15803d; border-style:dashed !important; }
  .pp__example { display:grid; gap:4px; margin:16px 0; padding:12px 14px; border-radius:12px; background:#f0fdf4; font-size:13px; }
  .pp__copy { margin:14px 0; }
  .pp__copy summary { cursor:pointer; font-weight:700; margin-bottom:8px; }
  .pp__actions { display:flex; gap:10px; margin-top:16px; }
  .pp__primary { background:#16a34a !important; border-color:#16a34a !important; color:#fff; padding:10px 18px !important; }
  .pp__danger { color:#b91c1c; }
  .pp__error { margin-top:12px; padding:10px 12px; border-radius:12px; background:#fee2e2; color:#991b1b; font-weight:600; }
  .pp__note { margin-top:14px; }
  @media (max-width: 980px) {
    .pp { grid-template-columns:1fr; padding:14px; }
    .pp__row { grid-template-columns:1fr 1fr; }
  }
`;
