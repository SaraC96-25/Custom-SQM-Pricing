import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

// Vecchio indirizzo, ora in Contenuti prodotto > Schede tecniche
export const loader = ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  return redirect(`/app/contenuti/schede-tecniche${url.search}`);
};
