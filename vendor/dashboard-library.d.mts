// The types of the published library, and what the copy exports besides (scripts/vendor.ts).
import type { Context } from "react";
export * from "@openuidev/dashboard-library";
/** The state a part is drawn in, over the one it works out itself; null leaves it to the part. */
export declare const ViewStateContext: Context<"loading" | "old" | "empty" | "no-results" | "error" | "invalid" | "partial" | null>;
