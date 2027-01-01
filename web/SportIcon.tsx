import { createContext, useContext } from "react";
import {
  Activity, BallWave, Baseball, Basketball, BicepsFlexed, BigWave, Bowling, BowArrow, BoxingGlove, CableCar, Dumbbell, FishingRod, Flame, Flower, Football, Footprints, Goal, GolfBall, HandFist, HeartPulse, IceSkate, Kayak,
  Mountain, MountainSnow, Music, PersonArmsSpread, PersonCycling, PersonRunning, PersonSwimming, PersonWalking, Route, RugbyBall, Sailboat, Snowflake, SportShoe, Swords, TableTennis, Target, TennisBall, TentTree, Timer, Trees, Trophy,
  Volleyball, Waves, Weight, Zap, type LucideIcon,
} from "lucide-react";
import { PersonClimbing, PersonCrossCountrySkiing, PersonSkiing } from "./icons.ts";
import { iconOf, type SportIconName } from "./sports.ts";

const ICONS: Record<SportIconName, LucideIcon> = {
  "person-running": PersonRunning, "person-walking": PersonWalking, footprints: Footprints, "sport-shoe": SportShoe, "person-cycling": PersonCycling, "person-swimming": PersonSwimming, "person-cross-country-skiing": PersonCrossCountrySkiing, "person-skiing": PersonSkiing, "person-climbing": PersonClimbing, waves: Waves, "ball-wave": BallWave,
  kayak: Kayak, sailboat: Sailboat, "big-wave": BigWave, dumbbell: Dumbbell, "biceps-flexed": BicepsFlexed, weight: Weight, zap: Zap, flame: Flame, timer: Timer, "heart-pulse": HeartPulse, mountain: Mountain, "mountain-snow": MountainSnow,
  snowflake: Snowflake, "cable-car": CableCar, "ice-skate": IceSkate, trees: Trees, "tent-tree": TentTree, route: Route, football: Football, goal: Goal, "rugby-ball": RugbyBall, volleyball: Volleyball, basketball: Basketball,
  baseball: Baseball, "tennis-ball": TennisBall, "table-tennis": TableTennis, "golf-ball": GolfBall, bowling: Bowling, "boxing-glove": BoxingGlove, "hand-fist": HandFist, swords: Swords, "bow-arrow": BowArrow, target: Target,
  "person-arms-spread": PersonArmsSpread, flower: Flower, music: Music, "fishing-rod": FishingRod, trophy: Trophy, activity: Activity,
};

/** What the user chose, by sport. */
export const ChosenIcons = createContext<Record<string, string>>({});

export function NamedIcon({ name, size = 20 }: { name: SportIconName; size?: number }) {
  const Icon = ICONS[name];
  return <Icon size={size} className="shrink-0" aria-hidden="true" />;
}
/** Always beside the name, so it is not read aloud. Nothing if no sport was given. */
export function SportIcon({ sport, size }: { sport: string | undefined; size?: number }) {
  const chosen = useContext(ChosenIcons);
  return sport ? <NamedIcon name={iconOf(sport, chosen)} size={size} /> : null;
}
