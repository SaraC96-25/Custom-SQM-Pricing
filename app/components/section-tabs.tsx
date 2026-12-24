import { NavLink, useLocation } from "react-router";

/**
 * Schede di navigazione interne alle 3 sezioni dell'app.
 * Il menu laterale di Shopify mostra solo le sezioni; dentro ogni sezione
 * le singole funzioni sono raggiungibili da queste schede.
 */
export type SectionKey = "prezzi" | "contenuti" | "strumenti";

type Tab = { to: string; label: string; hint: string; end?: boolean };

export const SECTIONS: Record<SectionKey, { title: string; tabs: Tab[] }> = {
  prezzi: {
    title: "Prezzi prodotto",
    tabs: [
      {
        to: "/app",
        label: "Configuratore",
        hint: "Prezzo al mq, formati promo, opzioni, imballaggio",
        end: true,
      },
      {
        to: "/app/posizioni-stampa",
        label: "Posizioni stampa",
        hint: "Sovrapprezzo a pezzo per Fronte, Retro, Maniche…",
      },
      {
        to: "/app/anteprima-stampa",
        label: "Anteprima di stampa",
        hint: "Attiva l'anteprima a pagamento sui prodotti",
      },
    ],
  },
  contenuti: {
    title: "Contenuti prodotto",
    tabs: [
      {
        to: "/app/contenuti/schede-tecniche",
        label: "Schede tecniche",
        hint: "Da descrizione o CSV, tabella taglie",
      },
      {
        to: "/app/contenuti/uso",
        label: "Uso prodotto",
        hint: "Metafield custom.uso da Excel",
      },
      {
        to: "/app/contenuti/categoria",
        label: "Categoria prodotto",
        hint: "Collega una voce metaobject ai prodotti",
      },
    ],
  },
  strumenti: {
    title: "Strumenti in blocco",
    tabs: [
      {
        to: "/app/strumenti/tag",
        label: "Tag prodotti",
        hint: "Aggiungi o rimuovi un tag da più prodotti",
      },
      {
        to: "/app/strumenti/seo-collezioni",
        label: "SEO collezioni",
        hint: "Meta title e meta description",
      },
      {
        to: "/app/strumenti/vopo",
        label: "Opzioni VOPO",
        hint: "Pulizia opzioni, taglie, configuratore gazebo",
      },
    ],
  },
};

const styles = `
.ws-section-tabs{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 20px;padding:6px;border:1px solid #e3e3e3;border-radius:14px;background:#f7f7f7}
.ws-section-tabs__tab{display:flex;flex-direction:column;gap:2px;min-width:180px;flex:1 1 180px;padding:10px 14px;border-radius:10px;color:#303030;text-decoration:none;border:1px solid transparent}
.ws-section-tabs__tab:hover{background:#fff;border-color:#e3e3e3}
.ws-section-tabs__tab.is-active{background:#fff;border-color:#089225;box-shadow:0 1px 2px rgba(0,0,0,.06)}
.ws-section-tabs__label{font-size:14px;font-weight:650}
.ws-section-tabs__tab.is-active .ws-section-tabs__label{color:#066e1c}
.ws-section-tabs__hint{font-size:12px;color:#616161;line-height:1.35}
`;

export function SectionTabs({ section }: { section: SectionKey }) {
  const location = useLocation();
  const { tabs, title } = SECTIONS[section];
  // conserva solo i parametri dell'admin embedded (shop, host, ...), non i filtri della pagina
  const current = new URLSearchParams(location.search);
  const keep = new URLSearchParams();
  ["shop", "host", "embedded", "locale"].forEach((key) => {
    const value = current.get(key);
    if (value) keep.set(key, value);
  });
  const search = keep.toString() ? `?${keep.toString()}` : "";

  return (
    <>
      <style>{styles}</style>
      <nav className="ws-section-tabs" aria-label={title}>
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={{ pathname: tab.to, search }}
            end={tab.end}
            className={({ isActive }) =>
              "ws-section-tabs__tab" + (isActive ? " is-active" : "")
            }
          >
            <span className="ws-section-tabs__label">{tab.label}</span>
            <span className="ws-section-tabs__hint">{tab.hint}</span>
          </NavLink>
        ))}
      </nav>
    </>
  );
}
