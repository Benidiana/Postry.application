import { Navigate } from "react-router-dom";
// Merged into the one Engage page (comments & replies). No separate Community page.
export default function LegacyEngageRedirect() { return <Navigate to="/engage" replace />; }
