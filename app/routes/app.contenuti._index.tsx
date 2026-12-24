import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

// Sezione Contenuti prodotto: apre la prima scheda
export const loader = ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  return redirect(`/app/contenuti/schede-tecniche${url.search}`);
};
