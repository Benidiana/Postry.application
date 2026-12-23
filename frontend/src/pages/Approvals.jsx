import { Navigate } from "react-router-dom";
// Approvals is not a standalone page — the tick toggle and review panel
// live inside Publishing Studio. Old links land there, panel open.
export default function Approvals() {
  return <Navigate to="/studio?approvals=1" replace />;
}
