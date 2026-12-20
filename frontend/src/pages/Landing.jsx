import { useEffect } from "react";
import PostryLogo from "@/components/brand/PostryLogo";

/**
 * Marketing site is the static HTML in public/welcome.html.
 */
export default function Landing() {
  useEffect(() => {
    const base = process.env.PUBLIC_URL || "";
    window.location.replace(`${base}/welcome.html`);
  }, []);
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAFAFA] text-[#09090B]" data-testid="landing-redirect">
      <PostryLogo variant="icon" size={40} decorative />
    </div>
  );
}
