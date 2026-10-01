import { createFileRoute } from "@tanstack/react-router";
import { UsageView } from "../components/UsageView";

// orkesterHAN A7: usage panel (slot quota, ccusage, per-session tokens).
export const Route = createFileRoute("/_shell/usage")({ component: UsageView });
