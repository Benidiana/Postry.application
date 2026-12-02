import { useEffect } from "react";

/**
 * Marketing site is the exact static HTML in public/welcome.html.
 * Do not re-implement or alter that file — serve it as uploaded.
 */
export default function Landing() {
  useEffect(() => {
    const base = process.env.PUBLIC_URL || "";
    window.location.replace(`${base}/welcome.html`);
  }, []);
  return null;
}
