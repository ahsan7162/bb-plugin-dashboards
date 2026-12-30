// Samples to start from, on the Dashboards page: each a whole dashboard with invented data and a style of its own.
// The page draws them (ui/looks.tsx); the user can add one to their own, and an agent asked to make one like it
// reads it with dashboard_get, topic "look-<name>". server/looks.test.ts puts each through the save check.
import type { Theme } from "../server/theme";
import launch from "./launch";
import market from "./market";
import marathon from "./marathon";
import music from "./music";
import neon from "./neon";
import news from "./news";
import orbit from "./orbit";
import roast from "./roast";
import solar from "./solar";
import trip from "./trip";
import weather from "./weather";

/** style: the kind of look, in two or three words. */
export type Look = { name: string; title: string; style: string; about: string; program: string; theme: Theme };

export const LOOKS: readonly Look[] = [roast, neon, trip, music, launch, orbit, news, weather, market, solar, marathon];
