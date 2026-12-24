import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

// Vecchio indirizzo, ora in Strumenti in blocco > SEO collezioni
export const loader = ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  return redirect(`/app/strumenti/seo-collezioni${url.search}`);
};
