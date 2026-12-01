// The built-in icon set: a fixed list of lucide icons, imported by name so only these are bundled. A program
// names one with the icon schema; anything else is refused at save. Icon draws one in a tinted circle.
import {
  Activity, Bell, Bug, Building2, Calendar, ChartColumn, CircleCheck, CircleX, Clock, Cloud, Code, Coffee, Cpu, Crown, Database, DollarSign, Eye, Flame, Gift,
  GitBranch, Globe, Heart, Info, Layers, Leaf, Lock, Mail, MapPin, Medal, MessageSquare, Package, Percent, Phone, Rocket, Server, Shield, ShoppingCart, Smile,
  Sparkles, Star, Target, Timer, TrendingDown, TrendingUp, TriangleAlert, Trophy, Truck, User, Users, Wallet, Wifi, Zap, type LucideIcon,
} from "lucide-react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { text, tone } from "./bound";

const ICONS: Record<string, LucideIcon> = {
  activity: Activity, alert: TriangleAlert, bell: Bell, branch: GitBranch, bug: Bug, building: Building2, calendar: Calendar, cart: ShoppingCart,
  chart: ChartColumn, check: CircleCheck, clock: Clock, cloud: Cloud, code: Code, coffee: Coffee, cpu: Cpu, crown: Crown, database: Database, dollar: DollarSign,
  down: TrendingDown, eye: Eye, flame: Flame, gift: Gift, globe: Globe, heart: Heart, info: Info, layers: Layers, leaf: Leaf, lock: Lock, mail: Mail, medal: Medal,
  message: MessageSquare, package: Package, percent: Percent, phone: Phone, pin: MapPin, rocket: Rocket, server: Server, shield: Shield, smile: Smile,
  sparkles: Sparkles, star: Star, target: Target, timer: Timer, trophy: Trophy, truck: Truck, up: TrendingUp, user: User, users: Users, wallet: Wallet,
  wifi: Wifi, x: CircleX, zap: Zap,
};
export const ICON_NAMES = Object.keys(ICONS) as [string, ...string[]];
export const icon = z.enum(ICON_NAMES);

/** One icon as an inline SVG, hidden from screen readers (the text beside it says what it means). */
export function Glyph({ name, size = 18 }: { name: unknown; size?: number }) {
  const Svg = ICONS[text(name)];
  return Svg ? <Svg size={size} strokeWidth={1.8} aria-hidden="true" className="bbd-glyph" /> : null;
}

export const Icon = defineComponent({
  name: "Icon",
  props: z.object({ name: icon, label: z.string().optional(), tone: tone.optional() }),
  description: `A built-in icon in a tinted circle, with an optional label beside it: Icon("rocket", "Launch week", "info"). Names: ${ICON_NAMES.join(", ")}.`,
  component: ({ props }) => (
    <span className="bbd-icon bbd-enter" data-tone={props.tone ?? "neutral"}>
      <span className="bbd-icon-disc">
        <Glyph name={props.name} />
      </span>
      {props.label ? <span className="bbd-icon-label">{text(props.label)}</span> : null}
    </span>
  ),
});
