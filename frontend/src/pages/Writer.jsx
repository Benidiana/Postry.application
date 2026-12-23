import { Navigate } from "react-router-dom";

// AI Writer is no longer a standalone feature. Improving text now lives
// inside Publishing Studio (the Improve button in the caption toolbar),
// so any old link to this page lands in the Studio instead.
export default function Writer() {
  return <Navigate to="/studio" replace />;
}
