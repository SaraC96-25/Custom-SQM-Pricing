import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

// Vecchio indirizzo, ora in Strumenti in blocco > Tag prodotti
export const loader = ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  return redirect(`/app/strumenti/tag${url.search}`);
};
