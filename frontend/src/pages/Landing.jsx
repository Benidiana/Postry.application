import { useEffect } from "react";
import PostryLogo from "@/components/brand/PostryLogo";

/**
 * Marketing site is the exact static HTML in public/welcome.html.
 * Do not re-implement or alter that file — serve it as uploaded.
 */
export default function Landing() {
  useEffect(() => {
    const base = process.env.PUBLIC_URL || "";
    window.location.replace(`${base}/welcome.html`);
  }, []);
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f3f5fb]">
      <PostryLogo variant="icon" tone="light" size={40} decorative />
    </div>
  );
}
