import { Navigate } from "react-router-dom";
// No standalone Queue page — the queue lives inside Publishing Studio.
export default function Queue() { return <Navigate to="/studio?queue=1" replace />; }
