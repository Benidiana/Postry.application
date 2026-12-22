import { useEffect } from "react";

/** Legal pages are the static marketing document in public/legal.html. */
export default function Legal() {
  useEffect(() => {
    let cancelled = false;
    fetch("/legal.html")
      .then((response) => response.text())
      .then((html) => {
        if (cancelled) return;
        document.open();
        document.write(html);
        document.close();
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
