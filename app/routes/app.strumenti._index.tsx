import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

// Sezione Strumenti in blocco: apre la prima scheda
export const loader = ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  return redirect(`/app/strumenti/tag${url.search}`);
};
