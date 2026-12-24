import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

// Vecchio indirizzo, ora in Prezzi prodotto > Anteprima di stampa
export const loader = ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  return redirect(`/app/anteprima-stampa${url.search}`);
};
